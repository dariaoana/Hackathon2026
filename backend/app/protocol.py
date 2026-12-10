"""Protocolul Arduino <-> Pi: o linie JSON urmata de *CRC (2 cifre hex).

    {"seq":152,"camera":"baie","t":23.4,...}*A7

CRC-8: polinom 0x07, valoare initiala 0x00 (CRC-8/SMBUS), calculat pe tot
textul JSON dinaintea lui '*', inclusiv acoladele.
Test de verificare: crc8(b"123456789") == 0xF4.

Acelasi algoritm trebuie sa fie si in codul Arduino (vezi docs/protocol.md).
"""
import json

POLINOM = 0x07


class EroareProtocol(ValueError):
    """Linie invalida. `motiv` e folosit pentru statistici: fara_crc, crc_invalid, json_invalid."""

    def __init__(self, motiv: str, linie: str):
        super().__init__(f"{motiv}: {linie[:80]!r}")
        self.motiv = motiv
        self.linie = linie


def crc8(data: bytes) -> int:
    crc = 0x00
    for byte in data:
        crc ^= byte
        for _ in range(8):
            if crc & 0x80:
                crc = ((crc << 1) ^ POLINOM) & 0xFF
            else:
                crc = (crc << 1) & 0xFF
    return crc


def formeaza_linie(mesaj: dict) -> str:
    """dict -> 'JSON*CRC' (fara terminator de linie)."""
    text = json.dumps(mesaj, separators=(",", ":"), ensure_ascii=True)
    return f"{text}*{crc8(text.encode('ascii')):02X}"


def parseaza_linie(linie: str) -> dict:
    """'JSON*CRC' -> dict. Arunca EroareProtocol daca linia e corupta."""
    linie = linie.strip()
    if "*" not in linie:
        raise EroareProtocol("fara_crc", linie)

    text, crc_text = linie.rsplit("*", 1)
    try:
        crc_primit = int(crc_text, 16)
    except ValueError:
        raise EroareProtocol("crc_invalid", linie) from None

    if len(crc_text) != 2 or crc8(text.encode("utf-8", errors="replace")) != crc_primit:
        raise EroareProtocol("crc_invalid", linie)

    try:
        mesaj = json.loads(text)
    except json.JSONDecodeError:
        raise EroareProtocol("json_invalid", linie) from None
    if not isinstance(mesaj, dict):
        raise EroareProtocol("json_invalid", linie)
    return mesaj
