"""Configurația aplicației, citită din backend/.env.

Toate celelalte module importă `setari` de aici; nimeni nu citește
os.environ direct și niciun secret nu stă în cod.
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
            f"Lipsește {nume} din backend/.env. "
            "Rulează: python scripts/genereaza_chei.py, apoi python scripts/creeaza_stick.py <stick>"
        )
    return valoare


# Unde montează Raspberry Pi OS stick-urile USB
STICK_IMPLICIT = "/media/*/*/casa-sigura.cheie,/run/media/*/*/casa-sigura.cheie,/mnt/*/casa-sigura.cheie"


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


def _cale(valoare: str) -> Path:
    cale = Path(valoare)
    return cale if cale.is_absolute() else (BACKEND_DIR / cale).resolve()


def incarca_setari() -> Setari:
    sursa = os.getenv("SURSA_DATE", "simulator").strip()
    if sursa not in ("simulator", "serial"):
        raise EroareConfig("SURSA_DATE trebuie să fie 'simulator' sau 'serial'")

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
        # Cheia fizică (app/seif.py): cheia publică a casei (doar criptează) și secretul Pi-ului
        # (cu el se deschide fișierul de pe stick). Cheia privată stă DOAR pe stick.
        cheie_publica=_obligatoriu("CHEIE_PUBLICA"),
        secret_pi=_obligatoriu("SECRET_PI"),
        stick_cauta=tuple(
            str(_cale(m.strip())) for m in os.getenv("STICK_CAUTA", STICK_IMPLICIT).split(",") if m.strip()
        ),
        # Doar pentru datele criptate înainte de stick: se migrează singure la pornire, apoi se poate șterge
        fernet_key=os.getenv("FERNET_KEY", "").strip(),
        # Doar pe laptop (teste): Administrație > „Scrie cheia pe stick” într-un folder fără serie USB
        stick_fara_serie=os.getenv("STICK_FARA_SERIE", "0").strip() == "1",
        jwt_secret=_obligatoriu("JWT_SECRET"),
        # secret comun cu viziunea (antetul X-Cheie-Interna); gol = rutele /intern/* refuzate
        cheie_interna=(os.getenv("CHEIE_INTERNA") or os.getenv("INTERN_TOKEN") or "").strip(),
        viziune_url=os.getenv("VIZIUNE_URL", "http://127.0.0.1:8001").rstrip("/"),
        # Pe Pi: pe baterie, Pi-ul și display-ul merg până la ~50% (atunci Arduino le taie alimentarea).
        # Oprire controlată înainte: sub OPRIRE_BATERIE_PCT sau, fără măsurarea bateriei, după
        # OPRIRE_DUPA_S (Arduino taie la 10 minute, arduino/casa_arduino/config.h).
        oprire_la_pana=os.getenv("OPRIRE_LA_PANA", "0").strip() == "1",
        oprire_dupa_s=float(os.getenv("OPRIRE_DUPA_S", "480")),
        oprire_baterie_pct=int(os.getenv("OPRIRE_BATERIE_PCT", "55")),
        oprire_comanda=os.getenv("OPRIRE_COMANDA", "sudo shutdown -h now"),
        # Pi-ul e masterul: la conectare îi spune Arduino-ului ce să facă singur dacă Pi-ul cade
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
        # Camere cu valori simulate pe lângă placa reală (ex. doar bucătăria e montată).
        # Câmpurile pe care placa le măsoară deja în camera respectivă rămân cele reale.
        camere_simulate=tuple(
            c.strip() for c in os.getenv("CAMERE_SIMULATE", "").split(",") if c.strip()
        ),
        # Senzorii plăcii mutați în altă cameră, fără firmware nou: "bucatarie:living,hol:living"
        # = ce raportează placa din bucătărie și hol apare în living (living = camera reală la demo).
        muta_camere=dict(
            (a.strip(), b.strip())
            for a, _, b in (p.partition(":") for p in os.getenv("MUTA_CAMERE", "").split(","))
            if a.strip() and b.strip()
        ),
        # Interfața Anei, construită (npm run build -> out/). Backend-ul o servește la "/".
        interfata_dir=_cale(os.getenv("INTERFATA_DIR", "../interfata/out")),
        # Pagini servite de alt server de pe Pi (ex. puntea de pe :3000) care cer API-ul. Gol = niciuna.
        cors_origini=tuple(o.strip() for o in os.getenv("CORS_ORIGINI", "").split(",") if o.strip()),
        # DEMO: ecranul de pe Pi se deblochează fără PIN (admin). Oprit implicit; se stinge înainte de juriu.
        demo_fara_pin=os.getenv("DEMO_FARA_PIN", "0").strip() == "1",
        telegram_bot_token=os.getenv("TELEGRAM_BOT_TOKEN", ""),
        telegram_chat_id=os.getenv("TELEGRAM_CHAT_ID", ""),
        spotify_client_id=os.getenv("SPOTIFY_CLIENT_ID", "").strip(),
        spotify_redirect_uri=os.getenv("SPOTIFY_REDIRECT_URI", "").strip(),
    )


setari = incarca_setari()
