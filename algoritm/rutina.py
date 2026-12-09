"""Învățarea rutinei (3.14, opțional).

Pentru fiecare oră din zi (0-23) ține probabilitatea ca în casă să existe
mișcare (medie exponențială, 24 de numere pe cameră, adică memorie neglijabilă).
Anomalie = o oră în care de obicei există mișcare (p >= prag), dar acum nu a
fost nimic. Devine activă doar după `min_zile` zile de observații.
"""
from __future__ import annotations

from typing import Iterable, Optional, Tuple


class Rutina:
    def __init__(self, camere: Iterable[str], alfa: float = 0.15,
                 min_zile: int = 7, prag: float = 0.8):
        self.alfa = alfa
        self.min_zile = min_zile
        self.prag = prag
        self.p_camera = {c: [0.0] * 24 for c in camere}
        self.p_casa = [0.0] * 24
        self.observatii = [0] * 24
        self._idx: Optional[int] = None
        self._ora: Optional[int] = None
        self._activ: set = set()

    def miscare(self, camera: str) -> None:
        self._activ.add(camera)

    def tick(self, acum: float, ora_locala: int) -> Optional[Tuple[bool, int, float]]:
        """Apelat des; lucrează doar la schimbarea orei.
        Întoarce (anomalie, ora_incheiata, probabilitatea_asteptata) sau None."""
        idx = int(acum // 3600)
        if self._idx is None:
            self._idx, self._ora = idx, ora_locala
            return None
        if idx == self._idx:
            return None
        h = self._ora
        observat = bool(self._activ)
        asteptat = self.p_casa[h]
        anomalie = (self.observatii[h] >= self.min_zile and asteptat >= self.prag
                    and not observat)
        # medie cumulativă la început, apoi exponențială
        a = max(self.alfa, 1.0 / (self.observatii[h] + 1))
        for c, v in self.p_camera.items():
            v[h] += a * ((1.0 if c in self._activ else 0.0) - v[h])
        self.p_casa[h] += a * ((1.0 if observat else 0.0) - self.p_casa[h])
        self.observatii[h] += 1
        self._idx, self._ora, self._activ = idx, ora_locala, set()
        return anomalie, h, asteptat

    # Persistență (Persoana 2 o poate salva în baza de date, ca JSON)
    def exporta(self) -> dict:
        return {"p_camera": self.p_camera, "p_casa": self.p_casa,
                "observatii": self.observatii}

    def importa(self, d: dict) -> None:
        for c, v in d.get("p_camera", {}).items():
            if c in self.p_camera and len(v) == 24:
                self.p_camera[c] = [float(x) for x in v]
        if len(d.get("p_casa", [])) == 24:
            self.p_casa = [float(x) for x in d["p_casa"]]
        if len(d.get("observatii", [])) == 24:
            self.observatii = [int(x) for x in d["observatii"]]
