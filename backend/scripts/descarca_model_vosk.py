"""Descarca modelul Vosk romanesc (mic, ~45 MB) pentru comenzile vocale offline.

    python scripts/descarca_model_vosk.py

Apoi in backend/.env:   VOSK_MODEL=modele/vosk-model-small-ro-0.22
Comenzile vocale merg pe microfonul telefonului (butonul cu microfon din aplicatie, dupa PIN); Pi-ul nu are
nevoie de microfon. Se descarca o singura data; dupa aceea totul merge fara internet. Nu se trimite nimic de pe Pi.
"""
import sys
import urllib.request
import zipfile
from pathlib import Path

NUME = "vosk-model-small-ro-0.22"
URL = f"https://alphacephei.com/vosk/models/{NUME}.zip"
DESTINATIE = Path(__file__).resolve().parent.parent / "modele"


def main() -> int:
    if (DESTINATIE / NUME).is_dir():
        print(f"Modelul exista deja: {DESTINATIE / NUME}")
        return 0
    DESTINATIE.mkdir(exist_ok=True)
    arhiva = DESTINATIE / f"{NUME}.zip"
    print(f"Descarc {URL} ...")
    urllib.request.urlretrieve(URL, arhiva)
    with zipfile.ZipFile(arhiva) as z:
        z.extractall(DESTINATIE)
    arhiva.unlink()
    print(f"Gata: {DESTINATIE / NUME}\nAdauga in .env:  VOSK_MODEL=modele/{NUME}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
