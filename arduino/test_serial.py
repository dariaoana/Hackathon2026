#!/usr/bin/env python3
"""
Tester pentru Arduino (Persoana 1) - merge pe laptop sau pe Pi, fără backend.

  pip install pyserial
  python test_serial.py COM5                 (Windows)
  python3 test_serial.py /dev/ttyUSB0        (Pi / Linux; placa Mega+ESP are CH340)
  python3 test_serial.py /dev/ttyUSB0 --fara-heartbeat   (simulează Pi offline ->
                                               pagina ESP trece în mod de urgență)

- verifică CRC-ul și seq-ul fiecărei linii;
- trimite HEARTBEAT la 5 s (ca un Pi adevărat);
- ce scrii în terminal se trimite ca o comandă: RELEU:1:ON, USA:DESCHIDE,
  BUZZER:ON, LOG:CITESTE, STARE ...
- "q" = ieșire.
"""
import argparse
import json
import sys
import threading
import time

import serial  # pyserial


def crc8(data: bytes) -> int:
    crc = 0
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if crc & 0x80 else (crc << 1) & 0xFF
    return crc


assert crc8(b"123456789") == 0xF4


def parseaza(linie: bytes):
    try:
        text = linie.decode("ascii").strip()
        corp, crc_hex = text.rsplit("*", 1)
        if len(crc_hex) != 2 or crc8(corp.encode("ascii")) != int(crc_hex, 16):
            return None, text
        return json.loads(corp), text
    except (ValueError, UnicodeDecodeError):
        return None, linie.decode("ascii", "replace").strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("port")
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--fara-heartbeat", action="store_true")
    ap.add_argument("--doar-sistem", action="store_true", help="ascunde mesajele de cameră")
    a = ap.parse_args()

    ser = serial.Serial(a.port, a.baud, timeout=0.2)
    print(f"Deschis {a.port}. Arduino se resetează, aștept 2 s...")
    time.sleep(2)
    lacat = threading.Lock()
    oprit = threading.Event()

    def trimite(cmd: str):
        with lacat:
            ser.write((cmd.strip() + "\n").encode("ascii"))

    def heartbeat():
        while not oprit.is_set():
            trimite("HEARTBEAT")
            oprit.wait(5)

    def tastatura():
        for rand in sys.stdin:
            rand = rand.strip()
            if rand.lower() == "q":
                oprit.set()
                return
            if rand:
                trimite(rand)
                print(f">>> {rand.upper()}")

    if not a.fara_heartbeat:
        threading.Thread(target=heartbeat, daemon=True).start()
    threading.Thread(target=tastatura, daemon=True).start()

    seq_asteptat = None
    corupte = pierdute = 0
    while not oprit.is_set():
        linie = ser.readline()
        if not linie:
            continue
        msg, text = parseaza(linie)
        if msg is None:
            corupte += 1
            print(f"!!! CRC GREȘIT ({corupte}): {text}")
            continue
        seq = msg.get("seq")
        if msg.get("tip") == "pornire":
            print(f"*** ARDUINO A PORNIT: motiv={msg.get('motiv')} placa={msg.get('placa')}")
        elif seq_asteptat is not None and seq != seq_asteptat:
            pierdute += (seq - seq_asteptat) % 65536
            print(f"!!! LIPSESC MESAJE: așteptam seq {seq_asteptat}, a venit {seq} (total pierdute {pierdute})")
        seq_asteptat = (seq + 1) % 65536

        tip = msg.get("tip")
        if tip is None:
            if a.doar_sistem:
                continue
            extra = "  <-- EROARE SENZOR" if "eroare" in msg else ""
            extra += "  <-- SONERIE" if msg.get("sonerie") else ""
            print(f"[{msg['camera']:>9}] " + json.dumps({k: v for k, v in msg.items() if k not in ("seq", "camera")}) + extra)
        elif tip == "sistem":
            alarma = f"  <== ALARMĂ: {msg['alarma']}" if msg.get("alarma") else ""
            print(f"[  SISTEM ] mod={msg['mod']} curent={msg['curent']} bat={msg['baterie']} pi={msg['pi']} "
                  f"erori='{msg['erori']}' relee={msg['relee']} incalzire={msg['incalzire']} "
                  f"prag_gaz={msg.get('prag_gaz')} prag_co={msg.get('prag_co')}{alarma}")
        else:
            print(f"[{tip:>9}] {json.dumps(msg)}")
    ser.close()


if __name__ == "__main__":
    main()
