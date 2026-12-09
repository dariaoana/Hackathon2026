"""Creează backend/.env din .env.example și completează secretele lipsă.

Rulează o singură dată pe fiecare mașină (laptop, Pi):
    python scripts/genereaza_chei.py

Nu suprascrie secretele existente: dacă FERNET_KEY ar fi schimbată,
datele deja criptate din baza de date nu s-ar mai putea citi.
"""
import secrets
import sys
from pathlib import Path

from cryptography.fernet import Fernet

BACKEND_DIR = Path(__file__).resolve().parent.parent
EXEMPLU = BACKEND_DIR / ".env.example"
ENV = BACKEND_DIR / ".env"

GENERATOARE = {
    "FERNET_KEY": lambda: Fernet.generate_key().decode(),
    "JWT_SECRET": lambda: secrets.token_urlsafe(48),
    "CHEIE_INTERNA": lambda: secrets.token_urlsafe(32),
}


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # diacritice în consola Windows
    sursa = ENV if ENV.exists() else EXEMPLU
    linii = sursa.read_text(encoding="utf-8").splitlines()

    generate = []
    rezultat = []
    for linie in linii:
        cheie, egal, valoare = linie.partition("=")
        cheie = cheie.strip()
        if egal and cheie in GENERATOARE and not valoare.strip():
            linie = f"{cheie}={GENERATOARE[cheie]()}"
            generate.append(cheie)
        rezultat.append(linie)

    ENV.write_text("\n".join(rezultat) + "\n", encoding="utf-8")

    if generate:
        print(f"Generat în {ENV}: {', '.join(generate)}")
    else:
        print(f"{ENV} are deja toate secretele; nimic schimbat.")
    print("ATENȚIE: fă o copie a FERNET_KEY într-un loc sigur (fără ea, datele criptate se pierd).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
