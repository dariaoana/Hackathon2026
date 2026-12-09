"""Legătura cu Arduino-ul Persoanei 1 (protocolul din docs/protocol_arduino_pi.md).

Trei surse, alese cu SURSA_ARDUINO în .env:
  backend   - FINAL: backend-ul deține portul serial și ne trimite mesajele la
              POST /intern/arduino. Comenzile (ușă, lumină) le cerem backend-ului.
  serial    - DEZVOLTARE: citim noi Arduino-ul și jucăm rolul Pi-ului (HEARTBEAT).
              Backend-ul să NU ruleze în același timp (un port = un singur program).
  simulator - fără Arduino: s = sonerie, p <camera> = mișcare, q = ieșire.
"""
import json
import sys
import threading
import time


def crc8(date: bytes) -> int:
    crc = 0
    for b in date:
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if crc & 0x80 else (crc << 1) & 0xFF
    return crc


def parseaza_linie(linie: bytes):
    """Linie de la Arduino -> dict, sau None dacă e coruptă."""
    try:
        text = linie.decode("ascii").strip()
        corp, crc_hex = text.rsplit("*", 1)
        if len(crc_hex) != 2 or crc8(corp.encode("ascii")) != int(crc_hex, 16):
            return None
        return json.loads(corp)
    except (ValueError, UnicodeDecodeError):
        return None


def cu_crc(cmd: str) -> bytes:
    cmd = cmd.strip().upper()
    return f"{cmd}*{crc8(cmd.encode('ascii')):02X}\n".encode("ascii")


class SursaBackend:
    """Mesajele vin prin HTTP (serviciu.py -> /intern/arduino). Comenzile se cer backend-ului."""

    def __init__(self, la_mesaj, publica):
        self.la_mesaj, self.publica = la_mesaj, publica

    def porneste(self):
        print("[arduino] aștept mesajele de la backend la POST /intern/arduino")

    def comanda(self, cmd: str, motiv: str) -> None:
        # Backend-ul decide (roluri, jurnal de acces) și trimite comanda la Arduino.
        self.publica({"tip": "cerere_comanda", "cmd": cmd, "motiv": motiv})


class SursaSerial:
    """Citește direct Arduino-ul. DOAR pentru dezvoltare, fără backend pornit."""

    def __init__(self, port: str, la_mesaj, publica):
        self.port, self.la_mesaj, self.publica = port, la_mesaj, publica
        self._ser = None
        self._lacat = threading.Lock()

    def porneste(self):
        import serial  # pyserial

        self._serial = serial
        threading.Thread(target=self._bucla, name="arduino", daemon=True).start()
        threading.Thread(target=self._heartbeat, name="heartbeat", daemon=True).start()

    def _deschide(self):
        while True:
            try:
                s = self._serial.Serial(self.port, 115200, timeout=0.5)
                time.sleep(2)  # Arduino se resetează la deschiderea portului
                print(f"[arduino] conectat la {self.port}")
                return s
            except self._serial.SerialException as e:
                print(f"[arduino] nu pot deschide {self.port} ({e}); reîncerc în 3 s")
                time.sleep(3)

    def _bucla(self):
        while True:
            with self._lacat:
                ser = self._ser   # copie locală: firul de HEARTBEAT poate pune None oricând
            if ser is None:
                ser = self._deschide()
                with self._lacat:
                    self._ser = ser
                self._scrie("STARE")
            try:
                linie = ser.readline()
            except (self._serial.SerialException, OSError):
                print("[arduino] cablu deconectat, reconectez")
                with self._lacat:
                    if self._ser is ser:
                        self._ser = None
                try:
                    ser.close()
                except Exception:
                    pass
                continue
            if linie:
                msg = parseaza_linie(linie)
                if msg is not None:
                    self.la_mesaj(msg)

    def _scrie(self, cmd: str) -> None:
        with self._lacat:
            if self._ser is None:
                return
            try:
                self._ser.write(cu_crc(cmd))
            except (self._serial.SerialException, OSError):
                self._ser = None   # bucla de citire se ocupă de reconectare

    def _heartbeat(self):
        while True:  # suntem "Pi-ul": fără HEARTBEAT, Arduino trece în modul autonom
            self._scrie("HEARTBEAT")
            time.sleep(5)

    def comanda(self, cmd: str, motiv: str) -> None:
        print(f"[arduino] -> {cmd} ({motiv})")
        self._scrie(cmd)


class SursaSimulator:
    """Fără Arduino: evenimentele vin de la tastatură."""

    def __init__(self, la_mesaj, publica):
        self.la_mesaj, self.publica = la_mesaj, publica

    def porneste(self):
        print("[simulator] s = sonerie | u = cineva la ușă (senzorul de prezență) | p <camera> = mișcare | q = ieșire")
        threading.Thread(target=self._tastatura, name="simulator", daemon=True).start()

    def _tastatura(self):
        for rand in sys.stdin:
            parti = rand.strip().lower().split()
            if not parti:
                continue
            if parti[0] == "s":
                self.la_mesaj({"camera": "hol", "sonerie": 1, "curent": 1})
            elif parti[0] == "u":
                self.la_mesaj({"camera": "hol", "prezenta": 1, "curent": 1})
            elif parti[0] == "p" and len(parti) == 2:
                self.la_mesaj({"camera": parti[1], "pir": 1, "curent": 1})
            elif parti[0] == "q":
                import os
                os._exit(0)

    def comanda(self, cmd: str, motiv: str) -> None:
        print(f"[simulator] Arduino ar primi: {cmd} ({motiv})")


def creeaza_sursa(tip: str, port: str, la_mesaj, publica):
    if tip == "backend":
        return SursaBackend(la_mesaj, publica)
    if tip == "serial":
        return SursaSerial(port, la_mesaj, publica)
    return SursaSimulator(la_mesaj, publica)
