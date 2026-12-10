"""Configurarea centrală a motorului de reguli (Persoana 3).

Tot ce poate fi ajustat după testele reale stă AICI, nu în cod.
Persoana 1 completează valorile de calibrare MQ (pasul 1.5) fie direct aici,
fie într-un fișier JSON încărcat cu Config.din_json("config.json").

Toate duratele sunt în SECUNDE REALE. În MOD_DEMO ele sunt comprimate automat
(1 minut real = 2 secunde în demo; baia: 15 min -> 30 s), vezi Config.durata().
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field, fields
from typing import Optional, Tuple


def _env_demo() -> bool:
    # Implicit ACTIV pe durata hackathonului. Pentru producție: CASA_MOD_DEMO=0
    return os.environ.get("CASA_MOD_DEMO", "1") == "1"


@dataclass
class Config:
    mod_demo: bool = field(default_factory=_env_demo)

    # ID-urile camerelor - fixate la Pasul 0, NU se schimbă
    camere: Tuple[str, ...] = ("hol", "living", "bucatarie", "baie", "dormitor")

    # --- Calibrare senzori MQ (valori brute ADC 0-1023, de la Persoana 1) ---
    # baza = media în aer curat după încălzire; prag = baza + 150 (pasul 1.5)
    gaz_baza: float = 150.0   # MQ-2
    gaz_prag: float = 300.0
    co_baza: float = 100.0    # MQ-7
    co_prag: float = 250.0
    aer_baza: float = 150.0   # MQ-135
    aer_prag: float = 350.0
    # senzori digitali (sau analogici, dacă Persoana 1 trimite valoarea brută)
    prag_flacara: float = 1.0  # 1 = flacără detectată
    prag_apa: float = 1.0      # 1 = apă detectată
    prag_pat: float = 1.0      # 1 = persoană în pat (FSR apăsat)

    # --- Anti-alarmă falsă (3.10) ---
    citiri_consecutive: int = 3

    # --- Intervale orare (ora locală, [start, sfârșit)) ---
    ore_zi: Tuple[int, int] = (7, 22)              # inactivitatea „de zi”
    ore_somn: Tuple[int, int] = (22, 7)            # imobilizat: pat gol = urgență
    ore_iesire_noapte: Tuple[int, int] = (23, 6)   # ieșire din casă noaptea
    ora_fortata: Optional[int] = None              # demo: forțează ora (ex. 2 = noapte)

    # --- Timpi (secunde reale) ---
    offline_s: float = 10.0          # 9.2: lipsă date Arduino -> SENZORI OFFLINE
    offline_camera_s: float = 30.0   # o cameră anume nu mai raportează
    factor_offline_standby: float = 3.0  # în standby Arduino citește la 10 s
    pat_gol_s: float = 60.0          # debounce: patul gol de cel puțin atât
    escalare_s: float = 120.0        # 3.8: urgență neconfirmată -> contact urgență
    escalare_demo_s: float = 30.0
    buzzer_scurt_s: float = 1.0      # nivel „atenție” = bip scurt

    # --- MOD_DEMO: comprimarea timpului ---
    demo_factor: float = 30.0
    demo_min_s: float = 5.0

    # --- Relee (numerotarea din arduino/casa_arduino/config.h: 1 ventilator, 2 lumini, 3 Pi, 4 valvă) ---
    releu_ventilator: int = 1   # firmware: RELEU:1 = ventilator
    releu_lumini: int = 2       # firmware: RELEU:2 = lumini

    baterie_critica: float = 20.0    # % (9.1 nivelul 3)

    # --- Învățarea rutinei (3.14, opțional) ---
    rutina_activa: bool = True
    rutina_min_zile: int = 7
    rutina_prag: float = 0.8

    # --- Praguri adaptive pe persoană (praguri_adaptive.py) ---
    adaptiv_activ: bool = True
    adaptiv_min_esantioane: int = 5    # sub atât se folosește pragul din profil
    adaptiv_esantioane_plin: int = 15  # de aici pragul învățat contează 100% (între: treptat)
    adaptiv_memorie: int = 60          # ultimele N observații pe persoană/tip/perioadă
    adaptiv_cuantila: float = 0.95
    adaptiv_factor: float = 1.5        # prag = cuantila x factor
    adaptiv_min_frac: float = 0.5      # pragul adaptiv rămâne între 0.5x și 1.5x
    adaptiv_max_frac: float = 1.5      # pragul din profil
    adaptiv_pauza_min_s: float = 60.0  # pauzele mai scurte sunt zgomot de senzor
    adaptiv_baie_min_s: float = 30.0   # șederile mai scurte în baie nu se învață

    def durata(self, secunde: Optional[float]) -> Optional[float]:
        """Durata efectivă (comprimată în MOD_DEMO)."""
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
        """Construiește din dict, ignorând cheile necunoscute (robust la greșeli)."""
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
