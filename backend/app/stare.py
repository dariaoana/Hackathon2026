"""Starea live a casei, în memorie: ultima citire din fiecare cameră și ultimele evenimente.

Scrisă din firul cititorului serial, citită din API, deci protejată cu un lacăt.
"""
from __future__ import annotations

import threading
import time
from collections import deque


class StareLive:
    def __init__(self, max_evenimente: int = 100):
        self._lacat = threading.Lock()
        self._camere: dict[str, dict] = {}
        self._evenimente: deque[dict] = deque(maxlen=max_evenimente)
        self.curent: int | None = None

    def actualizeaza(self, mesaj: dict) -> None:
        """Primește orice mesaj valid de la Arduino."""
        mesaj = {**mesaj, "primit_la": time.time()}
        with self._lacat:
            if "tip" not in mesaj and "camera" in mesaj:
                self._camere[mesaj["camera"]] = mesaj
                if "curent" in mesaj:
                    self.curent = mesaj["curent"]
            else:
                self._evenimente.append(mesaj)

    def camere(self) -> dict[str, dict]:
        with self._lacat:
            return {c: dict(m) for c, m in self._camere.items()}

    def evenimente(self) -> list[dict]:
        with self._lacat:
            return list(self._evenimente)
