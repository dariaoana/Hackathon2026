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
            "Rulează: python scripts/genereaza_chei.py"
        )
    return valoare


@dataclass(frozen=True)
class Setari:
    sursa_date: str
    serial_url: str
    serial_baud: int
    host: str
    port: int
    db_path: Path
    fernet_key: str
    jwt_secret: str
    intern_token: str
    viziune_url: str
    jwt_expira_min: int
    login_max_incercari: int
    login_blocare_min: int
    camere: tuple[str, ...]
    telegram_bot_token: str
    telegram_chat_id: str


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
        fernet_key=_obligatoriu("FERNET_KEY"),
        jwt_secret=_obligatoriu("JWT_SECRET"),
        intern_token=os.getenv("INTERN_TOKEN", "").strip(),  # gol = rutele /intern/* dezactivate
        viziune_url=os.getenv("VIZIUNE_URL", "http://127.0.0.1:8100").rstrip("/"),
        jwt_expira_min=int(os.getenv("JWT_EXPIRA_MIN", "15")),
        login_max_incercari=int(os.getenv("LOGIN_MAX_INCERCARI", "5")),
        login_blocare_min=int(os.getenv("LOGIN_BLOCARE_MIN", "5")),
        camere=tuple(
            c.strip()
            for c in os.getenv("CAMERE", "hol,living,bucatarie,baie,dormitor").split(",")
            if c.strip()
        ),
        telegram_bot_token=os.getenv("TELEGRAM_BOT_TOKEN", ""),
        telegram_chat_id=os.getenv("TELEGRAM_CHAT_ID", ""),
    )


setari = incarca_setari()
