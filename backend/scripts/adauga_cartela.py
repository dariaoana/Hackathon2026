"""Atașează o cartelă RFID unui locatar care există deja (fără să creeze o persoană nouă).

    python scripts/adauga_cartela.py --listeaza                      # id, nume, rol (cere stick-ul)
    python scripts/adauga_cartela.py --id 2 --cartela 136F9BFA       # cartela devine a locatarului 2
    python scripts/adauga_cartela.py --id 2 --cartela 136F9BFA --inlocuieste   # șterge întâi cartelele lui

Cartela deschide ușa doar pentru roluri `locatar` sau `admin`. UID-ul nu se salvează, doar o amprentă.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import incarca_setari  # noqa: E402
from app.db import BazaDate, EroareDate  # noqa: E402
from app.seif import Seif  # noqa: E402


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--listeaza", action="store_true", help="arată locatarii (id, nume, rol)")
    p.add_argument("--id", type=int, help="id-ul locatarului")
    p.add_argument("--cartela", help="UID-ul cartelei, în hex (ex. 136F9BFA)")
    p.add_argument("--inlocuieste", action="store_true", help="șterge întâi cartelele deja înregistrate ale locatarului")
    a = p.parse_args()
    if not a.listeaza and not (a.id and a.cartela):
        p.error("dă --listeaza sau --id și --cartela")

    setari = incarca_setari()
    db = BazaDate(setari.db_path, Seif(setari.cheie_publica, setari.fernet_key or None), secret_pin=setari.jwt_secret)
    try:
        if a.listeaza:
            for l in db.lista_locatari():
                print(f"{l['id']:>3}  {l['nume']}  ({l['rol']})  cartelă: {'da' if l.get('are_cartela') else 'nu'}")
            return 0
        if db.locatar(a.id) is None:
            print(f"Nu există locatarul cu id {a.id}. Folosește --listeaza.")
            return 1
        if a.inlocuieste:
            print(f"Cartele șterse: {db.sterge_cartele(a.id)}")
        try:
            db.adauga_cartela(a.id, a.cartela)
        except EroareDate as e:
            print(f"Nu am adăugat cartela: {e}")
            return 1
        print(f"Cartela e acum a locatarului {a.id}.")
        return 0
    finally:
        db.inchide()


if __name__ == "__main__":
    sys.exit(main())
