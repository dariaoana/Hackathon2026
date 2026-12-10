"""Pregătește cheia fizică: un stick USB fără de care datele casei nu se pot citi.

Pe Raspberry Pi, cu stick-ul introdus (Raspberry Pi OS îl montează în /media/<utilizator>/<eticheta>):
    python scripts/genereaza_chei.py                                   # SECRET_PI, o singură dată
    python scripts/creeaza_stick.py /media/casa/STICK                  # cheia nouă a casei
    python scripts/creeaza_stick.py /media/casa/REZERVA --rezerva      # al doilea stick, aceeași cheie

Pe laptop, pentru teste (fără stick adevărat):
    python scripts/creeaza_stick.py data/stick_test --fara-serie
    și în .env: STICK_CAUTA=data/stick_test/casa-sigura.cheie

Ce face:
- generează perechea de chei a casei; scrie CHEIE_PUBLICA în backend/.env;
- pune cheia privată pe stick, criptată cu SECRET_PI și legată de numărul de serie al stick-ului
  (fișierul copiat pe alt stick nu merge);
- generează PAROLA DE RECUPERARE și o afișează O SINGURĂ DATĂ: scrieți-o pe hârtie și țineți-o
  în alt loc decât stick-ul. Cu ea, adminul deschide datele de pe ecranul casei dacă stick-ul
  se pierde și face o cheie nouă (pagina Administrație);
- cheia privată NU se scrie nicăieri altundeva (în baza de date stă doar criptată cu parola de
  recuperare, prin Argon2id). Fără stick și fără parolă datele se pierd.

--rezerva: cere stick-ul principal introdus (citește cheia de pe el) și scrie aceeași cheie pe
al doilea stick, legată de seria lui.
"""
from __future__ import annotations

import argparse
import glob
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.db import publica_salvata, scrie_cheia_casei  # noqa: E402
from app.seif import (  # noqa: E402
    NUME_FISIER_STICK, EroareStick, Seif, citeste_fisier_stick, continut_fisier_stick, genereaza_pereche,
    genereaza_parola_recuperare, invelire_recuperare, serie_stick,
)

ENV = BACKEND_DIR / ".env"


def citeste_env() -> dict[str, str]:
    valori = {}
    if ENV.exists():
        for linie in ENV.read_text(encoding="utf-8").splitlines():
            cheie, egal, valoare = linie.partition("=")
            if egal and not cheie.strip().startswith("#"):
                valori[cheie.strip()] = valoare.strip()
    return valori


def scrie_in_env(cheie: str, valoare: str) -> None:
    linii = ENV.read_text(encoding="utf-8").splitlines() if ENV.exists() else []
    for i, linie in enumerate(linii):
        if linie.partition("=")[0].strip() == cheie:
            linii[i] = f"{cheie}={valoare}"
            break
    else:
        linii.append(f"{cheie}={valoare}")
    ENV.write_text("\n".join(linii) + "\n", encoding="utf-8")


def cale_db(env: dict[str, str]) -> Path:
    cale = Path(env.get("DB_PATH") or "data/casa.db")
    return cale if cale.is_absolute() else BACKEND_DIR / cale


def scrie_pe_stick(folder: Path, continut: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    tinta = folder / NUME_FISIER_STICK
    temporar = tinta.with_suffix(".tmp")
    temporar.write_text(continut, encoding="utf-8")
    os.replace(temporar, tinta)
    try:
        os.chmod(tinta, 0o600)  # pe FAT32 nu are efect; contează pe ext4
    except OSError:
        pass
    if hasattr(os, "sync"):
        os.sync()  # totul scris pe stick înainte să fie scos
    return tinta


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("folder", type=Path, help="folderul stick-ului (unde e montat)")
    p.add_argument("--rezerva", action="store_true", help="copie a cheii existente pe al doilea stick")
    p.add_argument("--principal", help="unde e stick-ul principal (implicit: STICK_CAUTA din .env)")
    p.add_argument("--fara-serie", action="store_true", help="nu lega de seria stick-ului (doar pentru teste)")
    p.add_argument("--forteaza", action="store_true", help="înlocuiește cheia casei (datele vechi se pierd!)")
    a = p.parse_args()

    env = citeste_env()
    secret_pi = env.get("SECRET_PI")
    if not secret_pi:
        print("Lipsește SECRET_PI din backend/.env. Rulează întâi: python scripts/genereaza_chei.py")
        return 1

    folder = a.folder if a.folder.is_absolute() else (Path.cwd() / a.folder)
    serie = None if a.fara_serie else serie_stick(folder / NUME_FISIER_STICK)
    if serie is None and not a.fara_serie:
        print("Nu pot citi numărul de serie al stick-ului din", folder)
        print("Verifică: e montat? (lsblk). Doar pentru teste pe laptop: --fara-serie")
        return 1

    if a.rezerva:
        modele = [a.principal] if a.principal else (env.get("STICK_CAUTA") or "").split(",")
        privata = None
        for model in filter(None, (m.strip() for m in modele)):
            cale_model = model if Path(model).is_absolute() else str(BACKEND_DIR / model)
            for cale in map(Path, glob.glob(cale_model)):
                if cale.parent.resolve() == folder.resolve():
                    continue
                try:
                    privata = citeste_fisier_stick(cale, secret_pi, serie_stick(cale))
                    break
                except EroareStick as e:
                    print(f"  {cale}: {e}")
            if privata:
                break
        if privata is None:
            print("Stick-ul principal nu e introdus sau nu e al acestei case.")
            return 1
        # verificare: e cheia ACTUALĂ a casei? (după o „cheie nouă” din Administrație, cea din baza de date)
        Seif(publica_salvata(cale_db(env)) or env["CHEIE_PUBLICA"]).deblocheaza(privata)
        tinta = scrie_pe_stick(folder, continut_fisier_stick(privata, secret_pi, serie))
        print(f"Stick de rezervă gata: {tinta}" + (f" (serie {serie})" if serie else ""))
        return 0

    if env.get("CHEIE_PUBLICA") and not a.forteaza:
        print("Casa are deja o cheie (CHEIE_PUBLICA în .env). Pentru încă un stick: --rezerva.")
        print("O cheie nouă face datele existente imposibil de citit. Doar dacă știi ce faci: --forteaza")
        return 1

    if not env.get("JWT_SECRET"):
        print("Lipsește JWT_SECRET din backend/.env. Rulează întâi: python scripts/genereaza_chei.py")
        return 1

    privata, publica = genereaza_pereche()
    parola = genereaza_parola_recuperare()
    tinta = scrie_pe_stick(folder, continut_fisier_stick(privata, secret_pi, serie))
    scrie_in_env("CHEIE_PUBLICA", publica)
    scrie_cheia_casei(cale_db(env), env["JWT_SECRET"], publica, invelire_recuperare(privata, parola))
    del privata
    print(f"Cheia fizică e gata: {tinta}" + (f" (legată de stick-ul cu seria {serie})" if serie else ""))
    print("CHEIE_PUBLICA scrisă în backend/.env.")
    print()
    print("  PAROLA DE RECUPERARE:   " + parola)
    print()
    print("Scrie-o pe hârtie ACUM și ține-o în alt loc decât stick-ul. Nu se mai afișează niciodată.")
    print("Dacă stick-ul se pierde: Administrație (pe ecranul casei, cont de admin) > parola > cheie nouă.")
    print("ACUM: fă stick-ul de rezervă (--rezerva) și ține-l în alt loc. Fără stick datele se pierd.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
