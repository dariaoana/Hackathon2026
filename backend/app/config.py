"""Configuratia aplicatiei, citita din backend/.env.

Toate celelalte module importa `setari` de aici; nimeni nu citeste
os.environ direct si niciun secret nu sta in cod.
"""
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env")


class EroareConfig(RuntimeError):
    pass


def _obligatoriu(nume: str) -> str:
    valoare = os.getenv(nume, "").strip()
    if not valoare:
        raise EroareConfig(
            f"Lipseste {nume} din backend/.env. "
            "Ruleaza: python scripts/genereaza_chei.py, apoi python scripts/creeaza_stick.py <stick>"
        )
    return valoare


# Unde monteaza Raspberry Pi OS stick-urile USB
STICK_IMPLICIT = "/media/*/*/dome.cheie,/run/media/*/*/dome.cheie,/mnt/*/dome.cheie"
# Stick-urile facute inainte de numele Dome au fisierul casa-sigura.cheie: se citesc mai departe.
STICK_IMPLICIT += ",/media/*/*/casa-sigura.cheie,/run/media/*/*/casa-sigura.cheie,/mnt/*/casa-sigura.cheie"


@dataclass(frozen=True)
class Setari:
    sursa_date: str
    serial_url: str
    serial_baud: int
    host: str
    port: int
    db_path: Path
    cheie_publica: str
    secret_pi: str
    stick_cauta: tuple[str, ...]
    fernet_key: str
    jwt_secret: str
    cheie_interna: str
    viziune_url: str
    oprire_la_pana: bool
    oprire_dupa_s: float
    oprire_baterie_pct: int
    oprire_comanda: str
    watchdog_pi: bool
    sursa_pi: bool
    jwt_expira_min: int
    login_max_incercari: int
    login_blocare_min: int
    camere: tuple[str, ...]
    camere_simulate: tuple[str, ...]
    muta_camere: dict[str, str]
    interfata_dir: Path
    cors_origini: tuple[str, ...]
    demo_fara_pin: bool
    telegram_bot_token: str
    telegram_chat_id: str
    stick_fara_serie: bool = False
    spotify_client_id: str = ""
    spotify_redirect_uri: str = ""
    # Notificari pe telefon (Web Push): cheia privata VAPID (scripts/genereaza_vapid.py). Gol = oprite.
    vapid_privat: str = ""
    vapid_subiect: str = "mailto:admin@example.com"
    # Comenzi vocale offline (Vosk, app/voce.py), pe microfonul telefonului: folderul modelului. Gol = oprite.
    vosk_model: str = ""
    # Blocarea automata a adreselor care ataca (santinela). Firewall: si cu ufw (necesita sudoers, vezi docs/securitate.md).
    blocare_automata: bool = True
    blocare_firewall: bool = False
    # Urmarirea viziunii dupa miscare (PIR / camera): ultima persoana recunoscuta e mutata acolo unde se misca
    # ceva, 30 min. Cu o singura camera si mai multi oameni muta persoana gresita („se teleporteaza”).
    # 0 = persoanele se muta doar cand camera le recunoaste fata.
    urmarire_din_miscare: bool = True


def _cale(valoare: str) -> Path:
    cale = Path(valoare)
    return cale if cale.is_absolute() else (BACKEND_DIR / cale).resolve()


