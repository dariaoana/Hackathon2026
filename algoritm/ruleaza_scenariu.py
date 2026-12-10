"""Ruleaza scenariile de test JSON (3.12) si le verifica.

  python -m algoritm.ruleaza_scenariu algoritm/scenarii/demo_complet.json
  python -m algoritm.ruleaza_scenariu --toate              # toate scenariile + rezumat
  python -m algoritm.ruleaza_scenariu demo_complet.json --live --viteza 2 --json
      -> afiseaza mesajele in timp real, cate o linie JSON (o poate prelua
         simulatorul Persoanei 2 sau interfata Persoanei 5 pentru teste)

Formatul unui scenariu: vezi algoritm/README.md, sectiunea „Scenarii”.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
import time
from datetime import datetime
from typing import Callable, List, Optional

from .config import Config
from .motor import MotorReguli

DIR_SCENARII = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scenarii")


def _extinde(pasi: List[dict]) -> List[dict]:
    """Expandeaza blocurile {"repeta": {...}, "de_la":0, "pana_la":60, "la_fiecare":2}."""
    rez = []
    for i, p in enumerate(pasi):
        if "repeta" in p:
            t, pas, sf = float(p.get("de_la", 0)), float(p.get("la_fiecare", 2)), float(p["pana_la"])
            while t <= sf:
                q = dict(p["repeta"])
                q["t"] = t
                rez.append((t, 1, i, q))
                t += pas
        else:  # pasii expliciti (persoana, usa) se aplica inaintea citirilor repetate
            rez.append((float(p.get("t", 0)), 0, i, p))
    rez.sort(key=lambda x: x[:3])
    return [x[3] for x in rez]


def ruleaza(scenariu: dict, live: bool = False, viteza: float = 1.0,
            callback: Optional[Callable[[dict], None]] = None) -> dict:
    cfg = Config.din_dict(scenariu.get("config"))
    t0 = datetime.fromisoformat(scenariu.get("ora_start", "2026-12-10T14:00:00")).timestamp()
    motor = MotorReguli(cfg, scenariu.get("locatari", []), id_start=1)
    pas_tick = float(scenariu.get("pas_tick", 1.0))
    mesaje: List[dict] = []

    def emite(msgs, t):
        for m in msgs:
            m = dict(m)
            m["_t"] = round(t, 2)
            mesaje.append(m)
            if callback:
                callback(m)

    def gaseste_alerta(cine):
        active = motor.alerte_active()
        if cine == "ultima":
            return active[-1]["id"] if active else None
        if isinstance(cine, int):
            return cine
        for a in reversed(active):
            if a["regula"] == cine:
                return a["id"]
        return None

    t_cur = 0.0
    pasi = _extinde(scenariu.get("pasi", []))
    durata = float(scenariu.get("durata", pasi[-1]["t"] if pasi else 0))
    pasi.append({"t": durata, "_sfarsit": True})
    for pas in pasi:
        while t_cur + pas_tick <= pas["t"] + 1e-9:
            t_cur += pas_tick
            if live:
                time.sleep(pas_tick / viteza)
            emite(motor.tick(t0 + t_cur), t_cur)
        t_cur = max(t_cur, pas["t"])
        acum = t0 + pas["t"]
        if "persoana" in pas:
            emite(motor.actualizeaza_persoana(pas["persoana"]["id"],
                                              pas["persoana"].get("camera"), acum), t_cur)
        if "usa" in pas:
            emite(motor.eveniment_usa(bool(pas["usa"]), acum), t_cur)
        if "citire" in pas:
            emite(motor.analizeaza(pas["citire"], acum=acum), t_cur)
        if "confirma" in pas:
            aid = gaseste_alerta(pas["confirma"])
            if aid is not None:
                emite(motor.confirma(aid, utilizator="scenariu", acum=acum), t_cur)
        if "ajutor" in pas:
            emite(motor.cere_ajutor(acum=acum, **pas["ajutor"]), t_cur)
        if pas.get("tick"):
            emite(motor.tick(acum), t_cur)
    return {"mesaje": mesaje, "motor": motor}


def verifica(scenariu: dict, rezultat: dict) -> List[str]:
    """Compara mesajele produse cu sectiunea "asteptat". Intoarce lista de erori."""
    exp = scenariu.get("asteptat", {})
    msgs = rezultat["mesaje"]
    alerte = [m for m in msgs if m["tip"] == "alerta"]
    reguli = [a["regula"] for a in alerte]
    erori = []
    for r in exp.get("alerte", []):
        if r not in reguli:
            erori.append(f"lipseste alerta '{r}'")
    for r in exp.get("fara", []):
        if r in reguli:
            erori.append(f"alerta nedorita '{r}'")
    for r, niv in exp.get("nivel", {}).items():
        prima = next((a for a in alerte if a["regula"] == r), None)
        if prima and prima["nivel"] != niv:
            erori.append(f"'{r}' are nivelul {prima['nivel']}, asteptat {niv}")
    for r, t in exp.get("alerte_dupa", {}).items():
        prima = next((a for a in alerte if a["regula"] == r), None)
        if prima and prima["_t"] < t:
            erori.append(f"'{r}' a aparut prea devreme (t={prima['_t']}, minim {t})")
    for r, t in exp.get("alerte_inainte_de", {}).items():
        prima = next((a for a in alerte if a["regula"] == r), None)
        if prima and prima["_t"] > t:
            erori.append(f"'{r}' a aparut prea tarziu (t={prima['_t']}, maxim {t})")
    if "numar" in exp:
        for r, n in exp["numar"].items():
            if reguli.count(r) != n:
                erori.append(f"'{r}' a aparut de {reguli.count(r)} ori, asteptat {n}")
    rezolvate = {m["regula"] for m in msgs if m["tip"] == "alerta_rezolvata"}
    for r in exp.get("rezolvate", []):
        if r not in rezolvate:
            erori.append(f"alerta '{r}' nu s-a rezolvat")
    if "escaladari" in exp:
        n = sum(1 for m in msgs if m["tip"] == "escaladare")
        if n != exp["escaladari"]:
            erori.append(f"{n} escaladari, asteptat {exp['escaladari']}")
    comenzi = [m["comanda"] for m in msgs if m["tip"] == "comanda"]
    for c in exp.get("comenzi", []):
        if c not in comenzi:
            erori.append(f"lipseste comanda '{c}'")
    for c in exp.get("fara_comenzi", []):
        if c in comenzi:
            erori.append(f"comanda nedorita '{c}'")
    stare = {s["camera"]: s["culoare"] for s in rezultat["motor"].stare_camere()}
    for cam, cul in exp.get("culori_final", {}).items():
        if stare.get(cam) != cul:
            erori.append(f"camera {cam} e {stare.get(cam)} la final, asteptat {cul}")
    vazute = {}
    for m in msgs:
        if m["tip"] == "stare_camera":
            vazute.setdefault(m["camera"], set()).add(m["culoare"])
    for cam, cul in exp.get("culori_vazute", {}).items():
        if cul not in vazute.get(cam, set()):
            erori.append(f"camera {cam} nu a fost niciodata {cul}")
    return erori


def incarca(cale: str) -> dict:
    if not os.path.exists(cale):
        cale = os.path.join(DIR_SCENARII, cale)
    with open(cale, encoding="utf-8") as f:
        return json.load(f)


def _rezumat(m: dict) -> str:
    t = f"[t={m['_t']:>7}]"
    tip = m["tip"]
    if tip == "alerta":
        return f"{t} ALERTA #{m['id']} {m['nivel'].upper():8} scor={m['scor']:3} {m['mesaj']}"
    if tip == "alerta_rezolvata":
        return f"{t} rezolvata #{m['id']} ({m['regula']})"
    if tip == "alerta_confirmata":
        return f"{t} confirmata #{m['id']}"
    if tip == "comanda":
        extra = f" ({m['durata_s']} s)" if "durata_s" in m else ""
        return f"{t} -> Arduino: {m['comanda']}{extra}"
    if tip == "escaladare":
        return f"{t} ESCALADARE alerta #{m['alerta_id']} -> contact urgenta"
    if tip == "stare_camera":
        return f"{t} harta: {m['camera']} = {m['culoare']} (scor {m['scor']})"
    return f"{t} {m}"


def main(argv=None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("fisier", nargs="?")
    ap.add_argument("--toate", action="store_true")
    ap.add_argument("--live", action="store_true", help="redare in timp real")
    ap.add_argument("--viteza", type=float, default=1.0)
    ap.add_argument("--json", action="store_true", help="o linie JSON per mesaj")
    a = ap.parse_args(argv)

    if a.toate:
        esecuri = 0
        for cale in sorted(glob.glob(os.path.join(DIR_SCENARII, "*.json"))):
            sc = incarca(cale)
            erori = verifica(sc, ruleaza(sc))
            esecuri += bool(erori)
            print(f"{'OK  ' if not erori else 'ESEC'} {os.path.basename(cale):32} {sc.get('nume', '')}")
            for e in erori:
                print(f"       - {e}")
        print(f"\n{esecuri} scenarii esuate")
        return 1 if esecuri else 0

    if not a.fisier:
        ap.print_help()
        return 2
    sc = incarca(a.fisier)
    afis = (lambda m: print(json.dumps(m, ensure_ascii=False), flush=True)) if a.json \
        else (lambda m: print(_rezumat(m), flush=True))
    rez = ruleaza(sc, live=a.live, viteza=a.viteza, callback=afis)
    erori = verifica(sc, rez)
    if not a.json:
        print("\nVERIFICARE:", "OK" if not erori else "ESEC")
        for e in erori:
            print("  -", e)
    return 1 if erori else 0


if __name__ == "__main__":
    sys.exit(main())
