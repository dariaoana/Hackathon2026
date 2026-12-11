"""Legatura backend -> serviciul de viziune (docs/protocol_viziune.md).

Viziunea ruleaza doar pe 127.0.0.1:8001. Toate cererile au antetul X-Cheie-Interna.
Nicio eroare de aici nu are voie sa opreasca backend-ul: daca viziunea nu raspunde,
metodele intorc None si casa merge mai departe (login doar cu PIN, tracking doar pe PIR).
"""
from __future__ import annotations

import base64
import logging
from array import array

import httpx

log = logging.getLogger("viziune")

DIMENSIUNE_EMBEDDING = 128


def embedding_in_text(valori: list[float]) -> str:
    """Lista de float -> base64 de float32 (formatul viziunii)."""
    return base64.b64encode(array("f", valori).tobytes()).decode()


def text_in_embedding(text: str) -> list[float]:
    date = base64.b64decode(text, validate=True)
    if len(date) != DIMENSIUNE_EMBEDDING * 4:
        raise ValueError(f"Embedding de {len(date)} octeti, asteptat {DIMENSIUNE_EMBEDDING * 4}")
    return array("f", date).tolist()


class ClientViziune:
    def __init__(self, url: str, cheie_interna: str):
        self.url = url.rstrip("/")
        self.cheie = cheie_interna
        self._client = httpx.AsyncClient(timeout=httpx.Timeout(3.0), headers={"X-Cheie-Interna": cheie_interna})
        self.disponibila = None  # None = inca nu stim

    async def inchide(self) -> None:
        await self._client.aclose()

    async def _cere(self, metoda: str, cale: str, timeout: float = 3.0, **kwargs) -> dict | None:
        if not self.cheie:
            return None
        try:
            r = await self._client.request(metoda, self.url + cale, timeout=timeout, **kwargs)
        except httpx.HTTPError as e:
            if self.disponibila is not False:
                log.warning("Viziunea nu raspunde (%s %s): %s", metoda, cale, type(e).__name__)
            self.disponibila = False
            return None
        self.disponibila = True
        if r.status_code >= 400:
            log.warning("Viziunea a raspuns %s la %s %s: %s", r.status_code, metoda, cale, r.text[:200])
            return {"_eroare": r.status_code, "detail": _detaliu(r)}
        try:
            return r.json()
        except ValueError:
            return {}

    # ------------------------------------------------------------ backend -> viziune

    async def mesaj_arduino(self, mesaj: dict) -> None:
        """Mesajele de camera si config: viziunea foloseste sonerie, pir, camera."""
        await self._cere("POST", "/intern/arduino", timeout=1.0, json=mesaj)

    async def seteaza_fete(self, fete: list[dict]) -> bool:
        """fete: [{"id", "nume", "embedding": [float...]}], trimise doar pentru transfer."""
        corp = [{"id": f["id"], "nume": f["nume"], "embedding": embedding_in_text(f["embedding"])} for f in fete]
        r = await self._cere("POST", "/intern/fete", json=corp)
        return bool(r) and "_eroare" not in r

    async def sterge_fata(self, locatar_id: int) -> None:
        await self._cere("DELETE", f"/intern/fete/{locatar_id}")

    async def inroleaza(self, locatar_id: int, nume: str) -> dict | None:
        """Dureaza 5-25 s. Intoarce {"embedding": [float...], "poze_folosite": n} sau {"_eroare": cod}."""
        r = await self._cere("POST", "/intern/inrolare", timeout=40.0,
                             json={"id": locatar_id, "nume": nume, "consimtamant": True})
        if not r or "_eroare" in r:
            return r
        return {"embedding": text_in_embedding(r["embedding"]), "poze_folosite": r.get("poze_folosite")}

    async def verifica(self) -> dict | None:
        """Pentru POST /auth/fata: {"id", "nume", "incredere", "viu"}."""
        r = await self._cere("POST", "/intern/verifica", timeout=10.0)
        return None if r is None or "_eroare" in r else r

    async def alerta(self, camera: str | None, motiv: str) -> None:
        """La o alerta urgenta: viziunea salveaza criptat ultimele 10 s de video."""
        await self._cere("POST", "/intern/alerta", json={"camera": camera or "casa", "motiv": motiv or ""})

    async def clipuri(self) -> dict | None:
        return await self._cere("GET", "/intern/clipuri")

    async def seteaza_locatie(self, camera: str) -> dict | None:
        """Camera e mutata in alta incapere: la intrare = usa + sonerie, in alta camera = urmarire + gest de ajutor."""
        return await self._cere("POST", "/intern/locatie", json={"camera": camera})

    async def seteaza_mod(self, mod: str) -> dict | None:
        return await self._cere("POST", "/intern/mod", json={"mod": mod})


def _detaliu(r: httpx.Response) -> str:
    try:
        return str(r.json().get("detail", ""))[:200]
    except ValueError:
        return ""
