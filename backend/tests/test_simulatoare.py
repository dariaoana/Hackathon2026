"""Testele simulatoarelor, conectate exact cum se va conecta backend-ul."""
import serial
from fastapi.testclient import TestClient

from app.protocol import EroareProtocol, parseaza_linie
from simulator.casa import CAMERE, Casa
from simulator.ws_simulator import Simulare, creeaza_app
from tests.ajutoare import ArduinoInFundal


def citeste_mesaje(port_serial: serial.Serial, n: int) -> list[dict]:
    mesaje = []
    while len(mesaje) < n:
        linie = port_serial.readline().decode("ascii")
        assert linie.endswith("\r\n"), "Arduino trimite cu println -> \\r\\n"
        mesaje.append(parseaza_linie(linie))
    return mesaje


def asteapta_mesaj(port_serial, conditie, maxim: int = 200) -> dict:
    for _ in range(maxim):
        (m,) = citeste_mesaje(port_serial, 1)
        if conditie(m):
            return m
    raise AssertionError("mesajul așteptat nu a venit")


def test_arduino_fals_prin_pyserial():
    """La conectare: pornire (seq 0), config, apoi camere + sistem, ca firmware-ul real."""
    a = ArduinoInFundal()
    try:
        port = serial.serial_for_url(a.url, timeout=3)
        mesaje = citeste_mesaje(port, 14)
        assert mesaje[0]["tip"] == "pornire" and mesaje[0]["seq"] == 0
        assert mesaje[1]["tip"] == "config"
        camere = [m for m in mesaje if "camera" in m and "tip" not in m]
        assert {m["camera"] for m in camere} <= set(CAMERE)
        assert any(m.get("tip") == "sistem" and m["mod"] == "normal" for m in mesaje)
        seq = [m["seq"] for m in mesaje]
        assert seq == list(range(len(seq))), "seq consecutiv de la 0, fără pierderi"

        port.write(b"RELEU:1:ON\n")
        ack = asteapta_mesaj(port, lambda m: m.get("tip") == "ack")
        assert ack == {"seq": ack["seq"], "tip": "ack", "cmd": "RELEU:1:ON", "ok": 1, "sursa": "pi"}
        port.write(b"RELEU:3:OFF*00\n")  # CRC opțional: e ignorat
        assert asteapta_mesaj(port, lambda m: m.get("tip") == "ack")["motiv"] == "rezervat"
        port.close()
    finally:
        a.opreste()


def test_arduino_fals_stare_si_jurnal():
    a = ArduinoInFundal(interval=10)
    try:
        port = serial.serial_for_url(a.url, timeout=3)
        asteapta_mesaj(port, lambda m: m.get("tip") == "config")
        port.write(b"HEARTBEAT\nSTARE\n")
        stare = [asteapta_mesaj(port, lambda m: m.get("tip") == "config")] + citeste_mesaje(port, 6)
        assert [m.get("tip") for m in stare] == ["config", None, None, None, None, None, "sistem"]
        assert a.arduino.heartbeaturi == 1

        port.write(b"LOG:CITESTE\n")
        sfarsit = asteapta_mesaj(port, lambda m: m.get("tip") == "log_sfarsit")
        assert sfarsit["ultima_pauza_min"] == -1 and sfarsit["total"] == 0
        port.close()
    finally:
        a.opreste()


def test_arduino_fals_pe_baterie_trimite_doar_esentialul():
    from simulator.arduino_fals import ArduinoFals
    arduino = ArduinoFals(Casa("pana_curent", seed=1))
    assert arduino.casa.comanda("SURSA:ON")["ok"] == 1  # Pi-ul (master) cere comutarea pe baterie
    arduino.casa.pas(20)
    assert arduino.casa.curent == 0
    assert set(arduino.mesaj_camera("baie")) == {"camera", "gaz", "co", "flacara", "t", "h", "curent"}
    sistem = arduino.mesaj_sistem()
    assert sistem["mod"] == "standby" and sistem["curent"] == 0
    assert sistem["sursa_pi"] == "baterie"


def test_arduino_fals_mod_autonom_fara_heartbeat(monkeypatch):
    import simulator.arduino_fals as af
    monkeypatch.setattr(af, "PAUZA_AUTONOM_S", -1)
    arduino = af.ArduinoFals(Casa("normal", seed=1))
    assert arduino.autonom and arduino.mesaj_sistem()["pi"] == 0
    assert "pir" not in arduino.mesaj_camera("baie")


