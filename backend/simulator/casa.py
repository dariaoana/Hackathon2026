"""Modelul unei case simulate, folosit de Arduino-ul fals si de simulatorul WebSocket.

Un scenariu e o functie timp -> Stare (unde e Ion, se misca, cat gaz e in
bucatarie, este curent etc.). Casa avanseaza in timp cu `pas(dt)`, aplica
logica locala a Arduino-ului (alarma de gaz, trecerea pe baterie) si intoarce
evenimentele aparute. `citire(camera)` da valorile senzorilor dintr-o camera.
"""
from __future__ import annotations

import random
from dataclasses import dataclass
from typing import Callable

CAMERE = ("hol", "living", "bucatarie", "baie", "dormitor")

# Praguri ale logicii locale de pe Arduino (valori analogice MQ, 0-1023)
PRAG_GAZ = 400
PRAG_GAZ_OPRIRE = 350  # histerezis: alarma se opreste doar sub acest prag
# Releele, ca pe placa reala (docs/protocol_arduino_pi.md)
RELEU_VENTILATOR = 1
RELEU_LUMINI = 2
RELEU_PI = 3  # alimentarea Pi-ului: comanda e refuzata
RELEU_VALVA = 4
RELEU_BATERIE = 5  # comutatorul retea -> baterie: il comuta doar Arduino
RELEE_NEESENTIALE = (RELEU_LUMINI, RELEU_VALVA)  # oprite pe baterie

# (temperatura, umiditate) de baza pe camera
_BAZA = {
    "hol": (22.0, 45),
    "living": (23.0, 48),
    "bucatarie": (24.0, 52),
    "baie": (25.0, 65),
    "dormitor": (21.5, 47),
}
_GAZ_NORMAL = 180


@dataclass(frozen=True)
class Stare:
    """Ce impune scenariul la un moment dat."""

    persoana: str | None = "living"  # camera lui Ion; None = afara, la usa
    se_misca: bool = True
    gaz_bucatarie: int = _GAZ_NORMAL
    curent: int = 1
    sonerie: bool = False  # True cat timp se apasa soneria


def _rampa(t: float, t0: float, t1: float, v0: float, v1: float) -> int:
    f = min(max((t - t0) / (t1 - t0), 0.0), 1.0)
    return int(v0 + (v1 - v0) * f)


# ---------------------------------------------------------------- scenarii