def incarca_setari() -> Setari:
    sursa = os.getenv("SURSA_DATE", "simulator").strip()
    if sursa not in ("simulator", "serial"):
        raise EroareConfig("SURSA_DATE trebuie sa fie 'simulator' sau 'serial'")

    db_path = Path(os.getenv("DB_PATH", "data/casa.db"))
    if str(db_path) != ":memory:" and not db_path.is_absolute():
        db_path = BACKEND_DIR / db_path

    return Setari(
        sursa_date=sursa,
        serial_url=os.getenv("SERIAL_URL", "socket://localhost:7000"),
        serial_baud=int(os.getenv("SERIAL_BAUD", "115200")),
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "8000")),
        db_path=db_path,
        # Cheia fizica (app/seif.py): cheia publica a casei (doar cripteaza) si secretul Pi-ului
        # (cu el se deschide fisierul de pe stick). Cheia privata sta DOAR pe stick.
        cheie_publica=_obligatoriu("CHEIE_PUBLICA"),
        secret_pi=_obligatoriu("SECRET_PI"),
        stick_cauta=tuple(
            str(_cale(m.strip())) for m in os.getenv("STICK_CAUTA", STICK_IMPLICIT).split(",") if m.strip()
        ),
        # Doar pentru datele criptate inainte de stick: se migreaza singure la pornire, apoi se poate sterge
        fernet_key=os.getenv("FERNET_KEY", "").strip(),
        # Doar pe laptop (teste): Administratie > „Scrie cheia pe stick” intr-un folder fara serie USB
        stick_fara_serie=os.getenv("STICK_FARA_SERIE", "0").strip() == "1",
        jwt_secret=_obligatoriu("JWT_SECRET"),
        # secret comun cu viziunea (antetul X-Cheie-Interna); gol = rutele /intern/* refuzate
        cheie_interna=(os.getenv("CHEIE_INTERNA") or os.getenv("INTERN_TOKEN") or "").strip(),
        viziune_url=os.getenv("VIZIUNE_URL", "http://127.0.0.1:8001").rstrip("/"),
        # Pe Pi: pe baterie, Pi-ul si display-ul merg pana la ~50% (atunci Arduino le taie alimentarea).
        # Oprire controlata inainte: sub OPRIRE_BATERIE_PCT sau, fara masurarea bateriei, dupa
        # OPRIRE_DUPA_S (Arduino taie la 10 minute, arduino/casa_arduino/config.h).
        oprire_la_pana=os.getenv("OPRIRE_LA_PANA", "0").strip() == "1",
        oprire_dupa_s=float(os.getenv("OPRIRE_DUPA_S", "480")),
        oprire_baterie_pct=int(os.getenv("OPRIRE_BATERIE_PCT", "55")),
        oprire_comanda=os.getenv("OPRIRE_COMANDA", "sudo shutdown -h now"),
        # Pi-ul e masterul: la conectare ii spune Arduino-ului ce sa faca singur daca Pi-ul cade
        watchdog_pi=os.getenv("WATCHDOG_PI", "1").strip() == "1",
        sursa_pi=os.getenv("SURSA_PI", "1").strip() == "1",
        jwt_expira_min=int(os.getenv("JWT_EXPIRA_MIN", "15")),
        login_max_incercari=int(os.getenv("LOGIN_MAX_INCERCARI", "5")),
        login_blocare_min=int(os.getenv("LOGIN_BLOCARE_MIN", "5")),
        camere=tuple(
            c.strip()
            for c in os.getenv("CAMERE", "hol,living,bucatarie,baie,dormitor").split(",")
            if c.strip()
        ),
        # Camere cu valori simulate pe langa placa reala (ex. doar bucataria e montata).
        # Campurile pe care placa le masoara deja in camera respectiva raman cele reale.
        camere_simulate=tuple(
            c.strip() for c in os.getenv("CAMERE_SIMULATE", "").split(",") if c.strip()
        ),
        # Senzorii placii mutati in alta camera, fara firmware nou: "bucatarie:living,hol:living"
        # = ce raporteaza placa din bucatarie si hol apare in living (living = camera reala la demo).
        muta_camere=dict(
            (a.strip(), b.strip())
            for a, _, b in (p.partition(":") for p in os.getenv("MUTA_CAMERE", "").split(","))
            if a.strip() and b.strip()
        ),
        # Interfata Anei, construita (npm run build -> out/). Backend-ul o serveste la "/".
        interfata_dir=_cale(os.getenv("INTERFATA_DIR", "../interfata/out")),
        # Pagini servite de alt server de pe Pi (ex. puntea de pe :3000) care cer API-ul. Gol = niciuna.
        cors_origini=tuple(o.strip() for o in os.getenv("CORS_ORIGINI", "").split(",") if o.strip()),
        # DEMO: ecranul de pe Pi se deblocheaza fara PIN (admin). Oprit implicit; se stinge inainte de juriu.
        demo_fara_pin=os.getenv("DEMO_FARA_PIN", "0").strip() == "1",
        telegram_bot_token=os.getenv("TELEGRAM_BOT_TOKEN", ""),
        telegram_chat_id=os.getenv("TELEGRAM_CHAT_ID", ""),
        spotify_client_id=os.getenv("SPOTIFY_CLIENT_ID", "").strip(),
        spotify_redirect_uri=os.getenv("SPOTIFY_REDIRECT_URI", "").strip(),
        vosk_model=str(_cale(os.getenv("VOSK_MODEL", "").strip())) if os.getenv("VOSK_MODEL", "").strip() else "",
        blocare_automata=os.getenv("BLOCARE_AUTOMATA", "1").strip() == "1",
        urmarire_din_miscare=os.getenv("URMARIRE_DIN_MISCARE", "1").strip() == "1",
        blocare_firewall=os.getenv("BLOCARE_FIREWALL", "0").strip() == "1",
        vapid_privat=os.getenv("VAPID_PRIVAT", "").strip(),
        # Apple cere un contact (mailto: sau https:) in semnatura; nu apare nicaieri pe telefon
        vapid_subiect=os.getenv("VAPID_SUBIECT", "").strip() or "mailto:admin@example.com",
    )


setari = incarca_setari()
