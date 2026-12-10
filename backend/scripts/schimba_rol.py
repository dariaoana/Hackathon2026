"""Rol nou pentru un cont existent (admin / locatar / vizitator). Merge și fără stick (rolul e în clar).

    python scripts/schimba_rol.py --lista             # id, rol
    python scripts/schimba_rol.py 2 locatar           # contul #2 devine locatar

Casa nu rămâne fără administrator: ultimul admin nu poate fi retrogradat.
Tokenurile deja date țin rolul vechi până expiră (15 minute); reporniți backend-ul ca să se aplice imediat.
"""
from __future__ import annotations

import argparse
import sqlite3
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import incarca_setari  # noqa: E402
from app.db import BazaDate, EroareDate  # noqa: E402
from app.seif import Seif  # noqa: E402


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("id", nargs="?", type=int, help="id-ul contului")
    p.add_argument("rol", nargs="?", choices=["admin", "locatar", "vizitator"])
    p.add_argument("--lista", action="store_true", help="arată conturile")
    a = p.parse_args()
    setari = incarca_setari()

    if a.lista:
        con = sqlite3.connect(f"file:{setari.db_path}?mode=ro", uri=True)
        for id_, rol in con.execute("SELECT id, rol FROM locatari ORDER BY id"):
            print(f"#{id_}  {rol}")
        return 0
    if a.id is None or a.rol is None:
        p.error("dă id-ul și rolul nou (sau --lista)")

    db = BazaDate(setari.db_path, Seif(setari.cheie_publica, setari.fernet_key or None), secret_pin=setari.jwt_secret)
    try:
        db.schimba_rol(a.id, a.rol)
    except EroareDate as e:
        print(f"Nu am schimbat rolul: {e}")
        return 1
    finally:
        db.inchide()
    print(f"Contul #{a.id} are acum rolul {a.rol}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
