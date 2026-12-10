"""Wi-Fi si Bluetooth de pe ecranul casei (deploy/retea.py): ce se citeste din nmcli / bluetoothctl
si ce se refuza inainte sa ajunga la ele. Comenzile reale sunt inlocuite (testele merg pe orice PC)."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "deploy"))
import retea  # noqa: E402


@pytest.fixture
def comenzi(monkeypatch):
    """Raspunsuri false pentru comenzi; tine minte ce s-a rulat."""
    raspunsuri: dict[tuple, tuple[int, str]] = {}
    rulate: list[list[str]] = []

    def fals(args, timeout=15):
        rulate.append(args)
        for prefix, r in raspunsuri.items():
            if tuple(args[:len(prefix)]) == prefix:
                return r
        return 0, ""
    monkeypatch.setattr(retea, "_ruleaza", fals)
    return raspunsuri, rulate


def test_retele_wifi_unice_ordonate_si_cu_doua_puncte_in_nume(comenzi):
    raspunsuri, _ = comenzi
    raspunsuri[("nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY")] = (0, "\n".join([
        " :Vecinul:40:WPA2",
        "*:Casa\\:5G:72:WPA2",
        " :Vecinul:55:WPA2",
        " ::90:WPA2",                 # retea ascunsa: fara nume
        " :Cafenea:80:--",
    ]))
    r = retea.retele_wifi()
    assert [(x["ssid"], x["semnal"], x["securizata"], x["activa"]) for x in r] == [
        ("Casa:5G", 72, True, True), ("Cafenea", 80, False, False), ("Vecinul", 55, True, False)]


def test_conectarea_wifi_fara_shell_si_cu_mesaje_clare(comenzi):
    raspunsuri, rulate = comenzi
    assert retea.conecteaza_wifi("", None)[0] is False
    assert retea.conecteaza_wifi("Casa", "scurta")[0] is False      # sub 8 caractere: nici nu se incearca
    assert rulate == []
    ok, _ = retea.conecteaza_wifi("Casa; rm -rf /", "parola-lunga")
    assert ok and rulate[-1] == ["nmcli", "--wait", "30", "device", "wifi", "connect", "Casa; rm -rf /",
                                 "password", "parola-lunga"]
    raspunsuri[("nmcli", "--wait")] = (4, "Error: Connection activation failed: Not authorized to control networking.")
    ok, mesaj = retea.conecteaza_wifi("Casa", "parola-lunga")
    assert not ok and "50-casa-retea.rules" in mesaj
    raspunsuri[("nmcli", "--wait")] = (4, "Error: Connection activation failed: Secrets were required, but not provided.")
    ok, mesaj = retea.conecteaza_wifi("Casa", "parola-lunga")
    assert not ok and mesaj == "Parola gresita sau lipsa" and "parola-lunga" not in mesaj


def test_bluetooth_lista_si_actiuni(comenzi):
    raspunsuri, rulate = comenzi
    raspunsuri[("bluetoothctl", "devices", "Paired")] = (0, "Device AA:BB:CC:DD:EE:01 Casti\n")
    raspunsuri[("bluetoothctl", "devices", "Connected")] = (0, "Device AA:BB:CC:DD:EE:01 Casti\n")
    raspunsuri[("bluetoothctl", "devices")] = (0, "Device AA:BB:CC:DD:EE:02 AA-BB-CC-DD-EE-02\n"
                                                  "Device AA:BB:CC:DD:EE:03 Boxa\nDevice AA:BB:CC:DD:EE:01 Casti\n")
    d = retea.dispozitive_bt(cauta=False)
    assert [(x["nume"], x["conectat"], x["asociat"], x["fara_nume"]) for x in d] == [
        ("Casti", True, True, False), ("Boxa", False, False, False), ("AA-BB-CC-DD-EE-02", False, False, True)]

    assert retea.actiune_bt("nu-e-mac", "conecteaza")[0] is False
    assert retea.actiune_bt("AA:BB:CC:DD:EE:03", "sterge-tot")[0] is False
    raspunsuri[("bluetoothctl", "--timeout", "15", "connect")] = (0, "Connection successful")
    ok, _ = retea.actiune_bt("aa:bb:cc:dd:ee:03", "conecteaza")    # neasociat: pair + trust + connect
    assert ok
    assert [a[1:4] for a in rulate[-3:]] == [["--timeout", "20", "pair"], ["trust", "AA:BB:CC:DD:EE:03"],
                                             ["--timeout", "15", "connect"]]


def test_stare_bt_si_wifi(comenzi):
    raspunsuri, _ = comenzi
    raspunsuri[("bluetoothctl", "show")] = (0, "Controller E4:5F:01:67:A5:F6 (public)\n\tPowered: yes\n")
    raspunsuri[("bluetoothctl", "devices", "Connected")] = (0, "Device AA:BB:CC:DD:EE:01 Casti\n")
    assert retea.stare_bt() == {"disponibil": True, "pornit": True,
                                "conectate": [{"mac": "AA:BB:CC:DD:EE:01", "nume": "Casti"}]}
    raspunsuri[("nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION")] = (0, "wlan0:wifi:connected:Casa\nlo:loopback:connected (externally):lo\n")
    raspunsuri[("nmcli", "radio")] = (0, "enabled\n")
    raspunsuri[("nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY")] = (0, "*:Casa:64:WPA2\n")
    assert retea.stare_wifi() == {"disponibil": True, "pornit": True, "conectat": "Casa", "semnal": 64}
