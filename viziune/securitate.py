"""Cheia de criptare, token-urile JWT și cheia internă (secțiunea 10 din plan)."""
import hmac
import os
from pathlib import Path

from cryptography.fernet import Fernet
from jose import JWTError, jwt

import config


def incarca_fernet() -> Fernet:
    """Aceeași cheie ca backend-ul (/etc/casa/cheie.key, chmod 600, pas 10.6).
    Dacă lipsește (dezvoltare), se creează una nouă, cu avertisment."""
    cale: Path = config.CALE_CHEIE_FERNET
    if not cale.exists():
        print(f"[securitate] ATENȚIE: {cale} nu există, creez o cheie NOUĂ (doar pentru dezvoltare)")
        cale.parent.mkdir(parents=True, exist_ok=True)
        cale.write_bytes(Fernet.generate_key())
        try:
            os.chmod(cale, 0o600)
        except OSError:
            pass
    return Fernet(cale.read_bytes().strip())


def verifica_token(token: str, roluri_permise: tuple):
    """Întoarce dicționarul token-ului sau None. Fail closed: fără JWT_SECRET, nimic nu trece."""
    if not config.JWT_SECRET or not token:
        return None
    try:
        date = jwt.decode(token, config.JWT_SECRET, algorithms=["HS256"])
    except JWTError:
        return None
    return date if date.get("rol") in roluri_permise else None


def cheie_interna_ok(valoare: str) -> bool:
    if not config.CHEIE_INTERNA or not valoare:
        return False
    return hmac.compare_digest(valoare.encode(), config.CHEIE_INTERNA.encode())
