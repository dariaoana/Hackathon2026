"""Nucleul backend-ului: leagă Arduino, baza de date, motorul de reguli, viziunea și display-urile.

Fluxul unei citiri:
    Arduino --serial--> CititorSerial (fir separat) --coadă--> Nucleu.proceseaza (bucla asyncio)
        -> salvează în baza de date
        -> trimite {"tip":"senzori"} pe WebSocket
        -> motor.analizeaza() -> alerte / comenzi / escaladări -> distribuie()

Totul se execută în bucla asyncio, deci motorul și baza de date nu sunt atinse din mai multe fire deodată.
"""
from __future__ import annotations

import asyncio
import logging
import sys
import time
from dataclasses import dataclass, field
from typing import Awaitable, Callable

import httpx

from app.config import BACKEND_DIR, Setari
from app.db import BazaDate

log = logging.getLogger("nucleu")

# Motorul lui Ștefan stă în /algoritm, lângă /backend
if str(BACKEND_DIR.parent) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR.parent))

RELEE_NEESENTIALE = (2, 3, 4)
DURATA_USA_S = 5


def creeaza_motor(db: BazaDate):
    from algoritm import Config, MotorReguli

    return MotorReguli(Config(), locatari=db.lista_locatari(), id_start=db.max_id_alerta() + 1)


Recunoastere = Callable[[], Awaitable[dict | None]]


@dataclass
class ClientWS:
    """Un display conectat: are coada lui, ca un client lent să nu-i încetinească pe ceilalți."""

    utilizator: object
    coada: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=500))


