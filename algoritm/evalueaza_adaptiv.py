"""Evaluare: prag fix din profil față de prag adaptiv, pe o populație SINTETICĂ.

  python -m algoritm.evalueaza_adaptiv [--persoane 300] [--zile 30] [--seed 42]

Fiecare persoană sintetică are un obicei propriu în baie (durată medie diferită, cu variații
de la o vizită la alta). Aceleași vizite sunt date ambelor metode:
  - FIX:      alertă dacă ședința depășește pragul din profil (15 min);
  - ADAPTIV:  pragul învățat (praguri_adaptive.PraguriAdaptive), cu pondere treptată.
Se măsoară, pe vizite normale (fără cădere):
  - alarme false pe persoană pe lună;
  - întârzierea unei căderi reale: timpul de la ultima mișcare până la alertă.
ATENȚIE: datele sunt generate, nu măsurate; arată comportamentul metodei, nu performanța
pe oameni reali. O alertă falsă confirmată („Sunt bine”) se învață, ca în sistem.
"""
from __future__ import annotations

import argparse
import math
import random
import sys
from typing import Dict, List

from .config import Config
from .praguri_adaptive import PraguriAdaptive

BAZA_S = 15 * 60          # pragul din profil (mobilitate redusă): 15 min în baie
VIZITE_PE_ZI = 3
MEDIE_MIN = 7.0           # durata mediană în populație
SIGMA_POPULATIE = 0.5     # cât diferă oamenii între ei (lognormal)
SIGMA_VIZITA = 0.30       # cât variază aceeași persoană de la o zi la alta


def _genereaza(n: int, vizite: int, rng: random.Random) -> List[List[float]]:
    rez = []
    for _ in range(n):
        medie = min(24.0, max(2.0, rng.lognormvariate(math.log(MEDIE_MIN), SIGMA_POPULATIE)))
        rez.append([min(60 * 60.0, rng.lognormvariate(math.log(medie * 60), SIGMA_VIZITA)) for _ in range(vizite)])
    return rez


def _ruleaza(persoane: List[List[float]], cfg: Config) -> Dict[str, Dict[str, float]]:
    fals_fix = fals_ad = 0
    fals_fix_dupa = fals_ad_dupa = 0
    prag_ad: List[float] = []
    prag_ad_dupa: List[float] = []
    vizite_dupa = 0
    persoane_deranjate_fix = persoane_deranjate_ad = 0
    grupe: Dict[str, List[float]] = {"rapide": [], "medii": [], "lente": []}    # întârzierea pe grupe
    grupe_fals: Dict[str, List[float]] = {"rapide": [], "medii": [], "lente": []}
    for i, vizite in enumerate(persoane):
        ad = PraguriAdaptive(memorie=cfg.adaptiv_memorie, min_esantioane=cfg.adaptiv_min_esantioane,
                             cuantila_=cfg.adaptiv_cuantila, factor=cfg.adaptiv_factor,
                             min_frac=cfg.adaptiv_min_frac, max_frac=cfg.adaptiv_max_frac,
                             esantioane_plin=cfg.adaptiv_esantioane_plin)
        f_fix = f_ad = 0
        prag_p: List[float] = []
        fals_p = fals_fix_p = 0
        for k, d in enumerate(vizite):
            prag = ad.limita(i, "baie", "zi", BAZA_S)
            dupa_invatare = k >= cfg.adaptiv_esantioane_plin
            prag_ad.append(prag)
            if dupa_invatare:
                prag_ad_dupa.append(prag)
                prag_p.append(prag)
                fals_p += d > prag
                fals_fix_p += d > BAZA_S
                vizite_dupa += 1
            if d > BAZA_S:
                fals_fix += 1
                f_fix += 1
                fals_fix_dupa += dupa_invatare
            if d > prag:
                fals_ad += 1
                f_ad += 1
                fals_ad_dupa += dupa_invatare
            if d <= cfg.adaptiv_max_frac * 2 * BAZA_S:     # ca în motor: durate absurde nu se învață
                ad.inregistreaza(i, "baie", "zi", d)
        medie_min = sum(vizite) / len(vizite) / 60
        g = "rapide" if medie_min < 6 else "lente" if medie_min > 12 else "medii"
        if prag_p:
            grupe[g].append(sum(prag_p) / len(prag_p) / 60)
            grupe_fals[g].append(100 * (fals_fix_p - fals_p) / len(prag_p))
        persoane_deranjate_fix += f_fix >= len(vizite) / 7       # cel puțin o alarmă falsă pe săptămână
        persoane_deranjate_ad += f_ad >= len(vizite) / 7
    n, v = len(persoane), len(persoane[0])
    luni = v / (VIZITE_PE_ZI * 30)
    grupe_rez = {g: {"n": len(v), "prag_min": sum(v) / len(v), "alarme_evitate": sum(grupe_fals[g]) / len(v)}
                 for g, v in grupe.items() if v}
    return {
        "grupe": grupe_rez,
        "fix": {"fals_pe_luna": fals_fix / n / luni, "intarziere_min": BAZA_S / 60,
                "deranjate": 100 * persoane_deranjate_fix / n,
                "fals_dupa": fals_fix_dupa / max(vizite_dupa, 1) * 100},
        "adaptiv": {"fals_pe_luna": fals_ad / n / luni, "intarziere_min": sum(prag_ad_dupa) / len(prag_ad_dupa) / 60,
                    "deranjate": 100 * persoane_deranjate_ad / n,
                    "fals_dupa": fals_ad_dupa / max(vizite_dupa, 1) * 100},
    }


