"""Cheia VAPID pentru notificarile pe telefon (Web Push). Ruleaza o data, pe Pi:

    python scripts/genereaza_vapid.py

Adauga VAPID_PRIVAT in backend/.env (daca nu exista deja) si reporneste backend-ul.
Cheia sta DOAR in .env (niciodata pe GitHub). Daca o schimbi, telefoanele trebuie sa
activeze din nou notificarile (abonamentele vechi sunt legate de cheia veche).
Optional, in .env: VAPID_SUBIECT=mailto:adresa-ta@... (contactul cerut de Apple / Google).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.notificari import genereaza_cheie_vapid  # noqa: E402

ENV = Path(__file__).resolve().parent.parent / ".env"


def main() -> None:
    text = ENV.read_text(encoding="utf-8") if ENV.exists() else ""
    if any(r.strip().startswith("VAPID_PRIVAT=") and r.split("=", 1)[1].strip() for r in text.splitlines()):
        print("VAPID_PRIVAT exista deja in .env: nu o schimb (telefoanele abonate ar trebui reabonate).")
        return
    linie = f"VAPID_PRIVAT={genereaza_cheie_vapid()}\n"
    with ENV.open("a", encoding="utf-8") as f:
        if text and not text.endswith("\n"):
            f.write("\n")
        f.write("# Notificari pe telefon (Web Push), scripts/genereaza_vapid.py\n" + linie)
    print("Am adaugat VAPID_PRIVAT in backend/.env. Reporneste backend-ul (sudo systemctl restart backend).")


if __name__ == "__main__":
    main()
