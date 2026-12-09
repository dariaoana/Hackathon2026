"""Retenția video (pas 4.14): FĂRĂ înregistrare continuă. Ultimele 10 secunde
stau doar în memorie; la o alertă se salvează CRIPTAT și se șterg după 24 de ore."""
import re
import struct
import threading
import time
import uuid
from collections import deque
from pathlib import Path

import cv2
from cryptography.fernet import Fernet

ID_VALID = re.compile(r"^\d{10}_[0-9a-f]{8}$")


def impacheteaza(cadre: list) -> bytes:
    return b"".join(struct.pack(">I", len(c)) + c for c in cadre)


def despacheteaza(date: bytes) -> list:
    cadre, i = [], 0
    while i + 4 <= len(date):
        (n,) = struct.unpack(">I", date[i:i + 4])
        cadre.append(date[i + 4:i + 4 + n])
        i += 4 + n
    return cadre


class Clipuri:
    def __init__(self, director: Path, fernet: Fernet, secunde: int, fps: int, retentie_ore: int):
        self.dir, self._fernet, self.fps = director, fernet, fps
        self.retentie_s = retentie_ore * 3600
        self._buffer = deque(maxlen=secunde * fps)   # doar în RAM
        self._ultim = 0.0
        self._lacat = threading.Lock()
        self.dir.mkdir(parents=True, exist_ok=True)

    def adauga(self, cadru) -> None:
        acum = time.time()
        if acum - self._ultim < 1.0 / self.fps:
            return
        self._ultim = acum
        ok, jpg = cv2.imencode(".jpg", cadru, [cv2.IMWRITE_JPEG_QUALITY, 60])
        if ok:
            with self._lacat:
                self._buffer.append(jpg.tobytes())

    def salveaza(self) -> str:
        """Salvează ultimele 10 s, criptat. Întoarce id-ul clipului."""
        with self._lacat:
            cadre = list(self._buffer)
        if not cadre:
            return ""
        cid = f"{int(time.time())}_{uuid.uuid4().hex[:8]}"
        cale = self.dir / f"{cid}.clip"
        cale.write_bytes(self._fernet.encrypt(impacheteaza(cadre)))
        try:
            cale.chmod(0o600)
        except OSError:
            pass
        return cid

    def citeste(self, cid: str) -> list:
        if not ID_VALID.match(cid):       # fără ../ și alte trucuri
            return []
        cale = self.dir / f"{cid}.clip"
        if not cale.exists():
            return []
        return despacheteaza(self._fernet.decrypt(cale.read_bytes()))

    def lista(self) -> list:
        return sorted(p.stem for p in self.dir.glob("*.clip"))

    def curata(self) -> int:
        """Șterge clipurile mai vechi de 24 de ore."""
        sterse, acum = 0, time.time()
        for p in self.dir.glob("*.clip"):
            try:
                creat = int(p.stem.split("_")[0])
            except ValueError:
                creat = int(p.stat().st_mtime)
            if acum - creat > self.retentie_s:
                p.unlink(missing_ok=True)
                sterse += 1
        return sterse
