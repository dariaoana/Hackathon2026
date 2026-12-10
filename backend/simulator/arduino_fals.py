"""Arduino fals: vorbește exact ca firmware-ul real (docs/protocol_arduino_pi.md), dar pe TCP.

Backend-ul se conectează cu pyserial la  socket://localhost:7000  exact cum s-ar
conecta la  /dev/ttyUSB0 , deci același cod merge și cu placa reală.

Pornire (din folderul backend/, cu .venv activat):
    python -m simulator.arduino_fals --scenariu demo
    python -m simulator.arduino_fals --scenariu gaz --corupt 0.05 --pierde 0.02

Ce face, ca placa reală:
    - la fiecare conexiune „se resetează”: seq de la 0, mesajul "pornire", apoi "config";
    - la fiecare interval: un mesaj pentru fiecare cameră + "sistem";
    - pe baterie trimite doar gaz, co, flacara, t, h; fără HEARTBEAT 15 s trece în mod autonom;
    - soneria, alarmele și pana de curent se trimit imediat;
    - răspunde la comenzi cu "ack" (sursa "pi"); LOG:CITESTE -> linii "log" + "log_sfarsit".
Diferență intenționată: aici toate camerele au toți senzorii (pe placa reală, doar ce e montat).
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import random
import sys
import time

from app.protocol import formeaza_linie
from simulator.casa import CAMERE, PRAG_GAZ, SCENARII, Casa

log = logging.getLogger("arduino_fals")

PAUZA_AUTONOM_S = 15  # fără HEARTBEAT atât timp -> mod autonom
NUME_EV_JURNAL = {
    "CURENT_OFF": "cadere_curent",
    "CURENT_ON": "revenire_curent",
    "ALARMA_GAZ": "alarma_gaz",
    "ALARMA_GAZ_OPRITA": "alarma_stop",
}
CONFIG = {
    "tip": "config",
    "senzori": ",".join(f"{s}@{c}" for c in CAMERE for s in ("dht", "mq2", "mq7", "mq135", "pir", "flacara")),
    "relee": "ventilator,lumini,pi_display,valva,baterie",
    "buzzer": 1, "sonerie": 1, "usa": 1, "lumina_intrare": 1, "rfid": 1, "sursa_pi": 1, "watchdog_pi": 1,
}


class ArduinoFals:
    def __init__(
        self,
        casa: Casa,
        interval: float = 2.0,
        p_corupt: float = 0.0,
        p_pierdut: float = 0.0,
        seed: int | None = None,
        pauza_pornire: float = 0.3,
        cartela: str | None = None,
    ):
        self.casa = casa
        self.pauza_pornire = pauza_pornire  # placa reală are nevoie de ~1,5 s după reset (bootloader)
        self.interval = interval
        self.p_corupt = p_corupt
        self.p_pierdut = p_pierdut
        self._rng = random.Random(seed)
        self._clienti: set[asyncio.StreamWriter] = set()
        self.seq = -1
        self.ultimul_heartbeat = time.monotonic()
        self.heartbeaturi = 0
        self.cartela = cartela  # UID-ul cartelei pe care „Ion” o apropie când sună la ușă

    @property
    def autonom(self) -> bool:
        return time.monotonic() - self.ultimul_heartbeat > PAUZA_AUTONOM_S

    # ------------------------------------------------------------ mesaje

    def mesaj_camera(self, camera: str, **extra) -> dict:
        citire = self.casa.citire(camera)
        if not self.casa.curent:
            pastrate = ("camera", "gaz", "co", "flacara", "t", "h", "curent")
            citire = {k: v for k, v in citire.items() if k in pastrate}
            if self.casa.baterie < 20:  # mod critic: nici temperatură
                citire.pop("t", None)
                citire.pop("h", None)
        elif self.autonom:
            oprite = ("pir", "aer", "pat", "usa")
            citire = {k: v for k, v in citire.items() if k not in oprite}
        if camera == "bucatarie" and self.casa.alarma_gaz:
            citire["alarma"] = 1
        if camera == "hol" and self.casa.curent and not self.autonom:
            citire["usa"] = int(self.casa.usa_deschisa)
        return {**citire, **extra}

    def mesaj_sistem(self) -> dict:
        casa = self.casa
        if not casa.curent:
            mod = "critic" if casa.baterie < 20 else "standby"
        else:
            mod = "normal"
        casa.relee[5] = bool(not casa.curent and casa.sursa_activa)  # releul 5: pe acumulator
        relee = "".join("1" if casa.relee[n] else "0" for n in range(1, 6))
        return {
            "tip": "sistem", "curent": casa.curent, "baterie": int(casa.baterie), "mod": mod,
            "pi": int(not self.autonom), "esp": 1, "autonom": int(self.autonom),
            "alarma": "gaz" if casa.alarma_gaz else "", "apa": 0, "apa_blocata": 0, "erori": "",
            "incalzire": 0, "calib_invalida": 0, "prag_gaz": PRAG_GAZ, "relee": relee,
            "lumini": "-----",  # casa simulată nu are lumini pe camere: le ține backend-ul
            "sursa_pi": "retea" if casa.curent or not casa.sursa_activa else "baterie",
            "sursa_activa": int(casa.sursa_activa),
            "watchdog_pi": int(casa.watchdog_pi), "restart_pi": 0, "rfid": 1,
            "crc_gresit": 0, "uptime_s": int(casa.timp),
        }

    def linii_jurnal(self) -> list[dict]:
        raport = self.casa.raport_jurnal()
        acum_min = int(self.casa.timp // 60)
        linii = [
            {"tip": "log", "nr": i, "min": acum_min, "ev": NUME_EV_JURNAL.get(intr["ev"], intr["ev"].lower()),
             "gaz": self.casa.stare.gaz_bucatarie, "co": 40}
            for i, intr in enumerate(raport["intrari"])
        ]
        pauza = raport["ultima_pauza_s"]
        linii.append({
            "tip": "log_sfarsit", "total": len(linii), "acum_min": acum_min,
            "ultima_pauza_min": -1 if pauza is None else round(pauza / 60),
            "incidente_pauza": raport["incidente_pauza"], "pauza_incompleta": 0,
            "pauza_in_curs": raport["pauza_in_curs"],
        })
        return linii

    # ------------------------------------------------------------ trimitere

    def _codifica(self, mesaj: dict) -> bytes | None:
        """Adaugă seq și CRC. Poate „pierde” sau „strica” mesajul, pentru teste."""
        self.seq = (self.seq + 1) % 65536  # uint16 pe Arduino: revine la 0
        if self.seq > 1 and self._rng.random() < self.p_pierdut:
            log.info("[test] mesajul seq=%d a fost pierdut intenționat", self.seq)
            return None
        linie = formeaza_linie({"seq": self.seq, **mesaj})
        if self.seq > 1 and self._rng.random() < self.p_corupt:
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

    async def trimite_stare(self) -> None:
        await self.trimite(CONFIG)
        for camera in CAMERE:
            await self.trimite(self.mesaj_camera(camera))
        await self.trimite(self.mesaj_sistem())

    # ------------------------------------------------------------ bucle

    async def bucla_senzori(self) -> None:
        while True:
            for ev in self.casa.pas(self.interval):
                log.info("EVENIMENT %s", ev)
                nume = ev["ev"]
                if nume == "SONERIE" and not self.autonom:
                    await self.trimite(self.mesaj_camera("hol", sonerie=1))
                    if self.cartela and self.casa.curent:
                        await self.trimite({"tip": "rfid", "uid": self.cartela})
                elif nume.startswith("ALARMA_GAZ"):
                    await self.trimite(self.mesaj_camera("bucatarie"))
                    await self.trimite(self.mesaj_sistem())
                elif nume.startswith("CURENT_"):
                    await self.trimite(self.mesaj_sistem())
            for camera in CAMERE:
                await self.trimite(self.mesaj_camera(camera))
            await self.trimite(self.mesaj_sistem())
            await asyncio.sleep(self.interval)

    async def client_nou(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        adresa = writer.get_extra_info("peername")
        log.info("Pi conectat: %s (Arduino se resetează)", adresa)
        # Deschiderea portului resetează placa (DTR): seq de la 0, "pornire", "config"
        await asyncio.sleep(self.pauza_pornire)
        self.seq = -1
        self.ultimul_heartbeat = time.monotonic()
        self._clienti.add(writer)
        await self.trimite({"tip": "pornire", "motiv": "reset_extern", "fw": "simulator", "placa": "simulator",
                            "jurnal_max": 498})
        await self.trimite(CONFIG)
        try:
            while linie := await reader.readline():
                text = linie.decode("ascii", errors="replace").strip()
                if "*" in text:  # CRC-ul e opțional pentru Pi
                    text = text.rsplit("*", 1)[0]
                if text:
                    await self.executa(text.upper())
        except (ConnectionError, OSError):
            pass
        finally:
            self._clienti.discard(writer)
            writer.close()
            log.info("Pi deconectat: %s", adresa)

    async def executa(self, text: str) -> None:
        if text == "HEARTBEAT":
            if self.autonom:
                log.info("HEARTBEAT revenit: ies din modul autonom")
            self.ultimul_heartbeat = time.monotonic()
            self.heartbeaturi += 1
            return
        if text == "STARE":
            await self.trimite_stare()
            return
        if text == "LOG:CITESTE":
            for linie in self.linii_jurnal():
                await self.trimite(linie)
            return
        raspuns = self.casa.comanda(text)
        if text.startswith(("RELEU:2", "LUMINA")) and self.autonom and raspuns and raspuns["ok"]:
            raspuns = {**raspuns, "ok": 0, "motiv": "autonom"}
        log.info("COMANDĂ %-20s -> %s", text, raspuns)
        if raspuns is not None:
            await self.trimite(raspuns)


async def porneste(
    arduino: ArduinoFals, host: str = "127.0.0.1", port: int = 7000
) -> tuple[asyncio.Server, asyncio.Task]:
    server = await asyncio.start_server(arduino.client_nou, host, port)
    bucla = asyncio.create_task(arduino.bucla_senzori())
    return server, bucla


async def _main(args: argparse.Namespace) -> None:
    casa = Casa(args.scenariu, seed=args.seed)
    arduino = ArduinoFals(casa, args.interval, args.corupt, args.pierde, seed=args.seed, cartela=args.cartela)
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
    p.add_argument("--cartela", default=None, metavar="UID",
                   help="UID-ul unei cartele RFID (hex, ex. 04A1B2C3) apropiate de cititor la fiecare sonerie")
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
