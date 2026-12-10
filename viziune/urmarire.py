"""Tracking (pas 4.9): ultima persoană identificată + PIR activ în camera X
=> persoana e în X. Limită declarată: precis cu o singură persoană în casă.
Sursele de prezență (redundanță, pas 9.4): PIR-urile Arduino + mișcarea văzută de cameră."""
import threading
import time


class Urmarire:
    def __init__(self, publica, valabilitate_s: float):
        self.publica = publica
        self.valabilitate = valabilitate_s
        self._lacat = threading.Lock()
        self.persoana = None   # (id, nume, momentul identificării)
        self.camera = None

    def identificat(self, pid: int, nume: str, camera: str) -> None:
        with self._lacat:
            schimbat = self.persoana is None or self.persoana[0] != pid
            self.persoana = (pid, nume, time.time())
        self._muta(camera, fortat=schimbat)

    def prezenta(self, camera: str) -> None:
        """Mișcare în `camera` (PIR sau camera video)."""
        with self._lacat:
            p = self.persoana
        if p and time.time() - p[2] <= self.valabilitate:
            self._muta(camera)

    def _muta(self, camera: str, fortat: bool = False) -> None:
        with self._lacat:
            if not self.persoana or (camera == self.camera and not fortat):
                return
            self.camera = camera
            pid, nume, _ = self.persoana
        # același format ca în planul (pasul 0.4) pentru WebSocket
        self.publica({"tip": "persoana", "id": pid, "nume": nume, "camera": camera})

    def recunoscut_recent(self, cel_mult_s: float):
        """ID-ul ultimei persoane recunoscute, doar daca a fost vazuta in ultimele `cel_mult_s` secunde
        (altfel o alarma ar fi pusa pe numele cuiva care a plecat); altfel None."""
        with self._lacat:
            p = self.persoana
        return p[0] if p and time.time() - p[2] <= cel_mult_s else None

    def stare(self) -> dict:
        with self._lacat:
            if not self.persoana:
                return {"id": None, "camera": None}
            return {"id": self.persoana[0], "nume": self.persoana[1], "camera": self.camera}
