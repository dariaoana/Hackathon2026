"""Unelte comune pentru teste."""
import asyncio
import socket
import threading
import time

from simulator.arduino_fals import ArduinoFals, porneste
from simulator.casa import Casa


def port_liber() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def asteapta(conditie, timeout: float = 5.0, pas: float = 0.02) -> bool:
    final = time.monotonic() + timeout
    while time.monotonic() < final:
        if conditie():
            return True
        time.sleep(pas)
    return conditie()


class ArduinoInFundal:
    """Porneste Arduino-ul fals intr-un fir separat."""

    def __init__(self, port: int = 0, scenariu: str = "demo", interval: float = 0.05, **kwargs):
        self.arduino = ArduinoFals(Casa(scenariu, seed=1), interval=interval, seed=1, **kwargs)
        self.port = port
        self._gata = threading.Event()
        self._loop = asyncio.new_event_loop()
        threading.Thread(target=self._ruleaza, daemon=True).start()
        assert self._gata.wait(5), "Arduino-ul fals nu a pornit"

    @property
    def url(self) -> str:
        return f"socket://127.0.0.1:{self.port}"

    def _ruleaza(self):
        asyncio.set_event_loop(self._loop)

        async def start():
            self.server, self.bucla = await porneste(self.arduino, port=self.port)
            self.port = self.server.sockets[0].getsockname()[1]
            self._gata.set()

        self._loop.run_until_complete(start())
        self._loop.run_forever()

    def opreste(self):
        """Opreste serverul si inchide conexiunile, ca la scoaterea cablului USB."""
        oprit = threading.Event()

        def _stop():
            self.bucla.cancel()
            self.server.close()
            for writer in list(self.arduino._clienti):
                writer.close()
            self._loop.call_later(0.05, self._loop.stop)
            oprit.set()

        self._loop.call_soon_threadsafe(_stop)
        oprit.wait(2)
