"""Nucleul backend-ului: leaga Arduino, baza de date, motorul de reguli, viziunea si display-urile.

Protocoale: docs/protocol_arduino_pi.md (Arduino) si docs/protocol_viziune.md (viziune).

Fluxul unei citiri:
    Arduino --serial--> CititorSerial (fir separat) --coada--> Nucleu.proceseaza (bucla asyncio)
        -> salveaza in baza de date, trimite {"tip":"senzori"} pe WebSocket
        -> o trimite viziunii (sonerie, pir)
        -> motor.analizeaza() -> alerte / comenzi / escaladari -> distribuie()

Totul se executa in bucla asyncio, deci motorul si baza de date nu sunt atinse din mai multe fire deodata.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import sys
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from app.config import BACKEND_DIR, Setari
from app.voce import ModelVosk
from app.db import DIZABILITATI, BazaDate
from app.mesaje import Conversatie
from app.notificari import Notificari, vapid_din_setari
from app.stick import PazaStick, Schimbare
from app.systemd import notifica

log = logging.getLogger("nucleu")

# Motorul lui Stefan sta in /algoritm, langa /backend
if str(BACKEND_DIR.parent) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR.parent))

DURATA_USA_S = 5
TIMEOUT_ACK_S = 1.0
TIMEOUT_JURNAL_S = 8.0
# Comenzile fara ack, conform protocolului
FARA_ACK = ("HEARTBEAT", "STARE", "LOG:CITESTE")
CAMERA_INTRARE = "hol"   # doar camera de aici deschide usa (recunoastere faciala) si suna soneria
# Singurele comenzi pe care viziunea are voie sa le ceara
COMENZI_VIZIUNE = ("LUMINA:INTRARE:ON", "LUMINA:INTRARE:OFF")
# Campul "lumini" de la Arduino: o litera pe camera, in ordinea asta ('1' aprinsa, '0' stinsa, '-' nemontata)
ORDINE_LUMINI = ("hol", "living", "bucatarie", "baie", "dormitor")
# Dispozitivele pe care placa nu le are: starea lor o tine backend-ul, aceeasi pe toate ecranele
# (display-ul casei si telefoanele). Relee: ventilator, lumini, Pi/display, electrovalva, baterie.
VIRTUAL_RELEE = "00110"
VIRTUAL_LUMINI = "00000"
RELEE_VIRTUALE = (1, 2, 4)  # releul 3 (Pi) si 5 (baterie) nu se comanda
# Cartele RFID: dupa CARTELE_GRESITE_MAX cartele necunoscute in FEREASTRA_CARTELE_S,
# orice cartela e refuzata BLOCARE_CARTELE_S (incercari de ghicire / clonare).
CARTELE_GRESITE_MAX = 5
FEREASTRA_CARTELE_S = 60
BLOCARE_CARTELE_S = 120
TIMEOUT_INROLARE_CARTELA_S = 20
ROLURI_USA = ("locatar", "admin")
CAMPURI_CAMERA_PUBLICE = ("t", "h", "gaz", "co", "aer", "flacara", "pir", "apa", "pat", "usa",
                          "alarma", "eroare", "economie", "curent")

# Ce campuri da fiecare tip de senzor (numele din mesajul `config` al placii)
CAMPURI_SENZOR = {"dht": ("t", "h"), "mq2": ("gaz",), "mq7": ("co",), "mq135": ("aer",),
                  "flacara": ("flacara",), "pir": ("pir",), "apa": ("apa",), "pat": ("pat",)}
SIMULARE_PAS_S = 2.0
# Scenariile de prezentare pe camerele simulate (butoanele de test din interfata): cat dureaza
# scenarii in care persoana simulata trebuie sa ramana nemiscata (PIR-ul real e ignorat cat dureaza)
SCENARII_FARA_PIR_REAL = frozenset({"cadere", "demo"})
# MUTA_CAMERE: campurile care raman in camera in care sunt montate (usa e la intrare)
CAMPURI_FIXE = frozenset({"usa"})
DURATA_SCENARIU_S = {"gaz": 60.0, "cadere": 75.0, "senzor": 30.0, "demo": 130.0, "normal": 0.0}
PAZA_STICK_S = 2.0
DEMO_PROFILE_ID = 9000       # persoanele si alertele demo-ului „profile” (nu se amesteca cu cele reale)
DEMO_PROFILE_VITEZA = 3.0    # scenariul de 240 s ruleaza in ~80 s
# Viteza pe Pi: istoricul (graficul e pe pasi de 30 s) se scrie cel mult o data la 10 s pe camera, iar
# o citire identica cu precedenta nu se mai retrimite pe WebSocket mai des de 5 s (inima bate, interfata vede ca e vie).
ISTORIC_PAS_S = 10.0
RETRIMITE_IDENTIC_S = 5.0

# Telefonul (prin Tailscale) vede starea casei, nu datele: doar mesajele de aici, cu doar aceste campuri.
# Fetele, video-ul, inrolarile si recunoasterea raman pe ecranul din casa.
MESAJE_TELEFON = {
    "sistem": None, "config": None, "senzori": None, "stare_camera": None, "securitate": None,
    "alerta": None, "alerta_rezolvata": None, "alerta_confirmata": None,
    "raport_curent": None, "restart_pi": None,
    "radio": None,                                         # postul ales, comun cu ecranul casei
    "remindere": None,                                     # doar „s-au schimbat” (fara continut): lista se cere cu PIN
    "mesaj_chat": None, "chat_istoric": None,              # chat-ul cu persoana de acasa (telefonul are token)
    "persoana": ("tip", "id", "nume", "camera"),          # fara avatar (poza)
    "cartela": ("tip", "rezultat"),                        # usa s-a deschis / nu; nu cine
    "sonerie": ("tip", "camera", "timp"),                  # suna cineva; fara imagine
    "prezenta_usa": ("tip", "camera", "timp"),
}


def pentru_telefon(mesaj: dict) -> dict | None:
    """Mesajul, asa cum il poate vedea telefonul; None = nu ajunge pe telefon."""
    tip = mesaj.get("tip")
    if tip not in MESAJE_TELEFON:
        return None
    campuri = MESAJE_TELEFON[tip]
    return dict(mesaj) if campuri is None else {k: mesaj[k] for k in campuri if k in mesaj}


SALVARE_MODEL_S = 600   # modelul rutinei se salveaza la 10 minute (si la oprire)


def greutate_model(model: dict) -> int:
    """Cate observatii are un model: ore de rutina vazute + durate invatate."""
    rutina = model.get("rutina") or {}
    adaptiv = model.get("adaptiv") or {}
    return int(sum(rutina.get("observatii") or [])) + sum(len(v) for v in adaptiv.values() if isinstance(v, list))


def creeaza_motor(db: BazaDate):
    from algoritm import Config, MotorReguli

    return MotorReguli(Config(), locatari=db.lista_locatari(), id_start=db.max_id_alerta() + 1)


@dataclass
class ClientWS:
    """Un display conectat: are coada lui, ca un client lent sa nu-i incetineasca pe ceilalti."""

    utilizator: object
    telefon: bool = False
    coada: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=500))


class Nucleu:
    def __init__(self, setari: Setari, db: BazaDate, cititor, viziune, motor=None, paza: PazaStick | None = None):
        self.setari = setari
        self.db = db
        self.cititor = cititor
        self.viziune = viziune
        # Cheia fizica: cautata inainte de motor, ca motorul sa porneasca direct cu profilurile persoanelor
        self.paza = paza if paza is not None else PazaStick(db.seif, setari.secret_pi, setari.stick_cauta)
        self.ultima_schimbare_stick: Schimbare | None = self.paza.verifica()
        self.motor = motor if motor is not None else creeaza_motor(db)
        self.incarca_model()

        self._demo_profile_activ = False
        self._ultima_scriere: dict[str, float] = {}      # camera -> cand s-a scris ultima citire in baza de date
        self._ultima_trimitere: dict[str, tuple[dict, float]] = {}  # camera -> (date, cand) trimise pe WebSocket
        self.clienti_ws: dict = {}  # WebSocket -> ClientWS
        self.ultimele: dict[str, dict] = {}  # camera -> ultimul mesaj (+ "timp")
        self.sistem_arduino: dict = {}  # ultimul mesaj "sistem"
        self.virtual = {"relee": list(VIRTUAL_RELEE), "lumini": list(VIRTUAL_LUMINI)}
        self.config_arduino: dict | None = None  # ce senzori sunt montati
        self.camera_video: dict | None = None  # ultimul "camera_stare" de la viziune
        self.curent = 1
        self.radio: dict | None = None  # ultimul "radio" cerut (post + pornit)
        self.conversatie = Conversatie()  # chat-ul, doar in memorie
        self.notificari = Notificari(db, vapid_din_setari(setari))  # Web Push spre telefoane
        self.raport_pana: dict | None = None
        self.timeout_ack = TIMEOUT_ACK_S
        self.timeout_inrolare_cartela = TIMEOUT_INROLARE_CARTELA_S
        self.raport_watchdog: dict | None = None
        self._scenariu_cerut: tuple[str, float] | None = None  # (nume, pana cand), pentru camerele simulate
        self.scenariu_activ = "normal"
        self._persoana_demo: tuple[int, str | None] | None = None  # (id, camera de dinainte)

        self._nume: dict[int, str] = {}
        self._asistenta: dict[int, bool] = {}   # id -> are nevoie de modul de asistenta (db.are_nevoie_de_asistenta)
        self._pozitii_trimise: dict[int, str | None] = {}
        self._coada: asyncio.Queue | None = None
        self._bucla: asyncio.AbstractEventLoop | None = None
        self._sarcini: list[asyncio.Task] = []
        self._acks: dict[str, list[asyncio.Future]] = {}
        self._jurnal_arduino: list[dict] | None = None
        self._jurnal_gata: asyncio.Future | None = None
        self._oprire: asyncio.Task | None = None
        self._inrolare_cartela: asyncio.Future | None = None
        self._cartele_gresite: deque[float] = deque()
        self._cartele_blocate_pana = 0.0
        self._fundal: set[asyncio.Task] = set()
        self._checkin_alertat: set[tuple[int, str]] = set()   # (locatar, ziua): alerta „Sunt bine” data o singura data pe zi
        self.voce = ModelVosk(setari.vosk_model)   # comenzi vocale de pe telefon (WebSocket /voce)
        self.reincarca_locatari()

    # ------------------------------------------------------------ pornire / oprire

    async def porneste(self) -> None:
        self._bucla = asyncio.get_running_loop()
        self._coada = asyncio.Queue(maxsize=1000)
        self.cititor.la_mesaj = self.primeste_din_fir
        self.cititor.la_conectare = lambda: self.primeste_din_fir({"tip": "_conectat"})
        self._sarcini = [
            asyncio.create_task(self._proceseaza_coada(), name="coada-arduino"),
            asyncio.create_task(self._tick(), name="tick"),
            asyncio.create_task(self._pazeste_stick(), name="paza-stick"),
        ]
        camere_sim = [c for c in self.setari.camere_simulate if c in self.setari.camere]
        if camere_sim:
            self._sarcini.append(asyncio.create_task(self._simuleaza_camere(camere_sim), name="camere-simulate"))
        self.cititor.porneste()
        self.in_fundal(self.sincronizeaza_fete())
        self.in_fundal(self.sincronizeaza_locatie_camera())
        notifica("READY=1")

    async def opreste(self) -> None:
        try:
            self.salveaza_model()   # ce s-a invatat de la ultima salvare (oprire normala / pana)
        except Exception:
            log.exception("Nu am salvat modelul rutinei")
        self.cititor.opreste()
        for s in [*self._sarcini, *self._fundal]:
            s.cancel()
        await asyncio.gather(*self._sarcini, *self._fundal, return_exceptions=True)

    def in_fundal(self, corutina) -> asyncio.Task:
        """Porneste o sarcina si pastreaza referinta (altfel Python o poate sterge)."""
        sarcina = asyncio.create_task(corutina)
        self._fundal.add(sarcina)
        sarcina.add_done_callback(self._fundal.discard)
        return sarcina

    def primeste_din_fir(self, mesaj: dict) -> None:
        """Apelat din firul serialului: muta mesajul in bucla asyncio."""
        if self._bucla and self._coada:
            self._bucla.call_soon_threadsafe(self._pune_in_coada, mesaj)

    def _pune_in_coada(self, mesaj: dict) -> None:
        try:
            self._coada.put_nowait(mesaj)
        except asyncio.QueueFull:
            log.warning("Coada de mesaje e plina; mesaj aruncat")

    async def _proceseaza_coada(self) -> None:
        while True:
            mesaj = await self._coada.get()
            try:
                await self.proceseaza(mesaj)
            except Exception:
                log.exception("Eroare la procesarea mesajului %s", mesaj)

    async def _tick(self) -> None:
        secunde = 0
        while True:
            await asyncio.sleep(1)
            secunde += 1
            notifica("WATCHDOG=1")  # bucla asyncio e vie (systemd WatchdogSec)
            try:
                await self.distribuie(self.motor.tick())
                self._inchide_ws_expirate()
                if secunde % 30 == 0 and self.notificari.activ:
                    self.in_fundal(self._notifica_remindere())
                if secunde % 30 == 0:
                    await self._verifica_checkin()
                if secunde % SALVARE_MODEL_S == 0:
                    await asyncio.to_thread(self.salveaza_model)
                if secunde % 3600 == 0:
                    self.db.curata_citiri_vechi()
            except Exception:
                log.exception("Eroare in tick")

    # ------------------------------------------------------------ cheia fizica (stick-ul)

    async def _pazeste_stick(self) -> None:
        while True:
            await asyncio.sleep(PAZA_STICK_S)
            try:
                schimbare = await asyncio.to_thread(self.paza.verifica)
                if schimbare:
                    await self.schimbare_stick(schimbare)
            except Exception:
                log.exception("Eroare la paza stick-ului")

    async def schimbare_stick(self, schimbare: Schimbare) -> None:
        self.ultima_schimbare_stick = schimbare
        rezultat = {"introdus": "date deblocate", "scos": "date blocate",
                    "gresit": f"refuzat ({schimbare.motiv})",
                    "recuperare": "date deblocate temporar cu parola de recuperare",
                    "expirat": "date blocate (deblocarea cu parola a expirat)",
                    "blocat": "date blocate din Administratie",
                    "cheie_noua": "cheie noua pentru casa: stick-urile si parola vechi nu mai merg"}[schimbare.eveniment]
        actiune = "CHEIE NOUA" if schimbare.eveniment == "cheie_noua" else f"STICK {schimbare.eveniment.upper()}"
        self.db.adauga_jurnal("cheie fizica", actiune, rezultat)
        if schimbare.eveniment in ("introdus", "recuperare"):
            self.incarca_model()
        if schimbare.eveniment not in ("gresit", "cheie_noua"):
            # numele si profilurile de risc apar (sau dispar) din motor si de pe ecran;
            # fetele ajung din nou la viziune (sau sunt sterse din memoria ei)
            self.locatari_schimbati()
            self.in_fundal(self.sincronizeaza_fete())
            await self._retrimite_persoane()
        await self.difuzeaza(self.mesaj_securitate())

    def mesaj_securitate(self) -> dict:
        s = self.ultima_schimbare_stick
        return {"tip": "securitate", "date_deblocate": self.db.deblocat,
                "stick_gresit": bool(s and s.eveniment == "gresit" and not self.db.deblocat),
                "deblocat_prin": self.db.seif.deblocat_prin}

    async def retrimite_persoane(self) -> None:
        await self._retrimite_persoane()

    async def _retrimite_persoane(self) -> None:
        pozitii = self.motor.pozitii()
        for pid in self._nume:
            await self.difuzeaza(self.mesaj_persoana(pid, pozitii.get(pid)))

    # ------------------------------------------------------------ camere simulate

    def _campuri_reale(self, camera: str) -> set[str]:
        """Campurile pe care placa reala le masoara in `camera` (din mesajul `config`)."""
        reale: set[str] = set()
        for senzor in str((self.config_arduino or {}).get("senzori", "")).split(","):
            tip, _, loc = senzor.strip().partition("@")
            if loc == camera:
                reale.update(CAMPURI_SENZOR.get(tip, ()))
        return reale

    def porneste_scenariu(self, nume: str) -> float:
        """Prezentare: camerele simulate joaca un scenariu (gaz, cadere, senzor defect, demo),
        apoi revin la normal. Placa reala si `curent` nu sunt atinse (fara oprirea Pi-ului)."""
        if nume not in DURATA_SCENARIU_S:
            raise ValueError(f"Scenariu necunoscut: {nume}")
        durata = DURATA_SCENARIU_S[nume]
        self._scenariu_cerut = (nume, time.time() + durata)
        return durata

    async def joaca_demo_profile(self, viteza: float = DEMO_PROFILE_VITEZA) -> bool:
        """Demo de prezentare: trei persoane (normal, dizabilitate medie, grava) cad in baie, fiecare cu pragul
        profilului ei. Ruleaza pe un motor SEPARAT (persoane si alerte cu id-uri in afara celor reale): catre
        ecrane ajung doar mesajele, nu se scrie nimic in baza de date si nu se trimit comenzi placii."""
        if self._demo_profile_activ:
            return False
        from algoritm import ruleaza_scenariu as rs

        cale = Path(rs.DIR_SCENARII) / "demo_complet.json"
        scenariu = json.loads(cale.read_text(encoding="utf-8"))
        for l in scenariu["locatari"]:
            l["id"] += DEMO_PROFILE_ID
        for p in scenariu["pasi"]:
            if "persoana" in p:
                p["persoana"]["id"] += DEMO_PROFILE_ID
            if "ajutor" in p:
                p["ajutor"]["locatar_id"] += DEMO_PROFILE_ID
        bucla = asyncio.get_running_loop()
        self._demo_profile_activ = True
        # motorul demo-ului nu trimite mesajele „persoana” (le face nucleul, doar pentru locatarii reali):
        # le trimitem noi, la momentul fiecarui pas, ca cele 3 persoane sa apara si sa se miste pe plan
        nume = {l["id"]: f'{l["nume"]} (demo)' for l in scenariu["locatari"]}
        mutari = sorted((float(p.get("t", 0)), p["persoana"]["id"], p["persoana"].get("camera"))
                        for p in scenariu["pasi"] if "persoana" in p)

        async def muta_persoanele() -> None:
            start = time.monotonic()
            for t, pid, camera in mutari:
                await asyncio.sleep(max(0.0, start + t / viteza - time.monotonic()))
                await self.difuzeaza({"tip": "persoana", "id": pid, "nume": nume.get(pid, f"Persoana {pid}"),
                                      "camera": camera, "asistenta": False})

        miscari = asyncio.create_task(muta_persoanele())

        def trimite(m: dict) -> None:
            if m.get("tip") in ("comanda", "escaladare"):
                return                                    # fara buzzer real, fara contact de urgenta
            m = {k: v for k, v in m.items() if k != "_t"}
            if m.get("tip", "").startswith("alerta"):
                m["id"] = m["id"] + DEMO_PROFILE_ID
            asyncio.run_coroutine_threadsafe(self.difuzeaza(m), bucla)

        try:
            await asyncio.to_thread(rs.ruleaza, scenariu, live=True, viteza=viteza, callback=trimite)
        finally:
            miscari.cancel()
            for pid in nume:   # la final persoanele demo dispar de pe plan
                await self.difuzeaza({"tip": "persoana", "id": pid, "nume": nume[pid], "camera": None})
            self._demo_profile_activ = False
        return True

    async def _persoana_in_scenariu(self, in_baie: bool) -> None:
        """Demo „cadere”: un locatar (nu cel urmarit de camera) e dus in baie cat dureaza scenariul,
        apoi revine unde era. Motorul ia pozitia persoanelor din urmarire, nu din PIR."""
        if in_baie and self._persoana_demo is None:
            locatari = [l for l in self.db.lista_locatari() if l["rol"] == "locatar"] or self.db.lista_locatari()
            if not locatari:
                return
            pid = locatari[0]["id"]
            self._persoana_demo = (pid, self.motor.pozitii().get(pid))
            log.info("Demo: locatarul #%s e in baie cat dureaza scenariul (PIR-ul real nu muta persoana)", pid)
            await self.distribuie(self.motor.actualizeaza_persoana(pid, "baie"))
        elif not in_baie and self._persoana_demo is not None:
            pid, inainte = self._persoana_demo
            self._persoana_demo = None
            await self.distribuie(self.motor.actualizeaza_persoana(pid, inainte))
        await self._trimite_pozitii()

    async def _simuleaza_camere(self, camere: list[str]) -> None:
        """Valori simulate pentru camerele fara senzori montati (CAMERE_SIMULATE).
        Ce masoara placa in aceeasi camera ramane real; `curent` vine doar de la placa."""
        from simulator.casa import Casa

        casa = Casa("normal")
        scenariu, pana = "normal", 0.0
        camera_defecta = "dormitor" if "dormitor" in camere else camere[0]
        log.info("Camere simulate: %s", ", ".join(camere))
        while True:
            await asyncio.sleep(SIMULARE_PAS_S)
            if self._scenariu_cerut:
                scenariu, pana = self._scenariu_cerut
                self._scenariu_cerut = None
                casa = Casa("normal" if scenariu == "senzor" else scenariu)
                log.info("Scenariu de prezentare pe camerele simulate: %s", scenariu)
                await self._persoana_in_scenariu(scenariu in SCENARII_FARA_PIR_REAL)
            elif scenariu != "normal" and time.time() >= pana:
                log.info("Scenariul %s s-a terminat; camerele simulate revin la normal", scenariu)
                scenariu, casa = "normal", Casa("normal")
                await self._persoana_in_scenariu(False)
            self.scenariu_activ = scenariu
            casa.pas(SIMULARE_PAS_S)
            for camera in camere:
                try:
                    excluse = self._campuri_reale(camera) | {"curent"}
                    mesaj = {k: v for k, v in casa.citire(camera).items() if k not in excluse}
                    if scenariu == "senzor" and camera == camera_defecta:
                        mesaj = {k: v for k, v in mesaj.items() if k not in ("t", "h")} | {"eroare": "dht"}
                    if len(mesaj) > 1:
                        await self._mesaj_camera(mesaj, simulat=True)
                except Exception:
                    log.exception("Eroare la camera simulata %s", camera)

    # ------------------------------------------------------------ comenzi catre Arduino

    async def comanda(self, cmd: str) -> dict | None:
        """Trimite o comanda si asteapta ack-ul. Fara ack in 1 s, o retrimite o data
        (in timpul citirii unui DHT se pot pierde caractere). None = Arduino nu a raspuns."""
        cmd = cmd.strip().upper()
        virtual = await self.comanda_virtuala(cmd)
        if virtual is not None:
            return virtual
        if cmd.split(":")[0] in FARA_ACK or cmd in FARA_ACK:
            self.cititor.trimite_comanda(cmd)
            return {"ok": 1}
        for _ in range(2):
            viitor = asyncio.get_running_loop().create_future()
            self._acks.setdefault(cmd, []).append(viitor)
            if not self.cititor.trimite_comanda(cmd):
                self._acks[cmd].remove(viitor)
                return None
            try:
                return await asyncio.wait_for(viitor, self.timeout_ack)
            except asyncio.TimeoutError:
                log.info("Fara ack pentru %s; retrimit", cmd)
            finally:
                if viitor in self._acks.get(cmd, []):
                    self._acks[cmd].remove(viitor)
        log.warning("Arduino nu a confirmat comanda %s", cmd)
        return None

    def _pozitii_reale(self, camp: str) -> str:
        """Ce raporteaza placa in "relee" / "lumini" (5 litere). Fara campul asta: daca placa e
        conectata, consideram totul montat (decide Arduino); daca nu, nimic nu e montat."""
        valoare = self.sistem_arduino.get(camp)
        if not isinstance(valoare, str):
            valoare = "11111" if self.cititor.conectat else ""
        return (valoare + "-----")[:5]

    def relee_si_lumini(self) -> tuple[str, str]:
        """Starea pentru ecrane: ce e montat vine de la Arduino, restul din starea tinuta aici."""
        reale_r, reale_l = self.sistem_arduino.get("relee"), self.sistem_arduino.get("lumini")
        reale_r = (reale_r + "-----")[:5] if isinstance(reale_r, str) else "-----"
        reale_l = (reale_l + "-----")[:5] if isinstance(reale_l, str) else "-----"
        relee = [r if r in "01" else v for r, v in zip(reale_r, self.virtual["relee"])]
        lumini = [r if r in "01" else v for r, v in zip(reale_l, self.virtual["lumini"])]
        if reale_r[0] not in "01" and self.sistem_arduino.get("alarma"):
            relee[0] = "1"  # ca pe Arduino: la gaz / CO ventilatorul porneste singur
        return "".join(relee), "".join(lumini)

    async def comanda_virtuala(self, cmd: str) -> dict | None:
        """Lumina / releul pe care placa nu il are: il comutam aici si anuntam toate ecranele.
        None = dispozitivul e montat (sau comanda e alta): merge la Arduino."""
        lumina = re.fullmatch(r"LUMINA:([A-Z]+):(ON|OFF)", cmd)
        releu = re.fullmatch(r"RELEU:([1-5]):(ON|OFF|CLIPESTE)", cmd)
        if lumina and lumina[1].lower() in ORDINE_LUMINI:
            i = ORDINE_LUMINI.index(lumina[1].lower())
            if self._pozitii_reale("lumini")[i] in "01":
                return None
            self.virtual["lumini"][i] = "1" if lumina[2] == "ON" else "0"
        elif releu and int(releu[1]) in RELEE_VIRTUALE:
            i = int(releu[1]) - 1
            if self._pozitii_reale("relee")[i] in "01":
                return None
            self.virtual["relee"][i] = "0" if releu[2] == "OFF" else "1"
        else:
            return None
        await self.difuzeaza(self.mesaj_sistem())
        return {"tip": "ack", "cmd": cmd, "ok": 1, "virtual": 1}

    def comanda_in_fundal(self, cmd: str) -> None:
        self.in_fundal(self.comanda(cmd))

    def trimite_ordine_arduino(self) -> None:
        """Master-slave: Arduino nu actioneaza singur releul Pi-ului pana nu i-o cere Pi-ul.
        Se trimit doar pentru functiile pe care placa le are (din mesajul config)."""
        config = self.config_arduino or {}
        if config.get("watchdog_pi"):
            self.comanda_in_fundal("WATCHDOG:ON" if self.setari.watchdog_pi else "WATCHDOG:OFF")
        if config.get("sursa_pi"):
            self.comanda_in_fundal("SURSA:ON" if self.setari.sursa_pi else "SURSA:OFF")

    # ------------------------------------------------------------ mesaje de la Arduino

    def _muta_camera(self, mesaj: dict) -> list[dict]:
        """MUTA_CAMERE: senzorii placii apar in alta camera (ex. bucataria -> living), fara firmware nou.
        Starea usii ramane unde e usa (holul): doar senzorii se muta."""
        muta = self.setari.muta_camere
        if not muta:
            return [mesaj]
        if mesaj.get("tip") == "config" and mesaj.get("senzori"):
            senzori = []
            for senzor in str(mesaj["senzori"]).split(","):
                tip, sep, loc = senzor.strip().partition("@")
                senzori.append(f"{tip}@{muta.get(loc, loc)}" if sep else senzor.strip())
            return [{**mesaj, "senzori": ",".join(senzori)}]
        camera = mesaj.get("camera")
        if mesaj.get("tip") is not None or camera not in muta:
            return [mesaj]
        mutat = {k: v for k, v in mesaj.items() if k not in CAMPURI_FIXE}
        mutat["camera"] = muta[camera]
        ramas = {k: v for k, v in mesaj.items() if k in CAMPURI_FIXE}
        return [mutat] + ([{**ramas, "camera": camera}] if "usa" in ramas else [])

    async def proceseaza(self, mesaj: dict) -> None:
        for m in self._muta_camera(mesaj):
            await self._proceseaza_unul(m)

    async def _proceseaza_unul(self, mesaj: dict) -> None:
        tip = mesaj.get("tip")
        if tip is None and "camera" in mesaj:
            await self._mesaj_camera({k: v for k, v in mesaj.items() if k != "seq"})
        elif tip == "sistem":
            await self._mesaj_sistem(mesaj)
        elif tip == "ack":
            self._ack(mesaj)
        elif tip == "config":
            self.config_arduino = {k: v for k, v in mesaj.items() if k != "seq"}
            self.trimite_ordine_arduino()
            await self.difuzeaza(self.config_arduino)
            self.in_fundal(self.viziune.mesaj_arduino(self.config_arduino))
        elif tip == "log":
            if self._jurnal_arduino is not None:
                self._jurnal_arduino.append({k: v for k, v in mesaj.items() if k not in ("seq", "tip")})
        elif tip == "log_sfarsit":
            if self._jurnal_gata and not self._jurnal_gata.done():
                self._jurnal_gata.set_result(mesaj)
        elif tip == "pornire":
            log.warning("Arduino a (re)pornit: %s", mesaj.get("motiv"))
            self.db.adauga_jurnal("arduino", "PORNIRE", str(mesaj.get("motiv")))
        elif tip == "rfid":
            # separat: _cartela asteapta ack-ul usii, care vine tot prin coada asta
            self.in_fundal(self._cartela(str(mesaj.get("uid", ""))))
        elif tip == "config_gresita":
            log.error("Configuratie gresita pe Arduino: %s", mesaj)
        elif tip == "_conectat":
            # portul a fost (re)deschis: citim jurnalul EEPROM (poate a fost o pana cat Pi-ul era oprit)
            self.in_fundal(self.citeste_jurnal_arduino())

    async def _mesaj_camera(self, mesaj: dict, simulat: bool = False) -> None:
        if not simulat and "pir" in mesaj and self.scenariu_activ in SCENARII_FARA_PIR_REAL:
            # demo „cadere”: cei din fata placii ar muta persoana cazuta (simulata) din baie
            mesaj = {k: v for k, v in mesaj.items() if k != "pir"}
            if len(mesaj) <= 1:
                return
        camera = mesaj["camera"]
        acum = time.time()
        if not mesaj.get("economie") and acum - self._ultima_scriere.get(camera, 0.0) >= ISTORIC_PAS_S:
            self._ultima_scriere[camera] = acum
            self.db.salveaza_citire(mesaj, acum)
        # camere cu mai multe surse: pe jumatate simulate (ex. PIR-ul din hol) sau in care MUTA_CAMERE
        # aduce senzori din mai multe camere ale placii -> valorile se completeaza
        combinata = camera in self.setari.camere_simulate or camera in self.setari.muta_camere.values()
        if combinata:
            self.ultimele[camera] = {**self.ultimele.get(camera, {}), **mesaj, "timp": acum}
        else:
            self.ultimele[camera] = {**mesaj, "timp": acum}
        # camerele combinate se trimit intregi (interfata inlocuieste valorile camerei la fiecare mesaj)
        trimis = self.ultimele[camera] if combinata else mesaj
        date = {k: v for k, v in trimis.items() if k in CAMPURI_CAMERA_PUBLICE}
        precedent = self._ultima_trimitere.get(camera)
        if precedent is None or precedent[0] != date or acum - precedent[1] >= RETRIMITE_IDENTIC_S:
            self._ultima_trimitere[camera] = (date, acum)
            await self.difuzeaza({"tip": "senzori", "camera": camera, "date": date})
        if not simulat:  # viziunea (tracking, soneria) primeste doar ce vine de la placa
            self.in_fundal(self.viziune.mesaj_arduino(mesaj))
        if "curent" in mesaj and mesaj["curent"] != self.curent:
            await self._schimbare_curent(int(mesaj["curent"]))
        await self.distribuie(self.motor.analizeaza(mesaj))

    async def _mesaj_sistem(self, mesaj: dict) -> None:
        anterior = self.sistem_arduino
        self.sistem_arduino = {k: v for k, v in mesaj.items() if k != "seq"}
        if "curent" in mesaj and mesaj["curent"] != self.curent:
            await self._schimbare_curent(int(mesaj["curent"]))
        if mesaj.get("alarma") and mesaj.get("alarma") != anterior.get("alarma"):
            log.warning("ALARMA LOCALA pe Arduino: %s (ventilatorul e deja pornit)", mesaj["alarma"])
        await self.difuzeaza(self.mesaj_sistem())
        await self.distribuie(self.motor.analizeaza(mesaj))

    def _ack(self, mesaj: dict) -> None:
        if mesaj.get("sursa", "pi") != "pi":
            return  # ack-urile pentru ESP nu ne privesc
        cmd = str(mesaj.get("cmd", "")).upper()
        if not mesaj.get("ok"):
            log.warning("Arduino a refuzat %s: %s", cmd, mesaj.get("motiv"))
        asteptari = self._acks.get(cmd)
        if asteptari:
            viitor = asteptari.pop(0)
            if not viitor.done():
                viitor.set_result(mesaj)

    # ------------------------------------------------------------ pana de curent (2.16, 2.17)

    async def _schimbare_curent(self, curent: int) -> None:
        self.curent = curent
        if not curent:
            log.warning("PANA DE CURENT: sistemul e pe baterie")
            # Arduino doar semnaleaza (PANA_DOAR_SEMNAL): luminile si releele raman cum erau;
            # interfata trece pe ecranul minimal cu bateria si reduce lumina display-ului.
            self.db.incepe_pana()
            self.db.checkpoint()  # totul scris pe card, in caz ca Pi-ul se opreste
            if self.setari.oprire_la_pana and self._oprire is None:
                self._oprire = self.in_fundal(self._oprire_controlata())
        else:
            log.info("Curentul a revenit")
            if self._oprire is not None:
                self._oprire.cancel()
                self._oprire = None
                log.info("Oprirea Pi-ului a fost anulata")
            self.in_fundal(self.citeste_jurnal_arduino())
        await self.difuzeaza(self.mesaj_sistem())

    async def _oprire_controlata(self) -> None:
        """Pe baterie, Pi-ul si display-ul (ecranul de standby al placii) merg pana cand Arduino le
        taie alimentarea, la 50% baterie. Ne oprim curat inainte: sub OPRIRE_BATERIE_PCT sau, daca
        bateria nu se poate masura, dupa OPRIRE_DUPA_S (Arduino taie atunci la 10 minute)."""
        inceput = time.monotonic()
        pas = min(2.0, max(0.05, self.setari.oprire_dupa_s / 4))
        while True:
            await asyncio.sleep(pas)
            if self.curent:
                return
            baterie = self.sistem_arduino.get("baterie")
            if isinstance(baterie, (int, float)) and baterie >= 0:
                if baterie <= self.setari.oprire_baterie_pct:
                    motiv = f"baterie {baterie}%"
                    break
            elif time.monotonic() - inceput >= self.setari.oprire_dupa_s:
                motiv = f"{self.setari.oprire_dupa_s:g} s pe baterie"
                break
        log.warning("Pana de curent, %s: opresc Pi-ul (%s)", motiv, self.setari.oprire_comanda)
        self.db.adauga_jurnal("sistem", "OPRIRE PI (pana de curent)", "pornita")
        self.db.checkpoint()
        proces = await asyncio.create_subprocess_shell(self.setari.oprire_comanda)
        await proces.wait()

    async def citeste_jurnal_arduino(self) -> dict | None:
        """LOG:CITESTE -> linii "log" -> "log_sfarsit". Daca a fost o pana, face raportul (pasul 7 din demo)."""
        if self._jurnal_gata and not self._jurnal_gata.done():
            return None  # o citire e deja in curs
        self._jurnal_arduino = []
        self._jurnal_gata = asyncio.get_running_loop().create_future()
        if not self.cititor.trimite_comanda("LOG:CITESTE"):
            return None
        try:
            sfarsit = await asyncio.wait_for(self._jurnal_gata, TIMEOUT_JURNAL_S)
        except asyncio.TimeoutError:
            log.warning("Arduino nu a trimis jurnalul la timp")
            return None
        intrari, self._jurnal_arduino = self._jurnal_arduino, None

        restarturi = [i for i in intrari if i.get("ev") == "restart_pi"]
        if restarturi:
            await self._raport_watchdog(len(restarturi))

        pauza_min = sfarsit.get("ultima_pauza_min", -1)
        if sfarsit.get("total", 0) <= 0 or pauza_min is None or pauza_min < 0 or sfarsit.get("pauza_in_curs"):
            if restarturi and not sfarsit.get("pauza_in_curs"):
                await self.comanda("LOG:STERGE")  # repornirile au fost raportate o data
            return None  # nicio pauza incheiata de raportat

        incidente = int(sfarsit.get("incidente_pauza", 0))
        detalii = "fara incidente" if incidente == 0 else f"{incidente} incidente"
        jurnal = {"intrari": intrari, "sfarsit": sfarsit}
        if self.db.termina_pana(jurnal) is None:  # Pi-ul a fost oprit in timpul penei
            acum = time.time()
            self.db.adauga_pana(acum - pauza_min * 60, acum, jurnal)
        self.raport_pana = {
            "tip": "raport_curent",
            "durata_min": pauza_min,
            "incidente": incidente,
            "incompleta": bool(sfarsit.get("pauza_incompleta")),
            "intrari": intrari,
            "mesaj": f"In timpul pauzei de curent: {pauza_min} minute, {detalii}.",
        }
        log.info(self.raport_pana["mesaj"])
        await self.difuzeaza(self.raport_pana)
        await self.comanda("LOG:STERGE")
        return self.raport_pana

    async def _raport_watchdog(self, numar: int) -> None:
        """Arduino a taiat si a redat curentul Pi-ului, pentru ca nu mai trimitea HEARTBEAT."""
        self.db.adauga_jurnal("arduino", "RESTART PI (watchdog)",
                              f"Pi-ul nu mai raspundea; repornit automat de Arduino ({numar}x)")
        self.raport_watchdog = {
            "tip": "restart_pi",
            "numar": numar,
            "mesaj": "Sistemul s-a blocat si a fost repornit automat"
                     + (f" ({numar} incercari)." if numar > 1 else "."),
        }
        log.warning(self.raport_watchdog["mesaj"])
        await self.difuzeaza(self.raport_watchdog)

    # ------------------------------------------------------------ cartele RFID

    @property
    def inrolare_cartela_activa(self) -> bool:
        return self._inrolare_cartela is not None and not self._inrolare_cartela.done()

    async def asteapta_cartela(self) -> str | None:
        """Inrolare: urmatoarea cartela apropiata de cititor e a locatarului ales (nu deschide usa)."""
        self._inrolare_cartela = asyncio.get_running_loop().create_future()
        await self.difuzeaza({"tip": "cartela_inrolare", "stare": "asteapta"})
        try:
            return await asyncio.wait_for(self._inrolare_cartela, self.timeout_inrolare_cartela)
        except asyncio.TimeoutError:
            return None
        finally:
            self._inrolare_cartela = None

    async def _cartela(self, uid: str) -> None:
        """O cartela la cititorul de la intrare. UID-ul nu ajunge in loguri sau in jurnal."""
        if self.inrolare_cartela_activa:
            self._inrolare_cartela.set_result(uid)
            return
        actiune = "USA:DESCHIDE (cartela)"
        acum = time.time()
        if acum < self._cartele_blocate_pana:
            self.db.adauga_jurnal("cartela", actiune, "refuzat (cititor blocat: prea multe cartele gresite)")
            await self.difuzeaza({"tip": "cartela", "rezultat": "blocat"})
            return

        locatar = self.db.gaseste_dupa_cartela(uid)
        if locatar is None:
            self._cartele_gresite.append(acum)
            while self._cartele_gresite and acum - self._cartele_gresite[0] > FEREASTRA_CARTELE_S:
                self._cartele_gresite.popleft()
            self.db.adauga_jurnal("necunoscut (cartela)", actiune, "refuzat (cartela necunoscuta)")
            if len(self._cartele_gresite) >= CARTELE_GRESITE_MAX:
                self._cartele_gresite.clear()
                self._cartele_blocate_pana = acum + BLOCARE_CARTELE_S
                self.db.adauga_jurnal("cartela", "BLOCARE CITITOR",
                                      f"{CARTELE_GRESITE_MAX} cartele necunoscute intr-un minut")
            await self.difuzeaza({"tip": "cartela", "rezultat": "refuzat"})
            return

        cine = f"{locatar['nume']} (#{locatar['id']})"
        await self.distribuie(self.motor.actualizeaza_persoana(locatar["id"], "hol"))
        if locatar["rol"] not in ROLURI_USA:
            self.db.adauga_jurnal(cine, actiune, f"refuzat (rol {locatar['rol']})")
            await self.difuzeaza({"tip": "cartela", "rezultat": "refuzat", "id": locatar["id"],
                                  "nume": locatar["nume"]})
            return
        ack = await self.deschide_usa()
        ok = bool(ack and ack.get("ok"))
        self.db.adauga_jurnal(cine, actiune, "permis" if ok else f"esuat ({(ack or {}).get('motiv', 'fara raspuns')})")
        await self.difuzeaza({"tip": "cartela", "rezultat": "permis" if ok else "esuat", "id": locatar["id"],
                              "nume": locatar["nume"]})

    # ------------------------------------------------------------ viziune (docs/protocol_viziune.md)

    async def eveniment_viziune(self, ev: dict) -> None:
        tip = ev.get("tip")
        if tip == "identificare":
            await self._identificare(ev)
        elif tip == "necunoscut":
            self.db.adauga_jurnal("necunoscut", f"FATA NECUNOSCUTA ({ev.get('camera')})",
                                  "usa ramane inchisa" if ev.get("la_sonerie") else "notat")
            await self.difuzeaza(ev)
        elif tip == "persoana":
            # pozitia dupa fata vine si cu „identificare”; „persoana” e urmarirea dupa miscare (optionala)
            if ev.get("id") is not None and self.setari.urmarire_din_miscare:
                await self.distribuie(self.motor.actualizeaza_persoana(int(ev["id"]), ev.get("camera")))
        elif tip == "cerere_comanda":
            cmd = str(ev.get("cmd", "")).upper()
            if cmd in COMENZI_VIZIUNE:
                self.comanda_in_fundal(cmd)
            else:
                self.db.adauga_jurnal("viziune", cmd, "refuzat (comanda nepermisa)")
        elif tip == "camera_stare":
            self.camera_video = ev
            await self.difuzeaza(ev)
        elif tip in ("gest_sos", "cazut"):
            await self._ajutor_de_la_camera(ev)
        elif tip in ("sonerie", "prezenta_usa", "cere_miscare_cap", "clip_salvat", "miscare_camera"):
            await self.difuzeaza(ev)
        else:
            log.info("Eveniment de viziune necunoscut: %s", tip)

    async def _ajutor_de_la_camera(self, ev: dict) -> None:
        """Camera a vazut o mana ridicata (`gest_sos`) sau o persoana intinsa pe jos, fara miscare (`cazut`):
        aceeasi urgenta ca butonul „Cheama ajutor”. Ecranul ramane blocat pana confirma ALT locatar.
        Textul nu cuprinde nimic medical (nici „inconstient”): doar ce a vazut camera."""
        if any(a.get("regula") == "ajutor" and not a.get("confirmata") for a in self.motor.alerte_active()):
            return   # ajutorul e deja chemat: fara cereri noi (si fara a suna iar familia)
        camera = ev.get("camera") if ev.get("camera") in self.motor.cfg.camere else None
        pid = ev.get("id")
        pid = int(pid) if isinstance(pid, int) and pid in self._nume else None
        if ev["tip"] == "gest_sos":
            mesaj, actiune = "{nume} a cerut ajutor cu mana ridicata ({camera}).", "GEST SOS (mana ridicata)"
        elif ev.get("miscare"):
            mesaj, actiune = "{nume} e jos si nu se ridica ({camera}).", "CADERE (camera: persoana pe jos)"
        else:
            mesaj, actiune = "{nume} a cazut si nu misca ({camera}).", "CADERE (camera: persoana pe jos, fara miscare)"
        self.db.adauga_jurnal(self._nume.get(pid, "camera"), actiune, "alerta urgenta")
        await self.distribuie(self.motor.cere_ajutor(locatar_id=pid, camera=camera, mesaj=mesaj))

    # ------------------------------------------------------------ „Sunt bine” zilnic si comenzi vocale

    async def _verifica_checkin(self, acum: float | None = None) -> None:
        """Persoana acasa care nu a apasat „Sunt bine” pana la ora aleasa: urgenta + familia anuntata.
        O singura data pe zi si pe persoana, in cele 6 ore de dupa ora aleasa."""
        acum = time.time() if acum is None else acum
        d = datetime.fromtimestamp(acum)
        azi = d.strftime("%Y-%m-%d")
        miezul_noptii = d.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        self._checkin_alertat = {x for x in self._checkin_alertat if x[1] == azi}
        acasa = self.motor.pozitii()
        for c in self.db.lista_checkin():
            pid = c["locatar_id"]
            h, m = (int(x) for x in c["ora"].split(":"))
            limita = d.replace(hour=h, minute=m, second=0, microsecond=0).timestamp()
            if not (limita <= acum < limita + 6 * 3600) or pid not in acasa or (pid, azi) in self._checkin_alertat:
                continue
            if (c["confirmat_la"] or 0) >= miezul_noptii:
                continue
            if any(a.get("regula") == "ajutor" and not a.get("confirmata") for a in self.motor.alerte_active()):
                return   # o cerere de ajutor e deja deschisa; reincercam la urmatorul control
            self._checkin_alertat.add((pid, azi))
            self.db.adauga_jurnal(self._nume.get(pid, f"Locatar {pid}"), "SUNT BINE zilnic", "neconfirmat: familia anuntata")
            await self.distribuie(self.motor.cere_ajutor(
                locatar_id=pid, mesaj='{nume} nu a confirmat "Sunt bine" pana la ' + c["ora"] + "."))

    async def confirma_checkin(self, pid: int, acum: float | None = None) -> bool:
        """„Sunt bine” apasat (sau rostit). False = persoana nu are „Sunt bine” zilnic."""
        acum = time.time() if acum is None else acum
        if not self.db.confirma_checkin(pid, acum):
            return False
        self.db.adauga_jurnal(self._nume.get(pid, f"Locatar {pid}"), "SUNT BINE zilnic", "confirmat")
        await self.difuzeaza({"tip": "checkin", "id": pid, "confirmat_la": acum})
        return True

    async def comanda_vocala(self, actiune: str, pid: int | None = None) -> str:
        """O comanda rostita pe telefon (app/voce.py). Doar lumini, ventilator, „sunt bine” si ajutor: niciodata
        usa sau gaz. `pid` = persoana conectata pe telefon. Intoarce textul de raspuns pentru telefon."""
        cine = self._nume.get(pid, "voce") if pid is not None else "voce"
        if actiune == "ajutor":
            if any(a.get("regula") == "ajutor" and not a.get("confirmata") for a in self.motor.alerte_active()):
                return "Ajutorul e deja chemat."
            self.db.adauga_jurnal(cine, "AJUTOR (comanda vocala)", "alerta urgenta")
            await self.distribuie(self.motor.cere_ajutor(
                locatar_id=pid, mesaj="{nume} a cerut ajutor cu vocea." if pid is not None else "Cineva a cerut ajutor cu vocea."))
            return "Am chemat ajutorul."
        if actiune == "bine":
            acasa = self.motor.pozitii()
            candidati = [pid] if pid is not None else [c["locatar_id"] for c in self.db.lista_checkin() if c["locatar_id"] in acasa]
            confirmati = [p for p in candidati if await self.confirma_checkin(p)]
            return "Bine, am notat." if confirmati else "Te-am auzit."
        cmd, text = {
            "lumina_on": ("RELEU:2:ON", "Am aprins luminile."),
            "lumina_off": ("RELEU:2:OFF", "Am stins luminile."),
            "ventilator_on": ("RELEU:1:ON", "Am pornit ventilatorul."),
            "ventilator_off": ("RELEU:1:OFF", "Am oprit ventilatorul."),
        }.get(actiune, (None, None))
        if cmd is None:
            return ""
        ack = await self.comanda(cmd)
        self.db.adauga_jurnal(cine, cmd + " (voce)", "permis" if ack and ack.get("ok") else "esuat")
        return text if ack and ack.get("ok") else "Nu am reusit."

    async def _identificare(self, ev: dict) -> None:
        pid = ev.get("id")
        locatar = self.db.locatar(int(pid)) if pid is not None else None
        if locatar is None:
            return
        cine = f"{locatar['nume']} (#{locatar['id']})"
        if ev.get("camera"):
            await self.distribuie(self.motor.actualizeaza_persoana(locatar["id"], ev["camera"]))
        motiv = self.refuz_usa_fata(locatar, bool(ev.get("viu")))
        if ev.get("camera") not in (None, CAMERA_INTRARE):
            await self.difuzeaza(ev)      # camera e in alta incapere: doar urmarire, usa nu se deschide de acolo
            return
        if motiv:
            self.db.adauga_jurnal(cine, "USA:DESCHIDE (recunoastere faciala)", f"refuzat ({motiv})")
        else:
            ack = await self.deschide_usa()
            rezultat = "permis" if ack and ack.get("ok") else f"esuat ({(ack or {}).get('motiv', 'fara raspuns')})"
            self.db.adauga_jurnal(cine, "USA:DESCHIDE (recunoastere faciala)", rezultat)
        await self.difuzeaza(ev)

    @staticmethod
    def refuz_usa_fata(locatar: dict, viu: bool) -> str | None:
        """De ce NU se deschide usa la recunoasterea fetei (None = se deschide).

        Doar pentru persoanele cu dizabilitati (poate nu pot folosi cheia, cartela sau telefonul);
        ceilalti intra cu cartela sau PIN-ul. Mai putine fete care deschid usa = mai putine de falsificat.
        Categoriile sunt criptate: fara stick nu se stie cine are dizabilitati, deci usa ramane inchisa.
        """
        if not viu:
            return "fara vivacitate"
        if locatar["rol"] not in ("locatar", "admin"):
            return f"rol {locatar['rol']}"
        if locatar.get("date_blocate"):
            return "date blocate: nu se stie daca are dizabilitati"
        if not DIZABILITATI.intersection(locatar.get("categorii") or []):
            return "fata deschide usa doar persoanelor cu dizabilitati"
        if not locatar.get("usa_fata", True):
            return "oprit de administrator"
        return None

    async def deschide_usa(self) -> dict | None:
        ack = await self.comanda("USA:DESCHIDE")
        if ack and ack.get("ok"):
            await self.distribuie(self.motor.eveniment_usa(True))

            async def inchide():
                await asyncio.sleep(DURATA_USA_S)
                await self.distribuie(self.motor.eveniment_usa(False))

            self.in_fundal(inchide())
        return ack

    async def sincronizeaza_locatie_camera(self) -> None:
        """Viziunea nu tine minte unde e camera dupa o repornire: ii spunem noi, din baza de date."""
        await self.viziune.seteaza_locatie(self.db.camera_locatie())

    async def muta_camera(self, camera: str) -> str:
        """Camera video e mutata in alta incapere. La intrare (hol): recunoastere la usa si sonerie. In alta incapere:
        urmarirea persoanelor, gestul de ajutor si caderea; usa nu se deschide de acolo."""
        if camera not in self.motor.cfg.camere:
            raise ValueError("camera necunoscuta")
        self.db.seteaza_camera_locatie(camera)
        await self.viziune.seteaza_locatie(camera)
        await self.difuzeaza({"tip": "camera_locatie", "camera": camera})
        return camera

    async def sincronizeaza_fete(self) -> bool:
        """Viziunea tine embedding-urile doar in RAM: i le trimitem la pornire si dupa orice schimbare."""
        fete = [{**f, "nume": self._nume.get(f["locatar_id"], "?"), "id": f["locatar_id"]}
                for f in self.db.toate_fetele()]
        return await self.viziune.seteaza_fete(fete)

    # ------------------------------------------------------------ iesirile motorului

    async def distribuie(self, mesaje: list[dict]) -> None:
        """Trimite fiecare mesaj al motorului unde trebuie (vezi algoritm/README.md)."""
        for m in mesaje:
            tip = m.get("tip")
            if tip == "comanda":
                self.comanda_in_fundal(m["comanda"])
                if m.get("durata_s") and m["comanda"] == "BUZZER:ON":
                    asyncio.get_running_loop().call_later(m["durata_s"], self._opreste_bip)
                continue
            if tip == "escaladare":
                await self.escaladeaza(m)
                continue
            if tip == "alerta":
                self.db.salveaza_alerta(m)
                log.warning("ALERTA #%s %s [%s] regula %s", m.get("id"), m.get("nivel"), m.get("camera"), m.get("regula"))  # fara mesaj: are nume, afectiuni
                if m.get("nivel") == "urgenta":
                    self.in_fundal(self.viziune.alerta(m.get("camera"), m.get("regula")))
                if self.notificari.activ:
                    self.in_fundal(self.notificari.la_alerta(m))   # telefoanele abonate (in fundal)
            elif tip == "alerta_rezolvata":
                self.db.rezolva_alerta(m["id"])
            await self.difuzeaza(m)
        await self._trimite_pozitii()

    async def _notifica_remindere(self) -> None:
        try:
            await self.notificari.verifica_remindere()
        except Exception:
            log.exception("Notificarile pentru remindere")

    def _opreste_bip(self) -> None:
        if not self.motor.buzzer_pornit:
            self.comanda_in_fundal("BUZZER:OFF")

    async def escaladeaza(self, m: dict) -> None:
        """Contactul de urgenta. Telegram (2.18) e optional; fara token, doar se noteaza."""
        log.warning("ESCALADARE catre contactul de urgenta: alerta #%s", m.get("alerta_id"))
        self.db.adauga_jurnal("sistem", f"ESCALADARE alerta #{m.get('alerta_id')}", "trimisa")

    # ------------------------------------------------------------ persoane

    # ------------------------------------------------------------ modelul invatat (rutina, praguri)

    def incarca_model(self) -> None:
        """Rutina casei si pragurile invatate, din baza de date (criptate: doar cu datele deblocate)."""
        if not hasattr(self.motor, "importa_model"):
            return
        try:
            model = self.db.model_rutina()
        except Exception:
            log.exception("Nu am putut citi modelul rutinei")
            return
        if model:
            self.motor.importa_model(model)
            log.info("Modelul rutinei incarcat (%d observatii)", greutate_model(model))

    def salveaza_model(self) -> bool:
        """Salveaza ce a invatat motorul. Nu suprascrie un model mai bogat din baza de date
        (ex. unul pregatit cu scripts/model_rutina.py cat backend-ul rula cu modelul gol)."""
        if not self.db.deblocat or not hasattr(self.motor, "exporta_model"):
            return False
        model = self.motor.exporta_model()
        salvat = self.db.model_rutina()
        if salvat is not None and greutate_model(model) < greutate_model(salvat):
            return False
        if salvat == model or greutate_model(model) == 0:
            return False
        self.db.salveaza_model_rutina(model)
        return True

    def reincarca_locatari(self) -> None:
        lista = self.db.lista_locatari()
        self._nume = {l["id"]: l["nume"] for l in lista}
        self._asistenta = {l["id"]: bool(l.get("asistenta")) for l in lista}

    def locatari_schimbati(self) -> None:
        self.reincarca_locatari()
        self.motor.seteaza_locatari(self.db.lista_locatari())

    async def _trimite_pozitii(self) -> None:
        pozitii = self.motor.pozitii()
        for pid in set(pozitii) | set(self._pozitii_trimise):
            camera = pozitii.get(pid)
            if self._pozitii_trimise.get(pid, "?") != camera:
                self._pozitii_trimise[pid] = camera
                if pid in self._nume:
                    await self.difuzeaza(self.mesaj_persoana(pid, camera))

    def mesaj_persoana(self, pid: int, camera: str | None) -> dict:
        # `asistenta`: persoana are nevoie de modul de asistenta; ecranul casei trece singur pe interfata simpla
        # cand toti cei ramasi acasa au `asistenta: true` (doar un da/nu, fara varsta sau afectiuni)
        return {"tip": "persoana", "id": pid, "nume": self._nume.get(pid, f"Locatar {pid}"), "camera": camera,
                "avatar": f"/avatar/{pid}", "asistenta": self._asistenta.get(pid, False)}

    # ------------------------------------------------------------ WebSocket

    def mesaj_sistem(self) -> dict:
        s = self.sistem_arduino
        baterie = s.get("baterie")
        relee, lumini = self.relee_si_lumini()
        return {
            "tip": "sistem",
            "curent": self.curent,
            "relee": relee,
            "lumini": lumini,
            "baterie": baterie if isinstance(baterie, (int, float)) and baterie >= 0 else None,
            "mod": s.get("mod", "normal" if self.curent else "standby"),
            "autonom": s.get("autonom", 0),
            "alarma": s.get("alarma", ""),
            "sursa_pi": s.get("sursa_pi"),
            "sursa_activa": s.get("sursa_activa"),
            "watchdog_pi": s.get("watchdog_pi"),
            "rfid": s.get("rfid"),
            "arduino_conectat": self.cititor.conectat,
        }

    def instantaneu(self) -> list[dict]:
        """Ce primeste un display imediat ce se conecteaza."""
        mesaje = [self.mesaj_sistem(), self.mesaj_securitate()]
        if self.config_arduino:
            mesaje.append(self.config_arduino)
        pozitii = self.motor.pozitii()
        mesaje += [self.mesaj_persoana(pid, pozitii.get(pid)) for pid in self._nume]
        mesaje += [
            {"tip": "senzori", "camera": c, "date": {k: v for k, v in m.items() if k in CAMPURI_CAMERA_PUBLICE}}
            for c, m in self.ultimele.items()
        ]
        mesaje += self.motor.stare_camere()
        mesaje += [{**a, "tip": "alerta"} for a in self.motor.alerte_active()]
        mesaje.append({"tip": "camera_locatie", "camera": self.db.camera_locatie()})
        if self.camera_video:
            mesaje.append(self.camera_video)
        if self.radio:
            mesaje.append(self.radio)
        mesaje.append({"tip": "chat_istoric", "mesaje": self.conversatie.lista()})
        return mesaje

    def inscrie_ws(self, ws, utilizator, telefon: bool = False) -> ClientWS:
        """Starea initiala si inscrierea se fac in acelasi pas (fara await intre ele),
        deci niciun mesaj nu se pierde si niciun mesaj vechi nu ajunge dupa unul nou."""
        client = ClientWS(utilizator, telefon=telefon)
        for mesaj in self.instantaneu():
            mesaj = pentru_telefon(mesaj) if telefon else mesaj
            if mesaj is not None:
                client.coada.put_nowait(mesaj)
        self.clienti_ws[ws] = client
        return client

    async def difuzeaza(self, mesaj: dict) -> None:
        telefon = pentru_telefon(mesaj)
        for ws, client in list(self.clienti_ws.items()):
            de_trimis = telefon if client.telefon else mesaj
            if de_trimis is None:
                continue
            try:
                client.coada.put_nowait(de_trimis)
            except asyncio.QueueFull:
                log.warning("Display prea lent; il deconectez")
                self.clienti_ws.pop(ws, None)
                self.in_fundal(ws.close(code=1013))

    def _inchide_ws_expirate(self) -> None:
        acum = time.time()
        for ws, client in list(self.clienti_ws.items()):
            if client.utilizator.expira and client.utilizator.expira < acum:
                self.clienti_ws.pop(ws, None)
                self.in_fundal(ws.close(code=4401))
