"""Santinela: detectarea tentativelor de atac asupra casei (un mic IDS, ca un Wireshark care
stie ce cauta). Vede doua lucruri:

1. Fiecare cerere HTTP/WebSocket care ajunge la backend (middleware-ul din main.py): cai de scanare
   (/.env, /wp-admin, ../), injectii (SQL, script, ${jndi:}), parole/token-uri gresite in serie
   (forta bruta), cereri refuzate la date personale (furt de date) sau la stergeri si comenzi de
   administrare (distrugere), adrese publice care n-ar trebui sa ajunga aici.
2. Pe Linux, fara root: conexiunile TCP din /proc/net/tcp{,6} (adrese noi, scanari de porturi =
   multe SYN_RECV de la aceeasi adresa), autentificarile SSH esuate si pachetele blocate de ufw
   (journalctl; utilizatorul serviciului e in grupul adm).

Totul sta in memorie (ultimele MAX_EVENIMENTE), nu pe disc: caile se pastreaza fara query
(token-urile nu ajung aici), iar datele medicale nu trec niciodata prin santinela.
"""
from __future__ import annotations

import asyncio
import ipaddress
import logging
import re
import shutil
import sys
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import unquote_plus

log = logging.getLogger(__name__)

MAX_EVENIMENTE = 400
DEDUP_S = 120               # acelasi tip de la aceeasi adresa: se numara, nu se repeta
FEREASTRA_S = 300           # forta bruta: refuzuri numarate pe 5 minute
PRAG_FORTA_BRUTA = 5
PRAG_SCANARE_PORTURI = 6    # SYN_RECV simultane de la aceeasi adresa
PRAG_RAFALA = 120           # cereri pe minut de la aceeasi adresa (nu ecranul)
INTERVAL_TCP_S = 4           # /proc/net/tcp: ieftin, se citeste des (captura „live”)
INTERVAL_JURNAL_S = 15      # journalctl (SSH, ufw): un proces nou la fiecare citire
MAX_PACHETE = 800           # captura: ultimele cereri / conexiuni, ca in Wireshark

