"""Trimiterea evenimentelor la backend (POST /intern/viziune), fără să blocheze camera."""
import json
import queue
import threading
import time

import config


class Publicator:
    def __init__(self):
        self._coada = queue.Queue(maxsize=200)
        self._eroare_afisata = False
        if config.BACKEND_URL:
            import requests

            self._sesiune = requests.Session()
            self._sesiune.verify = config.BACKEND_CA or True
            threading.Thread(target=self._bucla, name="publicator", daemon=True).start()

    def __call__(self, ev: dict) -> None:
        ev = {**ev, "timp": time.strftime("%Y-%m-%dT%H:%M:%S")}
        print("[eveniment]", json.dumps(ev, ensure_ascii=False))
        if config.BACKEND_URL:
            try:
                self._coada.put_nowait(ev)
            except queue.Full:
                pass  # backend-ul nu răspunde; camera nu se oprește din cauza asta

    def _bucla(self) -> None:
        url = config.BACKEND_URL.rstrip("/") + "/intern/viziune"
        antet = {"X-Cheie-Interna": config.CHEIE_INTERNA}
        while True:
            ev = self._coada.get()
            try:
                self._sesiune.post(url, json=ev, headers=antet, timeout=3).raise_for_status()
                self._eroare_afisata = False
            except Exception as e:
                if not self._eroare_afisata:
                    print(f"[eveniment] backend-ul nu răspunde ({e.__class__.__name__}); continui local")
                    self._eroare_afisata = True
