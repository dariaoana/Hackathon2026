"""Motorul de reguli (pasii 3.5 - 3.10, 3.14).

INTRARE (de la Persoana 2):
  analizeaza(citire)                 - fiecare linie JSON validata de la Arduino
  actualizeaza_persoana(id, camera)  - evenimentele de tracking de la Persoana 4
  eveniment_usa(deschisa)            - la USA:DESCHIDE sau de la un senzor de usa
  tick()                             - o data pe secunda (reguli bazate pe timp)
  confirma(id) / cere_ajutor(...)    - butoanele „Sunt OK” / „Cheama ajutor” (Persoana 5)

IESIRE: lista de mesaje gata de trimis, dupa campul "tip":
  "alerta", "alerta_rezolvata", "alerta_confirmata", "stare_camera" -> WebSocket (interfata)
  "comanda"    -> serial catre Arduino (campul "comanda", ex. "BUZZER:ON")
  "escaladare" -> notificare contact de urgenta (Telegram etc., Persoana 2)

Eficienta (Raspberry Pi 4): doar biblioteca standard, O(camere + persoane) pe
citire, memorie constanta, fara thread-uri proprii. Un RLock face apelurile
sigure din thread-ul serialului si din handler-ele FastAPI.
"""
from __future__ import annotations

import logging
import threading
import time
from typing import Callable, Dict, Iterable, List, Optional

from .config import Config
from .profiluri import PROFIL_BAZA, Profil, combina_profile, genereaza_profil
from .praguri_adaptive import PraguriAdaptive
from .rutina import Rutina

log = logging.getLogger("algoritm.motor")

RANG = {"info": 0, "atentie": 1, "urgenta": 2}
NIVEL_TEXT = {"info": "INFO", "atentie": "ATENTIE", "urgenta": "URGENTA"}
# 3.8 escaladarea pe canale
CANALE = {
    "info": ("display",),
    "atentie": ("display", "buzzer_scurt"),
    "urgenta": ("display", "buzzer", "telefon"),
}
AFISARE = {"hol": "hol", "living": "living", "bucatarie": "bucatarie",
           "baie": "baie", "dormitor": "dormitor", None: "casa"}

# senzor -> campurile din JSON-ul Arduino
SENZORI = {"dht": ("t", "h"), "mq2": ("gaz",), "mq7": ("co",), "mq135": ("aer",),
           "flacara": ("flacara",), "pir": ("pir",), "apa": ("apa",), "fsr": ("pat",)}
CAMP_SENZOR = {c: s for s, cs in SENZORI.items() for c in cs}
NUME_SENZOR = {"dht": "DHT22 (temperatura/umiditate)", "mq2": "MQ-2 (gaz/fum)",
               "mq7": "MQ-7 (CO)", "mq135": "MQ-135 (calitatea aerului)",
               "flacara": "de flacara", "pir": "PIR (miscare)", "apa": "de apa",
               "fsr": "FSR (pat)"}
ALIAS_SENZOR = {"gaz": "mq2", "fum": "mq2", "co": "mq7", "aer": "mq135", "t": "dht",
                "h": "dht", "dht22": "dht", "pat": "fsr", "mq-2": "mq2",
                "mq-7": "mq7", "mq-135": "mq135"}
SENZORI_CRITICI = {"mq2", "mq7", "flacara"}
# 10.7 - intervale plauzibile; in afara lor senzorul e considerat defect
INTERVALE = {"t": (-20.0, 80.0), "h": (0.0, 100.0), "gaz": (0, 1023), "co": (0, 1023),
             "aer": (0, 1023), "flacara": (0, 1023), "pir": (0, 1), "apa": (0, 1023),
             "pat": (0, 1023)}

# 3.7 - punctele fiecarei reguli (scor = puncte x ponderea de vulnerabilitate)
# >= 71 la pondere 1.0 inseamna URGENTA indiferent de persoana.
PUNCTE = {
    "ajutor": 100, "incendiu": 100, "co": 90, "flacara": 90, "senzori_offline": 90,
    "gaz": 80, "inactivitate_baie": 85, "pat_gol_noapte": 85,
    "iesire_noapte_urgenta": 85, "senzor_defect_critic": 65, "camera_offline": 60,
    "usa_fara_adult": 60, "baterie_critica": 60, "apa": 55, "inactivitate": 50,
    "usa_deschisa": 50, "pat_fara_miscare": 45, "iesire_noapte_atentie": 45,
    "senzor_defect": 45, "aer_astm": 40, "copil_singur_bucatarie": 40,
    "pana_curent": 35, "rutina": 30, "temperatura": 25, "aer": 25, "umiditate": 15,
}
REGULI_DEFECT = {"senzor_defect", "camera_offline"}


def nivel_din_scor(scor: float) -> str:
    """0-30 info | 31-70 atentie | 71-100 urgenta"""
    if scor >= 71:
        return "urgenta"
    if scor >= 31:
        return "atentie"
    return "info"


def _in_interval(ora: int, interval) -> bool:
    a, b = interval
    return a <= ora < b if a <= b else (ora >= a or ora < b)


def _durata_text(s: float) -> str:
    s = int(s)
    if s < 120:
        return f"{s} s"
    if s < 7200:
        return f"{s // 60} min"
    return f"{s // 3600} h {(s % 3600) // 60} min"


def _erori(e) -> set:
    if not e:
        return set()
    if isinstance(e, str):
        elem = e.replace(";", ",").split(",")
    elif isinstance(e, (list, tuple, set)):
        elem = e
    else:
        return {"necunoscut"}
    rez = set()
    for x in elem:
        x = str(x).strip().lower()
        if x:
            rez.add(ALIAS_SENZOR.get(x, x))
    return rez


