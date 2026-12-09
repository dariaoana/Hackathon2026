"""Backend-ul: API REST + WebSocket (2.6, 2.7) cu securitate (2.9, 2.10, 2.12, 2.15).

Pornire (din folderul backend/):
    python -m simulator.arduino_fals          # în alt terminal, dacă nu ai placa
    uvicorn app.main:app --reload

Contractul rutelor: docs/api.md.
"""
from __future__ import annotations

import asyncio
import hmac
import logging
import sys
import time
from contextlib import asynccontextmanager
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, Field
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.auth import (
    Blocare, ServiciuToken, Utilizator, e_locala, interzis, neautorizat, sursa_cererii, token_din_cerere,
)
from app.config import Setari, incarca_setari
from app.criptare import Criptor
from app.db import BazaDate, EroareDate
from app.nucleu import RELEE_NEESENTIALE, Nucleu
from app.serial_arduino import CititorSerial

if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")  # diacritice corecte în consola Windows
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s", datefmt="%H:%M:%S")
log = logging.getLogger("api")

ANTETE_SECURITATE = {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; "
                               "frame-ancestors 'none'",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000",
    "Cache-Control": "no-store",
}


# ---------------------------------------------------------------- corpurile cererilor

class CererePin(BaseModel):
    pin: str = Field(min_length=1, max_length=16)


class LocatarNou(BaseModel):
    nume: str = Field(min_length=1, max_length=60)
    rol: Literal["admin", "locatar", "vizitator"]
    pin: str | None = Field(default=None, max_length=16)
    categorii: list[str] = Field(default_factory=list, max_length=10)
    varsta: int | None = Field(default=None, ge=0, le=130)
    date_medicale: dict | None = None
    contact_urgenta: dict | None = None


class ComandaReleu(BaseModel):
    releu: int = Field(ge=1, le=4)
    stare: Literal["ON", "OFF", "CLIPESTE"]


class CerereAjutor(BaseModel):
    locatar_id: int | None = None
    camera: str | None = None


class FataNoua(BaseModel):
    locatar_id: int
    embedding: list[float] = Field(min_length=1, max_length=2048)


class PersoanaVazuta(BaseModel):
    id: int
    camera: str | None


# ---------------------------------------------------------------- aplicația