def scenariu_normal(t: float) -> Stare:
    """Ion se plimba prin casa, cate 10 s in fiecare camera. Ciclu 60 s."""
    traseu = ("dormitor", "hol", "bucatarie", "living", "baie", "dormitor")
    return Stare(persoana=traseu[int(t % 60 // 10)])


def scenariu_gaz(t: float) -> Stare:
    """Scurgere de gaz in bucatarie: creste 10-30 s, se mentine, scade. Ciclu 60 s."""
    t %= 60
    if t < 10:
        gaz = _GAZ_NORMAL
    elif t < 30:
        gaz = _rampa(t, 10, 30, _GAZ_NORMAL, 650)
    elif t < 45:
        gaz = 650
    else:
        gaz = _rampa(t, 45, 60, 650, _GAZ_NORMAL)
    return Stare(persoana="living", gaz_bucatarie=gaz)


def scenariu_cadere(t: float) -> Stare:
    """Ion intra in baie si nu se mai misca din secunda 15. Ciclu 60 s."""
    t %= 60
    if t < 10:
        return Stare(persoana="living")
    if t < 15:
        return Stare(persoana="baie")
    return Stare(persoana="baie", se_misca=False)


def scenariu_pana_curent(t: float) -> Stare:
    """Ion doarme; curentul cade intre secundele 15 si 45. Ciclu 60 s."""
    t %= 60
    return Stare(persoana="dormitor", se_misca=False, curent=0 if 15 <= t < 45 else 1)


def scenariu_demo(t: float) -> Stare:
    """Scenariul de demo din plan, pasii 1-7. Ciclu 130 s."""
    t %= 130
    if t < 5:  # Pas 1: Ion suna la usa
        return Stare(persoana=None, se_misca=False, sonerie=1 <= t < 4)
    if t < 25:  # Pas 2: se plimba prin casa
        traseu = ("hol", "living", "bucatarie", "baie")
        return Stare(persoana=traseu[int((t - 5) // 5)])
    if t < 60:  # Pas 3: cade in baie (alerta dupa 30 s fara miscare)
        return Stare(persoana="baie", se_misca=False)
    if t < 90:  # Pas 4: e ajutat, merge in living; scurgere de gaz in bucatarie
        if t < 72:
            gaz = _rampa(t, 62, 72, _GAZ_NORMAL, 650)
        elif t < 80:
            gaz = 650
        else:
            gaz = _rampa(t, 80, 90, 650, _GAZ_NORMAL)
        return Stare(persoana="living", gaz_bucatarie=gaz)
    # Pas 6-7: pana de curent 90-115, apoi revine
    return Stare(persoana="dormitor", se_misca=False, curent=0 if t < 115 else 1)


SCENARII: dict[str, Callable[[float], Stare]] = {
    "demo": scenariu_demo,
    "normal": scenariu_normal,
    "gaz": scenariu_gaz,
    "cadere": scenariu_cadere,
    "pana_curent": scenariu_pana_curent,
}


# ---------------------------------------------------------------- casa

class Casa:
    def __init__(self, scenariu: str = "demo", seed: int | None = None):
        if scenariu not in SCENARII:
            raise ValueError(f"Scenariu necunoscut: {scenariu}. Alege din: {', '.join(SCENARII)}")
        self.scenariu = scenariu
        self._functie = SCENARII[scenariu]
        self._rng = random.Random(seed)

        self.timp = 0.0
        self.stare = self._functie(0.0)
        self.relee = {n: False for n in range(1, 6)}
        self.relee[RELEU_PI] = True
        self.lumini_clipesc = False
        self.lumina_intrare = False
        self.watchdog_pi = False  # master-slave: oprite pana le porneste Pi-ul
        self.sursa_activa = False
        self.buzzer = False
        self.alarma_gaz = False
        self.baterie = 100.0
        self.usa_deschisa_pana = -1.0

        # Jurnalul "EEPROM": ce s-a intamplat in timpul ultimei pene de curent
        self.jurnal: list[dict] = []
        self._inceput_pana: float | None = None
        self.ultima_pauza_s: float | None = None
        self.incidente_pauza = 0

    @property
    def curent(self) -> int:
        return self.stare.curent

    @property
    def usa_deschisa(self) -> bool:
        return self.timp < self.usa_deschisa_pana

    # ------------------------------------------------------------ timp

    def pas(self, dt: float) -> list[dict]:
        """Avanseaza simularea cu dt secunde. Intoarce evenimentele spontane ale Arduino-ului."""
        self.timp += dt
        anterior, self.stare = self.stare, self._functie(self.timp)
        evenimente: list[dict] = []

        if self.stare.sonerie and not anterior.sonerie:
            evenimente.append(self._eveniment("SONERIE", camera="hol"))

        if anterior.curent and not self.stare.curent:
            self._inceput_pana = self.timp
            self.jurnal = []
            self._in_jurnal("CURENT_OFF")
            for n in RELEE_NEESENTIALE:
                self.relee[n] = False
            evenimente.append(self._eveniment("CURENT_OFF"))
        elif not anterior.curent and self.stare.curent:
            self._in_jurnal("CURENT_ON")
            self.ultima_pauza_s = self.timp - self._inceput_pana
            self.incidente_pauza = sum(1 for i in self.jurnal if not i["ev"].startswith("CURENT_"))
            self._inceput_pana = None
            evenimente.append(self._eveniment("CURENT_ON"))

        if self.stare.curent:
            self.baterie = min(100.0, self.baterie + 0.5 * dt)
        else:
            self.baterie = max(0.0, self.baterie - 0.3 * dt)

        # Logica locala de siguranta: merge fara Pi
        gaz = self.stare.gaz_bucatarie
        if not self.alarma_gaz and gaz >= PRAG_GAZ:
            self._seteaza_alarma(True)
            self._in_jurnal("ALARMA_GAZ")
            evenimente.append(self._eveniment("ALARMA_GAZ", camera="bucatarie", valoare=gaz))
        elif self.alarma_gaz and gaz < PRAG_GAZ_OPRIRE:
            self._seteaza_alarma(False)
            self._in_jurnal("ALARMA_GAZ_OPRITA")
            evenimente.append(self._eveniment("ALARMA_GAZ_OPRITA", camera="bucatarie", valoare=gaz))

        return evenimente

    def _seteaza_alarma(self, pornita: bool) -> None:
        self.alarma_gaz = pornita
        self.buzzer = pornita
        self.relee[RELEU_VENTILATOR] = pornita

    def _eveniment(self, nume: str, **extra) -> dict:
        return {"tip": "eveniment", "ev": nume, **extra}

    def _in_jurnal(self, nume: str) -> None:
        if self._inceput_pana is not None:
            self.jurnal.append({"s": int(self.timp - self._inceput_pana), "ev": nume})

    # ------------------------------------------------------------ senzori

    def citire(self, camera: str) -> dict:
        """Valorile senzorilor dintr-o camera, in formatul din protocol (fara seq)."""
        rng = self._rng
        t, h = _BAZA[camera]
        prezent = self.stare.persoana == camera

        gaz = self.stare.gaz_bucatarie if camera == "bucatarie" else _GAZ_NORMAL
        gaz = max(0, gaz + rng.randint(-5, 5))
        aer = 210 + max(0, gaz - _GAZ_NORMAL) // 2 + rng.randint(-5, 5)

        return {
            "camera": camera,
            "t": round(t + rng.uniform(-0.2, 0.2), 1),
            "h": h + rng.randint(-1, 1),
            "gaz": gaz,
            "co": 40 + rng.randint(-3, 3),
            "aer": aer,
            "flacara": 0,
            "pir": int(prezent and self.stare.se_misca),
            "apa": 0,
            "pat": int(prezent and camera == "dormitor" and not self.stare.se_misca),
            "curent": self.stare.curent,
        }

    # ------------------------------------------------------------ comenzi

    def raport_jurnal(self) -> dict:
        """Ce ar intoarce LOG:CITESTE: intrarile si rezumatul ultimei pauze."""
        return {
            "intrari": list(self.jurnal),
            "ultima_pauza_s": self.ultima_pauza_s,
            "incidente_pauza": self.incidente_pauza if self.ultima_pauza_s is not None else -1,
            "pauza_in_curs": int(self._inceput_pana is not None),
        }

    def comanda(self, text: str) -> dict | None:
        """Executa o comanda Pi -> Arduino. Intoarce ack-ul (formatul real) sau None
        pentru comenzile fara ack (HEARTBEAT, STARE, LOG:CITESTE)."""
        text = text.strip()
        parti = text.split(":")
        nume = parti[0]

        def ack(ok: bool = True, motiv: str | None = None) -> dict:
            r = {"tip": "ack", "cmd": text, "ok": int(ok)}
            if motiv:
                r["motiv"] = motiv
            r["sursa"] = "pi"
            return r

        if text in ("HEARTBEAT", "STARE", "LOG:CITESTE"):
            return None

        if nume == "BUZZER" and len(parti) == 2 and parti[1] in ("ON", "OFF"):
            self.buzzer = parti[1] == "ON" or self.alarma_gaz
            return ack()

        if nume == "RELEU" and len(parti) == 3 and parti[2] in ("ON", "OFF", "CLIPESTE"):
            if not parti[1].isdigit() or int(parti[1]) not in self.relee:
                return ack(False, "releu_inexistent")
            nr, stare = int(parti[1]), parti[2]
            if nr == RELEU_BATERIE:
                return ack(False, "automat")
            if nr == RELEU_PI:
                return ack(False, "rezervat")
            if stare == "CLIPESTE" and nr != RELEU_LUMINI:
                return ack(False, "format")
            if nr == RELEU_VENTILATOR and stare == "OFF" and self.alarma_gaz:
                return ack(False, "alarma_locala_activa")
            if nr in RELEE_NEESENTIALE and stare != "OFF" and not self.curent:
                return ack(False, "standby")
            self.relee[nr] = stare != "OFF"
            if nr == RELEU_LUMINI:
                self.lumini_clipesc = stare == "CLIPESTE"
            return ack()

        if text == "USA:DESCHIDE":
            self.usa_deschisa_pana = self.timp + 5
            return ack()
        if text == "USA:INCHIDE":
            self.usa_deschisa_pana = -1.0
            return ack()

        if nume == "LUMINA" and len(parti) == 3 and parti[1] == "INTRARE" and parti[2] in ("ON", "OFF"):
            self.lumina_intrare = parti[2] == "ON"
            return ack()

        if nume == "WATCHDOG" and len(parti) == 2 and parti[1] in ("ON", "OFF"):
            self.watchdog_pi = parti[1] == "ON"
            return ack()

        if nume == "SURSA" and len(parti) == 2 and parti[1] in ("ON", "OFF"):
            self.sursa_activa = parti[1] == "ON"
            return ack()

        if text == "LOG:STERGE":
            self.jurnal = []
            self.ultima_pauza_s = None
            self.incidente_pauza = 0
            return ack()

        if text == "CALIBREAZA":
            return ack()

        return ack(False, "necunoscuta" if ":" not in text or nume not in ("BUZZER", "RELEU", "USA", "LUMINA", "LOG")
                   else "format")
