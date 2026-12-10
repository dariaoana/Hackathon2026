"""Wi-Fi (NetworkManager, nmcli) si Bluetooth (BlueZ, bluetoothctl) pentru ecranul casei.

Folosit de server_interfata.py (rutele /__retea...), doar de pe ecranul Pi-ului. Comenzile se dau
ca lista de argumente (fara shell): un nume de retea sau o parola nu pot rula nimic. Parola nu se
scrie in loguri si nu se intoarce in raspunsuri.

Permisiuni: Bluetooth merge direct (D-Bus). Pentru Wi-Fi, NetworkManager cere autorizare unui
serviciu din fundal: o data, cu sudo, deploy/50-casa-retea.rules in /etc/polkit-1/rules.d/.
"""
from __future__ import annotations

import re
import shutil
import subprocess

MAC = re.compile(r"^[0-9A-F]{2}(:[0-9A-F]{2}){5}$")
SCANARE_BT_S = 8
_ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]|\x01|\x02")
FARA_DREPT = ("not authorized", "insufficient privileges", "permission denied")
MESAJ_POLKIT = ("Raspberry Pi-ul nu are inca voie sa schimbe Wi-Fi-ul din interfata. "
                "Rulati o data pe Pi: sudo cp ~/casa/deploy/50-casa-retea.rules /etc/polkit-1/rules.d/")


def _ruleaza(args: list[str], timeout: float = 15) -> tuple[int, str]:
    if not shutil.which(args[0]):
        return 127, f"{args[0]} lipseste"
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return 124, "Nu a raspuns la timp"
    except OSError as e:
        return 126, str(e)
    return p.returncode, _ANSI.sub("", (p.stdout or "") + (p.stderr or ""))


def _campuri(linie: str) -> list[str]:
    """nmcli -t: campuri despartite de ':', iar ':' din valori e scris '\\:'."""
    return [c.replace("\x00", ":") for c in linie.replace("\\:", "\x00").split(":")]


# ---------------------------------------------------------------- Wi-Fi

def stare_wifi() -> dict:
    cod, iesire = _ruleaza(["nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"], 5)
    if cod != 0:
        return {"disponibil": False}
    conectat = None
    for linie in iesire.splitlines():
        c = _campuri(linie)
        if len(c) >= 4 and c[1] == "wifi" and c[2] == "connected":
            conectat = c[3] or None
    _, radio = _ruleaza(["nmcli", "radio", "wifi"], 5)
    semnal = None
    if conectat:
        for r in retele_wifi(rescan=False):
            if r["activa"]:
                # numele retelei (SSID), nu al profilului NetworkManager (ex. "netplan-wlan0-...")
                conectat, semnal = r["ssid"] or conectat, r["semnal"]
    return {"disponibil": True, "pornit": radio.strip() == "enabled", "conectat": conectat, "semnal": semnal}


def retele_wifi(rescan: bool = True) -> list[dict]:
    cod, iesire = _ruleaza(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list",
                            "--rescan", "yes" if rescan else "no"], 20)
    if cod != 0:
        return []
    retele: dict[str, dict] = {}
    for linie in iesire.splitlines():
        c = _campuri(linie)
        if len(c) < 4 or not c[1]:
            continue   # retele ascunse (fara nume)
        r = {"ssid": c[1], "semnal": int(c[2]) if c[2].isdigit() else 0, "securizata": c[3] not in ("", "--"),
             "activa": c[0].strip() == "*"}
        vechi = retele.get(r["ssid"])
        if vechi is None or r["activa"] or (not vechi["activa"] and r["semnal"] > vechi["semnal"]):
            retele[r["ssid"]] = r
    return sorted(retele.values(), key=lambda r: (not r["activa"], -r["semnal"]))