TAILSCALE = ipaddress.ip_network("100.64.0.0/10")
TAILSCALE6 = ipaddress.ip_network("fd7a:115c:a1e0::/48")
# reteaua de acasa (RFC 1918 + IPv6 ULA); is_private ar include si blocurile de documentatie
LAN = tuple(ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"))

# scop: ce urmareste atacatorul (cum le grupeaza pagina de administrare)
SCOPURI = ("spargere", "furt_date", "distrugere", "recunoastere")

TIPURI = {
    # tip: (scop, gravitate, text)
    "scanare_cai":       ("recunoastere", "atentie", "Cauta fisiere si pagini cunoscute (scanare automata)"),
    "traversare":        ("furt_date",    "critic",  "Incearca sa iasa din folderul aplicatiei (../)"),
    "injectie":          ("spargere",     "critic",  "Cod strecurat in cerere (injectie)"),
    "forta_bruta":       ("spargere",     "critic",  "PIN-uri sau token-uri gresite in serie"),
    "token_invalid":     ("spargere",     "atentie", "Token lipsa sau fals"),
    "furt_date":         ("furt_date",    "critic",  "Cere date personale fara drept"),
    "distrugere":        ("distrugere",   "critic",  "Incearca sa stearga sau sa schimbe setari fara drept"),
    "admin_din_afara":   ("spargere",     "critic",  "Cere pagina de administrare din afara casei"),
    "ip_public":         ("recunoastere", "atentie", "Adresa publica (din internet) la backend"),
    "rafala":            ("distrugere",   "atentie", "Prea multe cereri intr-un minut (incercare de blocare)"),
    "limita_depasita":   ("distrugere",   "atentie", "A depasit limita de cereri"),
    "ws_refuzat":        ("spargere",     "atentie", "Conexiune live (WebSocket) fara autentificare"),
    "spam":              ("distrugere",   "critic",  "Cereri repetate in serie (spam)"),
    "cheie_interna":     ("spargere",     "critic",  "Incearca rutele interne (camera, viziunea)"),
    "conexiune_noua":    ("recunoastere", "info",    "Adresa noua conectata la Raspberry Pi"),
    "conexiune_publica": ("spargere",     "critic",  "Conexiune din internet direct la Raspberry Pi"),
    "scanare_porturi":   ("recunoastere", "critic",  "Scanare de porturi (multe conexiuni pe jumatate deschise)"),
    "ssh_esuat":         ("spargere",     "critic",  "Autentificare SSH esuata"),
    "firewall":          ("recunoastere", "atentie", "Pachete blocate de firewall"),
    "ip_blocat":         ("spargere",     "critic",  "Adresa blocata automat (prea multe semnale de atac)"),
}
GRAVITATI = ("info", "atentie", "critic")

# Blocarea automata: fiecare semnal de atac are puncte; peste PRAG_BLOCARE puncte in FEREASTRA_PUNCTE_S o adresa
# e blocata (403 pe orice cerere). Recidiva primeste blocari tot mai lungi. Pi-ul insusi (display-ul) nu se blocheaza.
PUNCTE = {
    # semnale SIGURE de atac: o singura tentativa blocheaza adresa pe loc (nu trebuie sa mai ghiceasca nimic)
    "traversare": 10, "injectie": 10, "scanare_cai": 10, "cheie_interna": 10, "scanare_porturi": 10, "spam": 10,
    # semnale ambigue (un om poate gresi): se aduna
    "rafala": 3, "forta_bruta": 2, "ssh_esuat": 2,
}
# Refuzurile obisnuite (token expirat, un buton fara drept: 401 / 403) NU dau puncte: un telefon cu sesiunea expirata
# trimite multe 401 la rand si nu trebuie blocat. forta_bruta da puncte doar pentru PIN-uri gresite (423 pe /auth).
# Unealta de scanare doar dupa user-agent (curl, python-requests) da 3 puncte: o poate folosi si administratorul.
PUNCTE_UNEALTA = 3
# Spam: prea multe scrieri (POST / PUT / DELETE) pe minut de la aceeasi adresa, aceeasi ruta repetata, cereri care
# lovesc mereu limita (429) sau conexiuni WebSocket refuzate in serie. Pragurile sunt mult peste folosirea normala.
PRAG_SPAM_SCRIERI = 40
PRAG_SPAM_RUTA = 20
PRAG_SPAM_429 = 10
PRAG_SPAM_WS = 10
FEREASTRA_SPAM_S = 60
PRAG_BLOCARE = 10
FEREASTRA_PUNCTE_S = 600
DURATE_BLOCARE_S = (900, 3600, 86400)   # prima data 15 min, apoi 1 h, apoi 24 h
CLASE_BLOCABILE = ("public", "lan", "tailscale", "necunoscut")

CAI_SCANARE = re.compile(
    r"(/\.env|/\.git|/\.aws|/\.ssh|/\.htaccess|/\.ds_store|wp-admin|wp-login|wp-content|xmlrpc\.php|phpmyadmin|"
    r"/pma\b|\.php\b|\.asp\b|\.aspx\b|\.jsp\b|/cgi-bin|/actuator|/server-status|/boaform|/hnap1|/console\b|"
    r"/manager/html|/solr|/vendor/|/telescope|/config\.json|/backup|\.sql\b|\.bak\b|/etc/passwd|/shell\b|/setup\.cgi)",
    re.I)
TRAVERSARE = re.compile(r"(\.\./|\.\.\\|%2e%2e|%252e|\.%2e|%2e\.)", re.I)
INJECTIE = re.compile(
    r"(union\s+(all\s+)?select|'\s*or\s+'?1'?\s*=\s*'?1|\bor\s+1\s*=\s*1\b|;\s*drop\s+table|sleep\s*\(\s*\d|"
    r"<\s*script|javascript:|onerror\s*=|\$\{jndi:|\$\(|`[^`]*`|;\s*(cat|ls|wget|curl|rm|sh|bash)\b|\|\s*(sh|bash)\b|"
    r"%00|\x00|/bin/(ba)?sh)",
    re.I)

# rutele cu date personale (docs/api.md): un refuz aici = incercare de a le lua
CAI_DATE = ("/persoane", "/locatari", "/istoric", "/jurnal", "/remindere", "/fete", "/video", "/medical",
            "/profil", "/admin/stick", "/admin/cheie", "/export")
AGENTI_UNELTE = re.compile(r"(sqlmap|nikto|nmap|masscan|zgrab|gobuster|dirbuster|wfuzz|ffuf|nuclei|hydra|"
                           r"python-requests|curl/|wget/|go-http-client|libwww|scanner)", re.I)


def clasifica(ip: str) -> str:
    """local (Pi-ul insusi) / tailscale (telefoanele casei) / lan (reteaua de acasa) / public / necunoscut."""
    try:
        a = ipaddress.ip_address(ip.split("%")[0])
    except ValueError:
        return "necunoscut"
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped:
        a = a.ipv4_mapped
    if a.is_loopback:
        return "local"
    if a in TAILSCALE or a in TAILSCALE6:
        return "tailscale"
    if a.is_link_local or any(a in n for n in LAN if n.version == a.version):
        return "lan"
    return "public"


@dataclass
class Eveniment:
    id: int
    tip: str
    ip: str
    detalii: str
    prima: float
    ultima: float
    numar: int = 1

    def ca_dict(self) -> dict:
        scop, gravitate, text = TIPURI[self.tip]
        return {"id": self.id, "tip": self.tip, "scop": scop, "gravitate": gravitate, "text": text,
                "ip": self.ip, "clasa_ip": clasifica(self.ip), "detalii": self.detalii,
                "prima": round(self.prima, 1), "ultima": round(self.ultima, 1), "numar": self.numar}


@dataclass
class Blocat:
    ip: str
    pana: float
    motiv: str
    de_la: float
    nr: int = 1             # a cata blocare e pentru aceasta adresa

    def ca_dict(self, acum: float) -> dict:
        return {"ip": self.ip, "clasa_ip": clasifica(self.ip), "motiv": self.motiv, "blocat_la": round(self.de_la, 1),
                "ramas_s": max(0, round(self.pana - acum)), "nr": self.nr}


@dataclass
class StatIP:
    clasa: str
    prima: float
    ultima: float
    cereri: int = 0
    refuzuri: int = 0
    evenimente: int = 0
    gravitate: str = "info"
    refuzuri_recente: deque = field(default_factory=deque)
    minut: deque = field(default_factory=deque)
    scrieri: deque = field(default_factory=deque)       # (timp, cale) pentru POST / PUT / DELETE
    limitari: deque = field(default_factory=deque)      # momentele cu 429
    ws_respinse: deque = field(default_factory=deque)   # conexiuni WebSocket refuzate


class Santinela:
    def __init__(self, sistem: bool | None = None, proc_net: Path = Path("/proc/net")):
        self.evenimente: deque[Eveniment] = deque(maxlen=MAX_EVENIMENTE)
        self.ip_uri: dict[str, StatIP] = {}
        self.cunoscute: set[str] = set()     # adrese TCP vazute deja (conexiune_noua doar prima data)
        self.pornit = time.time()
        self.sistem = sys.platform.startswith("linux") if sistem is None else sistem
        self.proc_net = proc_net
        self._urm_id = 1
        self._sarcina: asyncio.Task | None = None
        self._jurnal_din = time.time()
        self.surse = {"http": True, "tcp": False, "ssh": False, "firewall": False}
        self.la_eveniment = None             # callback(dict) pentru evenimentele critice (ex. WebSocket)
        self.trafic: deque[dict] = deque(maxlen=MAX_PACHETE)
        self._nr = 0
        self._semnale = 0                    # cate semnale s-au dat (ca sa stim ce pachet a declansat unul)
        self._tcp_vazute: set[tuple] = set()
        self._dev: tuple[float, dict] | None = None
        # blocarea automata (in memorie: o repornire a serviciului le uita; firewall-ul, daca e pornit, le tine)
        self.blocare_automata = True
        self.blocate: dict[str, Blocat] = {}
        self.recidive: dict[str, int] = {}
        self._puncte: dict[str, deque] = {}
        self.la_blocare = None               # callback(ip, durata_s, motiv)
        self.la_deblocare = None             # callback(ip)

    # ------------------------------------------------------------ captura (Wireshark)

    def pachet(self, sursa: str, destinatie: str, protocol: str, info: str, lungime: int = 0,
               culoare: str = "normal", motiv: list[str] | None = None, acum: float | None = None) -> dict:
        """Un rand in captura. culoare: normal / ok / refuz / suspect / eroare (ca regulile de culori din Wireshark)."""
        self._nr += 1
        p = {"nr": self._nr, "timp": round(time.time() if acum is None else acum, 3), "sursa": sursa,
             "clasa": clasifica(sursa), "destinatie": destinatie, "protocol": protocol, "lungime": int(lungime or 0),
             "info": info[:200], "culoare": culoare, "motiv": motiv or []}
        self.trafic.append(p)
        return p

    def captura(self, dupa: int = 0, maxim: int = 300) -> dict:
        noi = [p for p in self.trafic if p["nr"] > dupa][-maxim:]
        return {"pachete": noi, "ultimul": self._nr, "interfete": self.interfete()}

    def interfete(self) -> list[dict]:
        """Traficul pe placile de retea (/proc/net/dev): octeti pe secunda de la citirea precedenta."""
        try:
            text = (self.proc_net / "dev").read_text()
        except OSError:
            return []
        acum, valori = time.time(), {}
        for linie in text.splitlines()[2:]:
            if ":" not in linie:
                continue
            nume, rest = linie.split(":", 1)
            c = rest.split()
            if len(c) >= 10 and nume.strip() != "lo":
                valori[nume.strip()] = (int(c[0]), int(c[1]), int(c[8]), int(c[9]))
        vechi = self._dev
        self._dev = (acum, valori)
        rez = []
        for nume, (rx, rxp, tx, txp) in valori.items():
            dt = acum - vechi[0] if vechi else 0
            v = vechi[1].get(nume) if vechi else None
            rez.append({"nume": nume, "rx": rx, "tx": tx, "rx_pachete": rxp, "tx_pachete": txp,
                        "rx_s": round((rx - v[0]) / dt) if v and dt > 0.5 else None,
                        "tx_s": round((tx - v[2]) / dt) if v and dt > 0.5 else None})
        return rez

    # ------------------------------------------------------------ evenimente

    def _stat(self, ip: str, acum: float) -> StatIP:
        s = self.ip_uri.get(ip)
        if s is None:
            if len(self.ip_uri) > 2000:      # nu lasam un atac sa umple memoria
                vechi = min(self.ip_uri, key=lambda k: self.ip_uri[k].ultima)
                self.ip_uri.pop(vechi)
            s = self.ip_uri[ip] = StatIP(clasa=clasifica(ip), prima=acum, ultima=acum)
        s.ultima = acum
        return s

    def semnaleaza(self, tip: str, ip: str, detalii: str = "", acum: float | None = None) -> Eveniment:
        acum = time.time() if acum is None else acum
        detalii = detalii[:160]
        s = self._stat(ip, acum)
        s.evenimente += 1
        self._puncteaza(ip, tip, detalii, acum)
        grav = TIPURI[tip][1]
        if GRAVITATI.index(grav) > GRAVITATI.index(s.gravitate):
            s.gravitate = grav
        for ev in reversed(self.evenimente):
            if acum - ev.ultima > DEDUP_S:
                break
            if ev.tip == tip and ev.ip == ip:
                ev.numar += 1
                ev.ultima = acum
                self._semnale += 1
                if detalii and detalii not in ev.detalii and len(ev.detalii) < 120:
                    ev.detalii = f"{ev.detalii}, {detalii}" if ev.detalii else detalii
                return ev
        ev = Eveniment(self._urm_id, tip, ip, detalii, acum, acum)
        self._urm_id += 1
        self._semnale += 1
        self.evenimente.append(ev)
        if grav == "critic":
            log.warning("Santinela: %s de la %s", tip, ip)
            if self.la_eveniment:
                try:
                    self.la_eveniment(ev.ca_dict())
                except Exception:
                    log.exception("Santinela: notificarea a esuat")
        return ev

    # ------------------------------------------------------------ blocarea automata

    def _puncteaza(self, ip: str, tip: str, detalii: str, acum: float) -> None:
        p = PUNCTE.get(tip, 0)
        if tip == "forta_bruta" and not detalii.startswith("PIN blocat"):
            p = 0
        if tip == "scanare_cai" and detalii.startswith("unealta:"):
            p = PUNCTE_UNEALTA
        if not p or not self.blocare_automata or clasifica(ip) not in CLASE_BLOCABILE or ip in self.blocate:
            return
        q = self._puncte.setdefault(ip, deque())
        q.append((acum, p))
        while q and acum - q[0][0] > FEREASTRA_PUNCTE_S:
            q.popleft()
        if sum(x for _, x in q) >= PRAG_BLOCARE:
            self.blocheaza(ip, f"{TIPURI[tip][2][:60]}", acum, demo=detalii.startswith("[demo]"))

    def blocheaza(self, ip: str, motiv: str, acum: float | None = None, durata_s: int | None = None, demo: bool = False) -> Blocat | None:
        """Blocheaza o adresa (403 pe orice cerere). Nu blocheaza Pi-ul insusi (local). Durata creste la recidiva."""
        acum = time.time() if acum is None else acum
        if clasifica(ip) not in CLASE_BLOCABILE:
            return None
        nr = self.recidive.get(ip, 0) + 1
        self.recidive[ip] = nr
        durata = durata_s or DURATE_BLOCARE_S[min(nr, len(DURATE_BLOCARE_S)) - 1]
        b = self.blocate[ip] = Blocat(ip, acum + durata, motiv, acum, nr)
        self._puncte.pop(ip, None)
        log.warning("Santinela: adresa %s blocata %s s (%s)", ip, durata, motiv)
        self.semnaleaza("ip_blocat", ip, f"{'[demo] ' if demo else ''}{durata // 60} min: {motiv}", acum)
        if self.la_blocare and not demo:
            try:
                self.la_blocare(ip, durata, motiv)
            except Exception:
                log.exception("Santinela: blocarea nu a putut fi anuntata")
        return b

    def deblocheaza(self, ip: str) -> bool:
        b = self.blocate.pop(ip, None)
        self._puncte.pop(ip, None)
        if b is None:
            return False
        if self.la_deblocare:
            try:
                self.la_deblocare(ip)
            except Exception:
                log.exception("Santinela: deblocarea nu a putut fi anuntata")
        return True

    def blocat_pentru(self, ip: str, acum: float | None = None) -> int:
        """Secundele ramase din blocare (0 = adresa nu e blocata). Blocarile expirate se sterg aici."""
        b = self.blocate.get(ip)
        if b is None:
            return 0
        acum = time.time() if acum is None else acum
        if acum >= b.pana:
            self.deblocheaza(ip)
            return 0
        return max(1, round(b.pana - acum))

    def respinsa(self, ip: str, metoda: str, cale: str, ramas: int) -> None:
        """O cerere refuzata pentru ca adresa e blocata: apare in captura, nu mai creste punctajul."""
        self.pachet(ip, "Pi:8000", "HTTP", f"{metoda} {cale}  →  blocat ({ramas // 60 + 1} min)", 0, "refuz", ["ip_blocat"])

    # ------------------------------------------------------------ cereri HTTP

    def cerere(self, ip: str, metoda: str, cale: str, query: str, status: int, agent: str = "",
               ecran: bool = False, acum: float | None = None, lungime: int = 0) -> None:
        """Apelata pentru fiecare cerere, dupa raspuns. `ecran`: display-ul casei (nu se numara la rafale)."""
        acum = time.time() if acum is None else acum
        inainte = self._semnale
        self._analizeaza(ip, metoda, cale, query, status, agent, ecran, acum)
        if ecran and cale.startswith("/admin/paza"):
            return   # pagina care se uita la captura nu se pune singura in captura
        motiv = []
        if self._semnale > inainte:
            motiv = sorted({e.tip for e in self.evenimente if e.ip == ip and e.ultima == acum})
        culoare = ("suspect" if motiv else "eroare" if status >= 500 else
                   "refuz" if status in (401, 403, 423, 429) else "ok" if status < 400 else "normal")
        self.pachet(ip, "Pi:8000", "HTTP", f"{metoda} {cale}  →  {status}", lungime, culoare, motiv, acum)

    def _analizeaza(self, ip: str, metoda: str, cale: str, query: str, status: int, agent: str,
                    ecran: bool, acum: float) -> None:
        s = self._stat(ip, acum)
        s.cereri += 1
        cale_mica = cale.lower()
        tot = f"{cale} {query}"

        if TRAVERSARE.search(tot):
            self.semnaleaza("traversare", ip, cale, acum)
        elif CAI_SCANARE.search(cale_mica):
            self.semnaleaza("scanare_cai", ip, cale, acum)
        if INJECTIE.search(_decodat(tot)):
            self.semnaleaza("injectie", ip, cale, acum)   # doar calea: query-ul poate avea token-uri
        if agent and AGENTI_UNELTE.search(agent) and not ecran:
            self.semnaleaza("scanare_cai", ip, f"unealta: {agent[:40]}", acum)
        if s.clasa == "public":
            self.semnaleaza("ip_public", ip, f"{metoda} {cale}", acum)

        if not ecran:
            s.minut.append(acum)
            while s.minut and acum - s.minut[0] > 60:
                s.minut.popleft()
            if len(s.minut) > PRAG_RAFALA:
                self.semnaleaza("rafala", ip, f"{len(s.minut)} cereri/min", acum)

        if not ecran:
            self._spam(s, ip, metoda, cale_mica, status, acum)
        if status == 429:
            self.semnaleaza("limita_depasita", ip, cale, acum)
        if status == 423 and cale_mica.startswith("/auth"):
            self.semnaleaza("forta_bruta", ip, "PIN blocat dupa prea multe incercari", acum)
        if status in (401, 403):
            s.refuzuri += 1
            s.refuzuri_recente.append(acum)
            while s.refuzuri_recente and acum - s.refuzuri_recente[0] > FEREASTRA_S:
                s.refuzuri_recente.popleft()
            if cale_mica.startswith("/admin"):
                self.semnaleaza("admin_din_afara" if status == 403 else "token_invalid", ip, f"{metoda} {cale}", acum)
            elif cale_mica.startswith(("/intern", "/viziune/eveniment")):
                self.semnaleaza("cheie_interna", ip, cale, acum)
            elif metoda in ("DELETE", "PUT") or (metoda == "POST" and cale_mica.startswith(("/setari", "/relee", "/locatari"))):
                self.semnaleaza("distrugere", ip, f"{metoda} {cale}", acum)
            elif cale_mica.startswith(CAI_DATE):
                self.semnaleaza("furt_date", ip, f"{metoda} {cale}", acum)
            elif status == 401 and not cale_mica.startswith("/auth"):
                self.semnaleaza("token_invalid", ip, cale, acum)
            if len(s.refuzuri_recente) >= PRAG_FORTA_BRUTA:
                self.semnaleaza("forta_bruta", ip, f"{len(s.refuzuri_recente)} refuzuri in 5 min", acum)

    def _spam(self, s: StatIP, ip: str, metoda: str, cale: str, status: int, acum: float) -> None:
        """Spam: scrieri multe, aceeasi ruta repetata, limita lovita mereu. Display-ul casei nu intra aici."""
        def taie(q):
            while q and acum - q[0] > FEREASTRA_SPAM_S:
                q.popleft()
        if metoda in ("POST", "PUT", "DELETE"):
            s.scrieri.append((acum, cale))
            while s.scrieri and acum - s.scrieri[0][0] > FEREASTRA_SPAM_S:
                s.scrieri.popleft()
            if len(s.scrieri) > PRAG_SPAM_SCRIERI:
                self.semnaleaza("spam", ip, f"{len(s.scrieri)} scrieri/min", acum)
            elif sum(1 for _, c in s.scrieri if c == cale) > PRAG_SPAM_RUTA:
                self.semnaleaza("spam", ip, f"{cale} repetat de peste {PRAG_SPAM_RUTA} ori/min", acum)
        if status == 429:
            s.limitari.append(acum)
            taie(s.limitari)
            if len(s.limitari) >= PRAG_SPAM_429:
                self.semnaleaza("spam", ip, f"{len(s.limitari)} cereri peste limita/min", acum)

    def ws_refuzat(self, ip: str) -> None:
        acum = time.time()
        s = self._stat(ip, acum)
        s.ws_respinse.append(acum)
        while s.ws_respinse and acum - s.ws_respinse[0] > FEREASTRA_SPAM_S:
            s.ws_respinse.popleft()
        if len(s.ws_respinse) >= PRAG_SPAM_WS:
            self.semnaleaza("spam", ip, f"{len(s.ws_respinse)} conexiuni live refuzate/min", acum)
        self.semnaleaza("ws_refuzat", ip, "/ws")
        self.pachet(ip, "Pi:8000", "WS", "/ws  →  refuzat (fara token)", 0, "suspect", ["ws_refuzat"])

    def ws_acceptat(self, ip: str, rol: str) -> None:
        self.pachet(ip, "Pi:8000", "WS", f"/ws  →  conectat ({rol})", 0, "ok")

    def demonstratie(self) -> None:
        """Atac simulat pentru prezentare: adrese din blocurile de documentatie (RFC 5737), marcate [demo]."""
        acum = time.time()
        pasi = [
            ("scanare_porturi", "203.0.113.66", "porturi 21,22,23,80,443,3000,8000"),
            ("ssh_esuat", "203.0.113.66", "utilizator root"),
            ("ssh_esuat", "203.0.113.66", "utilizator pi"),
            ("scanare_cai", "198.51.100.23", "/.env"),
            ("scanare_cai", "198.51.100.23", "/wp-admin/"),
            ("traversare", "198.51.100.23", "/../../etc/passwd"),
            ("injectie", "198.51.100.23", "/locatari"),
            ("forta_bruta", "192.168.1.77", "8 PIN-uri gresite in 5 min"),
            ("furt_date", "192.168.1.77", "GET /persoane"),
            ("distrugere", "192.168.1.77", "DELETE /locatari/2"),
            ("admin_din_afara", "100.101.7.40", "POST /admin/cheie/noua"),
        ]
        proto = {"scanare_porturi": ("TCP", "Pi:*"), "ssh_esuat": ("SSH", "Pi:22")}
        for i, (tip, ip, detalii) in enumerate(pasi):
            t = acum - (len(pasi) - i) * 7
            self.semnaleaza(tip, ip, f"[demo] {detalii}", t)
            p, dest = proto.get(tip, ("HTTP", "Pi:8000"))
            self.pachet(ip, dest, p, f"[demo] {detalii}", 0, "suspect", [tip], t)

    # ------------------------------------------------------------ sistemul (Linux)

    async def porneste(self) -> None:
        if self.sistem and self._sarcina is None:
            self._sarcina = asyncio.create_task(self._bucla(), name="santinela")

    async def opreste(self) -> None:
        if self._sarcina:
            self._sarcina.cancel()
            await asyncio.gather(self._sarcina, return_exceptions=True)
            self._sarcina = None

    async def _bucla(self) -> None:
        ultimul_jurnal = 0.0
        while True:
            try:
                self.verifica_tcp()
                for ip in [i for i, b in self.blocate.items() if time.time() >= b.pana]:
                    self.blocat_pentru(ip)   # expirata: o scoate (si din firewall)
                if time.monotonic() - ultimul_jurnal >= INTERVAL_JURNAL_S:
                    ultimul_jurnal = time.monotonic()
                    await self.verifica_jurnal()
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("Santinela: verificarea sistemului a esuat")
            await asyncio.sleep(INTERVAL_TCP_S)

    def verifica_tcp(self, acum: float | None = None) -> None:
        """Conexiunile de intrare (pe un port pe care asculta Pi-ul) de la adrese noi sau publice,
        plus scanarile de porturi (multe SYN_RECV de la aceeasi adresa)."""
        acum = time.time() if acum is None else acum
        randuri = []
        for nume in ("tcp", "tcp6"):
            f = self.proc_net / nume
            try:
                randuri += [(nume, r) for r in f.read_text().splitlines()[1:]]
            except OSError:
                continue
        if not randuri:
            return
        self.surse["tcp"] = True
        ascultare, intrari = set(), []
        for nume, r in randuri:
            c = r.split()
            if len(c) < 4:
                continue
            loc_ip, loc_port = _adresa(c[1], nume)
            dep_ip, _ = _adresa(c[2], nume)
            stare = c[3]
            if stare == "0A":
                ascultare.add(loc_port)
            elif stare in ("01", "03"):
                intrari.append((loc_port, dep_ip, stare))
        sinuri: dict[str, set[int]] = {}
        acum_vazute: set[tuple] = set()
        for port, ip, stare in intrari:
            if port not in ascultare or not ip:
                continue   # conexiune pornita de Pi (iesire), nu de intrare
            clasa = clasifica(ip)
            if clasa == "local":
                continue
            cheie = (ip, port, stare)
            acum_vazute.add(cheie)
            if cheie not in self._tcp_vazute:
                info = (f"SYN → :{port}  conexiune pe jumatate deschisa" if stare == "03"
                        else f"→ :{port}  conexiune stabilita")
                self.pachet(ip, f"Pi:{port}", PROTOCOALE.get(port, "TCP"), info, 0,
                            "suspect" if clasa == "public" or stare == "03" else "normal", acum=acum)
            if stare == "03":
                sinuri.setdefault(ip, set()).add(port)
            if clasa == "public":
                self.semnaleaza("conexiune_publica", ip, f"port {port}", acum)
            elif ip not in self.cunoscute:
                self.semnaleaza("conexiune_noua", ip, f"port {port} ({clasa})", acum)
            self.cunoscute.add(ip)
            self._stat(ip, acum)
        for ip, porturi in sinuri.items():
            if len(porturi) >= PRAG_SCANARE_PORTURI or sum(1 for p, i, s in intrari if i == ip and s == "03") >= PRAG_SCANARE_PORTURI:
                self.semnaleaza("scanare_porturi", ip, "porturi " + ",".join(map(str, sorted(porturi)[:8])), acum)
        self._tcp_vazute = acum_vazute

    async def verifica_jurnal(self) -> None:
        if not shutil.which("journalctl"):
            return
        din = int(self._jurnal_din)
        self._jurnal_din = time.time()
        ssh = await _ruleaza("journalctl", "--no-pager", "-o", "cat", "--since", f"@{din}",
                             "_COMM=sshd", "_COMM=sshd-session")
        if ssh is not None:
            self.surse["ssh"] = True
            self.analizeaza_ssh(ssh)
        fw = await _ruleaza("journalctl", "--no-pager", "-o", "cat", "-k", "--since", f"@{din}", "-g", "UFW BLOCK")
        if fw is not None:
            self.surse["firewall"] = True
            self.analizeaza_firewall(fw)

    def analizeaza_ssh(self, text: str) -> None:
        for linie in text.splitlines():
            m = SSH_ESUAT.search(linie)
            if m:
                self.semnaleaza("ssh_esuat", m.group("ip"), f"utilizator {_ssh_user(m)[:24]}")
                self.pachet(m.group("ip"), "Pi:22", "SSH", f"autentificare esuata: {_ssh_user(m)[:24]}", 0,
                            "suspect", ["ssh_esuat"])
                continue
            ok = SSH_OK.search(linie)
            if ok:
                self.pachet(ok.group("ip"), "Pi:22", "SSH", f"autentificare reusita: {ok.group('user')[:24]} ({ok.group('metoda')})",
                            0, "ok")

    def analizeaza_firewall(self, text: str) -> None:
        for linie in text.splitlines():
            src = re.search(r"SRC=(\S+)", linie)
            if not src:
                continue
            port = re.search(r"DPT=(\d+)", linie)
            proto = re.search(r"PROTO=(\S+)", linie)
            self.semnaleaza("firewall", src.group(1), f"port {port.group(1)}" if port else "")
            self.pachet(src.group(1), f"Pi:{port.group(1) if port else '?'}", proto.group(1) if proto else "IP",
                        "blocat de firewall (ufw)", 0, "suspect", ["firewall"])

    # ------------------------------------------------------------ raport

    def raport(self, acum: float | None = None) -> dict:
        acum = time.time() if acum is None else acum
        evs = [e.ca_dict() for e in reversed(self.evenimente)]
        zi = [e for e in evs if acum - e["ultima"] < 86400]
        pe_scop = {s: sum(e["numar"] for e in zi if e["scop"] == s) for s in SCOPURI}
        pe_grav = {g: sum(1 for e in zi if e["gravitate"] == g) for g in GRAVITATI}
        suspecte = sorted(
            ((ip, s) for ip, s in self.ip_uri.items() if s.evenimente),
            key=lambda p: (GRAVITATI.index(p[1].gravitate), p[1].evenimente, p[1].ultima), reverse=True)[:12]
        recent = [e for e in evs if acum - e["ultima"] < 600]
        nivel = ("atac" if any(e["gravitate"] == "critic" for e in recent)
                 else "atentie" if any(e["gravitate"] == "atentie" for e in recent) else "liniste")
        return {
            "nivel": nivel,
            "pornit": round(self.pornit, 1),
            "surse": dict(self.surse),
            "rezumat": {"ultimele_24h": len(zi), "pe_scop": pe_scop, "pe_gravitate": pe_grav,
                        "adrese_vazute": len(self.ip_uri)},
            "adrese": [{"ip": ip, "clasa": s.clasa, "cereri": s.cereri, "refuzuri": s.refuzuri,
                        "evenimente": s.evenimente, "gravitate": s.gravitate,
                        "prima": round(s.prima, 1), "ultima": round(s.ultima, 1)} for ip, s in suspecte],
            "evenimente": evs[:150],
            "blocare_automata": self.blocare_automata,
            "blocate": [b.ca_dict(acum) for b in self.blocate.values() if b.pana > acum],
        }

    def sterge(self) -> None:
        self.evenimente.clear()
        self.trafic.clear()
        for s in self.ip_uri.values():
            s.evenimente = 0
            s.gravitate = "info"


PROTOCOALE = {22: "SSH", 80: "HTTP", 443: "HTTPS", 3000: "HTTP", 8000: "HTTP", 8001: "HTTP", 53: "DNS",
              5900: "VNC", 41641: "Tailscale"}
SSH_OK = re.compile(r"Accepted (?P<metoda>\S+) for (?P<user>\S+) from (?P<ip>[0-9a-fA-F:.]+)")
SSH_ESUAT = re.compile(
    r"(Failed (password|publickey) for (invalid user )?(?P<user>\S+)|Invalid user (?P<user2>\S+)|"
    r"authenticating user (?P<user3>\S+))\s.*?from (?P<ip>[0-9a-fA-F:.]+)")


def _ssh_user(m: re.Match) -> str:
    return m.group("user") or m.group("user2") or m.group("user3") or "?"


def _decodat(s: str) -> str:
    try:
        return unquote_plus(unquote_plus(s))
    except Exception:
        return s


def _adresa(hexa: str, familie: str) -> tuple[str, int]:
    """'0100007F:1F40' -> ('127.0.0.1', 8000). Adresele din /proc sunt in ordinea octetilor gazdei."""
    try:
        ip_hex, port_hex = hexa.split(":")
        port = int(port_hex, 16)
        b = bytes.fromhex(ip_hex)
        if familie == "tcp":
            ip = str(ipaddress.IPv4Address(b[::-1]))
        else:
            cuvinte = b"".join(b[i:i + 4][::-1] for i in range(0, 16, 4))
            a = ipaddress.IPv6Address(cuvinte)
            ip = str(a.ipv4_mapped or a)
        return ip, port
    except (ValueError, IndexError):
        return "", 0


async def _ruleaza(*cmd: str) -> str | None:
    try:
        p = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE,
                                                 stderr=asyncio.subprocess.DEVNULL)
        out, _ = await asyncio.wait_for(p.communicate(), timeout=10)
    except (OSError, asyncio.TimeoutError):
        return None
    if p.returncode not in (0, 1):   # 1 = nimic gasit cu -g
        return None
    return out.decode("utf-8", "replace")


async def firewall_ufw(actiune: str, ip: str) -> bool:
    """Adauga / scoate regula „deny from <ip>” in ufw (prima regula). Cere sudoers fara parola doar pentru ufw;
    adresa se valideaza, deci nu se poate strecura nimic in comanda. False = nu a mers (se scrie in log)."""
    try:
        adresa = str(ipaddress.ip_address(ip))
    except ValueError:
        return False
    if clasifica(adresa) not in CLASE_BLOCABILE:
        return False
    cmd = (["sudo", "-n", "ufw", "insert", "1", "deny", "from", adresa] if actiune == "blocheaza"
           else ["sudo", "-n", "ufw", "--force", "delete", "deny", "from", adresa])
    ok = await _ruleaza(*cmd) is not None
    if not ok:
        log.warning("Firewall: %s nu a reusit pentru %s (verifica sudoers)", actiune, adresa)
    return ok
