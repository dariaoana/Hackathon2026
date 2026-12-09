"""Simulator WebSocket pentru colegi (Ana - interfața, Ștefan - algoritmul, Sebi - soneria).

Trimite exact mesajele pe care le va trimite backend-ul real pe /ws, în formatul
fixat la Pasul 0, ca fiecare să poată lucra fără Arduino și fără backend.

Pornire (din folderul backend/, cu .venv activat):
    python -m simulator.ws_simulator --scenariu demo

Apoi:
    ws://localhost:8001/ws      <- conexiunea WebSocket (parametrul ?token=... e acceptat și ignorat)
    http://localhost:8001/      <- pagină de test care afișează mesajele live

Mesaje:
    {"tip":"senzori","camera":"baie","date":{...}}
    {"tip":"persoana","id":1,"nume":"Ion","camera":"living"}
    {"tip":"alerta","id":17,"timp":"2026-12-09T16:12:08+02:00","nivel":"urgenta","camera":"baie","mesaj":"..."}
    {"tip":"sistem","curent":0,"baterie":78,"mod":"standby"}
    {"tip":"sonerie","stream":"/video/usa","identificat":"Ion"}

ATENȚIE: regulile de alertă de aici sunt simple, doar pentru simulare.
Regulile reale vin din motorul lui Ștefan.
"""
from __future__ import annotations

import argparse
import asyncio
import itertools
import logging
import sys
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse

from simulator.casa import CAMERE, SCENARII, Casa

log = logging.getLogger("ws_simulator")

PERSOANA = {"id": 1, "nume": "Ion"}
INACTIVITATE_S = 30  # secunde fără mișcare (în afara patului) -> alertă de cădere


class Simulare:
    """Transformă starea casei în mesajele backend -> interfață."""

    def __init__(self, casa: Casa):
        self.casa = casa
        self._camera_persoana = casa.stare.persoana
        self._inactiv_din: float | None = None
        self._alerta_cadere_trimisa = False

    def instantaneu(self) -> list[dict]:
        """Starea curentă, trimisă imediat cuiva care tocmai s-a conectat."""
        return [self._sistem(), self._persoana()] + [self._senzori(c) for c in CAMERE]

    def pas(self, dt: float) -> list[dict]:
        casa = self.casa
        mesaje: list[dict] = []

        for ev in casa.pas(dt):
            mesaje.extend(self._din_eveniment(ev))

        if casa.stare.persoana != self._camera_persoana:
            self._camera_persoana = casa.stare.persoana
            mesaje.append(self._persoana())

        mesaje.extend(self._regula_inactivitate())
        mesaje.extend(self._senzori(c) for c in CAMERE)
        mesaje.append(self._sistem())
        return mesaje

    # ------------------------------------------------------------ conversii

    def _din_eveniment(self, ev: dict) -> list[dict]:
        nume = ev["ev"]
        if nume == "SONERIE":
            return [{"tip": "sonerie", "stream": "/video/usa", "identificat": PERSOANA["nume"]}]
        if nume == "ALARMA_GAZ":
            return [_alerta("urgenta", "bucatarie", "Scurgere de gaz! Alarma și ventilatorul au pornit.")]
        if nume == "ALARMA_GAZ_OPRITA":
            return [_alerta("info", "bucatarie", "Nivelul gazului a revenit la normal.")]
        if nume == "CURENT_OFF":
            return [_alerta("avertizare", None, "Pană de curent: sistemul funcționează pe baterie.")]
        if nume == "CURENT_ON":
            jurnal = self.casa.comanda("LOG:CITESTE")
            durata = max((i["s"] for i in jurnal["intrari"]), default=0)
            minute = round(durata / 60, 1)
            incidente = "fără incidente" if not jurnal["incidente"] else f"{jurnal['incidente']} incidente"
            return [_alerta("info", None, f"Curentul a revenit. În timpul pauzei de curent: {minute} minute, {incidente}.")]
        return []

    def _regula_inactivitate(self) -> list[dict]:
        stare = self.casa.stare
        in_pat = stare.persoana == "dormitor"
        if stare.persoana is None or stare.se_misca or in_pat:
            self._inactiv_din = None
            self._alerta_cadere_trimisa = False
            return []
        if self._inactiv_din is None:
            self._inactiv_din = self.casa.timp
        if not self._alerta_cadere_trimisa and self.casa.timp - self._inactiv_din >= INACTIVITATE_S:
            self._alerta_cadere_trimisa = True
            return [_alerta(
                "urgenta", stare.persoana,
                f"{PERSOANA['nume']} nu s-a mai mișcat de {INACTIVITATE_S} s în {stare.persoana}. Posibilă cădere!",
            )]
        return []

    def _senzori(self, camera: str) -> dict:
        date = self.casa.citire(camera)
        date.pop("camera")
        return {"tip": "senzori", "camera": camera, "date": date}

    def _persoana(self) -> dict:
        return {"tip": "persoana", **PERSOANA, "camera": self.casa.stare.persoana}

    def _sistem(self) -> dict:
        curent = self.casa.curent
        return {
            "tip": "sistem",
            "curent": curent,
            "baterie": int(self.casa.baterie),
            "mod": "normal" if curent else "standby",
        }


