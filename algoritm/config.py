"""Configurarea centrala a motorului de reguli (Persoana 3).

Tot ce poate fi ajustat dupa testele reale sta AICI, nu in cod.
Persoana 1 completeaza valorile de calibrare MQ (pasul 1.5) fie direct aici,
fie intr-un fisier JSON incarcat cu Config.din_json("config.json").

Toate duratele sunt in SECUNDE REALE. In MOD_DEMO ele sunt comprimate automat
(1 minut real = 2 secunde in demo; baia: 15 min -> 30 s), vezi Config.durata().
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field, fields
from typing import Optional, Tuple


def _env_demo() -> bool:
    # Implicit ACTIV pe durata hackathonului. Pentru productie: CASA_MOD_DEMO=0
    return os.environ.get("CASA_MOD_DEMO", "1") == "1"


@dataclass
class Config:
    mod_demo: bool = field(default_factory=_env_demo)

    # ID-urile camerelor - fixate la Pasul 0, NU se schimba
    camere: Tuple[str, ...] = ("hol", "living", "bucatarie", "baie", "dormitor")

    # --- Calibrare senzori MQ (valori brute ADC 0-1023, de la Persoana 1) ---
    # baza = media in aer curat dupa incalzire; prag = baza + 150 (pasul 1.5)
    gaz_baza: float = 150.0   # MQ-2
    gaz_prag: float = 300.0
    co_baza: float = 100.0    # MQ-7
    co_prag: float = 250.0
    aer_baza: float = 150.0   # MQ-135
    aer_prag: float = 350.0
    # senzori digitali (sau analogici, daca Persoana 1 trimite valoarea bruta)
    prag_flacara: float = 1.0  # 1 = flacara detectata
    prag_apa: float = 1.0      # 1 = apa detectata
    prag_pat: float = 1.0      # 1 = persoana in pat (FSR apasat)

    # --- Anti-alarma falsa (3.10) ---
    citiri_consecutive: int = 3

    # --- Intervale orare (ora locala, [start, sfarsit)) ---
    ore_zi: Tuple[int, int] = (7, 22)              # inactivitatea „de zi”
    ore_somn: Tuple[int, int] = (22, 7)            # imobilizat: pat gol = urgenta
    ore_iesire_noapte: Tuple[int, int] = (23, 6)   # iesire din casa noaptea
    ora_fortata: Optional[int] = None              # demo: forteaza ora (ex. 2 = noapte)

    # --- Timpi (secunde reale) ---
    offline_s: float = 10.0          # 9.2: lipsa date Arduino -> SENZORI OFFLINE
    offline_camera_s: float = 30.0   # o camera anume nu mai raporteaza
    factor_offline_standby: float = 3.0  # in standby Arduino citeste la 10 s
    pat_gol_s: float = 60.0          # debounce: patul gol de cel putin atat
    escalare_s: float = 120.0        # 3.8: urgenta neconfirmata -> contact urgenta
    escalare_demo_s: float = 30.0
    buzzer_scurt_s: float = 1.0      # nivel „atentie” = bip scurt

    # --- MOD_DEMO: comprimarea timpului ---
    demo_factor: float = 30.0
    demo_min_s: float = 5.0

    # --- Relee (numerotarea din arduino/casa_arduino/config.h: 1 ventilator, 2 lumini, 3 Pi, 4 valva) ---
    releu_ventilator: int = 1   # firmware: RELEU:1 = ventilator
    releu_lumini: int = 2       # firmware: RELEU:2 = lumini

    baterie_critica: float = 20.0    # % (9.1 nivelul 3)

    # --- Invatarea rutinei (3.14, optional) ---
    rutina_activa: bool = True
    rutina_min_zile: int = 7
    rutina_prag: float = 0.8

    # --- Praguri adaptive pe persoana (praguri_adaptive.py) ---
    adaptiv_activ: bool = True
    adaptiv_min_esantioane: int = 5    # sub atat se foloseste pragul din profil
    adaptiv_esantioane_plin: int = 15  # de aici pragul invatat conteaza 100% (intre: treptat)
    adaptiv_memorie: int = 60          # ultimele N observatii pe persoana/tip/perioada
    adaptiv_cuantila: float = 0.95
    adaptiv_factor: float = 1.5        # prag = cuantila x factor
    adaptiv_min_frac: float = 0.5      # pragul adaptiv ramane intre 0.5x si 1.5x
    adaptiv_max_frac: float = 1.5      # pragul din profil
    adaptiv_pauza_min_s: float = 60.0  # pauzele mai scurte sunt zgomot de senzor
    adaptiv_baie_min_s: float = 30.0   # sederile mai scurte in baie nu se invata

    def durata(self, secunde: Optional[float]) -> Optional[float]:
        """Durata efectiva (comprimata in MOD_DEMO)."""
        if secunde is None:
            return None
        if self.mod_demo:
            return max(self.demo_min_s, secunde / self.demo_factor)
        return float(secunde)

    @property
    def escalare_efectiva(self) -> float:
        return self.escalare_demo_s if self.mod_demo else self.escalare_s

    @classmethod
    def din_dict(cls, d: Optional[dict]) -> "Config":
        """Construieste din dict, ignorand cheile necunoscute (robust la greseli)."""
        d = d or {}
        permise = {f.name for f in fields(cls)}
        curat = {}
        for k, v in d.items():
            if k in permise:
                curat[k] = tuple(v) if isinstance(v, list) else v
        return cls(**curat)

    @classmethod
    def din_json(cls, cale: str) -> "Config":
        with open(cale, encoding="utf-8") as f:
            return cls.din_dict(json.load(f))