class Nucleu:
    def __init__(self, setari: Setari, db: BazaDate, cititor, motor=None, recunoastere: Recunoastere | None = None):
        self.setari = setari
        self.db = db
        self.cititor = cititor
        self.motor = motor if motor is not None else creeaza_motor(db)
        self.recunoastere = recunoastere or self._recunoastere_viziune

        self.clienti_ws: dict = {}  # WebSocket -> ClientWS
        self.ultimele: dict[str, dict] = {}  # camera -> ultima citire (+ "timp")
        self.curent = 1
        self.baterie: int | None = None
        self.raport_pana: dict | None = None

        self._nume: dict[int, str] = {}
        self._pozitii_trimise: dict[int, str | None] = {}
        self._coada: asyncio.Queue | None = None
        self._bucla: asyncio.AbstractEventLoop | None = None
        self._sarcini: list[asyncio.Task] = []
        self._log_arduino: asyncio.Future | None = None
        self.reincarca_locatari()

    # ------------------------------------------------------------ pornire / oprire

    async def porneste(self) -> None:
        self._bucla = asyncio.get_running_loop()
        self._coada = asyncio.Queue(maxsize=1000)
        self.cititor.la_mesaj = self.primeste_din_fir
        self._sarcini = [
            asyncio.create_task(self._proceseaza_coada(), name="coada-arduino"),
            asyncio.create_task(self._tick(), name="tick"),
        ]
        self.cititor.porneste()

    async def opreste(self) -> None:
        self.cititor.opreste()
        for s in self._sarcini:
            s.cancel()
        await asyncio.gather(*self._sarcini, return_exceptions=True)

    def primeste_din_fir(self, mesaj: dict) -> None:
        """Apelat din firul serialului: mută mesajul în bucla asyncio."""
        if self._bucla and self._coada:
            self._bucla.call_soon_threadsafe(self._pune_in_coada, mesaj)

    def _pune_in_coada(self, mesaj: dict) -> None:
        try:
            self._coada.put_nowait(mesaj)
        except asyncio.QueueFull:
            log.warning("Coada de mesaje e plină; mesaj aruncat")

    async def _proceseaza_coada(self) -> None:
        while True:
            mesaj = await self._coada.get()
            try:
                await self.proceseaza(mesaj)
            except Exception:
                log.exception("Eroare la procesarea mesajului %s", mesaj)

    async def _tick(self) -> None:
        secunde = 0
        while True:
            await asyncio.sleep(1)
            secunde += 1
            try:
                await self.distribuie(self.motor.tick())
                self._inchide_ws_expirate()
                if secunde % 10 == 0:
                    await self.difuzeaza(self.mesaj_sistem())
                if secunde % 3600 == 0:
                    self.db.curata_citiri_vechi()
            except Exception:
                log.exception("Eroare în tick")

    # ------------------------------------------------------------ mesaje de la Arduino

    async def proceseaza(self, mesaj: dict) -> None:
        tip = mesaj.get("tip")
        if tip is None and "camera" in mesaj:
            await self._citire({k: v for k, v in mesaj.items() if k != "seq"})
        elif tip == "eveniment":
            await self._eveniment_arduino(mesaj)
        elif tip == "log":
            if self._log_arduino and not self._log_arduino.done():
                self._log_arduino.set_result(mesaj)
        elif tip == "ack" and not mesaj.get("ok"):
            log.warning("Arduino a refuzat comanda %s: %s", mesaj.get("cmd"), mesaj.get("eroare"))

    async def _citire(self, citire: dict) -> None:
        camera = citire["camera"]
        acum = time.time()
        self.db.salveaza_citire(citire, acum)
        self.ultimele[camera] = {**citire, "timp": acum}
        if isinstance(citire.get("baterie"), (int, float)):
            self.baterie = int(citire["baterie"])
        await self.difuzeaza({"tip": "senzori", "camera": camera,
                              "date": {k: v for k, v in citire.items() if k != "camera"}})
        if "curent" in citire and citire["curent"] != self.curent:
            await self._schimbare_curent(int(citire["curent"]))
        await self.distribuie(self.motor.analizeaza(citire))

    async def _eveniment_arduino(self, ev: dict) -> None:
        nume = ev.get("ev")
        log.info("Eveniment Arduino: %s", ev)
        if nume == "SONERIE":
            await self.sonerie()
        elif nume == "CURENT_OFF" and self.curent:
            await self._schimbare_curent(0)
        elif nume == "CURENT_ON" and not self.curent:
            await self._schimbare_curent(1)

    # ------------------------------------------------------------ pana de curent (2.16, 2.17)

    async def _schimbare_curent(self, curent: int) -> None:
        self.curent = curent
        if not curent:
            log.warning("PANĂ DE CURENT: trec în standby")
            self.db.incepe_pana()
            asyncio.create_task(self._viziune_post("/camera/opreste"))  # economisim bateria
        else:
            log.info("Curentul a revenit: cer jurnalul de la Arduino")
            asyncio.create_task(self._viziune_post("/camera/porneste"))
            asyncio.create_task(self._raport_dupa_pana())
        await self.difuzeaza(self.mesaj_sistem())

    async def _raport_dupa_pana(self, timeout: float = 5.0) -> None:
        self._log_arduino = asyncio.get_running_loop().create_future()
        jurnal = None
        if self.cititor.trimite_comanda("LOG:CITESTE"):
            try:
                jurnal = await asyncio.wait_for(self._log_arduino, timeout)
            except asyncio.TimeoutError:
                log.warning("Arduino nu a trimis jurnalul la timp")
        pana = self.db.termina_pana(jurnal)
        durata = (pana["sfarsit"] - pana["inceput"]) if pana else 0
        if jurnal:
            durata = max(durata, max((i.get("s", 0) for i in jurnal.get("intrari", [])), default=0))
        incidente = jurnal.get("incidente", 0) if jurnal else None
        minute = round(durata / 60, 1)
        if incidente is None:
            detalii = "jurnalul Arduino nu a putut fi citit"
        elif incidente == 0:
            detalii = "fără incidente"
        else:
            detalii = f"{incidente} incidente"
        self.raport_pana = {
            "tip": "raport_curent",
            "durata_s": round(durata),
            "incidente": incidente,
            "intrari": jurnal.get("intrari", []) if jurnal else [],
            "mesaj": f"În timpul pauzei de curent: {minute} minute, {detalii}.",
        }
        await self.difuzeaza(self.raport_pana)
        if jurnal is not None:
            self.cititor.trimite_comanda("LOG:STERGE")

    # ------------------------------------------------------------ sonerie și viziune

    async def sonerie(self) -> dict:
        rezultat = await self.recunoastere()
        locatar = None
        if rezultat and rezultat.get("gasit") and rezultat.get("locatar_id") is not None:
            locatar = self.db.locatar(int(rezultat["locatar_id"]))

        if locatar and locatar["rol"] in ("locatar", "admin"):
            self.db.adauga_jurnal(f"{locatar['nume']} (#{locatar['id']})", "USA:DESCHIDE (recunoaștere facială)", "permis")
            await self.deschide_usa()
            await self.distribuie(self.motor.actualizeaza_persoana(locatar["id"], "hol"))
        else:
            motiv = "camera indisponibilă" if rezultat is None else "persoană necunoscută"
            self.db.adauga_jurnal("necunoscut", "SONERIE", f"ușa rămâne închisă ({motiv})")

        mesaj = {"tip": "sonerie", "stream": "/video/usa", "identificat": locatar["nume"] if locatar else None}
        await self.difuzeaza(mesaj)
        return mesaj

    async def deschide_usa(self) -> bool:
        if not self.cititor.trimite_comanda("USA:DESCHIDE"):
            return False
        await self.distribuie(self.motor.eveniment_usa(True))

        async def inchide():
            await asyncio.sleep(DURATA_USA_S)
            await self.distribuie(self.motor.eveniment_usa(False))

        asyncio.create_task(inchide())
        return True

    def _antet_intern(self) -> dict:
        return {"X-Intern-Token": self.setari.intern_token}

    async def _recunoastere_viziune(self) -> dict | None:
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                r = await client.get(f"{self.setari.viziune_url}/recunoaste", headers=self._antet_intern())
                return r.json() if r.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            return None

    async def _viziune_post(self, cale: str) -> None:
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                await client.post(f"{self.setari.viziune_url}{cale}", headers=self._antet_intern())
        except httpx.HTTPError:
            log.info("Viziunea nu răspunde la %s", cale)

    # ------------------------------------------------------------ ieșirile motorului

    async def distribuie(self, mesaje: list[dict]) -> None:
        """Trimite fiecare mesaj al motorului unde trebuie (vezi algoritm/README.md)."""
        for m in mesaje:
            tip = m.get("tip")
            if tip == "comanda":
                self.cititor.trimite_comanda(m["comanda"])
                if m.get("durata_s") and m["comanda"] == "BUZZER:ON":
                    asyncio.get_running_loop().call_later(m["durata_s"], self._opreste_bip)
                continue
            if tip == "escaladare":
                await self.escaladeaza(m)
                continue
            if tip == "alerta":
                self.db.salveaza_alerta(m)
                log.warning("ALERTĂ %s [%s] %s", m.get("nivel"), m.get("camera"), m.get("mesaj"))
            elif tip == "alerta_rezolvata":
                self.db.rezolva_alerta(m["id"])
            await self.difuzeaza(m)
        await self._trimite_pozitii()

    def _opreste_bip(self) -> None:
        if not self.motor.buzzer_pornit:
            self.cititor.trimite_comanda("BUZZER:OFF")

    async def escaladeaza(self, m: dict) -> None:
        """Contactul de urgență. Telegram (2.18) e opțional; fără token, doar se notează."""
        log.warning("ESCALADARE către contactul de urgență: %s", m.get("mesaj"))
        self.db.adauga_jurnal("sistem", f"ESCALADARE alerta #{m.get('alerta_id')}", "trimisă")

    # ------------------------------------------------------------ persoane

    def reincarca_locatari(self) -> None:
        self._nume = {l["id"]: l["nume"] for l in self.db.lista_locatari()}

    def locatari_schimbati(self) -> None:
        self.reincarca_locatari()
        self.motor.seteaza_locatari(self.db.lista_locatari())

    async def _trimite_pozitii(self) -> None:
        pozitii = self.motor.pozitii()
        for pid in set(pozitii) | set(self._pozitii_trimise):
            camera = pozitii.get(pid)
            if self._pozitii_trimise.get(pid, "?") != camera:
                self._pozitii_trimise[pid] = camera
                if pid in self._nume:
                    await self.difuzeaza(self.mesaj_persoana(pid, camera))

    def mesaj_persoana(self, pid: int, camera: str | None) -> dict:
        return {"tip": "persoana", "id": pid, "nume": self._nume.get(pid, f"Locatar {pid}"), "camera": camera}

    # ------------------------------------------------------------ WebSocket

    def mesaj_sistem(self) -> dict:
        return {
            "tip": "sistem",
            "curent": self.curent,
            "baterie": self.baterie,
            "mod": "normal" if self.curent else "standby",
            "arduino_conectat": self.cititor.conectat,
        }

    def instantaneu(self) -> list[dict]:
        """Ce primește un display imediat ce se conectează."""
        mesaje = [self.mesaj_sistem()]
        pozitii = self.motor.pozitii()
        mesaje += [self.mesaj_persoana(pid, pozitii.get(pid)) for pid in self._nume]
        mesaje += [
            {"tip": "senzori", "camera": c, "date": {k: v for k, v in m.items() if k not in ("camera", "timp")}}
            for c, m in self.ultimele.items()
        ]
        mesaje += self.motor.stare_camere()
        mesaje += [{**a, "tip": "alerta"} for a in self.motor.alerte_active()]
        return mesaje

    def inscrie_ws(self, ws, utilizator) -> ClientWS:
        """Starea inițială și înscrierea se fac în același pas (fără await între ele),
        deci niciun mesaj nu se pierde și niciun mesaj vechi nu ajunge după unul nou."""
        client = ClientWS(utilizator)
        for mesaj in self.instantaneu():
            client.coada.put_nowait(mesaj)
        self.clienti_ws[ws] = client
        return client

    async def difuzeaza(self, mesaj: dict) -> None:
        for ws, client in list(self.clienti_ws.items()):
            try:
                client.coada.put_nowait(mesaj)
            except asyncio.QueueFull:
                log.warning("Display prea lent; îl deconectez")
                self.clienti_ws.pop(ws, None)
                asyncio.create_task(ws.close(code=1013))

    def _inchide_ws_expirate(self) -> None:
        acum = time.time()
        for ws, client in list(self.clienti_ws.items()):
            if client.utilizator.expira and client.utilizator.expira < acum:
                self.clienti_ws.pop(ws, None)
                asyncio.create_task(ws.close(code=4401))
