"""Citirea datelor de la Arduino (punctul 2.3 din plan).

Acelasi cod merge cu:
    - Arduino-ul real:  /dev/ttyACM0   (pe Pi)      sau  COM3 (pe Windows)
    - Arduino-ul fals:  socket://localhost:7000

Ce face:
    - verifica CRC-ul fiecarei linii; liniile invalide sunt ignorate si numarate pe tipuri;
    - detecteaza mesajele pierdute dupa `seq` (inclusiv trecerea 65535 -> 0);
    - se reconecteaza singur daca se scoate cablul USB sau Arduino nu mai trimite nimic 45 s;
    - dupa deschiderea portului asteapta 2 s (Arduino se reseteaza), apoi cere STARE;
    - trimite HEARTBEAT la 5 s (fara el, dupa 15 s Arduino trece in mod autonom).
Protocolul: docs/protocol_arduino_pi.md.

Citirea ruleaza intr-un fir separat (pyserial e blocant). Fiecare mesaj valid
e dat functiei `la_mesaj`, apelata din acel fir.
"""
from __future__ import annotations

import logging
import threading
import time
from collections import Counter
from dataclasses import dataclass, field
from typing import Callable

import serial

from app.protocol import EroareProtocol, parseaza_linie

log = logging.getLogger("serial")

LUNGIME_MAXIMA_LINIE = 1024  # o linie mai lunga inseamna gunoi pe cablu
SALT_MAXIM_SEQ = 100  # peste atat nu mai sunt „mesaje pierdute”, ci Arduino a fost resetat
MODULO_SEQ = 65536  # seq e uint16_t pe Arduino


class ConexiuneTacuta(Exception):
    """Portul e deschis, dar Arduino nu mai trimite nimic."""


# ---------------------------------------------------------------- seq

class UrmaritorSeq:
    """Compara fiecare seq cu cel asteptat."""

    OK, PIERDUTE, DUPLICAT, RESINCRONIZARE = "ok", "pierdute", "duplicat", "resincronizare"

    def __init__(self) -> None:
        self.ultimul: int | None = None

    def reseteaza(self) -> None:
        self.ultimul = None

    def verifica(self, seq: int) -> tuple[str, int]:
        """Intoarce (rezultat, cate mesaje lipsesc)."""
        if self.ultimul is None:
            self.ultimul = seq
            return self.OK, 0
        if seq == self.ultimul:
            return self.DUPLICAT, 0

        lipsa = (seq - self.ultimul - 1) % MODULO_SEQ
        self.ultimul = seq
        if lipsa == 0:
            return self.OK, 0
        if lipsa <= SALT_MAXIM_SEQ:
            return self.PIERDUTE, lipsa
        return self.RESINCRONIZARE, 0


# ---------------------------------------------------------------- statistici

@dataclass
class Statistici:
    primite: int = 0
    pierdute: int = 0
    duplicate: int = 0
    resincronizari: int = 0
    invalide: Counter = field(default_factory=Counter)
    conectari: int = 0
    deconectari: int = 0
    tacere: int = 0  # de cate ori am reconectat pentru ca Arduino nu mai trimitea nimic
    ultimul_mesaj_la: float | None = None  # time.monotonic()

    def ca_dict(self) -> dict:
        acum = time.monotonic()
        return {
            "primite": self.primite,
            "pierdute": self.pierdute,
            "duplicate": self.duplicate,
            "resincronizari": self.resincronizari,
            "invalide": dict(self.invalide),
            "invalide_total": sum(self.invalide.values()),
            "conectari": self.conectari,
            "deconectari": self.deconectari,
            "tacere": self.tacere,
            "secunde_de_la_ultimul_mesaj": (
                None if self.ultimul_mesaj_la is None else round(acum - self.ultimul_mesaj_la, 1)
            ),
        }


# ---------------------------------------------------------------- cititor

