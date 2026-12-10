"""Paza stick-ului: la câteva secunde caută fișierul cheii pe stick-urile montate.

Stick introdus -> seiful se deblochează. Stick scos -> seiful se blochează imediat.
Raspberry Pi OS montează singur stick-urile în /media/<utilizator>/<eticheta>/.

Stick pierdut: adminul deschide datele de pe ecranul casei cu parola de recuperare
(deblocheaza_recuperare). Deblocarea e temporară (RECUPERARE_S): timp cât să facă o cheie nouă
și s-o scrie pe un stick nou, apoi datele se blochează singure.
"""
from __future__ import annotations

import glob
import logging
import time
from dataclasses import dataclass
from pathlib import Path

from app.seif import EroareStick, Seif, citeste_fisier_stick, serie_stick

log = logging.getLogger(__name__)

RECUPERARE_S = 30 * 60


@dataclass(frozen=True)
class Schimbare:
    eveniment: str        # "introdus" | "scos" | "gresit" | "recuperare" | "expirat" | "blocat"
    motiv: str = ""


class PazaStick:
    def __init__(self, seif: Seif, secret_pi_b64: str, modele: tuple[str, ...], citeste_serie=serie_stick):
        self.seif = seif
        self._secret_pi = secret_pi_b64
        self._modele = modele
        self._citeste_serie = citeste_serie
        self._fisier: Path | None = None       # fișierul cu care e deblocat seiful
        self._refuzat: tuple | None = None     # (cale, mtime) deja refuzat: nu-l încercăm la fiecare pas
        self._recuperare_pana: float | None = None
        self._ceas = time.monotonic

    def deblocheaza_recuperare(self, privata: bytes, durata_s: float = RECUPERARE_S) -> Schimbare:
        """Deblocare cu parola de recuperare (stick pierdut), doar pentru `durata_s` secunde."""
        self.seif.deblocheaza(privata, prin="recuperare")
        self._fisier, self._recuperare_pana = None, self._ceas() + durata_s
        log.warning("Date deblocate cu parola de recuperare (temporar)")
        return Schimbare("recuperare")

    @property
    def recuperare_ramas_s(self) -> int | None:
        if self._recuperare_pana is None or self.seif.deblocat_prin != "recuperare":
            return None
        return max(0, int(self._recuperare_pana - self._ceas()))

    def blocheaza(self) -> Schimbare:
        """Butonul „Blochează acum” din Administrație. Un stick bun, dacă e introdus, deblochează la loc."""
        self.seif.blocheaza()
        self._fisier, self._recuperare_pana, self._refuzat = None, None, None
        return Schimbare("blocat")

    def _gaseste(self) -> list[Path]:
        gasite: list[Path] = []
        for model in self._modele:
            gasite += [Path(p) for p in sorted(glob.glob(model)) if Path(p).is_file()]
        return gasite

    def verifica(self) -> Schimbare | None:
        """Un pas de pază. Întoarce schimbarea, dacă a fost una."""
        gasite = self._gaseste()

        if self.seif.deblocat and self.seif.deblocat_prin == "recuperare" and self._recuperare_pana is not None:
            if self._ceas() < self._recuperare_pana:
                return None
            self.seif.blocheaza()
            self._recuperare_pana = None
            log.warning("Deblocarea cu parola de recuperare a expirat: datele sunt blocate")
            return Schimbare("expirat")

        if self.seif.deblocat:
            # deblocat altfel decât de paza (ex. teste): nu e treaba ei să-l blocheze
            if self._fisier is None or self._fisier in gasite:
                return None
            self.seif.blocheaza()
            self._fisier = None
            log.warning("Stick-ul cu cheia a fost scos: datele sunt blocate")
            return Schimbare("scos")

        motiv = ""
        for cale in gasite:
            try:
                semn = (cale, cale.stat().st_mtime)
            except OSError:
                continue
            if semn == self._refuzat:
                continue
            try:
                self.seif.deblocheaza(citeste_fisier_stick(cale, self._secret_pi, self._citeste_serie(cale)))
            except EroareStick as e:
                self._refuzat, motiv = semn, str(e)
                log.warning("Stick refuzat: %s", e)
                continue
            self._fisier, self._refuzat = cale, None
            log.info("Stick-ul cu cheia a fost introdus: datele sunt deblocate")
            return Schimbare("introdus")
        if not gasite:
            self._refuzat = None  # același stick, scos și băgat la loc, e încercat din nou
        return Schimbare("gresit", motiv) if motiv else None
