#!/usr/bin/env python3
"""Paznicul camerei: reporneste serviciul de viziune cand camera nu mai da imagini.

Camera NoIR poate sa nu raspunda la pornirea Pi-ului ("Camera frontend has timed out") sau sa
cada mai tarziu; serviciul de viziune ramane atunci pornit, dar fara camera, pana il reporneste
cineva. Timer-ul casa-paznic-camera (la 30 s) ruleaza scriptul acesta:

  - GET http://127.0.0.1:8001/stare  ->  "functioneaza": true  = totul e bine;
  - de 2 ori la rand "false" sau fara raspuns  ->  systemctl --user restart casa-viziune;
  - cel mult MAX_PE_ORA reporniri pe ora: daca tot nu merge, cablul e scos sau camera e defecta,
    iar repornirile la nesfarsit n-ar ajuta (scrie in jurnal si asteapta).

Starea (cate esecuri la rand, cand au fost repornirile) sta in $XDG_RUNTIME_DIR, adica in RAM.
Fara pachete in plus: doar biblioteca standard.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

URL = os.environ.get("VIZIUNE_STARE", "http://127.0.0.1:8001/stare")
SERVICIU = os.environ.get("VIZIUNE_SERVICIU", "casa-viziune")
ESECURI_PANA_LA_REPORNIRE = 2
MAX_PE_ORA = 4
PAUZA_DUPA_REPORNIRE_S = 90      # pornirea viziunii (modele + camera) dureaza; nu judecam pe loc
FISIER = Path(os.environ.get("XDG_RUNTIME_DIR", "/tmp")) / "casa-paznic-camera.json"


def citeste_stare() -> dict:
    try:
        return json.loads(FISIER.read_text())
    except (OSError, ValueError):
        return {"esecuri": 0, "reporniri": []}


def scrie_stare(stare: dict) -> None:
    try:
        FISIER.write_text(json.dumps(stare))
    except OSError as e:
        print(f"nu pot salva starea: {e}", flush=True)


def camera_merge() -> tuple[bool, str]:
    try:
        with urllib.request.urlopen(URL, timeout=5) as r:
            date = json.load(r)
        return bool(date.get("functioneaza")), "fara imagini" if not date.get("functioneaza") else "ok"
    except Exception as e:
        return False, f"viziunea nu raspunde ({e.__class__.__name__})"


def main() -> int:
    acum = time.time()
    stare = citeste_stare()
    stare["reporniri"] = [t for t in stare.get("reporniri", []) if acum - t < 3600]
    if stare["reporniri"] and acum - stare["reporniri"][-1] < PAUZA_DUPA_REPORNIRE_S:
        scrie_stare(stare)
        return 0
    merge, motiv = camera_merge()
    if merge:
        if stare.get("esecuri"):
            print("camera merge din nou", flush=True)
        stare["esecuri"] = 0
        scrie_stare(stare)
        return 0
    stare["esecuri"] = stare.get("esecuri", 0) + 1
    print(f"camera: {motiv} ({stare['esecuri']}/{ESECURI_PANA_LA_REPORNIRE})", flush=True)
    if stare["esecuri"] >= ESECURI_PANA_LA_REPORNIRE:
        if len(stare["reporniri"]) >= MAX_PE_ORA:
            print(f"camera tot nu merge dupa {MAX_PE_ORA} reporniri in ultima ora: verificati cablul "
                  "camerei (panglica) si `rpicam-hello --list-cameras`", flush=True)
        else:
            print(f"repornesc {SERVICIU}", flush=True)
            r = subprocess.run(["systemctl", "--user", "restart", SERVICIU], capture_output=True, text=True, timeout=60)
            if r.returncode != 0:
                print(f"repornirea a esuat: {r.stderr.strip()}", flush=True)
            stare["reporniri"].append(acum)
            stare["esecuri"] = 0
    scrie_stare(stare)
    return 0


if __name__ == "__main__":
    sys.exit(main())
