"""Paza stick-ului: la cateva secunde cauta fisierul cheii pe stick-urile montate.

Stick introdus -> seiful se deblocheaza. Stick scos -> seiful se blocheaza imediat.
Raspberry Pi OS monteaza singur stick-urile in /media/<utilizator>/<eticheta>/.

Stick pierdut: adminul deschide datele de pe ecranul casei cu parola de recuperare
(deblocheaza_recuperare). Deblocarea e temporara (RECUPERARE_S): timp cat sa faca o cheie noua
si s-o scrie pe un stick nou, apoi datele se blocheaza singure.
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
        self._fisier: Path | None = None       # fisierul cu care e deblocat seiful
        self._refuzat: tuple | None = None     # (cale, mtime) deja refuzat: nu-l incercam la fiecare pas
        # Cheia cu care era deschis seiful cand adminul a apasat „Blocheaza”. Daca ramane la locul ei
        # (cheie pe cardul SD, stick lasat mereu in Pi) nu redeschide singura datele: abia dupa ce e
        # scoasa si pusa la loc sau dupa „Redeschide cu cheia” (redeschide).
        self._tinut_blocat: Path | None = None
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
        """Butonul „Blocheaza acum” din Administratie. Datele raman blocate chiar daca cheia sta in Pi:
        se deschid la loc doar cu un stick (re)introdus sau cu `redeschide`."""
        tinut = self._fisier if self._fisier is not None else next(iter(self._gaseste()), None)
        self.seif.blocheaza()
        self._fisier, self._recuperare_pana, self._refuzat = None, None, None
        self._tinut_blocat = tinut
        return Schimbare("blocat")

    @property
    def tinut_blocat(self) -> bool:
        return self._tinut_blocat is not None

    def redeschide(self) -> Schimbare | None:
        """„Redeschide cu cheia”: dupa o blocare manuala, cheia care a ramas in Pi deschide iar datele."""
        self._tinut_blocat = None
        return self.verifica()

    def _gaseste(self) -> list[Path]:
        gasite: list[Path] = []
        for model in self._modele:
            gasite += [Path(p) for p in sorted(glob.glob(model)) if Path(p).is_file()]
        return gasite

    def verifica(self) -> Schimbare | None:
        """Un pas de paza. Intoarce schimbarea, daca a fost una."""
        gasite = self._gaseste()

        if self.seif.deblocat and self.seif.deblocat_prin == "recuperare" and self._recuperare_pana is not None:
            if self._ceas() < self._recuperare_pana:
                return None
            self.seif.blocheaza()
            self._recuperare_pana = None
            log.warning("Deblocarea cu parola de recuperare a expirat: datele sunt blocate")
            return Schimbare("expirat")

        if self.seif.deblocat:
            # deblocat altfel decat de paza (ex. teste): nu e treaba ei sa-l blocheze
            if self._fisier is None or self._fisier in gasite:
                return None
            self.seif.blocheaza()
            self._fisier = None
            log.warning("Stick-ul cu cheia a fost scos: datele sunt blocate")
            return Schimbare("scos")

        if self._tinut_blocat is not None and self._tinut_blocat not in gasite:
            self._tinut_blocat = None  # cheia a fost scoasa: la reintroducere deschide normal

        motiv = ""
        for cale in gasite:
            if cale == self._tinut_blocat:
                continue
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
            self._refuzat = None  # acelasi stick, scos si bagat la loc, e incercat din nou
        return Schimbare("gresit", motiv) if motiv else None
