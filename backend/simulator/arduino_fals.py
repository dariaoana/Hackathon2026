"""Arduino fals: se comportă exact ca placa reală, dar pe un port TCP.

Backend-ul se conectează cu pyserial la  socket://localhost:7000  exact cum
s-ar conecta la  /dev/ttyACM0 , așa că același cod merge și cu placa reală.

Pornire (din folderul backend/, cu .venv activat):
    python -m simulator.arduino_fals --scenariu demo
    python -m simulator.arduino_fals --scenariu gaz --corupt 0.05 --pierde 0.02

Ce trimite (fiecare linie se termină cu \\r\\n, ca Serial.println):
    {"seq":1,"camera":"hol","t":22.1,...,"curent":1}*3F       <- citiri, toate camerele la fiecare interval
    {"seq":9,"tip":"eveniment","ev":"ALARMA_GAZ",...}*C2     <- evenimente spontane
    {"seq":10,"tip":"ack","cmd":"BUZZER:ON","ok":1}*7A       <- răspuns la comenzi
    {"seq":11,"tip":"log","intrari":[...],"incidente":0}*11  <- răspuns la LOG:CITESTE
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import random
import sys

from app.protocol import formeaza_linie
from simulator.casa import CAMERE, SCENARII, Casa

log = logging.getLogger("arduino_fals")


class ArduinoFals:
    def __init__(
        self,
        casa: Casa,
        interval: float = 2.0,
        p_corupt: float = 0.0,
        p_pierdut: float = 0.0,
        seed: int | None = None,
    ):
        self.casa = casa
        self.interval = interval
        self.p_corupt = p_corupt
        self.p_pierdut = p_pierdut
        self._rng = random.Random(seed)
        self._clienti: set[asyncio.StreamWriter] = set()
        self.seq = 0

    # ------------------------------------------------------------ trimitere

    def _codifica(self, mesaj: dict) -> bytes | None:
        """Adaugă seq și CRC. Poate „pierde” sau „strica” mesajul, pentru teste."""
        self.seq = (self.seq + 1) % 65536  # uint16 pe Arduino: revine la 0
        if self._rng.random() < self.p_pierdut:
            log.info("[test] mesajul seq=%d a fost pierdut intenționat", self.seq)
            return None
        linie = formeaza_linie({"seq": self.seq, **mesaj})
        if self._rng.random() < self.p_corupt:
            linie = self._strica(linie)
            log.info("[test] mesajul seq=%d a fost corupt intenționat", self.seq)
        return (linie + "\r\n").encode("ascii", errors="replace")

    def _strica(self, linie: str) -> str:
        """Schimbă o cifră din JSON, ca un bit stricat pe cablu."""
        cifre = [i for i, c in enumerate(linie.rsplit("*", 1)[0]) if c.isdigit()]
        i = self._rng.choice(cifre)
        noua = str((int(linie[i]) + 1) % 10)
        return linie[:i] + noua + linie[i + 1:]

    async def trimite(self, mesaj: dict) -> None:
        date = self._codifica(mesaj)
        if date is None:
            return
        for writer in list(self._clienti):
            try:
                writer.write(date)
                await writer.drain()
            except (ConnectionError, OSError):
                self._clienti.discard(writer)

    # ------------------------------------------------------------ bucle

    async def bucla_senzori(self) -> None:
        while True:
            for ev in self.casa.pas(self.interval):
                log.info("EVENIMENT %s", ev)
                await self.trimite(ev)
            for camera in CAMERE:
                await self.trimite(self.casa.citire(camera))
            await asyncio.sleep(self.interval)

    async def client_nou(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        adresa = writer.get_extra_info("peername")
        log.info("Pi conectat: %s", adresa)
        self._clienti.add(writer)
        try:
            while linie := await reader.readline():
                text = linie.decode("ascii", errors="replace").strip()
                if not text:
                    continue
                raspuns = self.casa.comanda(text)
                log.info("COMANDĂ %-18s -> %s", text, raspuns)
                await self.trimite(raspuns)
        except (ConnectionError, OSError):
            pass
        finally:
            self._clienti.discard(writer)
            writer.close()
            log.info("Pi deconectat: %s", adresa)


async def porneste(
    arduino: ArduinoFals, host: str = "127.0.0.1", port: int = 7000
) -> tuple[asyncio.Server, asyncio.Task]:
    server = await asyncio.start_server(arduino.client_nou, host, port)
    bucla = asyncio.create_task(arduino.bucla_senzori())
    return server, bucla


async def _main(args: argparse.Namespace) -> None:
    casa = Casa(args.scenariu, seed=args.seed)
    arduino = ArduinoFals(casa, args.interval, args.corupt, args.pierde, seed=args.seed)
    server, bucla = await porneste(arduino, args.host, args.port)
    log.info(
        "Arduino fals pornit pe socket://%s:%d  (scenariu=%s, interval=%ss)",
        args.host, args.port, args.scenariu, args.interval,
    )
    async with server:
        await asyncio.gather(server.serve_forever(), bucla)


def main() -> None:
    p = argparse.ArgumentParser(description="Arduino fals pentru testarea backend-ului fără placă")
    p.add_argument("--scenariu", choices=list(SCENARII), default="demo")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=7000)
    p.add_argument("--interval", type=float, default=2.0, help="secunde între citiri")
    p.add_argument("--corupt", type=float, default=0.0, help="probabilitatea ca un mesaj să aibă CRC greșit")
    p.add_argument("--pierde", type=float, default=0.0, help="probabilitatea ca un mesaj să se piardă (seq sărit)")
    p.add_argument("--seed", type=int, default=None, help="pentru rulări reproductibile")
    args = p.parse_args()

    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")  # diacritice corecte în consola Windows
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    try:
        asyncio.run(_main(args))
    except KeyboardInterrupt:
        log.info("Oprit.")


if __name__ == "__main__":
    main()