_id_alerta = itertools.count(1)


def _alerta(nivel: str, camera: str | None, mesaj: str) -> dict:
    return {
        "tip": "alerta",
        "id": next(_id_alerta),
        "timp": datetime.now().astimezone().isoformat(timespec="seconds"),
        "nivel": nivel,
        "camera": camera,
        "mesaj": mesaj,
    }


# ---------------------------------------------------------------- server

def creeaza_app(scenariu: str = "demo", interval: float = 2.0, seed: int | None = None) -> FastAPI:
    simulare = Simulare(Casa(scenariu, seed=seed))
    clienti: set[WebSocket] = set()

    async def bucla() -> None:
        while True:
            await asyncio.sleep(interval)
            for mesaj in simulare.pas(interval):
                if mesaj["tip"] in ("alerta", "sonerie", "persoana"):
                    log.info("%s", mesaj)
                for ws in list(clienti):
                    try:
                        await ws.send_json(mesaj)
                    except Exception:
                        clienti.discard(ws)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        task = asyncio.create_task(bucla())
        yield
        task.cancel()

    app = FastAPI(title="Simulator WebSocket", lifespan=lifespan)

    @app.websocket("/ws")
    async def ws_endpoint(ws: WebSocket):
        await ws.accept()
        for mesaj in simulare.instantaneu():
            await ws.send_json(mesaj)
        clienti.add(ws)
        try:
            while True:
                await ws.receive_text()  # ignorăm ce trimite clientul
        except WebSocketDisconnect:
            pass
        finally:
            clienti.discard(ws)

    @app.get("/", response_class=HTMLResponse)
    def pagina_test():
        return _PAGINA_TEST

    return app


_PAGINA_TEST = """<!DOCTYPE html>
<html lang="ro"><head><meta charset="utf-8"><title>Simulator WebSocket</title>
<style>
 body{font-family:system-ui,sans-serif;margin:1rem;background:#f6f6f4;color:#222}
 #stare{display:flex;gap:1rem;flex-wrap:wrap;margin-bottom:1rem}
 .card{background:#fff;border-radius:8px;padding:.6rem .8rem;min-width:9rem;box-shadow:0 1px 2px #0002}
 .card.ion{outline:3px solid #2a7}
 .card.gaz{background:#fdd}
 #log{font:12px ui-monospace,monospace;background:#fff;padding:.5rem;height:50vh;overflow:auto;border-radius:8px}
 .alerta{color:#b00;font-weight:bold}
</style></head><body>
<h2>Simulator WebSocket <small id="conex">(se conectează...)</small></h2>
<div id="sistem"></div>
<div id="stare"></div>
<h3>Mesaje</h3><div id="log"></div>
<script>
const camere={}, el=id=>document.getElementById(id);
let ion=null;
function deseneaza(){
  el("stare").innerHTML=Object.entries(camere).map(([c,d])=>
    `<div class="card ${c===ion?'ion':''} ${d.gaz>=400?'gaz':''}"><b>${c}</b>${c===ion?' 👤 Ion':''}<br>
     ${d.t}°C · ${d.h}%<br>gaz ${d.gaz} · CO ${d.co}<br>pir ${d.pir} · pat ${d.pat}</div>`).join("");
}
const ws=new WebSocket(`ws://${location.host}/ws?token=test`);
ws.onopen=()=>el("conex").textContent="(conectat)";
ws.onclose=()=>el("conex").textContent="(deconectat)";
ws.onmessage=e=>{
  const m=JSON.parse(e.data);
  if(m.tip==="senzori"){camere[m.camera]=m.date;deseneaza();return;}
  if(m.tip==="sistem"){el("sistem").textContent=`Curent: ${m.curent?'DA':'NU'} · baterie ${m.baterie}% · mod ${m.mod}`;return;}
  if(m.tip==="persoana"){ion=m.camera;deseneaza();}
  const linie=document.createElement("div");
  linie.className=m.tip;
  linie.textContent=new Date().toLocaleTimeString()+"  "+e.data;
  el("log").prepend(linie);
};
</script></body></html>"""


def main() -> None:
    p = argparse.ArgumentParser(description="Simulator WebSocket pentru interfață și algoritm")
    p.add_argument("--scenariu", choices=list(SCENARII), default="demo")
    p.add_argument("--host", default="127.0.0.1", help="0.0.0.0 ca să fie accesibil colegilor din rețea")
    p.add_argument("--port", type=int, default=8001)
    p.add_argument("--interval", type=float, default=2.0)
    p.add_argument("--seed", type=int, default=None)
    args = p.parse_args()

    import uvicorn

    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")  # diacritice corecte în consola Windows
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    log.info("Simulator pornit: ws://%s:%d/ws  |  pagină de test: http://%s:%d/",
             args.host, args.port, args.host, args.port)
    uvicorn.run(creeaza_app(args.scenariu, args.interval, args.seed), host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
