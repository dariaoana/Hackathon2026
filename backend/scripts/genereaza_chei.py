"""Creează backend/.env din .env.example și completează secretele lipsă.

Rulează o singură dată pe fiecare mașină (laptop, Pi):
    python scripts/genereaza_chei.py

Nu suprascrie secretele existente: dacă SECRET_PI ar fi schimbat, stick-ul cu
cheia nu s-ar mai putea deschide și datele criptate s-ar pierde.

Cheia datelor (CHEIE_PUBLICA + cheia privată de pe stick) o face scripts/creeaza_stick.py.
"""
import secrets
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.seif import genereaza_secret_pi  # noqa: E402
EXEMPLU = BACKEND_DIR / ".env.example"
ENV = BACKEND_DIR / ".env"

GENERATOARE = {
    "SECRET_PI": genereaza_secret_pi,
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
    # .env vechi (de dinainte de un secret nou, ex. SECRET_PI): secretul lipsă se adaugă la final
    prezente = {l.partition("=")[0].strip() for l in rezultat if "=" in l}
    for cheie, genereaza in GENERATOARE.items():
        if cheie not in prezente:
            rezultat.append(f"{cheie}={genereaza()}")
            generate.append(cheie)

    ENV.write_text("\n".join(rezultat) + "\n", encoding="utf-8")

    if generate:
        print(f"Generat în {ENV}: {', '.join(generate)}")
    else:
        print(f"{ENV} are deja toate secretele; nimic schimbat.")
    print("Pasul următor: python scripts/creeaza_stick.py <folderul stick-ului>  (cheia fizică)")
    print("ATENȚIE: SECRET_PI + stick-ul deschid datele. Fă și un stick de rezervă (--rezerva).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