def test_arduino_fals_corupe_si_pierde_la_cerere():
    a = ArduinoInFundal(p_corupt=0.3, p_pierdut=0.3)
    try:
        port = serial.serial_for_url(a.url, timeout=3)
        corupte, seq = 0, []
        for _ in range(60):
            try:
                seq.append(parseaza_linie(port.readline().decode("ascii"))["seq"])
            except EroareProtocol:
                corupte += 1
        port.close()
        assert corupte > 0
        assert any(b - a > 1 for a, b in zip(seq, seq[1:])), "trebuie să existe seq sărite"
    finally:
        a.opreste()


def test_ws_simulator_mesaje_si_formate():
    app = creeaza_app("demo", interval=0.01, seed=1)
    with TestClient(app) as client, client.websocket_connect("/ws?token=orice") as ws:
        tipuri = set()
        for _ in range(60):
            m = ws.receive_json()
            tipuri.add(m["tip"])
            if m["tip"] == "senzori":
                assert m["camera"] in CAMERE and "gaz" in m["date"] and "camera" not in m["date"]
            elif m["tip"] == "sistem":
                assert set(m) == {"tip", "curent", "baterie", "mod"}
            elif m["tip"] == "persoana":
                assert m["nume"] == "Ion"
        assert {"senzori", "sistem", "persoana"} <= tipuri

        assert client.get("/").status_code == 200


def test_ws_demo_produce_toate_alertele():
    sim = Simulare(Casa("demo", seed=1))
    mesaje = []
    for _ in range(130):
        mesaje += sim.pas(1.0)
    alerte = [m for m in mesaje if m["tip"] == "alerta"]
    texte = " ".join(m["mesaj"] for m in alerte)
    assert all(set(m) == {"tip", "id", "timp", "nivel", "camera", "mesaj"} for m in alerte)
    assert len({m["id"] for m in alerte}) == len(alerte), "id-uri unice"
    assert any(m["nivel"] == "urgenta" and m["camera"] == "baie" for m in alerte), "căderea"
    assert any(m["nivel"] == "urgenta" and m["camera"] == "bucatarie" for m in alerte), "gazul"
    assert "Pană de curent" in texte
    assert "fără incidente" in texte
    assert any(m["tip"] == "sonerie" for m in mesaje)
    camere_ion = [m["camera"] for m in mesaje if m["tip"] == "persoana"]
    assert camere_ion[:4] == ["hol", "living", "bucatarie", "baie"]


def test_arduino_fals_watchdog_si_cartela():
    from simulator.arduino_fals import CONFIG, ArduinoFals
    casa = Casa("demo", seed=1)
    arduino = ArduinoFals(casa, cartela="04A1B2C3")
    assert CONFIG["rfid"] == 1 and CONFIG["watchdog_pi"] == 1 and CONFIG["sursa_pi"] == 1
    assert arduino.mesaj_sistem()["watchdog_pi"] == 0  # slave: oprit până îl pornește Pi-ul
    assert arduino.mesaj_sistem()["sursa_activa"] == 0
    assert casa.comanda("WATCHDOG:ON") == {"tip": "ack", "cmd": "WATCHDOG:ON", "ok": 1, "sursa": "pi"}
    casa.comanda("SURSA:ON")
    assert arduino.mesaj_sistem()["watchdog_pi"] == 1 and arduino.mesaj_sistem()["sursa_activa"] == 1
    casa.comanda("WATCHDOG:OFF")
    assert arduino.mesaj_sistem()["watchdog_pi"] == 0


def test_arduino_fals_trimite_cartela_la_sonerie():
    a = ArduinoInFundal(interval=0.5, cartela="04A1B2C3")
    try:
        port = serial.serial_for_url(a.url, timeout=3)
        port.write(b"HEARTBEAT\n")
        m = asteapta_mesaj(port, lambda m: m.get("tip") == "rfid", maxim=400)
        assert m["uid"] == "04A1B2C3"
        port.close()
    finally:
        a.opreste()


def test_arduino_fals_releul_5_e_automat():
    from simulator.arduino_fals import ArduinoFals
    casa = Casa("pana_curent", seed=1)
    arduino = ArduinoFals(casa)
    assert casa.comanda("RELEU:5:ON")["motiv"] == "automat"
    casa.comanda("SURSA:ON")
    casa.pas(20)  # pana de curent
    assert arduino.mesaj_sistem()["relee"][4] == "1"
