"""Demo: praguri adaptive pentru 3 persoane, în ACEEAȘI cameră (baia), cu ACELAȘI senzor.

  python -m algoritm.demo_adaptiv             # tabel instant (timp simulat)
  python -m algoritm.demo_adaptiv --live      # pe ecran, în timp real (MOD_DEMO: 1 min = 2 s)
  python -m algoritm.demo_adaptiv --invata    # a patra persoană învață pe loc, în fața juriului

Toți trei au profilul „mobilitate redusă” (prag din profil: 15 min în baie).
Se schimbă doar OBICEIURILE învățate:
  Elena  - fără istoric (control)          -> rămâne pragul din profil
  Mihai  - stă de obicei ~5 min             -> alertă mai devreme
  Vasile - stă de obicei ~13 min            -> fără alarmă falsă la 17 min

ISTORICUL ESTE SIMULAT (încărcat cu importa_adaptiv): două săptămâni de date nu
se pot aduna la prezentare. Senzorul, logica și alertele sunt reale.
"""
from __future__ import annotations

import argparse
import sys
import time
from typing import Dict, List, Optional

from . import Config, MotorReguli

T0 = 1_800_000_000 - (1_800_000_000 % 86400)    # miezul nopții; ora forțată = 11 (zi)
BAZA_MIN = 15                                   # pragul din profil, minute

# Vizite anterioare în baie, în SECUNDE (15 vizite = istoric complet, pondere 100%)
ISTORIC: Dict[int, List[float]] = {
    1: [],
    2: [240, 270, 300, 300, 285, 330, 300, 315, 270, 300, 330, 300, 290, 310, 300],
    3: [720, 780, 750, 800, 780, 760, 790, 740, 810, 780, 770, 800, 760, 790, 780],
}
PERSOANE = {1: "Elena (fără istoric)", 2: "Mihai (stă ~5 min)", 3: "Vasile (stă ~13 min)"}


def _motor(pid: int, demo: bool, istoric: Optional[List[float]] = None,
           **extra) -> MotorReguli:
    cfg = Config.din_dict({"mod_demo": demo, "ora_fortata": 11, "offline_s": 1e9,
                           "offline_camera_s": 1e9, "rutina_activa": False, **extra})
    m = MotorReguli(cfg, [{"id": pid, "nume": PERSOANE.get(pid, f"Persoana {pid}").split(" (")[0],
                           "categorii": ["mobilitate_redusa"]}])
    ist = ISTORIC.get(pid, []) if istoric is None else istoric
    if ist:
        m.importa_adaptiv({f"{pid}|baie|zi": ist})
    return m


def prag_minute(m: MotorReguli, pid: int) -> float:
    """Pragul în minute reale pentru persoană, așa cum îl vede motorul acum."""
    return m._limita(pid, "baie", BAZA_MIN * 60, T0 + 11 * 3600) / 60


def sedere(m: MotorReguli, pid: int, minute: float, scala: float = 1.0,
           t_start: float = T0 + 11 * 3600, live: bool = False,
           scrie=None) -> Optional[float]:
    """Persoana intră în baie, o mișcare, apoi stă nemișcată `minute` minute.
    Întoarce minutul la care a sunat alerta (sau None). `scala` = comprimarea timpului."""
    m.actualizeaza_persoana(pid, "baie", acum=t_start)
    total = int(minute * 60 / scala)
    for dt in range(0, total + 1):
        t = t_start + dt
        msgs = m.analizeaza({"camera": "baie", "pir": 1 if dt == 0 else 0,
                             "t": 24.0, "h": 55}, acum=t) + m.tick(acum=t)
        if live:
            time.sleep(1.0)
        for x in msgs:
            if x["tip"] == "alerta" and x["regula"] == "inactivitate_baie":
                if scrie:
                    scrie(f"      ALERTĂ la {dt * scala / 60:.1f} min: {x['mesaj']}")
                m.actualizeaza_persoana(pid, "living", acum=t)  # ieșit din baie
                return dt * scala / 60
    m.actualizeaza_persoana(pid, "living", acum=t_start + total)
    return None


def tabel(scrie=print) -> Dict[int, dict]:
    """Aceleași 4 șederi pentru fiecare persoană. Rezultat: {pid: {minute: alertă_la}}."""
    durate = [6, 9, 12, 17]
    rez: Dict[int, dict] = {}
    scrie(f"Profil identic pentru toți: mobilitate redusă (prag din profil {BAZA_MIN} min).")
    scrie("Aceeași cameră, același senzor PIR, aceeași nemișcare. Alerta apare la:\n")
    antet = f"{'':24}{'prag folosit':>14}" + "".join(f"{f'{d} min nemișcat':>17}" for d in durate)
    scrie(antet)
    for pid, nume in PERSOANE.items():
        linie = {}
        prag = prag_minute(_motor(pid, False), pid)
        text = f"{nume:24}{prag:>11.1f} min"
        for d in durate:
            la = sedere(_motor(pid, False), pid, d)
            linie[d] = la
            text += f"{('ALERTĂ ' + format(la, '.1f') + ' min') if la is not None else 'fără alertă':>17}"
        rez[pid] = linie
        scrie(text)
    scrie("\nMihai e alertat mai devreme (se potrivește tiparului lui), iar Vasile nu primește")
    scrie("alarmă falsă la 17 min. Elena, fără istoric, rămâne la pragul din profil.")
    return rez


def live(scrie=print, scala: float = 30.0) -> None:
    """Rulează căderea fiecărei persoane în timp real (MOD_DEMO: 1 min = 2 s)."""
    for pid, nume in PERSOANE.items():
        m = _motor(pid, True)
        scrie(f"\n>>> {nume}: intră în baie și rămâne nemișcat (prag {prag_minute(m, pid):.1f} min)")
        la = sedere(m, pid, 22, scala=scala, live=True, scrie=scrie)
        if la is None:
            scrie("      fără alertă în 22 min (simulate)")


def invata(scrie=print) -> None:
    """A patra persoană, fără istoric: învață din 4 vizite scurte, apoi cade."""
    pid = 4
    PERSOANE[pid] = "Ioana (învață acum)"
    m = _motor(pid, False, adaptiv_min_esantioane=2, adaptiv_esantioane_plin=4)
    scrie(f"Ioana nu are istoric. Prag din profil: {prag_minute(m, pid):.1f} min.")
    for i in range(4):
        t = T0 + 8 * 3600 + i * 1800
        sedere(m, pid, 5, t_start=t)      # vizită normală de 5 minute
        scrie(f"  după vizita {i + 1} (5 min): prag = {prag_minute(m, pid):.1f} min")
    la = sedere(m, pid, 20, t_start=T0 + 11 * 3600, scrie=scrie)
    scrie(f"Căderea de după aceste vizite a sunat la {la:.1f} min, nu la {BAZA_MIN} min.")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--invata", action="store_true")
    a = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if a.invata:
        invata()
    elif a.live:
        live()
    else:
        tabel()