def evalueaza(persoane: int = 300, zile: int = 30, seed: int = 42, cfg: Config | None = None) -> dict:
    cfg = cfg or Config(mod_demo=False)
    rng = random.Random(seed)
    return _ruleaza(_genereaza(persoane, zile * VIZITE_PE_ZI, rng), cfg)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--persoane", type=int, default=300)
    ap.add_argument("--zile", type=int, default=30)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--max-frac", type=float, default=None,
                    help="plafonul pragului adaptiv față de profil (implicit 1.5; 1.0 = doar mai strict)")
    a = ap.parse_args()
    cfg = Config(mod_demo=False)
    if a.max_frac is not None:
        cfg.adaptiv_max_frac = a.max_frac
    r = evalueaza(a.persoane, a.zile, a.seed, cfg)
    print(f"[plafon adaptiv: {cfg.adaptiv_max_frac}x pragul din profil]")
    fx, ad = r["fix"], r["adaptiv"]
    print(f"Populatie sintetica: {a.persoane} persoane, {a.zile} zile, {VIZITE_PE_ZI} vizite in baie pe zi.")
    print(f"Prag din profil: {BAZA_S // 60} min. Caderea e detectata la ~prag dupa ultima miscare.\n")
    print(f"{'':36}{'prag fix':>12}{'prag adaptiv':>15}")
    print(f"{'alarme false / persoana / luna':36}{fx['fals_pe_luna']:>12.2f}{ad['fals_pe_luna']:>15.2f}")
    print(f"{'  din care dupa invatare (%vizite)':36}{fx['fals_dupa']:>11.1f}%{ad['fals_dupa']:>14.1f}%")
    print(f"{'persoane cu alarma falsa >= 1/saptamana':36}{fx['deranjate']:>11.1f}%{ad['deranjate']:>14.1f}%")
    print(f"{'intarziere medie la o cadere (min)':36}{fx['intarziere_min']:>12.1f}{ad['intarziere_min']:>15.1f}")
    print("\nPe grupe (dupa invatare; durata obisnuita in baie):")
    nume = {"rapide": "rapide (< 6 min)", "medii": "medii (6-12 min)", "lente": "lente (> 12 min)"}
    for g, x in r["grupe"].items():
        print(f"  {nume[g]:20} {x['n']:>3} persoane: caderea detectata dupa {x['prag_min']:>4.1f} min "
              f"(fix: {BAZA_S // 60}), alarme false evitate: {x['alarme_evitate']:.1f}% din vizite")
    return 0


if __name__ == "__main__":
    sys.exit(main())