def conecteaza_wifi(ssid: str, parola: str | None) -> tuple[bool, str]:
    if not ssid or len(ssid) > 32 or "\n" in ssid:
        return False, "Nume de retea invalid"
    if parola is not None and not (8 <= len(parola) <= 63):
        return False, "Parola Wi-Fi are intre 8 si 63 de caractere"
    args = ["nmcli", "--wait", "30", "device", "wifi", "connect", ssid]
    if parola:
        args += ["password", parola]
    cod, iesire = _ruleaza(args, 40)
    if cod == 0:
        return True, f"Conectat la {ssid}"
    jos = iesire.lower()
    if any(f in jos for f in FARA_DREPT):
        return False, MESAJ_POLKIT
    if "secrets were required" in jos or "802-11-wireless-security" in jos or "property is invalid" in jos:
        return False, "Parola gresita sau lipsa"
    if "no network with ssid" in jos:
        return False, "Reteaua nu mai e in raza"
    return False, "Nu m-am putut conecta"   # fara textul lui nmcli: ar putea repeta numele retelei / alte detalii


# ---------------------------------------------------------------- Bluetooth

def _dispozitive(filtru: str | None = None) -> dict[str, str]:
    args = ["bluetoothctl", "devices"] + ([filtru] if filtru else [])
    cod, iesire = _ruleaza(args, 8)
    gasite = {}
    if cod == 0:
        for linie in iesire.splitlines():
            m = re.match(r"\s*Device ([0-9A-F:]{17}) (.*)", linie)
            if m:
                gasite[m.group(1)] = m.group(2).strip()
    return gasite


def stare_bt() -> dict:
    cod, iesire = _ruleaza(["bluetoothctl", "show"], 5)
    if cod != 0 or "Controller" not in iesire:
        return {"disponibil": False}
    pornit = bool(re.search(r"Powered:\s*yes", iesire))
    conectate = _dispozitive("Connected") if pornit else {}
    return {"disponibil": True, "pornit": pornit, "conectate": [{"mac": m, "nume": n} for m, n in conectate.items()]}


def dispozitive_bt(cauta: bool) -> list[dict]:
    if cauta:
        _ruleaza(["bluetoothctl", "power", "on"], 5)
        _ruleaza(["bluetoothctl", "--timeout", str(SCANARE_BT_S), "scan", "on"], SCANARE_BT_S + 5)
    toate = _dispozitive()
    asociate = _dispozitive("Paired")
    conectate = _dispozitive("Connected")
    lista = [{"mac": m, "nume": n, "asociat": m in asociate, "conectat": m in conectate,
              "fara_nume": n.replace("-", ":").upper() == m} for m, n in toate.items()]
    return sorted(lista, key=lambda d: (not d["conectat"], not d["asociat"], d["fara_nume"], d["nume"].lower()))


def actiune_bt(mac: str, actiune: str) -> tuple[bool, str]:
    mac = (mac or "").upper()
    if not MAC.match(mac):
        return False, "Adresa dispozitivului e invalida"
    if actiune == "porneste":
        cod, _ = _ruleaza(["bluetoothctl", "power", "on"], 8)
        return cod == 0, "Bluetooth pornit" if cod == 0 else "Nu am putut porni Bluetooth"
    if actiune == "conecteaza":
        if mac not in _dispozitive("Paired"):
            cod, iesire = _ruleaza(["bluetoothctl", "--timeout", "20", "pair", mac], 25)
            if cod != 0 and "already" not in iesire.lower():
                return False, "Asocierea a esuat: puneti dispozitivul in modul de asociere si incercati din nou"
            _ruleaza(["bluetoothctl", "trust", mac], 8)
        cod, iesire = _ruleaza(["bluetoothctl", "--timeout", "15", "connect", mac], 20)
        ok = cod == 0 and "successful" in iesire.lower()
        return ok, "Conectat" if ok else "Asociat, dar nu s-a conectat: porniti dispozitivul si incercati din nou"
    if actiune == "deconecteaza":
        cod, _ = _ruleaza(["bluetoothctl", "disconnect", mac], 10)
        return cod == 0, "Deconectat" if cod == 0 else "Nu am putut deconecta"
    if actiune == "uita":
        cod, _ = _ruleaza(["bluetoothctl", "remove", mac], 10)
        return cod == 0, "Dispozitivul a fost uitat" if cod == 0 else "Nu am putut sterge dispozitivul"
    return False, "Actiune necunoscuta"
