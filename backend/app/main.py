"""Punctul de intrare al backend-ului.

Pornire (din folderul backend/):
    python -m simulator.arduino_fals          # în alt terminal, dacă nu ai placa
    uvicorn app.main:app --reload
"""
import logging
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import setari
from app.serial_arduino import CititorSerial
from app.stare import StareLive

if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")  # diacritice corecte în consola Windows
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s", datefmt="%H:%M:%S")

stare = StareLive()
cititor = CititorSerial(setari.serial_url, setari.serial_baud, la_mesaj=stare.actualizeaza)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    cititor.porneste()
    yield
    cititor.opreste()


app = FastAPI(title="Casa inteligentă - backend", version="0.1.0", lifespan=lifespan)


@app.get("/health")
def health():
    """Verificare rapidă că serverul rulează (folosită și de systemd/demo)."""
    return {
        "status": "ok",
        "sursa_date": setari.sursa_date,
        "camere": list(setari.camere),
        "arduino_conectat": cititor.conectat,
    }


# TODO pasul 6: rută protejată, doar admin
@app.get("/diagnostic/serial")
def diagnostic_serial():
    """Starea legăturii cu Arduino: mesaje primite, pierdute, invalide, reconectări."""
    return {
        "url": setari.serial_url,
        "conectat": cititor.conectat,
        "statistici": cititor.stat.ca_dict(),
        "camere": stare.camere(),
        "evenimente_recente": stare.evenimente()[-10:],
    }
