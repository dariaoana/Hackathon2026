"""Adaugă un locatar direct în baza de date (de ex. primul admin, care nu se poate crea din API).

    python scripts/adauga_locatar.py --nume Maria --rol admin --pin 2222
    python scripts/adauga_locatar.py --nume Ion --rol locatar --pin 1111 --categorii varstnic --varsta 78
    python scripts/adauga_locatar.py --demo      # Ion (locatar, vârstnic) + Maria (admin), pentru demo
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import incarca_setari  # noqa: E402
from app.criptare import Criptor  # noqa: E402
from app.db import BazaDate, EroareDate  # noqa: E402

DEMO = [
    dict(nume="Ion", rol="locatar", pin="1111", categorii=["varstnic"], varsta=78,
         date_medicale={"afectiuni": ["hipertensiune"], "medicatie": ["enalapril"]},
         contact_urgenta={"nume": "Maria", "telefon": "+40 700 000 000"}),
    dict(nume="Maria", rol="admin", pin="2222"),
]


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--nume")
    p.add_argument("--rol", choices=["admin", "locatar", "vizitator"])
    p.add_argument("--pin")
    p.add_argument("--categorii", default="", help="separate prin virgulă, ex. varstnic,astm")
    p.add_argument("--varsta", type=int)
    p.add_argument("--demo", action="store_true")
    a = p.parse_args()

    setari = incarca_setari()
    db = BazaDate(setari.db_path, Criptor(setari.fernet_key), secret_pin=setari.jwt_secret)
    persoane = DEMO if a.demo else [dict(nume=a.nume, rol=a.rol, pin=a.pin, categorii=a.categorii, varsta=a.varsta)]
    if not a.demo and not (a.nume and a.rol):
        p.error("--nume și --rol sunt obligatorii (sau folosește --demo)")

    for persoana in persoane:
        try:
            lid = db.adauga_locatar(**persoana)
            print(f"Adăugat: {persoana['nume']} ({persoana['rol']}), id {lid}")
        except EroareDate as e:
            print(f"Nu am adăugat {persoana['nume']}: {e}")
    db.inchide()
    return 0


if __name__ == "__main__":
    sys.exit(main())
