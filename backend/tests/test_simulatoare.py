"""Testele simulatoarelor, conectate exact cum se va conecta backend-ul."""
import asyncio
import threading

import serial
from fastapi.testclient import TestClient

from app.protocol import EroareProtocol, parseaza_linie
from simulator.arduino_fals import ArduinoFals, porneste
from simulator.casa import CAMERE, Casa
from simulator.ws_simulator import Simulare, creeaza_app


class ArduinoInFundal:
    """Pornește Arduino-ul fals într-un fir separat, pe un port liber."""

    def __init__(self, **kwargs):
        self.arduino = ArduinoFals(Casa("demo", seed=1), interval=0.05, seed=1, **kwargs)
        self.port = None
        self._gata = threading.Event()
        self._loop = asyncio.new_event_loop()
        threading.Thread(target=self._ruleaza, daemon=True).start()
        assert self._gata.wait(5)

    def _ruleaza(self):
        asyncio.set_event_loop(self._loop)

        async def start():
            self.server, self.bucla = await porneste(self.arduino, port=0)
            self.port = self.server.sockets[0].getsockname()[1]
            self._gata.set()

        self._loop.run_until_complete(start())
        self._loop.run_forever()

    def opreste(self):
        def _stop():
            self.bucla.cancel()
            self.server.close()
            self._loop.stop()
        self._loop.call_soon_threadsafe(_stop)


def citeste_mesaje(port_serial: serial.Serial, n: int) -> list[dict]:
    mesaje = []
    while len(mesaje) < n:
        linie = port_serial.readline().decode("ascii")
        assert linie.endswith("\r\n"), "Arduino trimite cu println -> \\r\\n"
        mesaje.append(parseaza_linie(linie))
    return mesaje


def test_arduino_fals_prin_pyserial():
    a = ArduinoInFundal()
    try:
        port = serial.serial_for_url(f"socket://127.0.0.1:{a.port}", timeout=3)
        mesaje = citeste_mesaje(port, 10)
        citiri = [m for m in mesaje if "camera" in m and "tip" not in m]
        assert {m["camera"] for m in citiri} <= set(CAMERE)
        seq = [m["seq"] for m in mesaje]
        assert seq == list(range(seq[0], seq[0] + len(seq))), "seq consecutiv, fără pierderi"

        port.write(b"HEARTBEAT\n")
        for _ in range(50):
            (m,) = citeste_mesaje(port, 1)
            if m.get("tip") == "ack":
                assert m == {"seq": m["seq"], "tip": "ack", "cmd": "HEARTBEAT", "ok": 1}
                break
        else:
            raise AssertionError("nu a venit ack la HEARTBEAT")
        port.close()
    finally:
        a.opreste()


def test_arduino_fals_corupe_si_pierde_la_cerere():
    a = ArduinoInFundal(p_corupt=0.3, p_pierdut=0.3)
    try:
        port = serial.serial_for_url(f"socket://127.0.0.1:{a.port}", timeout=3)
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
    assert any(m["nivel"] == "urgenta" and m["camera"] == "baie" for m in alerte), "căderea"
    assert any(m["nivel"] == "urgenta" and m["camera"] == "bucatarie" for m in alerte), "gazul"
    assert "Pană de curent" in texte
    assert "fără incidente" in texte
    assert any(m["tip"] == "sonerie" for m in mesaje)
    camere_ion = [m["camera"] for m in mesaje if m["tip"] == "persoana"]
    assert camere_ion[:4] == ["hol", "living", "bucatarie", "baie"]
