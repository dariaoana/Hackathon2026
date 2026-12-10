"""Autentificare si roluri (2.9, 2.10).

- Token JWT (HS256) cu campurile: sub (id-ul sau "afisaj"), nume, rol, exp.
  Locatari: 15 minute. Display-ul din casa (rol "afisaj"): 24 de ore.
- Blocare dupa 5 PIN-uri gresite de la aceeasi sursa (423), separat de
  limitarea de 5 cereri pe minut (slowapi, 429).
- Roluri: afisaj < vizitator < locatar < admin.
"""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass

from fastapi import HTTPException, Request
from jose import JWTError, jwt

ALGORITM = "HS256"

# Ce rol are voie la ce: fiecare rol include drepturile celor de dinaintea lui.
NIVEL_ROL = {"afisaj": 0, "vizitator": 1, "locatar": 2, "admin": 3}

ADRESE_LOCALE = {"127.0.0.1", "::1", "localhost"}


@dataclass(frozen=True)
class Utilizator:
    id: int | None  # None pentru display
    nume: str
    rol: str
    expira: float | None = None  # momentul expirarii token-ului

    def are_rol(self, minim: str) -> bool:
        return NIVEL_ROL.get(self.rol, -1) >= NIVEL_ROL[minim]

    @property
    def eticheta(self) -> str:
        """Cum apare in jurnalul de acces."""
        return self.nume if self.id is None else f"{self.nume} (#{self.id})"


class ServiciuToken:
    def __init__(self, secret: str, expira_min: int):
        self._secret = secret
        self.expira_s = expira_min * 60
        self.expira_afisaj_s = 24 * 3600

    def creeaza(self, utilizator: Utilizator) -> tuple[str, int]:
        durata = self.expira_afisaj_s if utilizator.rol == "afisaj" else self.expira_s
        acum = int(time.time())
        payload = {
            "sub": "afisaj" if utilizator.id is None else str(utilizator.id),
            "nume": utilizator.nume,
            "rol": utilizator.rol,
            "iat": acum,
            "exp": acum + durata,
        }
        return jwt.encode(payload, self._secret, algorithm=ALGORITM), durata

    def verifica(self, token: str | None) -> Utilizator | None:
        """Token valid -> Utilizator; orice altceva (lipsa, expirat, alg=none, alta cheie) -> None."""
        if not token:
            return None
        try:
            # algorithms fixat: un token cu alg=none sau alt algoritm e respins
            date = jwt.decode(token, self._secret, algorithms=[ALGORITM])
        except JWTError:
            return None
        rol, sub = date.get("rol"), str(date.get("sub") or "")
        if rol not in NIVEL_ROL or not sub:
            return None
        # sub = id-ul locatarului sau "afisaj" (doar cu rolul afisaj). Orice alt token semnat cu
        # acelasi secret (ex. cel al puntii pentru video, sub "ecran", rol "admin") NU e un cont:
        # altfel un token scapat intr-un log ar fi admin pe backend.
        if sub == "afisaj":
            if rol != "afisaj":
                return None
            pid = None
        elif sub.isdigit():
            pid = int(sub)
        else:
            return None
        return Utilizator(id=pid, nume=date.get("nume", "?"), rol=rol, expira=date.get("exp"))


class Blocare:
    """Numara PIN-urile gresite pe sursa si blocheaza dupa `max_incercari`."""

    def __init__(self, max_incercari: int, durata_blocare_s: float):
        self.max_incercari = max_incercari
        self.durata_blocare_s = durata_blocare_s
        self._esecuri: dict[str, int] = {}
        self._blocat_pana: dict[str, float] = {}
        self._lacat = threading.Lock()

    def ramas_blocat(self, sursa: str) -> int:
        """Secunde pana la deblocare (0 = nu e blocat)."""
        with self._lacat:
            pana = self._blocat_pana.get(sursa, 0)
            ramas = pana - time.time()
            if ramas <= 0 and sursa in self._blocat_pana:
                del self._blocat_pana[sursa]
                self._esecuri.pop(sursa, None)
            return max(0, int(ramas + 0.999))

    def esec(self, sursa: str) -> int:
        """Inregistreaza un esec; intoarce cate incercari au mai ramas."""
        with self._lacat:
            n = self._esecuri.get(sursa, 0) + 1
            self._esecuri[sursa] = n
            if n >= self.max_incercari:
                self._blocat_pana[sursa] = time.time() + self.durata_blocare_s
            return max(0, self.max_incercari - n)

    def succes(self, sursa: str) -> None:
        with self._lacat:
            self._esecuri.pop(sursa, None)


def sursa_cererii(request: Request) -> str:
    return request.client.host if request.client else "necunoscut"


def e_locala(request: Request) -> bool:
    return sursa_cererii(request) in ADRESE_LOCALE


def token_din_cerere(request: Request) -> str | None:
    antet = request.headers.get("authorization", "")
    if antet.lower().startswith("bearer "):
        return antet[7:].strip()
    # <img src="/video/usa?token=..."> nu poate trimite header-e
    return request.query_params.get("token")


def neautorizat(mesaj: str = "Autentificare necesara") -> HTTPException:
    return HTTPException(status_code=401, detail=mesaj, headers={"WWW-Authenticate": "Bearer"})


def interzis(mesaj: str = "Nu ai drepturi pentru aceasta actiune") -> HTTPException:
    return HTTPException(status_code=403, detail=mesaj)
