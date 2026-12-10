"""Comenzi vocale OFFLINE cu Vosk, pe microfonul TELEFONULUI (Pi-ul nu are microfon).

Telefonul (conectat prin Tailscale, cu PIN) trimite sunetul pe WebSocket-ul `/voce`; Vosk ruleaza pe Pi,
fara cloud: sunetul trece doar prin reteaua privata telefon -> Pi, nu se salveaza si nu paraseste casa.
Pornesc doar daca exista modelul (VOSK_MODEL in .env) si pachetul `vosk`; altfel ruta raspunde „indisponibil”
si backend-ul merge normal.

Siguranta (de ce nu se poate abuza):
  * gramatica e INCHISA: Vosk recunoaste doar frazele de mai jos, nu text liber;
  * doar lumini, ventilator, „sunt bine” si ajutor; NICIODATA usa, electrovalva sau date;
  * „ajutor” se cere de doua ori in cateva secunde (o televiziune sau o conversatie nu declanseaza urgenta);
  * doar cu sesiune de locatar sau admin; nu se salveaza audio, nu se pune textul auzit in loguri.
"""
from __future__ import annotations

import json
import logging
import threading
import time
import unicodedata
from collections.abc import Callable
from pathlib import Path

log = logging.getLogger("voce")

SAMPLE_RATE = 16000
FEREASTRA_AJUTOR_S = 6.0   # „ajutor” trebuie rostit de doua ori in acest interval
PAUZA_ACTIUNE_S = 3.0      # aceeasi actiune nu se repeta mai des (si protejeaza becul)

# Frazele pe care le asculta Vosk (gramatica restransa: mai exact si mai rapid pe Pi)
FRAZE = [
    "ajutor", "ajutor ajutor", "sunt bine",
    "aprinde lumina", "stinge lumina", "aprinde luminile", "stinge luminile",
    "porneste ventilatorul", "opreste ventilatorul",
]

ACTIUNI = ("ajutor", "bine", "lumina_on", "lumina_off", "ventilator_on", "ventilator_off")


def normalizeaza(text: str) -> str:
    """Litere mici, fara diacritice (modelul romanesc le poate pune sau nu)."""
    t = unicodedata.normalize("NFD", text.lower())
    return "".join(c for c in t if unicodedata.category(c) != "Mn").strip()


def interpreteaza(text: str) -> str | None:
    """Textul recunoscut -> una din ACTIUNI (sau None). Functie pura, usor de testat."""
    t = normalizeaza(text)
    if not t:
        return None
    if "ajutor" in t:
        return "ajutor"
    if "sunt bine" in t:
        return "bine"
    pornit = any(c in t for c in ("aprinde", "porneste"))
    oprit = any(c in t for c in ("stinge", "opreste"))
    if pornit == oprit:   # nici una, sau ambele: nu stim ce vrea
        return None
    if "lumin" in t:
        return "lumina_on" if pornit else "lumina_off"
    if "ventilator" in t:
        return "ventilator_on" if pornit else "ventilator_off"
    return None


class Decident:
    """Hotaraste ce actiune se executa din ce s-a auzit: „ajutor” de doua ori, restul cu pauza intre repetari."""

    def __init__(self, ceas: Callable[[], float] = time.monotonic):
        self._ceas = ceas
        self._ajutor_auzit: float | None = None
        self._ultima: dict[str, float] = {}

    def decide(self, text: str) -> str | None:
        actiune = interpreteaza(text)
        if actiune is None:
            return None
        acum = self._ceas()
        if actiune == "ajutor":
            dublu = normalizeaza(text).count("ajutor") >= 2
            if not dublu and (self._ajutor_auzit is None or acum - self._ajutor_auzit > FEREASTRA_AJUTOR_S):
                self._ajutor_auzit = acum   # prima data: asteptam a doua
                return None
            self._ajutor_auzit = None
        if acum - self._ultima.get(actiune, -PAUZA_ACTIUNE_S) < PAUZA_ACTIUNE_S:
            return None
        self._ultima[actiune] = acum
        return actiune


class ModelVosk:
    """Modelul Vosk, incarcat o singura data (~50 MB in memorie) la prima folosire."""

    def __init__(self, model_dir: str):
        self.model_dir = model_dir
        self._model = None
        self._lacat = threading.Lock()

    @property
    def configurat(self) -> bool:
        return bool(self.model_dir) and Path(self.model_dir).is_dir()

    def _incarca(self):
        with self._lacat:
            if self._model is None:
                import vosk   # import tarziu: testele si laptopul nu cer pachetul
                vosk.SetLogLevel(-1)
                self._model = vosk.Model(self.model_dir)
            return self._model

    def disponibil(self) -> bool:
        """True daca modelul exista si `vosk` se poate importa (modelul se incarca la prima sesiune)."""
        if not self.configurat:
            return False
        try:
            import vosk  # noqa: F401
        except ImportError:
            log.info("Comenzi vocale oprite: pachetul vosk nu e instalat")
            return False
        return True

    def sesiune(self) -> "SesiuneVoce":
        import vosk
        return SesiuneVoce(vosk.KaldiRecognizer(self._incarca(), SAMPLE_RATE, json.dumps(FRAZE + ["[unk]"], ensure_ascii=False)))


class SesiuneVoce:
    """Un telefon care vorbeste: sunet PCM 16 kHz, 16 biti, mono -> actiuni (cu aceeasi regula „ajutor de doua ori”)."""

    def __init__(self, recunoscator, decident: Decident | None = None):
        self._rec = recunoscator
        self._decident = decident or Decident()

    def proceseaza(self, pcm: bytes) -> str | None:
        """Un bloc de sunet. Intoarce o actiune (din ACTIUNI) cand a fost rostita o comanda."""
        if not self._rec.AcceptWaveform(pcm):
            return None
        return self._decident.decide(json.loads(self._rec.Result()).get("text", ""))
