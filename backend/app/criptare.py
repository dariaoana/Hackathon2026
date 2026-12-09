"""Criptarea câmpurilor sensibile cu Fernet (AES-128-CBC + HMAC-SHA256) (2.11).

Se criptează: datele medicale, contactul de urgență, embedding-urile fețelor.
Cheia stă doar în .env (FERNET_KEY); fără ea, baza de date furată e inutilizabilă.
"""
from __future__ import annotations

import json

from cryptography.fernet import Fernet, InvalidToken


class EroareCriptare(Exception):
    pass


class Criptor:
    def __init__(self, cheie: str | bytes):
        self._fernet = Fernet(cheie)

    def cripteaza(self, valoare) -> bytes | None:
        """Orice valoare JSON (dict, listă, text) -> octeți criptați. None rămâne None."""
        if valoare is None:
            return None
        text = json.dumps(valoare, ensure_ascii=False, separators=(",", ":"))
        return self._fernet.encrypt(text.encode("utf-8"))

    def decripteaza(self, date: bytes | None):
        if date is None:
            return None
        try:
            return json.loads(self._fernet.decrypt(date).decode("utf-8"))
        except InvalidToken:
            # Cheie greșită sau date modificate. Nu spunem nimic despre conținut.
            raise EroareCriptare("Datele nu pot fi decriptate (cheie greșită sau date modificate)") from None