def desparte_citire(citire: dict) -> List[dict]:
    """Accepta ambele formate de la Arduino:
      a) o linie pe camera:   {"camera":"baie","t":23.4,"pir":1,...}
      b) o linie pentru toata casa, cu dictionare pe camera:
         {"pir":{"hol":0,"baie":1},"gaz":{"bucatarie":180},"camera":"living","t":22}
    si intoarce o lista de citiri pe camera."""
    campuri_dict = [k for k, v in citire.items() if isinstance(v, dict)]
    if not campuri_dict:
        return [citire]
    pe_camera: Dict[str, dict] = {}
    for k in campuri_dict:
        for cam, v in citire[k].items():
            pe_camera.setdefault(cam, {"camera": cam})[k] = v
    cam0 = citire.get("camera")
    if cam0:
        tinta = pe_camera.setdefault(cam0, {"camera": cam0})
        for k, v in citire.items():
            if k not in campuri_dict and (k in INTERVALE or k in ("eroare", "usa")):
                tinta.setdefault(k, v)
    return list(pe_camera.values())


class MotorReguli:
    def __init__(self, config: Optional[Config] = None,
                 locatari: Optional[Iterable[dict]] = None, id_start: int = 1):
        self.cfg = config if config is not None else Config()
        self._camere = set(self.cfg.camere)
        self._lock = threading.RLock()
        self._urm_id = int(id_start)
        self._locatari: Dict[int, dict] = {}
        self._pozitie: Dict[int, list] = {}      # id -> [camera, din]
        self._ultima_miscare: Dict[str, float] = {}
        self._ultima_citire: Dict[str, float] = {}
        self._ultima_citire_glob: Optional[float] = None
        self._numar: Dict[str, list] = {}        # cheie -> [consecutive DA, consecutive NU]
        self._cheie_id: Dict[str, int] = {}      # cheie -> id alerta activa
        self._active: Dict[int, dict] = {}       # id -> alerta
        self._la_rezolvare: Dict[int, list] = {} # id -> comenzi trimise la rezolvare
        self._stare: Dict[str, tuple] = {}       # camera -> (scor, nivel, culoare)
        self._timere: Dict[str, float] = {}
        self._pat: Optional[tuple] = None        # (ocupat, camera, din)
        self._usa_deschisa = False
        self._usa_din: Optional[float] = None
        self._curent = 1
        self._buzzer = False
        self._lumini = False
        self._cache: Dict[frozenset, Profil] = {}
        self._out: List[dict] = []
        self.rutina = Rutina(self.cfg.camere, min_zile=self.cfg.rutina_min_zile,
                             prag=self.cfg.rutina_prag)
        c = self.cfg
        self.adaptiv = PraguriAdaptive(
            memorie=c.adaptiv_memorie, min_esantioane=c.adaptiv_min_esantioane,
            cuantila_=c.adaptiv_cuantila, factor=c.adaptiv_factor,
            min_frac=c.adaptiv_min_frac, max_frac=c.adaptiv_max_frac,
            esantioane_plin=c.adaptiv_esantioane_plin)
        self.statistici = {"citiri": 0, "invalide": 0}
        if locatari:
            self.seteaza_locatari(locatari)

    # ================================================================ API public
    def seteaza_locatari(self, locatari: Iterable[dict], acum: Optional[float] = None) -> None:
        """locatari = [{"id":3,"nume":"Ion","rol":"locatar","categorii":["varstnic"],
                        "varsta":78, "camera":"dormitor"(optional, daca e deja acasa)}]
        Campul "categorie" din baza de date (text cu virgule) e acceptat si el."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            noi = {}
            for l in locatari:
                pid = int(l["id"])
                cats = l.get("categorii", l.get("categorie", ()))
                noi[pid] = {"nume": l.get("nume") or f"Locatar {pid}",
                            "rol": l.get("rol", "locatar"),
                            "profil": genereaza_profil(cats, l.get("varsta"))}
                if l.get("camera") in self._camere and pid not in self._pozitie:
                    self._pozitie[pid] = [l["camera"], acum]
            self._locatari = noi
            for pid in list(self._pozitie):
                if pid not in noi:
                    del self._pozitie[pid]
            self._cache.clear()

    def sterge_locatar(self, pid: int, acum: Optional[float] = None) -> List[dict]:
        """Dreptul de a fi uitat (5.12): sterge tot ce motorul stie despre persoana."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            self._out = []
            pid = int(pid)
            self._locatari.pop(pid, None)
            self._pozitie.pop(pid, None)
            self.adaptiv.sterge(pid)
            self._cache.clear()
            for a in list(self._active.values()):
                if a["locatar_id"] == pid:
                    self._rezolva(a["cheie"], acum)
            sufix = f":{pid}"
            for k in [k for k in self._numar if k.endswith(sufix)]:
                del self._numar[k]
            for k in [k for k in self._timere if k.endswith(sufix)]:
                del self._timere[k]
            return self._scoate()

    def seteaza_calibrare(self, **valori) -> None:
        """Ex.: seteaza_calibrare(gaz_baza=162, gaz_prag=312) dupa pasul 1.5."""
        with self._lock:
            for k, v in valori.items():
                if hasattr(self.cfg, k):
                    setattr(self.cfg, k, float(v))

    def analizeaza(self, citire: dict, locatari_prezenti=None,
                   acum: Optional[float] = None) -> List[dict]:
        """3.5 - analizeaza(citire, locatari_prezenti) -> lista de mesaje.
        locatari_prezenti (optional): {id: camera} sau [{"id":3,"camera":"baie"}];
        daca lipseste, se foloseste tracking-ul primit prin actualizeaza_persoana()."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            self._out = []
            if not isinstance(citire, dict):
                self.statistici["invalide"] += 1
                return []
            self.statistici["citiri"] += 1
            if locatari_prezenti is not None:
                self._sincronizeaza(locatari_prezenti, acum)
            tip = citire.get("tip")
            if tip is not None:
                # Mesajele de control ale Arduino (sistem, config, ack, log, pornire...)
                # nu sunt citiri de camera. Din "sistem" folosim doar curentul si bateria.
                if tip == "sistem":
                    self._sistem(citire, acum)
                    self._temporale(acum)
                    return self._scoate()
                self.statistici["citiri"] -= 1
                return []
            self._sistem(citire, acum)
            for c in desparte_citire(citire):
                self._citire_camera(c, acum)
            self._temporale(acum)
            return self._scoate()

    def actualizeaza_persoana(self, pid: int, camera: Optional[str],
                              acum: Optional[float] = None) -> List[dict]:
        """Evenimentul de tracking de la Persoana 4. camera=None/"afara" = a plecat."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            self._out = []
            self._muta(int(pid), camera, acum)
            self._temporale(acum)
            return self._scoate()

    def eveniment_usa(self, deschisa: bool, acum: Optional[float] = None) -> List[dict]:
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            self._out = []
            self._seteaza_usa(bool(deschisa), acum)
            self._temporale(acum)
            return self._scoate()

    def tick(self, acum: Optional[float] = None) -> List[dict]:
        """Se apeleaza o data pe secunda: inactivitate, offline, escaladare."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            self._out = []
            self._temporale(acum)
            return self._scoate()

    def confirma(self, alerta_id: int, utilizator: Optional[str] = None,
                 acum: Optional[float] = None) -> List[dict]:
        """Butonul „Sunt OK” / POST /alerte/{id}/confirma. Opreste escaladarea si
        semnalizarea; alerta ramane pe harta pana dispare cauza."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            self._out = []
            a = self._active.get(int(alerta_id))
            if a is None or a["confirmata"]:
                return []
            a["confirmata"] = True
            self._out.append({"tip": "alerta_confirmata", "id": a["id"],
                              "utilizator": utilizator, "timp": round(acum, 1)})
            if a["eveniment"]:
                self._rezolva(a["cheie"], acum)
            else:
                self._opreste_semnalizari()
                self._actualizeaza_camere()
            return self._scoate()

    def cere_ajutor(self, locatar_id: Optional[int] = None, camera: Optional[str] = None,
                    acum: Optional[float] = None, mesaj: Optional[str] = None) -> List[dict]:
        """Butonul „Cheama ajutor”: urgenta + escaladare imediata. `mesaj` (optional) poate cuprinde
        {nume} si {camera}; il foloseste camera video (gest cu mana ridicata, persoana cazuta)."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            self._out = []
            if locatar_id is not None:
                locatar_id = int(locatar_id)
                if camera is None and locatar_id in self._pozitie:
                    camera = self._pozitie[locatar_id][0]
            nume = self._locatari.get(locatar_id, {}).get("nume", "Cineva")
            aid = self._ridica(f"ajutor:{self._urm_id}", acum, regula="ajutor",
                               puncte=PUNCTE["ajutor"], camera=camera,
                               locatar_id=locatar_id, eveniment=True,
                               mesaj=(mesaj or "{nume} a cerut ajutor ({camera}).")
                               .replace("{nume}", nume).replace("{camera}", str(AFISARE.get(camera, camera))))
            self._escaladeaza(self._active[aid], acum)
            return self._scoate()

    def alerte_active(self) -> List[dict]:
        with self._lock:
            return [dict(a) for a in self._active.values()]

    def stare_camere(self) -> List[dict]:
        """Starea completa a hartii (Persoana 2 o trimite la conectarea unui client WS)."""
        with self._lock:
            return [self._mesaj_camera(cam, *self._calculeaza_camera(cam))
                    for cam in self.cfg.camere]

    @property
    def buzzer_pornit(self) -> bool:
        """True cat timp o urgenta neconfirmata tine buzzerul pornit. Persoana 2 o
        verifica inainte sa trimita BUZZER:OFF la finalul unui bip scurt."""
        return self._buzzer

    def pozitii(self) -> Dict[int, str]:
        with self._lock:
            return {pid: p[0] for pid, p in self._pozitie.items()}

    # ============================================================ intern: intrari
    def _scoate(self) -> List[dict]:
        out, self._out = self._out, []
        return out

    def _sincronizeaza(self, lp, acum: float) -> None:
        if isinstance(lp, dict):
            perechi = list(lp.items())
        else:
            perechi = [(d.get("id"), d.get("camera")) for d in lp if isinstance(d, dict)]
        vazuti = set()
        for pid, cam in perechi:
            try:
                pid = int(pid)
            except (TypeError, ValueError):
                continue
            vazuti.add(pid)
            self._muta(pid, cam, acum)
        for pid in list(self._pozitie):
            if pid not in vazuti:
                del self._pozitie[pid]

    # ---- praguri adaptive (algoritm/praguri_adaptive.py)
    def _perioada(self, acum: float) -> str:
        return "zi" if _in_interval(self._ora(acum), self.cfg.ore_zi) else "noapte"

    def _scala(self) -> float:
        """In MOD_DEMO timpul scenariului e comprimat; invatam durate „reale”."""
        return self.cfg.demo_factor if self.cfg.mod_demo else 1.0

    def _invata(self, pid: int, tip: str, durata: float, acum: float,
                baza_s: Optional[float]) -> None:
        """Memoreaza o durata obisnuita, daca nu vine dintr-un episod de alerta
        neconfirmat (altfel o cadere reala ar deveni „normala”)."""
        cfg = self.cfg
        if not cfg.adaptiv_activ or not baza_s:
            return
        aid = self._cheie_id.get(f"inactivitate:{pid}")
        a = self._active.get(aid) if aid is not None else None
        if a is not None and not a["confirmata"]:
            return
        real = durata * self._scala()
        minim = cfg.adaptiv_baie_min_s if tip == "baie" else cfg.adaptiv_pauza_min_s
        if real < minim or real > cfg.adaptiv_max_frac * 2 * baza_s:
            return
        self.adaptiv.inregistreaza(pid, tip, self._perioada(acum), real)

    def _limita(self, pid: int, tip: str, baza_s: Optional[float], acum: float):
        """Pragul de inactivitate (secunde reale) pentru persoana: cel invatat,
        intre 0.5x si 1.5x pragul din profil, sau chiar pragul din profil."""
        if not self.cfg.adaptiv_activ:
            return baza_s
        return self.adaptiv.limita(pid, tip, self._perioada(acum), baza_s)

    def _nota_obisnuit(self, pid: int, acum: float) -> str:
        o = self.adaptiv.obisnuit_s(pid, "baie", self._perioada(acum))
        return f" (de obicei sta cel mult {_durata_text(o)})" if o else ""

    def praguri_baie(self, acum: Optional[float] = None) -> List[dict]:
        """Pentru demo: pragul de inactivitate in baie al fiecarei persoane (profil vs invatat), in minute."""
        acum = time.time() if acum is None else float(acum)
        with self._lock:
            out = []
            for pid, l in self._locatari.items():
                baza = l["profil"].inactivitate_baie_s
                if not baza:
                    continue
                d = self.adaptiv.descrie(pid).get(f"baie_{self._perioada(acum)}") or {}
                lim = self._limita(pid, "baie", baza, acum)
                out.append({"id": pid, "nume": l["nume"], "baza_min": round(baza / 60, 1), "prag_min": round(lim / 60, 1),
                            "observatii": d.get("observatii", 0), "obisnuit_min": round(d["obisnuit_s"] / 60, 1) if d.get("obisnuit_s") else None,
                            "pondere": d.get("pondere", 0.0)})
            return out

    def praguri_invatate(self) -> dict:
        """{id: {"baie_zi": {"observatii", "obisnuit_s", "activ"}, ...}} pentru interfata."""
        with self._lock:
            return {pid: self.adaptiv.descrie(pid) for pid in self._locatari}

    def exporta_adaptiv(self) -> dict:
        with self._lock:
            return self.adaptiv.exporta()

    def importa_adaptiv(self, d: dict) -> None:
        with self._lock:
            self.adaptiv.importa(d)

    # Modelul invatat intreg (rutina casei + pragurile fiecarei persoane), ca backend-ul
    # sa-l salveze criptat si sa nu-l piarda la repornire.
    def exporta_model(self) -> dict:
        with self._lock:
            r = self.rutina.exporta()
            return {"rutina": {"p_camera": {c: list(v) for c, v in r["p_camera"].items()},
                               "p_casa": list(r["p_casa"]), "observatii": list(r["observatii"])},
                    "adaptiv": self.adaptiv.exporta()}

    def importa_model(self, d: dict) -> None:
        with self._lock:
            if isinstance(d.get("rutina"), dict):
                self.rutina.importa(d["rutina"])
            if isinstance(d.get("adaptiv"), dict):
                self.adaptiv.importa(d["adaptiv"])

    def _muta(self, pid: int, camera: Optional[str], acum: float) -> None:
        poz = self._pozitie.get(pid)
        if poz is not None and poz[0] == "baie" and camera != "baie" and pid in self._locatari:
            self._invata(pid, "baie", acum - poz[1], acum,
                         self._locatari[pid]["profil"].inactivitate_baie_s)
        if camera in (None, "", "afara"):
            self._pozitie.pop(pid, None)
            return
        if pid not in self._locatari or camera not in self._camere:
            return  # vizitatori/necunoscuti nu au profil de risc
        if poz is None or poz[0] != camera:
            self._pozitie[pid] = [camera, acum]

    def _sistem(self, c: dict, acum: float) -> None:
        if "curent" in c:
            self._curent = 1 if c["curent"] else 0
            self._evalueaza("curent", self._curent == 0, True, lambda: dict(
                regula="pana_curent", puncte=PUNCTE["pana_curent"], camera=None,
                mesaj="Pana de curent – sistemul merge pe baterie (mod standby)."),
                acum, n_rez=1)
        b = c.get("baterie")
        # -1 = bateria nu e masurata inca (firmware): nu e „baterie critica”
        if isinstance(b, (int, float)) and not isinstance(b, bool) and b >= 0:
            self._evalueaza("baterie", b < self.cfg.baterie_critica, True, lambda: dict(
                regula="baterie_critica", puncte=PUNCTE["baterie_critica"], camera=None,
                mesaj=f"Baterie critica ({b:.0f}%) – doar alarma de gaz/CO ramane activa."),
                acum, n_rez=1)

    def _citire_camera(self, c: dict, acum: float) -> None:
        cfg = self.cfg
        cam = c.get("camera")
        if cam not in self._camere:
            self.statistici["invalide"] += 1
            log.warning("Citire cu camera necunoscuta: %r", cam)
            return
        self._ultima_citire[cam] = acum
        self._ultima_citire_glob = acum
        A = AFISARE[cam]

        # ---- validare + 3.9 FAIL-SAFE: senzor defect = alerta, niciodata tacere
        erori = _erori(c.get("eroare"))
        vals = {}
        for camp, (lo, hi) in INTERVALE.items():
            if camp not in c:
                continue
            v = c[camp]
            if isinstance(v, bool):
                v = int(v)
            if not isinstance(v, (int, float)) or v != v or not lo <= v <= hi:
                erori.add(CAMP_SENZOR[camp])
                continue
            vals[camp] = v
        for s in erori:
            for camp in SENZORI.get(s, ()):
                vals.pop(camp, None)
        for s in erori | {CAMP_SENZOR[k] for k in vals}:
            critic = s in SENZORI_CRITICI
            self._evalueaza(f"senzor:{s}:{cam}", s in erori, True, lambda s=s, critic=critic: dict(
                regula="senzor_defect",
                puncte=PUNCTE["senzor_defect_critic" if critic else "senzor_defect"],
                camera=cam,
                mesaj=f"Senzorul {NUME_SENZOR.get(s, s)} din {A} nu functioneaza – "
                      f"camera nu e monitorizata complet."), acum)

        # ---- prezenta
        if vals.get("pir") == 1:
            if _in_interval(self._ora(acum), cfg.ore_zi):
                for q in self._in_camera(cam):
                    L = self._locatari.get(q)
                    in_pat = self._pat is not None and self._pat[0] and self._pat[1] == cam
                    if L is None or in_pat:
                        continue
                    pauza = acum - max(self._ultima_miscare.get(cam, self._pozitie[q][1]),
                                       self._pozitie[q][1])
                    self._invata(q, "zi", pauza, acum, L["profil"].inactivitate_zi_s)
            self._ultima_miscare[cam] = acum
            self.rutina.miscare(cam)
            if "rutina" in self._cheie_id:
                self._rezolva("rutina", acum)
            if len(self._pozitie) == 1:  # tracking de rezerva: o singura persoana acasa
                pid = next(iter(self._pozitie))
                self._muta(pid, cam, acum)
        if "pat" in vals:
            ocupat = vals["pat"] >= cfg.prag_pat
            if self._pat is None or self._pat[0] != ocupat or self._pat[1] != cam:
                self._pat = (ocupat, cam, acum)
        if "usa" in c:
            self._seteaza_usa(bool(c["usa"]), acum)

        # ---- pericole (profilul intregii case: gazul se raspandeste)
        pcasa = self._profil_ids(self._ids_casa())
        f = pcasa.factor_marja_gaz
        V = cfg.releu_ventilator
        gaz_peste = False
        if "gaz" in vals:
            pr = cfg.gaz_baza + (cfg.gaz_prag - cfg.gaz_baza) * f
            gaz_peste = vals["gaz"] >= pr
            self._evalueaza(f"gaz:{cam}", gaz_peste, True, lambda: dict(
                regula="gaz", puncte=PUNCTE["gaz"], camera=cam,
                mesaj=f"Gaz/fum detectat in {A} (valoare {vals['gaz']:.0f}, prag {pr:.0f}).",
                comenzi=[f"RELEU:{V}:ON"], la_rezolvare=[f"RELEU:{V}:OFF"]), acum)
        if "co" in vals:
            pr_co = cfg.co_baza + (cfg.co_prag - cfg.co_baza) * f
            self._evalueaza(f"co:{cam}", vals["co"] >= pr_co, True, lambda: dict(
                regula="co", puncte=PUNCTE["co"], camera=cam,
                mesaj=f"Monoxid de carbon in {A} (valoare {vals['co']:.0f}, prag {pr_co:.0f}). "
                      f"Aerisiti si iesiti din camera!",
                comenzi=[f"RELEU:{V}:ON"], la_rezolvare=[f"RELEU:{V}:OFF"]), acum)
        if "flacara" in vals:
            fl = vals["flacara"] >= cfg.prag_flacara
            self._evalueaza(f"flacara:{cam}", fl, True, lambda: dict(
                regula="flacara", puncte=PUNCTE["flacara"], camera=cam,
                mesaj=f"Flacara detectata in {A}!"), acum)
            if "gaz" in vals:  # 9.4: MQ-2 si flacara se confirma reciproc
                self._evalueaza(f"incendiu:{cam}", fl and gaz_peste, True, lambda: dict(
                    regula="incendiu", puncte=PUNCTE["incendiu"], camera=cam,
                    mesaj=f"INCENDIU PROBABIL in {A} (fum + flacara)! Evacuati casa."), acum)
        if "apa" in vals:
            self._evalueaza(f"apa:{cam}", vals["apa"] >= cfg.prag_apa, False, lambda: dict(
                regula="apa", puncte=PUNCTE["apa"], camera=cam,
                mesaj=f"Apa pe podea in {A} – posibila inundatie."), acum)
        if "aer" in vals and self._curent:
            pr_aer = cfg.aer_baza + (cfg.aer_prag - cfg.aer_baza) * f
            astm = pcasa.ventilator_aer_prost
            self._evalueaza(f"aer:{cam}", vals["aer"] >= pr_aer, False, lambda: dict(
                regula="aer", puncte=PUNCTE["aer_astm" if astm else "aer"], camera=cam,
                mesaj=f"Calitate slaba a aerului in {A}"
                      + (" – pornesc ventilatorul." if astm else "."),
                comenzi=[f"RELEU:{V}:ON"] if astm else [],
                la_rezolvare=[f"RELEU:{V}:OFF"] if astm else []), acum)

        # ---- confort (profilul persoanelor din camera)
        ocupanti = self._in_camera(cam)
        pc = self._profil_ids(ocupanti) if ocupanti else PROFIL_BAZA
        pond = pc.pondere if ocupanti else 1.0
        if "t" in vals:
            t, lo, hi = vals["t"], pc.temp_min, pc.temp_max
            self._evalueaza(f"temp:{cam}", t < lo or t > hi, False, lambda: dict(
                regula="temperatura", camera=cam, pondere=pond,
                puncte=min(70, PUNCTE["temperatura"] + 8 * max(lo - t, t - hi)),
                mesaj=f"Temperatura in {A}: {t:.1f}°C (recomandat {lo:.0f}-{hi:.0f}°C)."), acum)
        if "h" in vals and self._curent:
            h, lo_h, hi_h = vals["h"], pc.umid_min, pc.umid_max
            self._evalueaza(f"umid:{cam}", h < lo_h or h > hi_h, False, lambda: dict(
                regula="umiditate", camera=cam, pondere=pond, puncte=PUNCTE["umiditate"],
                mesaj=f"Umiditatea in {A}: {h:.0f}% (recomandat {lo_h:.0f}-{hi_h:.0f}%)."), acum)

    def _seteaza_usa(self, deschisa: bool, acum: float) -> None:
        if not deschisa:
            self._usa_deschisa, self._usa_din = False, None
            return
        if self._usa_deschisa:
            return
        self._usa_deschisa, self._usa_din = True, acum
        ora = self._ora(acum)
        if _in_interval(ora, self.cfg.ore_iesire_noapte):
            for pid, (cam, _) in list(self._pozitie.items()):
                L = self._locatari.get(pid)
                if not L or not L["profil"].iesire_noapte or cam != "hol":
                    continue
                p = L["profil"]
                self._eveniment(f"iesire_noapte:{pid}", acum, regula="iesire_noapte",
                                puncte=PUNCTE["iesire_noapte_" + p.iesire_noapte],
                                camera="hol", locatar_id=pid, pondere=p.pondere,
                                mesaj=f"{L['nume']} pare sa iasa din casa la ora {ora:02d}.")
        copii = [pid for pid in self._pozitie
                 if pid in self._locatari and self._locatari[pid]["profil"].copil]
        if copii and not any(self._adult(q) for q in self._pozitie):
            nume = ", ".join(self._locatari[p]["nume"] for p in copii)
            self._eveniment("usa_copil", acum, regula="usa_fara_adult",
                            puncte=PUNCTE["usa_fara_adult"], camera="hol",
                            locatar_id=copii[0], pondere=self._profil_ids(copii).pondere,
                            mesaj=f"Usa de la intrare s-a deschis, iar {nume} e acasa fara un adult.")

    # ======================================================= intern: reguli in timp
    def _temporale(self, acum: float) -> None:
        cfg = self.cfg

        # 9.2 - Arduino nu mai trimite date
        if self._ultima_citire_glob is not None:
            factor = 1.0 if self._curent else cfg.factor_offline_standby
            lim = cfg.offline_s * factor
            glob = acum - self._ultima_citire_glob > lim
            self._evalueaza("offline", glob, True, lambda: dict(
                regula="senzori_offline", puncte=PUNCTE["senzori_offline"], camera=None,
                mesaj=f"SENZORI OFFLINE – nu mai sosesc date de la Arduino de peste {lim:.0f} s. "
                      f"Verificati alimentarea si cablul USB."), acum, n_rez=1)
            lim_c = cfg.offline_camera_s * factor
            for cam, t in self._ultima_citire.items():
                self._evalueaza(f"offline:{cam}", not glob and acum - t > lim_c, True,
                                lambda cam=cam: dict(
                    regula="camera_offline", puncte=PUNCTE["camera_offline"], camera=cam,
                    mesaj=f"Nu mai sosesc date din {AFISARE[cam]} – camera nu e monitorizata."),
                    acum, n_rez=1)

        ora = self._ora(acum)
        zi = _in_interval(ora, cfg.ore_zi)
        somn = _in_interval(ora, cfg.ore_somn)

        # 3.6 + reguli pe persoana
        for pid, (cam, din) in list(self._pozitie.items()):
            L = self._locatari.get(pid)
            if L is None:
                continue
            p, nume, A = L["profil"], L["nume"], AFISARE[cam]
            ultima = max(self._ultima_miscare.get(cam, din), din)
            inactiv = acum - ultima
            in_pat = self._pat is not None and self._pat[0] and self._pat[1] == cam

            lim = None
            if cam == "baie" and p.inactivitate_baie_s:
                lim = cfg.durata(self._limita(pid, "baie", p.inactivitate_baie_s, acum))
            if zi and p.inactivitate_zi_s and not in_pat:
                l2 = cfg.durata(self._limita(pid, "zi", p.inactivitate_zi_s, acum))
                lim = l2 if lim is None else min(lim, l2)
            regula = "inactivitate_baie" if cam == "baie" else "inactivitate"
            self._evalueaza(f"inactivitate:{pid}", lim is not None and inactiv > lim, True,
                            lambda: dict(
                regula=regula, puncte=PUNCTE[regula], camera=cam, locatar_id=pid,
                pondere=p.pondere,
                mesaj=(f"{nume} nu s-a mai miscat in baie de {_durata_text(inactiv)} – "
                       f"posibila cadere!" + self._nota_obisnuit(pid, acum))
                      if cam == "baie" else
                      f"{nume} nu s-a mai miscat in {A} de {_durata_text(inactiv)}."),
                acum, n_rez=1)

            if p.pat_noapte_gol:
                gol = (somn and self._pat is not None and not self._pat[0]
                       and acum - self._pat[2] >= cfg.durata(cfg.pat_gol_s))
                self._evalueaza(f"pat_gol:{pid}", gol, True, lambda: dict(
                    regula="pat_gol_noapte", puncte=PUNCTE["pat_gol_noapte"],
                    camera=self._pat[1], locatar_id=pid, pondere=p.pondere,
                    mesaj=f"{nume} nu este in pat la ora {ora:02d} – posibila cadere!"),
                    acum, n_rez=1)
            if p.pat_fara_miscare_s:
                nemiscat = (zi and in_pat and acum - max(ultima, self._pat[2])
                            > cfg.durata(p.pat_fara_miscare_s))
                self._evalueaza(f"pat_nemiscat:{pid}", nemiscat, True, lambda: dict(
                    regula="pat_fara_miscare", puncte=PUNCTE["pat_fara_miscare"],
                    camera=cam, locatar_id=pid, pondere=p.pondere,
                    mesaj=f"{nume} sta in pat fara nicio miscare de peste "
                          f"{_durata_text(cfg.durata(p.pat_fara_miscare_s))} – verificati "
                          f"(repozitionare)."), acum, n_rez=1)
            if p.copil:
                singur = cam == "bucatarie" and not any(
                    self._adult(q) for q in self._in_camera("bucatarie"))
                gata = self._persista(f"copil_buc:{pid}", singur,
                                      cfg.durata(p.copil_singur_s), acum)
                self._evalueaza(f"copil_buc:{pid}", gata, True, lambda: dict(
                    regula="copil_singur_bucatarie", puncte=PUNCTE["copil_singur_bucatarie"],
                    camera="bucatarie", locatar_id=pid, pondere=p.pondere,
                    mesaj=f"{nume} este singur(a) in bucatarie."), acum, n_rez=1)

        # dementa: usa deschisa prea mult
        lim_usa = [cfg.durata(self._locatari[q]["profil"].usa_deschisa_max_s)
                   for q in self._ids_casa()
                   if self._locatari[q]["profil"].usa_deschisa_max_s]
        prea = bool(lim_usa) and self._usa_deschisa and acum - self._usa_din > min(lim_usa)
        self._evalueaza("usa_deschisa", prea, True, lambda: dict(
            regula="usa_deschisa", puncte=PUNCTE["usa_deschisa"], camera="hol",
            mesaj=f"Usa de la intrare e deschisa de {_durata_text(acum - self._usa_din)}."),
            acum, n_rez=1)

        # 3.8 - urgenta neconfirmata -> contactul de urgenta
        lim_e = cfg.escalare_efectiva
        for a in list(self._active.values()):
            if (a["nivel"] == "urgenta" and not a["confirmata"] and not a["escaladata"]
                    and acum - a["_t"] >= lim_e):
                self._escaladeaza(a, acum)

        # 3.14 - abateri de la rutina
        if cfg.rutina_activa:
            r = self.rutina.tick(acum, ora)
            if r and r[0] and self._ids_casa():
                self._eveniment("rutina", acum, regula="rutina", puncte=PUNCTE["rutina"],
                                camera=None,
                                mesaj=f"Nicio miscare in casa intre orele {r[1]:02d}-"
                                      f"{(r[1] + 1) % 24:02d}, desi de obicei exista.")

    # ========================================================== intern: alerte
    def _evalueaza(self, cheie: str, adevarat: bool, imediat: bool,
                   fabrica: Callable[[], dict], acum: float, n_rez: Optional[int] = None) -> None:
        """Masina de stare a unei reguli:
        - se declanseaza imediat (gaz/CO/flacara) sau dupa N citiri consecutive (3.10);
        - se rezolva dupa N citiri consecutive normale (fara „palpaire”)."""
        n = self._numar.get(cheie)
        if adevarat:
            if n is None:
                n = self._numar[cheie] = [0, 0]
            n[0] += 1
            n[1] = 0
            if cheie not in self._cheie_id and (imediat or n[0] >= self.cfg.citiri_consecutive):
                self._ridica(cheie, acum, **fabrica())
        elif n is not None:
            n[1] += 1
            n[0] = 0
            if cheie not in self._cheie_id:
                del self._numar[cheie]
            elif n[1] >= (n_rez or self.cfg.citiri_consecutive):
                del self._numar[cheie]
                self._rezolva(cheie, acum)

    def _eveniment(self, cheie: str, acum: float, **kw) -> None:
        """Alerta de tip eveniment: ramane activa pana la confirmare."""
        if cheie not in self._cheie_id:
            self._ridica(cheie, acum, eveniment=True, **kw)

    def _ridica(self, cheie: str, acum: float, regula: str, puncte: float,
                camera: Optional[str], mesaj: str, locatar_id: Optional[int] = None,
                pondere: Optional[float] = None, comenzi=(), la_rezolvare=(),
                eveniment: bool = False) -> int:
        if pondere is None:
            pondere = self._profil_ids(self._ids_casa()).pondere
        scor = int(min(100, round(puncte * pondere)))
        nivel = nivel_din_scor(scor)
        vizual = any(L["profil"].alerte_vizuale for L in self._locatari.values())
        canale = list(CANALE[nivel])
        if vizual and nivel != "info":
            canale.append("lumini_clipesc")
        aid = self._urm_id
        self._urm_id += 1
        alerta = {
            "tip": "alerta", "id": aid, "regula": regula, "cheie": cheie,
            "nivel": nivel, "scor": scor, "camera": camera, "locatar_id": locatar_id,
            "mesaj": mesaj,
            # 10.9: notificarea de pe telefon NU contine nume sau date medicale
            "mesaj_telefon": f"{NIVEL_TEXT[nivel]}: alerta in {AFISARE.get(camera, camera)}. "
                             f"Deschideti aplicatia casei.",
            "canale": canale, "vizual": vizual, "eveniment": eveniment,
            "timp": round(acum, 1), "confirmata": False, "escaladata": False,
        }
        self._active[aid] = alerta
        alerta["_t"] = acum
        self._cheie_id[cheie] = aid
        if la_rezolvare:
            self._la_rezolvare[aid] = list(la_rezolvare)
        self._out.append(self._public(alerta))
        for c in comenzi:
            self._comanda(c)
        if nivel == "urgenta" and not self._buzzer:
            self._comanda("BUZZER:ON")
            self._buzzer = True
        elif nivel == "atentie" and not self._buzzer:
            self._comanda("BUZZER:ON", durata_s=self.cfg.buzzer_scurt_s)
        if vizual and nivel != "info" and not self._lumini:
            self._comanda(f"RELEU:{self.cfg.releu_lumini}:CLIPESTE")
            self._lumini = True
        self._actualizeaza_camere()
        return aid

    def _rezolva(self, cheie: str, acum: float) -> None:
        aid = self._cheie_id.pop(cheie, None)
        if aid is None:
            return
        self._numar.pop(cheie, None)
        a = self._active.pop(aid)
        self._out.append({"tip": "alerta_rezolvata", "id": aid, "regula": a["regula"],
                          "camera": a["camera"], "timp": round(acum, 1)})
        for c in self._la_rezolvare.pop(aid, ()):
            self._comanda(c)
        self._opreste_semnalizari()
        self._actualizeaza_camere()

    def _escaladeaza(self, a: dict, acum: float) -> None:
        a["escaladata"] = True
        ids = [a["locatar_id"]] if a["locatar_id"] is not None else sorted(self._ids_casa())
        self._out.append({
            "tip": "escaladare", "alerta_id": a["id"], "catre": "contact_urgenta",
            "locatar_ids": ids, "nivel": a["nivel"], "camera": a["camera"],
            "mesaj": f"URGENTA NECONFIRMATA in {AFISARE.get(a['camera'], a['camera'])}. "
                     f"Va rugam verificati persoana sau sunati la 112.",
            "timp": round(acum, 1)})

    def _opreste_semnalizari(self) -> None:
        neconf = [a for a in self._active.values() if not a["confirmata"]]
        if self._buzzer and not any(a["nivel"] == "urgenta" for a in neconf):
            self._comanda("BUZZER:OFF")
            self._buzzer = False
        if self._lumini and not any(a["nivel"] != "info" for a in neconf):
            self._comanda(f"RELEU:{self.cfg.releu_lumini}:OFF")
            self._lumini = False

    def _comanda(self, comanda: str, **extra) -> None:
        m = {"tip": "comanda", "comanda": comanda}
        m.update(extra)
        self._out.append(m)

    @staticmethod
    def _public(a: dict) -> dict:
        return {k: v for k, v in a.items() if not k.startswith("_")}

    # ===================================================== intern: harta camerelor
    def _calculeaza_camera(self, cam: str):
        scor, nivel_max = 0, -1
        defect = "offline" in self._cheie_id
        for a in self._active.values():
            if a["camera"] != cam:
                continue
            scor += a["scor"]
            if a["regula"] in REGULI_DEFECT:
                defect = True
            else:
                nivel_max = max(nivel_max, RANG[a["nivel"]])
        scor = min(100, scor)
        if nivel_max == 2:
            return scor, "urgenta", "rosu"
        if defect:
            return scor, "defect", "gri"
        if nivel_max == 1:
            return scor, "atentie", "galben"
        return scor, "ok", "verde"

    @staticmethod
    def _mesaj_camera(cam, scor, nivel, culoare) -> dict:
        return {"tip": "stare_camera", "camera": cam, "scor": scor,
                "nivel": nivel, "culoare": culoare}

    def _actualizeaza_camere(self) -> None:
        for cam in self.cfg.camere:
            st = self._calculeaza_camera(cam)
            if self._stare.get(cam, (0, "ok", "verde")) != st:
                self._stare[cam] = st
                self._out.append(self._mesaj_camera(cam, *st))

    # ================================================================ utilitare
    def _ora(self, acum: float) -> int:
        if self.cfg.ora_fortata is not None:
            return int(self.cfg.ora_fortata)
        return time.localtime(acum).tm_hour

    def _ids_casa(self) -> List[int]:
        """Cine e acasa; daca tracking-ul nu stie nimic, presupunem toti locatarii
        (varianta prudenta: pragurile cele mai stricte)."""
        ids = [p for p in self._pozitie if p in self._locatari]
        return ids or list(self._locatari)

    def _in_camera(self, cam: str) -> List[int]:
        return [pid for pid, (c, _) in self._pozitie.items()
                if c == cam and pid in self._locatari]

    def _adult(self, pid: int) -> bool:
        L = self._locatari.get(pid)
        if L is None or L["rol"] == "vizitator":
            return False
        return not ({"copil", "dementa"} & set(L["profil"].categorii))

    def _profil_ids(self, ids) -> Profil:
        k = frozenset(ids)
        p = self._cache.get(k)
        if p is None:
            p = combina_profile(self._locatari[i]["profil"] for i in k if i in self._locatari)
            self._cache[k] = p
        return p

    def _persista(self, cheie: str, cond: bool, durata: Optional[float], acum: float) -> bool:
        if not cond or durata is None:
            self._timere.pop(cheie, None)
            return False
        t0 = self._timere.setdefault(cheie, acum)
        return acum - t0 >= durata
