"""Embedding-urile locatarilor, ținute în MEMORIE.

Varianta finală (FETE_LOCAL=0): backend-ul le ține criptate în baza lui de
date (tabelul fete), le decriptează și ni le trimite la POST /intern/fete.
Dezvoltare (FETE_LOCAL=1): le ținem noi, criptate cu Fernet, în date/fete.enc.
Nicio poză nu se păstrează nicăieri (pas 4.6)."""
import base64
import json
import threading
from pathlib import Path

import numpy as np
from cryptography.fernet import Fernet, InvalidToken


def emb_in_text(e: np.ndarray) -> str:
    return base64.b64encode(e.astype(np.float32).tobytes()).decode()


def text_in_emb(t: str) -> np.ndarray:
    e = np.frombuffer(base64.b64decode(t), dtype=np.float32)
    if e.shape not in ((128,), (512,)):   # SFace / ArcFace
        raise ValueError("embedding invalid (trebuie 128 sau 512 valori)")
    return e / (np.linalg.norm(e) + 1e-9)


class BazaFete:
    def __init__(self, fernet: Fernet, fisier: Path = None):
        self._fernet = fernet
        self._fisier = fisier      # None = varianta finală (datele vin de la backend)
        self._lacat = threading.Lock()
        self._fete = {}            # id -> {"nume": str, "emb": np.ndarray}
        if fisier and fisier.exists():
            try:
                self._din_lista(json.loads(fernet.decrypt(fisier.read_bytes())))
            except (InvalidToken, ValueError) as e:
                print(f"[fete] nu pot citi {fisier}: {e}")

    def _din_lista(self, lista: list) -> None:
        self._fete = {int(p["id"]): {"nume": str(p["nume"]), "emb": text_in_emb(p["embedding"])} for p in lista}

    def _salveaza(self) -> None:
        if not self._fisier:
            return
        lista = [{"id": i, "nume": p["nume"], "embedding": emb_in_text(p["emb"])} for i, p in self._fete.items()]
        self._fisier.parent.mkdir(parents=True, exist_ok=True)
        self._fisier.write_bytes(self._fernet.encrypt(json.dumps(lista).encode()))

    def inlocuieste_tot(self, lista: list) -> None:
        with self._lacat:
            self._din_lista(lista)
            self._salveaza()

    def adauga(self, pid: int, nume: str, emb: np.ndarray) -> None:
        with self._lacat:
            self._fete[int(pid)] = {"nume": nume, "emb": emb}
            self._salveaza()

    def sterge(self, pid: int) -> bool:
        """Dreptul de a fi uitat (pas 5.12)."""
        with self._lacat:
            existat = self._fete.pop(int(pid), None) is not None
            self._salveaza()
            return existat

    def copie(self) -> dict:
        with self._lacat:
            return dict(self._fete)

    def __len__(self) -> int:
        return len(self._fete)
