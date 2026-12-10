"""Adaugă un locatar direct în baza de date (de ex. primul admin, care nu se poate crea din API).

    python scripts/adauga_locatar.py --nume Maria --rol admin --pin 222222
    python scripts/adauga_locatar.py --nume Ion --rol locatar --pin 111111 --categorii varstnic --varsta 78
    python scripts/adauga_locatar.py --nume Ion --rol locatar --pin 111111 --cartela 04A1B2C3
    python scripts/adauga_locatar.py --tehnic --nume "Cartela casa" --cartela 136F9BFA
        # cont tehnic: cartela deschide ușa, dar „persoana” nu apare în listă, pe plan sau în reguli
    python scripts/adauga_locatar.py --demo      # Ion (locatar, vârstnic, cartela 04A1B2C3) + Maria (admin)

Cu --demo, `python -m simulator.arduino_fals --cartela 04A1B2C3` deschide ușa la sonerie.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import incarca_setari  # noqa: E402
from app.db import CONT_TEHNIC, BazaDate, EroareDate  # noqa: E402
from app.seif import Seif  # noqa: E402

CARTELA_DEMO = "04A1B2C3"
DEMO = [
    dict(nume="Ion", cartela=CARTELA_DEMO, rol="locatar", pin="111111", categorii=["varstnic"], varsta=78,
         date_medicale={"afectiuni": ["hipertensiune"], "medicatie": ["enalapril"]},
         contact_urgenta={"nume": "Maria", "telefon": "+40 700 000 000"}),
    dict(nume="Maria", rol="admin", pin="222222"),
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
    p.add_argument("--cartela", help="UID-ul cartelei RFID, în hex (ex. 04A1B2C3)")
    p.add_argument("--tehnic", action="store_true",
                   help="cont tehnic pentru o cartelă de casă (rol locatar, fără PIN, invizibil în aplicație)")
    p.add_argument("--demo", action="store_true")
    a = p.parse_args()

    setari = incarca_setari()
    # doar scrie: merge și fără stick (cheia publică ajunge pentru criptare)
    db = BazaDate(setari.db_path, Seif(setari.cheie_publica, setari.fernet_key or None), secret_pin=setari.jwt_secret)
    if a.tehnic:
        if not (a.nume and a.cartela):
            p.error("--tehnic cere --nume și --cartela")
        a.rol, a.pin, a.categorii = "locatar", None, CONT_TEHNIC
    persoane = DEMO if a.demo else [dict(nume=a.nume, rol=a.rol, pin=a.pin, categorii=a.categorii, varsta=a.varsta,
                                          cartela=a.cartela)]
    if not a.demo and not (a.nume and a.rol):
        p.error("--nume și --rol sunt obligatorii (sau folosește --demo)")

    for persoana in persoane:
        persoana = dict(persoana)
        cartela = persoana.pop("cartela", None)
        try:
            lid = db.adauga_locatar(**persoana)
            print(f"Adăugat: {persoana['nume']} ({persoana['rol']}), id {lid}")
            if cartela:
                db.adauga_cartela(lid, cartela)
                print("  + cartelă RFID")
        except EroareDate as e:
            print(f"Nu am adăugat {persoana['nume']}: {e}")
    db.inchide()
    return 0


if __name__ == "__main__":
    sys.exit(main())