class CititorSerial:
    def __init__(
        self,
        url: str,
        baud: int = 115200,
        la_mesaj: Callable[[dict], None] | None = None,
        *,
        timeout_citire: float = 0.5,
        tacere_maxima: float = 45.0,  # pe baterie, in modul critic, Arduino trimite la 30 s
        pauza_dupa_deschidere: float = 2.0,
        interval_heartbeat: float = 5.0,
        pauza_min: float = 0.5,
        pauza_max: float = 5.0,
        deschide: Callable[..., serial.SerialBase] = serial.serial_for_url,
    ):
        self.url = url
        self.baud = baud
        self.la_mesaj = la_mesaj or (lambda m: None)
        self.timeout_citire = timeout_citire
        self.tacere_maxima = tacere_maxima
        self.pauza_dupa_deschidere = pauza_dupa_deschidere
        self.la_conectare: Callable[[], None] | None = None
        self._gata = False  # portul e deschis si au trecut cele 2 s de dupa resetare
        self.interval_heartbeat = interval_heartbeat
        self.pauza_min = pauza_min
        self.pauza_max = pauza_max
        self._deschide = deschide

        self.stat = Statistici()
        self._seq = UrmaritorSeq()
        self._buffer = bytearray()
        self._port: serial.SerialBase | None = None
        self._lacat = threading.Lock()
        self._oprire = threading.Event()
        self._fir: threading.Thread | None = None

    @property
    def conectat(self) -> bool:
        """Portul e deschis si Arduino a avut timp sa porneasca dupa resetare."""
        return self._port is not None and self._gata

    # ------------------------------------------------------------ procesare (fara I/O, usor de testat)

    def proceseaza_date(self, date: bytes) -> list[dict]:
        """Primeste bucati de octeti (pot fi jumatati de linie) si intoarce mesajele complete valide."""
        self._buffer.extend(date)
        mesaje = []
        while (poz := self._buffer.find(b"\n")) != -1:
            linie = bytes(self._buffer[:poz])
            del self._buffer[: poz + 1]
            if len(linie) > LUNGIME_MAXIMA_LINIE:
                self.stat.invalide["prea_lunga"] += 1
                continue
            mesaj = self.proceseaza_linie(linie)
            if mesaj is not None:
                mesaje.append(mesaj)

        if len(self._buffer) > LUNGIME_MAXIMA_LINIE:
            self.stat.invalide["prea_lunga"] += 1
            self._buffer.clear()
        return mesaje

    def proceseaza_linie(self, linie: bytes) -> dict | None:
        text = linie.decode("ascii", errors="replace").strip()
        if not text:
            return None
        try:
            mesaj = parseaza_linie(text)
        except EroareProtocol as e:
            self.stat.invalide[e.motiv] += 1
            log.debug("Linie invalida (%s): %r", e.motiv, text[:80])
            return None

        seq = mesaj.get("seq")
        if not isinstance(seq, int) or isinstance(seq, bool) or not 0 <= seq < MODULO_SEQ:
            self.stat.invalide["fara_seq"] += 1
            return None

        if mesaj.get("tip") == "pornire":
            # Arduino s-a resetat: seq incepe de la 0, nu s-au pierdut mesaje
            self._seq.reseteaza()
            log.info("Arduino a pornit (motiv: %s)", mesaj.get("motiv"))
        rezultat, lipsa = self._seq.verifica(seq)
        if rezultat == UrmaritorSeq.DUPLICAT:
            self.stat.duplicate += 1
            return None
        if rezultat == UrmaritorSeq.PIERDUTE:
            self.stat.pierdute += lipsa
            log.warning("Lipsesc %d mesaje inainte de seq=%d", lipsa, seq)
        elif rezultat == UrmaritorSeq.RESINCRONIZARE:
            self.stat.resincronizari += 1
            log.warning("Salt mare de seq (Arduino resetat?): acum seq=%d", seq)

        self.stat.primite += 1
        self.stat.ultimul_mesaj_la = time.monotonic()
        return mesaj

    # ------------------------------------------------------------ comenzi

    def trimite_comanda(self, comanda: str) -> bool:
        """Trimite o comanda la Arduino. Intoarce False daca nu e conectat."""
        comanda = comanda.strip()
        if not comanda or not comanda.isascii() or any(c in comanda for c in "\r\n"):
            raise ValueError(f"Comanda invalida: {comanda!r}")
        with self._lacat:
            if self._port is None or not self._gata:
                return False
            try:
                self._port.write((comanda + "\n").encode("ascii"))
                return True
            except (serial.SerialException, OSError) as e:
                log.warning("Nu am putut trimite %s: %s", comanda, e)
                return False

    # ------------------------------------------------------------ firul de citire

    def porneste(self) -> None:
        if self._fir and self._fir.is_alive():
            return
        self._oprire.clear()
        self._fir = threading.Thread(target=self._bucla, name="cititor-serial", daemon=True)
        self._fir.start()

    def opreste(self, timeout: float = 3.0) -> None:
        self._oprire.set()
        if self._fir:
            self._fir.join(timeout)
        self._inchide()

    def _bucla(self) -> None:
        pauza = self.pauza_min
        while not self._oprire.is_set():
            try:
                self._conecteaza()
                pauza = self.pauza_min
                self._citeste()
            except ConexiuneTacuta:
                self.stat.tacere += 1
                log.warning("Arduino nu a mai trimis nimic de %ss; reconectez", self.tacere_maxima)
            except (serial.SerialException, OSError) as e:
                if self.conectat:
                    log.warning("Conexiune pierduta cu %s: %s", self.url, e)
                else:
                    log.debug("Nu ma pot conecta la %s: %s", self.url, e)
            except Exception:
                log.exception("Eroare neasteptata in cititorul serial")
            finally:
                self._inchide()

            if self._oprire.wait(pauza):
                break
            pauza = min(pauza * 2, self.pauza_max)

    def _conecteaza(self) -> None:
        port = self._deschide(self.url, baudrate=self.baud, timeout=self.timeout_citire)
        with self._lacat:
            self._port = port
            self._gata = False
        self._deschis_la = time.monotonic()
        self._buffer.clear()
        self._seq.reseteaza()  # la deschiderea portului, Arduino se reseteaza (DTR)
        self.stat.conectari += 1
        log.info("Conectat la Arduino: %s", self.url)

    def _inchide(self) -> None:
        with self._lacat:
            port, self._port = self._port, None
            self._gata = False
        if port is not None:
            self.stat.deconectari += 1
            try:
                port.close()
            except Exception:
                pass

    def _citeste(self) -> None:
        ultimele_date = time.monotonic()
        ultimul_heartbeat = 0.0
        while not self._oprire.is_set():
            port = self._port
            if port is None:
                return
            date = port.read(port.in_waiting or 1)  # blocheaza cel mult timeout_citire
            acum = time.monotonic()

            if date:
                ultimele_date = acum
                for mesaj in self.proceseaza_date(date):
                    try:
                        self.la_mesaj(mesaj)
                    except Exception:
                        log.exception("Eroare in prelucrarea mesajului %s", mesaj)
            elif acum - ultimele_date > self.tacere_maxima:
                raise ConexiuneTacuta()

            if not self._gata:
                if acum - self._deschis_la < self.pauza_dupa_deschidere:
                    continue
                self._gata = True
                self.trimite_comanda("HEARTBEAT")
                self.trimite_comanda("STARE")  # config + toate camerele + sistem, imediat
                ultimul_heartbeat = acum
                if self.la_conectare:
                    try:
                        self.la_conectare()
                    except Exception:
                        log.exception("Eroare in la_conectare")

            if self.interval_heartbeat and acum - ultimul_heartbeat >= self.interval_heartbeat:
                ultimul_heartbeat = acum
                self.trimite_comanda("HEARTBEAT")
