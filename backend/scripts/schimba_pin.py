"""PIN nou (exact 6 cifre) pentru un cont existent. Merge și fără stick (PIN-ul nu e criptat, e hash Argon2).

    python scripts/schimba_pin.py --lista             # id, rol (numele doar cu stick-ul introdus)
    python scripts/schimba_pin.py 1 482913            # contul #1 primește PIN-ul 482913

Pe Pi, backend-ul poate rămâne pornit (baza e în modul WAL).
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
    p.add_argument("pin", nargs="?", help="PIN-ul nou, exact 6 cifre")
    p.add_argument("--lista", action="store_true", help="arată conturile")
    a = p.parse_args()
    setari = incarca_setari()

    if a.lista:
        con = sqlite3.connect(f"file:{setari.db_path}?mode=ro", uri=True)
        for id_, rol, are_pin in con.execute("SELECT id, rol, pin_hash IS NOT NULL FROM locatari ORDER BY id"):
            print(f"#{id_}  {rol:<10} {'are PIN' if are_pin else 'fără PIN'}")
        return 0
    if a.id is None or a.pin is None:
        p.error("dă id-ul și PIN-ul nou (sau --lista)")

    db = BazaDate(setari.db_path, Seif(setari.cheie_publica, setari.fernet_key or None), secret_pin=setari.jwt_secret)
    try:
        db.schimba_pin(a.id, a.pin)
    except EroareDate as e:
        print(f"Eroare: {e}")
        return 1
    finally:
        db.inchide()
    print(f"Contul #{a.id} are PIN nou.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
