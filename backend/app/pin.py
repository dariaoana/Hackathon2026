"""PIN-uri: hash Argon2 pentru verificare + amprenta HMAC pentru cautare rapida.

De ce doua:
- Argon2 e lent intentionat (anti forta bruta), deci nu putem verifica un PIN
  contra tuturor locatarilor la fiecare login pe un Raspberry Pi.
- Amprenta HMAC (cu o cheie secreta din .env) gaseste instant randul potrivit
  si garanteaza ca PIN-urile sunt unice; apoi Argon2 confirma.
Fara cheia secreta, amprenta nu poate fi folosita pentru a ghici PIN-ul.
"""
from __future__ import annotations

import hashlib
import hmac

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()  # parametrii impliciti recomandati (Argon2id)


LUNGIME_PIN = 6   # 1 000 000 de combinatii: cu blocarea dupa 5 greseli, forta bruta nu are sanse


def valideaza_pin(pin: str) -> str:
    pin = str(pin).strip()
    if not (pin.isascii() and pin.isdigit()) or len(pin) != LUNGIME_PIN:
        raise ValueError(f"PIN-ul trebuie sa aiba exact {LUNGIME_PIN} cifre")
    return pin


def hash_pin(pin: str) -> str:
    return _hasher.hash(valideaza_pin(pin))


def verifica_pin(pin: str, hash_salvat: str) -> bool:
    try:
        return _hasher.verify(hash_salvat, str(pin).strip())
    except (VerificationError, InvalidHashError):
        return False


def amprenta_pin(pin: str, secret: str) -> str:
    cheie = hashlib.sha256(b"amprenta-pin|" + secret.encode()).digest()
    return hmac.new(cheie, str(pin).strip().encode(), hashlib.sha256).hexdigest()
