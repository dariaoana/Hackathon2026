"""Punctul de intrare al backend-ului.

Pornire (din folderul backend/):
    uvicorn app.main:app --reload
"""
from fastapi import FastAPI

from app.config import setari

app = FastAPI(title="Casa inteligentă - backend", version="0.1.0")


@app.get("/health")
def health():
    """Verificare rapidă că serverul rulează (folosită și de systemd/demo)."""
    return {
        "status": "ok",
        "sursa_date": setari.sursa_date,
        "camere": list(setari.camere),
    }
