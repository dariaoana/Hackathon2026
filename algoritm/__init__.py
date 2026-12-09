"""Inteligența casei: profiluri de risc + motorul de reguli (Persoana 3).

Utilizare minimă (Persoana 2, în backend):
    from algoritm import MotorReguli, Config
    motor = MotorReguli(Config(), locatari=[{"id": 3, "nume": "Ion", "categorii": ["varstnic"]}])
    for mesaj in motor.analizeaza(citire_de_la_arduino):
        ...  # "comanda" -> serial, "escaladare" -> telefon, restul -> WebSocket

Detalii: algoritm/README.md
"""
from .config import Config
from .motor import MotorReguli, desparte_citire, nivel_din_scor
from .profiluri import (CATEGORII, PROFIL_BAZA, Profil, combina_profile,
                        descrie_profil, genereaza_profil)

__all__ = ["Config", "MotorReguli", "desparte_citire", "nivel_din_scor", "CATEGORII",
           "PROFIL_BAZA", "Profil", "combina_profile", "descrie_profil", "genereaza_profil"]