def creeaza_app(setari: Setari | None = None, db: BazaDate | None = None, cititor=None,
                motor=None, recunoastere=None) -> FastAPI:
    setari = setari or incarca_setari()
    db = db or BazaDate(setari.db_path, Criptor(setari.fernet_key), secret_pin=setari.jwt_secret)
    cititor = cititor or CititorSerial(setari.serial_url, setari.serial_baud)
    nucleu = Nucleu(setari, db, cititor, motor=motor, recunoastere=recunoastere)
    tokenuri = ServiciuToken(setari.jwt_secret, setari.jwt_expira_min)
    blocare = Blocare(setari.login_max_incercari, setari.login_blocare_min * 60)
    limiter = Limiter(key_func=get_remote_address)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await nucleu.porneste()
        yield
        await nucleu.opreste()

    app = FastAPI(title="Casa inteligentă - backend", version="0.2.0", lifespan=lifespan,
                  docs_url="/docs", redoc_url=None)
    app.state.nucleu = nucleu
    app.state.db = db
    app.state.tokenuri = tokenuri
    app.state.blocare = blocare
    app.state.limiter = limiter

    # ------------------------------------------------------------ middleware și erori

    @app.middleware("http")
    async def antete_securitate(request: Request, call_next):
        raspuns = await call_next(request)
        for k, v in ANTETE_SECURITATE.items():
            raspuns.headers.setdefault(k, v)
        return raspuns

    @app.exception_handler(RateLimitExceeded)
    async def prea_multe_cereri(request: Request, _exc):
        db.adauga_jurnal(sursa_cererii(request), f"{request.method} {request.url.path}", "refuzat (429)")
        return JSONResponse(status_code=429, content={"detail": "Prea multe cereri"})

    @app.exception_handler(Exception)
    async def eroare_interna(request: Request, exc: Exception):
        log.exception("Eroare internă la %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Eroare internă"})  # fără detalii

    # ------------------------------------------------------------ dependențe de securitate

    def jurnal(request: Request, utilizator: Utilizator | None, rezultat: str, actiune: str | None = None):
        cine = utilizator.eticheta if utilizator else f"necunoscut ({sursa_cererii(request)})"
        db.adauga_jurnal(cine, actiune or f"{request.method} {request.url.path}", rezultat)

    def cere(rol_minim: str):
        def dependenta(request: Request) -> Utilizator:
            utilizator = tokenuri.verifica(token_din_cerere(request))
            if utilizator is None:
                jurnal(request, None, "refuzat (401)")
                raise neautorizat()
            if not utilizator.are_rol(rol_minim):
                jurnal(request, utilizator, "refuzat (403)")
                raise interzis()
            return utilizator
        return dependenta

    def doar_intern(request: Request) -> None:
        primit = request.headers.get("x-intern-token", "")
        if not (setari.intern_token and e_locala(request)
                and hmac.compare_digest(primit, setari.intern_token)):
            jurnal(request, None, "refuzat (intern)")
            raise interzis("Acces intern refuzat")

    afisaj, vizitator, locatar, admin = (Depends(cere(r)) for r in ("afisaj", "vizitator", "locatar", "admin"))

    def verifica_camera(camera: str) -> str:
        if camera not in setari.camere:
            raise HTTPException(status_code=404, detail="Cameră inexistentă")
        return camera

    def raspuns_token(utilizator: Utilizator) -> dict:
        token, durata = tokenuri.creeaza(utilizator)
        return {"token": token, "expira_in": durata,
                "utilizator": {"id": utilizator.id, "nume": utilizator.nume, "rol": utilizator.rol}}

    # ------------------------------------------------------------ public

    @app.get("/health")
    def health():
        return {"status": "ok", "arduino_conectat": cititor.conectat, "curent": nucleu.curent}

    @app.get("/camere")
    def camere():
        stari = {s["camera"]: s for s in nucleu.motor.stare_camere()}
        ocupate = set(nucleu.motor.pozitii().values())
        rezultat = []
        for c in setari.camere:
            ultima = nucleu.ultimele.get(c)
            stare = stari.get(c, {})
            rezultat.append({
                "id": c,
                "senzori": {k: v for k, v in ultima.items() if k not in ("camera", "timp")} if ultima else None,
                "nivel": stare.get("nivel"),
                "culoare": stare.get("culoare", "gri"),
                "scor": stare.get("scor", 0),
                "ocupata": c in ocupate or bool(ultima and ultima.get("pir")),
                "actualizat_la": ultima["timp"] if ultima else None,
            })
        return rezultat

    # ------------------------------------------------------------ autentificare

    @app.post("/auth/dispozitiv")
    def auth_dispozitiv(request: Request):
        if not e_locala(request):
            jurnal(request, None, "refuzat (nu e de pe Pi)")
            raise interzis("Doar display-ul de pe Pi poate cere acest token")
        return raspuns_token(Utilizator(id=None, nume="Display", rol="afisaj"))

    @app.post("/auth/pin")
    @limiter.limit("5/minute")
    def auth_pin(request: Request, cerere: CererePin):
        sursa = sursa_cererii(request)
        ramas = blocare.ramas_blocat(sursa)
        if ramas:
            jurnal(request, None, "refuzat (blocat)", "LOGIN PIN")
            return JSONResponse(status_code=423, content={
                "detail": f"Prea multe încercări. Încearcă din nou peste {max(1, round(ramas / 60))} minute.",
                "deblocare_in": ramas})

        gasit = db.gaseste_dupa_pin(cerere.pin)
        if gasit is None:
            incercari = blocare.esec(sursa)
            jurnal(request, None, "refuzat (PIN greșit)", "LOGIN PIN")
            if incercari == 0:
                ramas = blocare.ramas_blocat(sursa)
                return JSONResponse(status_code=423, content={
                    "detail": "Prea multe încercări. Contul e blocat temporar.", "deblocare_in": ramas})
            return JSONResponse(status_code=401, content={"detail": "PIN greșit", "incercari_ramase": incercari})

        blocare.succes(sursa)
        utilizator = Utilizator(id=gasit["id"], nume=gasit["nume"], rol=gasit["rol"])
        jurnal(request, utilizator, "permis", "LOGIN PIN")
        return raspuns_token(utilizator)

    @app.post("/auth/fata")
    @limiter.limit("5/minute")
    async def auth_fata(request: Request):
        rezultat = await nucleu.recunoastere()
        if rezultat is None:
            raise HTTPException(status_code=503, detail="Camera nu este disponibilă")
        gasit = db.locatar(int(rezultat["locatar_id"])) if rezultat.get("gasit") else None
        if gasit is None:
            jurnal(request, None, "refuzat (față nerecunoscută)", "LOGIN FAȚĂ")
            raise HTTPException(status_code=401, detail="Față nerecunoscută")
        utilizator = Utilizator(id=gasit["id"], nume=gasit["nume"], rol=gasit["rol"])
        jurnal(request, utilizator, "permis", "LOGIN FAȚĂ")
        return raspuns_token(utilizator)

    # ------------------------------------------------------------ camere și alerte

    @app.get("/camere/{camera}/istoric")
    def istoric(camera: str, ore: int = Query(1, ge=1, le=24), _u: Utilizator = afisaj):
        verifica_camera(camera)
        return {"camera": camera, "puncte": db.istoric(camera, time.time() - ore * 3600)}

    @app.get("/alerte")
    def alerte(neconfirmate: bool = False, limita: int = Query(50, ge=1, le=500), _u: Utilizator = afisaj):
        return db.lista_alerte(neconfirmate=neconfirmate, limita=limita)

    @app.post("/alerte/{alerta_id}/confirma")
    async def confirma(alerta_id: int, request: Request, u: Utilizator = vizitator):
        alerta = db.confirma_alerta(alerta_id, u.nume)
        if alerta is None:
            raise HTTPException(status_code=404, detail="Alertă inexistentă")
        jurnal(request, u, "permis")
        mesaje = nucleu.motor.confirma(alerta_id, utilizator=u.nume)
        if not any(m.get("tip") == "alerta_confirmata" for m in mesaje):
            mesaje.append({"tip": "alerta_confirmata", "id": alerta_id, "utilizator": u.nume, "timp": time.time()})
        await nucleu.distribuie(mesaje)
        return alerta

    @app.post("/ajutor")
    async def ajutor(request: Request, cerere: CerereAjutor | None = None, u: Utilizator = afisaj):
        """Butonul „Cheamă ajutor” de pe display: merge fără PIN, intenționat."""
        cerere = cerere or CerereAjutor()
        if cerere.camera is not None:
            verifica_camera(cerere.camera)
        jurnal(request, u, "permis")
        await nucleu.distribuie(nucleu.motor.cere_ajutor(locatar_id=cerere.locatar_id, camera=cerere.camera))
        return {"ok": True}

    # ------------------------------------------------------------ locatari

    @app.get("/locatari")
    def lista_locatari(u: Utilizator = locatar):
        pozitii = nucleu.motor.pozitii()
        return [{**l, "camera": pozitii.get(l["id"])} for l in db.lista_locatari()]

    @app.get("/locatari/{locatar_id}")
    def un_locatar(locatar_id: int, request: Request, u: Utilizator = locatar):
        if u.rol != "admin" and u.id != locatar_id:
            jurnal(request, u, "refuzat (date medicale ale altcuiva)")
            raise interzis("Poți vedea doar datele tale")
        gasit = db.locatar(locatar_id, cu_date_sensibile=True)
        if gasit is None:
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        jurnal(request, u, "permis (date medicale)")
        return {**gasit, "camera": nucleu.motor.pozitii().get(locatar_id)}

    @app.post("/locatari", status_code=201)
    def adauga_locatar(cerere: LocatarNou, request: Request, u: Utilizator = admin):
        try:
            lid = db.adauga_locatar(**cerere.model_dump())
        except EroareDate as e:
            cod = 409 if "deja folosit" in str(e) else 422
            raise HTTPException(status_code=cod, detail=str(e)) from None
        nucleu.locatari_schimbati()
        jurnal(request, u, f"permis (locatar #{lid} creat)")
        return db.locatar(lid, cu_date_sensibile=True)

    @app.delete("/locatari/{locatar_id}", status_code=204)
    async def sterge_locatar(locatar_id: int, request: Request, u: Utilizator = admin):
        if not db.sterge_locatar(locatar_id):
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        nucleu.reincarca_locatari()
        await nucleu.distribuie(nucleu.motor.sterge_locatar(locatar_id))
        jurnal(request, u, f"permis (locatar #{locatar_id} șters complet)")
        return Response(status_code=204)

    # ------------------------------------------------------------ comenzi

    def cere_arduino():
        if not cititor.conectat:
            raise HTTPException(status_code=503, detail="Arduino neconectat")

    @app.post("/comenzi/releu")
    def comanda_releu(cerere: ComandaReleu, request: Request, u: Utilizator = locatar):
        cere_arduino()
        if cerere.stare != "OFF" and not nucleu.curent and cerere.releu in RELEE_NEESENTIALE:
            raise HTTPException(status_code=409, detail="Pe baterie: releu neesențial blocat")
        cititor.trimite_comanda(f"RELEU:{cerere.releu}:{cerere.stare}")
        jurnal(request, u, "permis", f"RELEU:{cerere.releu}:{cerere.stare}")
        return {"ok": True}

    @app.post("/comenzi/usa")
    async def comanda_usa(request: Request, u: Utilizator = locatar):
        cere_arduino()
        await nucleu.deschide_usa()
        jurnal(request, u, "permis", "USA:DESCHIDE")
        return {"ok": True}

    # ------------------------------------------------------------ admin

    @app.get("/jurnal-acces")
    def jurnal_acces(limita: int = Query(100, ge=1, le=1000), _u: Utilizator = admin):
        valid, compromis = db.verifica_jurnal()
        return {"lant_valid": valid, "prima_intrare_compromisa": compromis, "intrari": db.jurnal(limita)}

    @app.get("/diagnostic/serial")
    def diagnostic_serial(_u: Utilizator = admin):
        return {"url": setari.serial_url, "conectat": cititor.conectat, "statistici": cititor.stat.ca_dict(),
                "raport_ultima_pana": nucleu.raport_pana}

    # ------------------------------------------------------------ video de la ușă

    @app.get("/video/usa")
    async def video_usa(_u: Utilizator = afisaj):
        client = httpx.AsyncClient(timeout=httpx.Timeout(5.0, read=None))
        try:
            cerere = client.build_request("GET", f"{setari.viziune_url}/video/usa", headers=nucleu._antet_intern())
            sursa = await client.send(cerere, stream=True)
        except httpx.HTTPError:
            await client.aclose()
            raise HTTPException(status_code=503, detail="Camera nu este disponibilă") from None

        async def flux():
            try:
                async for bucata in sursa.aiter_raw():
                    yield bucata
            finally:
                await sursa.aclose()
                await client.aclose()

        return StreamingResponse(flux(), media_type=sursa.headers.get("content-type", "multipart/x-mixed-replace"))

    # ------------------------------------------------------------ rute interne (viziune, doar 127.0.0.1)

    @app.get("/intern/fete", dependencies=[Depends(doar_intern)])
    def fete():
        return db.toate_fetele()

    @app.post("/intern/fete", status_code=201, dependencies=[Depends(doar_intern)])
    def fata_noua(cerere: FataNoua, request: Request):
        try:
            db.salveaza_fata(cerere.locatar_id, cerere.embedding)
        except EroareDate as e:
            raise HTTPException(status_code=422, detail=str(e)) from None
        jurnal(request, None, f"permis (față înregistrată pentru #{cerere.locatar_id})", "FAȚĂ NOUĂ")
        return {"ok": True}

    @app.post("/intern/sonerie", dependencies=[Depends(doar_intern)])
    async def sonerie_intern():
        return await nucleu.sonerie()

    @app.post("/intern/persoana", dependencies=[Depends(doar_intern)])
    async def persoana_vazuta(cerere: PersoanaVazuta):
        if cerere.camera not in (None, "afara") and cerere.camera not in setari.camere:
            raise HTTPException(status_code=404, detail="Cameră inexistentă")
        await nucleu.distribuie(nucleu.motor.actualizeaza_persoana(cerere.id, cerere.camera))
        return {"ok": True}

    # ------------------------------------------------------------ WebSocket

    @app.websocket("/ws")
    async def ws(websocket: WebSocket):
        utilizator = tokenuri.verifica(websocket.query_params.get("token"))
        if utilizator is None:
            db.adauga_jurnal(f"necunoscut ({websocket.client.host if websocket.client else '?'})", "WS /ws",
                             "refuzat (401)")
            await websocket.close(code=4401)  # înainte de accept: conexiunea e refuzată
            return
        await websocket.accept()
        client = nucleu.inscrie_ws(websocket, utilizator)

        async def trimite():
            while True:
                await websocket.send_json(await client.coada.get())

        expeditor = asyncio.create_task(trimite())
        try:
            while True:
                await websocket.receive_text()  # clientul nu trimite comenzi pe WS
        except WebSocketDisconnect:
            pass
        finally:
            nucleu.clienti_ws.pop(websocket, None)
            expeditor.cancel()

    return app


app = creeaza_app()
