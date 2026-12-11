"""Backend-ul: API REST + WebSocket (2.6, 2.7) cu securitate (2.9, 2.10, 2.12, 2.15).

Pornire (din folderul backend/):
    python -m simulator.arduino_fals          # in alt terminal, daca nu ai placa
    uvicorn app.main:app --reload

Protocoale: docs/protocol_arduino_pi.md, docs/protocol_viziune.md. Rutele: /docs.
"""
from __future__ import annotations

import asyncio
import glob
import hashlib
import hmac
import html
import logging
import math
import os
import re
import secrets
import sys
import time
from datetime import datetime
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from jose import jwt
from pydantic import BaseModel, Field
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from starlette.background import BackgroundTask

from app.auth import (
    ALGORITM, Blocare, ServiciuToken, Utilizator, e_locala, interzis, neautorizat, sursa_cererii,
    token_din_cerere,
)
from app.config import Setari, incarca_setari
from app.db import DIZABILITATI, BazaDate, EroareDate
from app.mesaje import MAX_TEXT, catalog_public
from app.notificari import verifica_abonament
from app.nucleu import Nucleu
from app.santinela import Santinela, firewall_ufw
from app.stick import Schimbare
from app.spotify import EroareSpotify, Spotify
from app.seif import (NUME_FISIER_STICK, DateBlocate, EroareCriptare, EroareStick, Seif, continut_fisier_stick,
                      normalizeaza_parola, serie_stick)
from app.serial_arduino import CititorSerial
from app.viziune import ClientViziune

if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")  # diacritice corecte in consola Windows
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s", datefmt="%H:%M:%S")
log = logging.getLogger("api")


class FaraTokenInLoguri(logging.Filter):
    """Token-ul vine uneori in URL (<img src=...?token=>): nu-l scriem in jurnalul serverului."""

    _model = re.compile(r"(token=)[^&\s\"]+")

    def filter(self, record: logging.LogRecord) -> bool:
        if record.args:
            record.args = tuple(self._model.sub(r"\1***", a) if isinstance(a, str) else a for a in record.args)
        return True


logging.getLogger("uvicorn.access").addFilter(FaraTokenInLoguri())

VARSTA_MAJORAT = 18   # sub 18 ani (sau categoria „copil”): fara Alerte, Persoane si Jurnal
BILET_CAMERA_S = 60   # biletul pentru imaginea camerei pe telefon: valabil 60 s, o singura folosire

ANTETE_SECURITATE = {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; "
                               "frame-ancestors 'none'",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000",
    "Cache-Control": "no-store",
}

# Paginile interfetei (Next.js export static) au scripturi inline: CSP-ul lor le permite, restul ramane strict
CSP_PAGINI = ("default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
              "img-src 'self' data: blob: https://i.scdn.co; media-src 'self' https:; font-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'")


class FaraPrefixApi:
    """Interfata cheama /api/...: aceleasi rute ca fara prefix (docs/api.md)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            cale = scope.get("path", "")
            if cale == "/api" or cale.startswith("/api/"):
                scope = {**scope, "path": cale[4:] or "/", "raw_path": (cale[4:] or "/").encode()}
        await self.app(scope, receive, send)


# Antetele puse de un proxy (tailscale serve): cererea vine de la 127.0.0.1, dar NU e ecranul casei
ANTETE_PROXY = ("x-forwarded-for", "x-forwarded-host", "tailscale-user-login")


ORIGINI_ECRAN = {"localhost", "127.0.0.1", "[::1]"}


def vine_prin_proxy(conexiune) -> bool:
    return any(h in conexiune.headers for h in ANTETE_PROXY)


def origine_ecran(conexiune) -> bool:
    """Fara Origin (curl, servicii) sau o pagina a casei (http://localhost:3000, :8000). O pagina straina
    deschisa in browserul Pi-ului are alt Origin: nu primeste drepturile ecranului (CSWSH / CSRF)."""
    origine = conexiune.headers.get("origin")
    if origine is None:
        return True
    gazda = urlsplit(origine).hostname or ""
    return (f"[{gazda}]" if ":" in gazda else gazda) in ORIGINI_ECRAN


def display_local(conexiune) -> bool:
    """Ecranul de pe Pi (127.0.0.1, fara proxy, pagina a casei). Orice altceva e „telefon” (prin Tailscale)."""
    return e_locala(conexiune) and not vine_prin_proxy(conexiune) and origine_ecran(conexiune)


MESAJ_DOAR_ECRAN = ("Pe telefon se vede doar starea casei si se pot folosi butoanele. "
                    "Datele personale se vad doar pe ecranul din casa.")
MESAJ_BLOCAT = "Datele sunt criptate: introdu stick-ul cu cheia in Raspberry Pi"


# Releele (docs/protocol_arduino_pi.md): 1 ventilator, 2 lumini, 3 Pi/display (refuzat), 4 electrovalva
RELEU_PI = 3
RELEU_LUMINI = 2
RELEU_ELECTROVALVA = 4

# Radio (Divertisment): posturile care emit doar pe http trec prin backend, ca pagina deschisa pe
# telefon (https, prin Tailscale) sa le poata reda. Doar lista asta: nu e un proxy deschis.
RADIO_HTTP = {
    "actualitati": "http://stream2.srr.ro:8000/;stream.mp3",
    "cultural": "http://stream2.srr.ro:8012/;stream.mp3",
    "muzical": "http://stream2.srr.ro:8022/;stream.mp3",
}
# Posturile din interfata (interfata/lib/radio.tsx): doar acestea se pot cere pe toate ecranele
POSTURI_RADIO = (*RADIO_HTTP, "magic", "europa", "digi", "pro", "kiss", "rock", "virgin")


# ---------------------------------------------------------------- corpurile cererilor

class CerereAmprenta(BaseModel):
    id: int


class CererePin(BaseModel):
    pin: str = Field(min_length=1, max_length=16)


class CerereUsaFata(BaseModel):
    pornit: bool


class CerereAsistenta(BaseModel):
    valoare: bool | None = None    # True / False = alegerea adminului; null = automat (varsta si afectiuni)


class CerereDeblocare(BaseModel):
    ip: str = Field(min_length=3, max_length=45)


class CerereCheckin(BaseModel):
    ora: str | None = None         # "HH:MM" = pana la ce ora zice persoana „Sunt bine”; null = oprit


class LocatarNou(BaseModel):
    nume: str = Field(min_length=1, max_length=60)
    rol: Literal["admin", "locatar", "vizitator"]
    pin: str | None = Field(default=None, max_length=16)
    categorii: list[str] = Field(default_factory=list, max_length=10)
    varsta: int | None = Field(default=None, ge=0, le=130)
    # modul de asistenta cand ramane singur(a) acasa: null = automat; de la PRAG_VARSTA_ASISTENTA ani e mereu pornit
    asistenta: bool | None = None
    date_medicale: dict | None = None
    contact_urgenta: dict | None = None
    # forma interfetei: text simplu (se pune in date_medicale / contact_urgenta, criptate)
    afectiuni: str | None = Field(default=None, max_length=500)
    contact: str | None = Field(default=None, max_length=200)

    def pentru_db(self) -> dict:
        d = self.model_dump(exclude={"afectiuni", "contact"})
        if self.afectiuni and not d["date_medicale"]:
            d["date_medicale"] = {"afectiuni": [a.strip() for a in self.afectiuni.split(",") if a.strip()]}
        if self.contact and not d["contact_urgenta"]:
            d["contact_urgenta"] = {"text": self.contact.strip()}
        return d


class Comanda(BaseModel):
    comanda: str = Field(min_length=1, max_length=40)


class ModSimplu(BaseModel):
    mod_simplu: bool


class CerereCamera(BaseModel):
    camera: str = Field(max_length=20)


class CerereBiletCamera(BaseModel):
    bilet: str = Field(min_length=20, max_length=100)


def _text_afectiuni(date: dict | None) -> str:
    if not isinstance(date, dict):
        return ""
    return ", ".join(str(a) for a in date.get("afectiuni") or [])


def _text_contact(date: dict | None) -> str:
    if not isinstance(date, dict):
        return ""
    if date.get("text"):
        return str(date["text"])
    return " – ".join(str(date[k]) for k in ("nume", "telefon") if date.get(k))


class ComandaSpotify(BaseModel):
    actiune: Literal["play", "pauza", "urmatoarea", "anterioara", "volum"]
    valoare: int | None = Field(default=None, ge=0, le=100)


class CerereInrolare(BaseModel):
    consimtamant: bool  # GDPR: fara bifa, nu inrolam


class ComandaReleu(BaseModel):
    releu: int = Field(ge=1, le=4)
    stare: Literal["ON", "OFF", "CLIPESTE"]


class CerereMesaj(BaseModel):
    id: str | None = Field(default=None, max_length=20)          # raspuns rapid din catalog
    text: str | None = Field(default=None, max_length=MAX_TEXT * 2)  # mesaj propriu (doar apartinatorii)


class CerereRadio(BaseModel):
    post: str = Field(max_length=20)
    ruleaza: bool
    de: str = Field(default="", max_length=16)  # id-ul aleatoriu al paginii care a cerut (fara date personale)


class CerereScenariu(BaseModel):
    nume: str = Field(max_length=20)


class CerereAjutor(BaseModel):
    locatar_id: int | None = None
    camera: str | None = None


class CheiAbonare(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class CerereAbonare(BaseModel):
    """Exact ce da browserul: PushSubscription.toJSON() -> {endpoint, keys: {p256dh, auth}}."""
    endpoint: str = Field(max_length=1000)
    keys: CheiAbonare


class CerereDezabonare(BaseModel):
    endpoint: str = Field(max_length=1000)


class StareWatchdog(BaseModel):
    activ: bool


class ModCamera(BaseModel):
    mod: Literal["intrare", "supraveghere"]


class CerereRecuperare(BaseModel):
    parola: str = Field(min_length=1, max_length=64)


class CerereCheieDistanta(BaseModel):
    cheie: str = Field(min_length=1, max_length=64)


class CerereCheieNoua(BaseModel):
    confirmare: str = Field(max_length=32)     # trebuie sa fie exact "CHEIE NOUA"


class CerereStick(BaseModel):
    folder: str = Field(max_length=4096)       # unul din cele intoarse de GET /admin/securitate


RECUPERARE_MAX_INCERCARI = 5
# Cel mai mare corp de cerere acceptat de la telefoane / retea (ecranul casei nu are limita): opreste umplerea memoriei
MAX_CORP_TELEFON = 1_000_000
# Comenzi vocale de pe telefon: durata unei sesiuni si cel mai mare bloc de sunet (1 s la 16 kHz, 16 biti)
MAX_VOCE_S = 300
MAX_BLOC_VOCE = 32_000
# Administratia de pe telefon / laptop: cu PIN-ul de admin SI cheia generata pe ecranul casei. Sesiunea
# tine ADMIN_DISTANTA_S, apoi se inchide singura (interfata deconecteaza si telefonul).
ADMIN_DISTANTA_S = 15 * 60
# Pauza dintre doua comutari ale aceleiasi lumini (lumina unei camere sau releul 2, toata casa):
# aprinsul/stinsul repetat, la cateva sute de milisecunde, arde becurile si releele.
PAUZA_LUMINA_S = 3.0
# Ce poate schimba ecranul casei la un reminder: doar bifa si amanarea (restul se face de pe telefon).
CAMPURI_BIFARE = frozenset({"facutLa", "amanatPana"})


def doar_bifari(vechi: list, noi: list) -> bool:
    """Aceleasi remindere (aceleasi id-uri, acelasi text, ora, zi...), cel mult bifate / amanate altfel."""
    def fara_bifa(r: dict) -> dict:
        return {k: v for k, v in r.items() if k not in CAMPURI_BIFARE}
    a = {r.get("id"): fara_bifa(r) for r in vechi if isinstance(r, dict)}
    b = {r.get("id"): fara_bifa(r) for r in noi}
    return len(b) == len(noi) and a == b
RECUPERARE_BLOCARE_S = 15 * 60


# ---------------------------------------------------------------- aplicatia

# DIZABILITATI (app/db.py): contul are acces redus in interfata, fara Jurnal si Persoane.


def creeaza_app(setari: Setari | None = None, db: BazaDate | None = None, cititor=None,
                motor=None, viziune=None, spotify: Spotify | None = None) -> FastAPI:
    setari = setari or incarca_setari()
    db = db or BazaDate(setari.db_path, Seif(setari.cheie_publica, setari.fernet_key or None),
                        secret_pin=setari.jwt_secret)
    cititor = cititor or CititorSerial(setari.serial_url, setari.serial_baud)
    viziune = viziune or ClientViziune(setari.viziune_url, setari.cheie_interna)
    nucleu = Nucleu(setari, db, cititor, viziune, motor=motor)
    spotify = spotify or Spotify(setari.spotify_client_id, setari.spotify_redirect_uri, db)
    tokenuri = ServiciuToken(setari.jwt_secret, setari.jwt_expira_min)
    blocare = Blocare(setari.login_max_incercari, setari.login_blocare_min * 60)
    # parola de recuperare: o singura numaratoare pentru toata casa (se cere doar de pe ecran)
    blocare_recuperare = Blocare(RECUPERARE_MAX_INCERCARI, RECUPERARE_BLOCARE_S)
    limiter = Limiter(key_func=get_remote_address)
    proxy = httpx.AsyncClient(timeout=httpx.Timeout(5.0, read=None))
    santinela = Santinela()
    santinela.blocare_automata = setari.blocare_automata
    if setari.blocare_firewall:
        # si in firewall-ul Pi-ului (ufw): atacatorul nu mai ajunge nici la SSH sau la alte porturi (sudoers: docs/securitate.md)
        santinela.la_blocare = lambda ip, durata, motiv: asyncio.get_running_loop().create_task(firewall_ufw("blocheaza", ip))
        santinela.la_deblocare = lambda ip: asyncio.get_running_loop().create_task(firewall_ufw("deblocheaza", ip))

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await nucleu.porneste()
        await santinela.porneste()
        yield
        await santinela.opreste()
        await nucleu.opreste()
        await proxy.aclose()
        if hasattr(viziune, "inchide"):
            await viziune.inchide()

    app = FastAPI(title="Casa inteligenta - backend", version="0.3.0", lifespan=lifespan,
                  docs_url="/docs", redoc_url=None)
    app.state.nucleu = nucleu
    app.state.db = db
    app.state.tokenuri = tokenuri
    app.state.blocare = blocare
    app.state.limiter = limiter
    app.state.santinela = santinela

    # ------------------------------------------------------------ middleware si erori

    @app.middleware("http")
    async def documentatie_doar_local(request: Request, call_next):
        """/docs si /openapi.json (harta tuturor rutelor) nu se vad de pe telefon."""
        if request.url.path.rstrip("/") in ("/docs", "/openapi.json", "/docs/oauth2-redirect") and not display_local(request):
            return JSONResponse(status_code=404, content={"detail": "Not Found"})
        return await call_next(request)

    @app.middleware("http")
    async def antete_securitate(request: Request, call_next):
        raspuns = await call_next(request)
        if raspuns.headers.get("content-type", "").startswith("text/html") and request.url.path != "/docs":
            raspuns.headers.setdefault("Content-Security-Policy", CSP_PAGINI)
        for k, v in ANTETE_SECURITATE.items():
            raspuns.headers.setdefault(k, v)
        return raspuns

    def ip_real(conexiune) -> str:
        """Adresa reala: prin tailscale serve cererea vine de la 127.0.0.1, clientul e in X-Forwarded-For."""
        if vine_prin_proxy(conexiune):
            fwd = conexiune.headers.get("x-forwarded-for", "").split(",")[0].strip()
            if fwd:
                return fwd
        return conexiune.client.host if conexiune.client else "necunoscut"

    @app.middleware("http")
    async def santinela_cereri(request: Request, call_next):
        """Santinela vede fiecare cerere (si 404-urile scanerelor), dupa raspuns. Adresele blocate automat
        (prea multe semnale de atac) primesc 403 fara sa ajunga la aplicatie; display-ul casei nu se blocheaza."""
        if not display_local(request):
            ip = ip_real(request)
            ramas = santinela.blocat_pentru(ip)
            if ramas:
                santinela.respinsa(ip, request.method, request.url.path, ramas)
                return JSONResponse(status_code=403, content={"detail": "Adresa blocata temporar (activitate suspecta)"},
                                    headers={"Retry-After": str(ramas)})
            # corp prea mare (nicio ruta de pe telefon nu primeste mai mult de cateva KB): refuzat inainte de citire
            try:
                lungime = int(request.headers.get("content-length") or 0)
            except ValueError:
                lungime = 0
            if lungime > MAX_CORP_TELEFON:
                santinela.semnaleaza("limita_depasita", ip, f"corp de {lungime} octeti")
                return JSONResponse(status_code=413, content={"detail": "Cerere prea mare"})
        raspuns = await call_next(request)
        try:
            santinela.cerere(ip_real(request), request.method, request.url.path, request.url.query,
                             raspuns.status_code, request.headers.get("user-agent", ""), ecran=display_local(request),
                             lungime=int(raspuns.headers.get("content-length") or 0))
        except Exception:
            log.exception("Santinela: cererea nu a putut fi analizata")
        return raspuns

    @app.exception_handler(RateLimitExceeded)
    async def prea_multe_cereri(request: Request, _exc):
        db.adauga_jurnal(sursa_cererii(request), f"{request.method} {request.url.path}", "refuzat (429)")
        return JSONResponse(status_code=429, content={"detail": "Prea multe cereri"})

    @app.exception_handler(DateBlocate)
    async def date_blocate(request: Request, _exc):
        return JSONResponse(status_code=423, content={"detail": MESAJ_BLOCAT, "cod": "date_blocate"})

    @app.exception_handler(Exception)
    async def eroare_interna(request: Request, exc: Exception):
        log.exception("Eroare interna la %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Eroare interna"})  # fara detalii

    # ------------------------------------------------------------ dependente de securitate

    def jurnal(request: Request, utilizator: Utilizator | None, rezultat: str, actiune: str | None = None):
        cine = utilizator.eticheta if utilizator else f"necunoscut ({sursa_cererii(request)})"
        db.adauga_jurnal(cine, actiune or f"{request.method} {request.url.path}", rezultat)

    def autentifica(request: Request) -> Utilizator:
        utilizator = tokenuri.verifica(token_din_cerere(request))
        # locatar sters sau cu alt rol de cand a primit token-ul: token-ul nu mai e bun
        if utilizator is not None and utilizator.id is not None and db.rol_locatar(utilizator.id) != utilizator.rol:
            utilizator = None
        if utilizator is None:
            jurnal(request, None, "refuzat (401)")
            raise neautorizat()
        return utilizator

    def cere(rol_minim: str):
        def dependenta(request: Request) -> Utilizator:
            utilizator = autentifica(request)
            if not utilizator.are_rol(rol_minim):
                jurnal(request, utilizator, "refuzat (403)")
                raise interzis()
            return utilizator
        return dependenta

    def cere_unul(*roluri: str):
        """Pentru rutele care nu urmeaza ierarhia (ex. video: display-ul da, vizitatorul nu)."""
        def dependenta(request: Request) -> Utilizator:
            utilizator = autentifica(request)
            if utilizator.rol not in roluri:
                jurnal(request, utilizator, "refuzat (403)")
                raise interzis()
            return utilizator
        return dependenta

    def doar_intern(request: Request) -> None:
        primit = request.headers.get("x-cheie-interna", "")
        if not (setari.cheie_interna and e_locala(request) and not vine_prin_proxy(request)
                and hmac.compare_digest(primit.encode(), setari.cheie_interna.encode())):
            jurnal(request, None, "refuzat (intern)")
            raise interzis("Acces intern refuzat")

    afisaj, vizitator, locatar, admin = (Depends(cere(r)) for r in ("afisaj", "vizitator", "locatar", "admin"))

    def doar_ecranul_casei(request: Request) -> None:
        """Datele personale (persoane, istoric, jurnal, remindere, fete, video) nu pleaca din casa:
        telefonul vede doar starea si poate apasa butoanele (lumini, usa, ventilator, SOS)."""
        if not display_local(request):
            jurnal(request, None, "refuzat (telefon: doar starea casei)")
            raise interzis(MESAJ_DOAR_ECRAN)

    def cu_stick(request: Request) -> None:
        """Modificarile de date personale: doar cu stick-ul introdus (altfel nu se pot verifica / citi)."""
        if not db.deblocat:
            jurnal(request, None, "refuzat (date blocate: lipseste stick-ul)")
            raise DateBlocate()

    ECRAN = [Depends(doar_ecranul_casei)]
    ECRAN_STICK = [Depends(doar_ecranul_casei), Depends(cu_stick)]

    def verifica_camera(camera: str) -> str:
        if camera not in setari.camere:
            raise HTTPException(status_code=404, detail="Camera inexistenta")
        return camera

    def acces_redus(u: Utilizator) -> bool:
        """Locatar cu dizabilitati (DIZABILITATI): fara Jurnal si fara Persoane. Categoriile sunt
        criptate: cu datele blocate nu se stiu, deci accesul ramane redus pana la deblocare."""
        if u.rol != "locatar":
            return False
        if u.id is None or not db.deblocat:
            return True
        gasit = db.locatar(u.id)
        return gasit is None or bool(DIZABILITATI.intersection(gasit.get("categorii") or []))

    def minor(u: Utilizator) -> bool:
        """Locatar sub 18 ani (sau cu categoria „copil”): fara Alerte, Persoane si Jurnal. Varsta si categoriile
        sunt criptate: cu datele blocate nu se stiu. Atunci Persoane si Jurnal sunt oricum inchise locatarilor
        (acces_redus), iar lista alertelor ramane deschisa: siguranta nu se ascunde pe ghicite. Alarmele urgente
        apar oricum pe ecran (WebSocket), pentru oricine e in casa."""
        if u.rol != "locatar" or u.id is None or not db.deblocat:
            return False
        gasit = db.locatar(u.id)
        if gasit is None:
            return False
        varsta = gasit.get("varsta")
        return (varsta is not None and int(varsta) < VARSTA_MAJORAT) or "copil" in (gasit.get("categorii") or [])

    def raspuns_token(utilizator: Utilizator) -> dict:
        token, durata = tokenuri.creeaza(utilizator)
        # id/nume/rol si la primul nivel: forma pe care o citeste interfata
        return {"token": token, "expira_in": durata,
                "utilizator": {"id": utilizator.id, "nume": utilizator.nume, "rol": utilizator.rol},
                "id": utilizator.id, "nume": utilizator.nume, "rol": utilizator.rol,
                "acces_redus": acces_redus(utilizator), "minor": minor(utilizator)}

    def afisaj_sau_display_local(request: Request) -> Utilizator:
        """Ca `afisaj`, dar display-ul de pe Pi merge si fara token (butonul SOS, fara PIN)."""
        if token_din_cerere(request) is None and display_local(request):
            return Utilizator(id=None, nume="Display", rol="afisaj")
        return cere("afisaj")(request)

    NUME_SIMPLU = "Display (mod simplu)"

    def locatar_sau_simplu(request: Request) -> Utilizator:
        """Ca `locatar`, dar cand apartinatorul a pornit MODUL SIMPLU, ecranul casei (si doar el)
        poate folosi remindere si butoane de baza fara PIN. Alegerea e a apartinatorului."""
        if token_din_cerere(request) is None and display_local(request) and db.mod_simplu():
            return Utilizator(id=None, nume=NUME_SIMPLU, rol="locatar")
        return cere("locatar")(request)

    def raspuns_ack(ack: dict | None, actiune: str) -> dict:
        if ack is None:
            if not cititor.conectat:
                raise HTTPException(status_code=503, detail="Arduino neconectat")
            raise HTTPException(status_code=504, detail=f"Arduino nu a confirmat {actiune}")
        if not ack.get("ok"):
            raise HTTPException(status_code=409, detail=f"Arduino a refuzat: {ack.get('motiv', 'necunoscut')}")
        return {"ok": True}

    # ------------------------------------------------------------ public

    @app.get("/health")
    def health():
        return {"status": "ok", "arduino_conectat": cititor.conectat, "curent": nucleu.curent,
                "viziune": viziune.disponibila, "date_deblocate": db.deblocat}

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
        # display_local, nu doar e_locala: prin tailscale serve si telefonul vine de la 127.0.0.1
        if not display_local(request):
            jurnal(request, None, "refuzat (nu e de pe Pi)")
            raise interzis("Doar display-ul de pe Pi poate cere acest token")
        return raspuns_token(Utilizator(id=None, nume="Display", rol="afisaj"))

    @app.post("/auth/reinnoieste", dependencies=ECRAN)
    def auth_reinnoieste(request: Request):
        """Ecranul casei ramane conectat cat e cineva acasa: cere un token nou inainte sa expire.
        Doar pe ecran (telefonul se blocheaza dupa 2 minute) si doar pentru conturi inca valide."""
        u = autentifica(request)
        if u.rol == "afisaj":
            raise interzis("Tokenul display-ului se cere cu /auth/dispozitiv")
        return raspuns_token(Utilizator(id=u.id, nume=u.nume, rol=u.rol))

    @app.get("/setari/mod")
    def mod_simplu_citeste(request: Request, _u: Utilizator = Depends(afisaj_sau_display_local)):
        """Interfata intreaba ce mod are casa (nimic personal): {"mod_simplu": bool}."""
        return {"mod_simplu": db.mod_simplu()}

    def mod_ecran_sau_distanta(request: Request) -> None:
        ecran_sau_distanta(request)   # definita mai jos, la Administratie

    @app.post("/setari/mod", dependencies=[Depends(mod_ecran_sau_distanta)])
    def mod_simplu_seteaza(cerere: ModSimplu, request: Request, u: Utilizator = admin):
        """Apartinatorul (admin, cu PIN, pe ecranul casei sau cu cheia de acces de pe telefon / laptop)
        porneste sau opreste modul simplu."""
        db.seteaza_mod_simplu(cerere.mod_simplu)
        jurnal(request, u, "permis", "mod simplu " + ("pornit" if cerere.mod_simplu else "oprit"))
        return {"mod_simplu": db.mod_simplu()}

    @app.get("/camera/locatie")
    def camera_locatie_citeste(request: Request, _u: Utilizator = Depends(afisaj_sau_display_local)):
        """Unde e camera video (nimic personal): {"camera": "hol"}. La intrare = usa si sonerie; in alta camera = urmarire."""
        return {"camera": db.camera_locatie()}

    @app.post("/camera/locatie")
    async def camera_locatie_seteaza(cerere: CerereCamera, request: Request, u: Utilizator = admin):
        """Apartinatorul (admin, cu PIN) muta camera in alta incapere: de pe ecranul casei sau de pe telefon
        (casa are o singura camera, mutata des; nu da acces la date). Fiecare mutare ramane in jurnal."""
        try:
            camera = await nucleu.muta_camera(cerere.camera)
        except ValueError:
            raise HTTPException(status_code=422, detail="Camera necunoscuta")
        jurnal(request, u, "permis", f"camera mutata in {camera}")
        return {"camera": camera}

    # ---- camera pe telefon: bilet de unica folosinta, 60 s. <img> nu poate trimite antetul cu token-ul,
    # iar un token in adresa ar ramane in jurnale; biletul e scurt, se consuma la prima folosire si se
    # verifica de serverul interfetei (POST /intern/camera/bilet) inainte sa dea imaginea mai departe.
    bilete_camera: dict[str, float] = {}   # bilet -> cand expira (time.monotonic)

    @app.post("/camera/bilet")
    @limiter.limit("12/minute")
    def camera_bilet(request: Request, u: Utilizator = locatar):
        """Imaginea camerei pe telefon: doar adminul si locatarii adulti (nu vizitatorul, nu sub 18 ani).
        Fiecare vizionare de pe telefon ramane in jurnalul de acces."""
        if minor(u) or u.id is None:
            jurnal(request, u, "refuzat (403)", "CAMERA LIVE (telefon)")
            raise interzis("Camera nu e disponibila pentru acest cont")
        acum = time.monotonic()
        for b in [b for b, exp in bilete_camera.items() if exp < acum]:
            del bilete_camera[b]
        bilet = secrets.token_urlsafe(32)
        bilete_camera[bilet] = acum + BILET_CAMERA_S
        jurnal(request, u, "permis", "CAMERA LIVE (telefon)" if not display_local(request) else "CAMERA LIVE")
        return {"bilet": bilet, "expira_in": BILET_CAMERA_S}

    @app.post("/intern/camera/bilet", dependencies=[Depends(doar_intern)])
    def camera_bilet_verifica(cerere: CerereBiletCamera):
        """Serverul interfetei: biletul e bun? Se consuma (o singura imagine live per bilet)."""
        expira = bilete_camera.pop(cerere.bilet, None)
        if expira is None or expira < time.monotonic():
            raise interzis("Bilet invalid sau expirat")
        return {"ok": True}

    @app.post("/auth/pin")
    @limiter.limit("5/minute")
    def auth_pin(request: Request, cerere: CererePin):
        sursa = sursa_cererii(request)
        admin_demo = db.primul_admin() if setari.demo_fara_pin and display_local(request) else None
        if admin_demo is not None:
            # DEMO: orice PIN deblocheaza, doar de pe ecranul Pi-ului; ramane in jurnalul de acces.
            # Intra pe primul cont de admin REAL: backend-ul nu accepta tokenuri fara cont (docs/securitate.md #1)
            gasit = db.locatar(admin_demo)
            utilizator = Utilizator(id=admin_demo, nume=gasit["nume"] if gasit else "Admin", rol="admin")
            jurnal(request, utilizator, "permis (DEMO_FARA_PIN)", "LOGIN PIN")
            return raspuns_token(utilizator)
        ramas = blocare.ramas_blocat(sursa)
        if ramas:
            jurnal(request, None, "refuzat (blocat)", "LOGIN PIN")
            return JSONResponse(status_code=423, content={
                "detail": f"Prea multe incercari. Incearca din nou peste {max(1, round(ramas / 60))} minute.",
                "deblocare_in": ramas})

        gasit = db.gaseste_dupa_pin(cerere.pin)
        if gasit is None:
            incercari = blocare.esec(sursa)
            jurnal(request, None, "refuzat (PIN gresit)", "LOGIN PIN")
            if incercari == 0:
                ramas = blocare.ramas_blocat(sursa)
                return JSONResponse(status_code=423, content={
                    "detail": "Prea multe incercari. Contul e blocat temporar.", "deblocare_in": ramas})
            return JSONResponse(status_code=401, content={"detail": "PIN gresit", "incercari_ramase": incercari})

        blocare.succes(sursa)
        utilizator = Utilizator(id=gasit["id"], nume=gasit["nume"], rol=gasit["rol"])
        jurnal(request, utilizator, "permis", "LOGIN PIN")
        return raspuns_token(utilizator)

    @app.post("/auth/fata", dependencies=ECRAN)
    @limiter.limit("5/minute")
    async def auth_fata(request: Request):
        rezultat = await viziune.verifica()
        if rezultat is None:
            raise HTTPException(status_code=503, detail="Camera nu este disponibila")
        gasit = db.locatar(int(rezultat["id"])) if rezultat.get("id") is not None else None
        if gasit is None or not rezultat.get("viu"):
            motiv = "fata nerecunoscuta" if gasit is None else "fara vivacitate (poza?)"
            jurnal(request, None, f"refuzat ({motiv})", "LOGIN FATA")
            raise HTTPException(status_code=401, detail="Fata nerecunoscuta")
        utilizator = Utilizator(id=gasit["id"], nume=gasit["nume"], rol=gasit["rol"])
        jurnal(request, utilizator, "permis", "LOGIN FATA")
        return raspuns_token(utilizator)

    # ------------------------------------------------------------ camere si alerte

    @app.get("/camere/{camera}/istoric", dependencies=ECRAN)
    def istoric(camera: str, ore: int = Query(1, ge=1, le=24), _u: Utilizator = afisaj):
        verifica_camera(camera)
        return {"camera": camera, "puncte": db.istoric(camera, time.time() - ore * 3600)}

    @app.get("/alerte")
    def alerte(request: Request, neconfirmate: bool = False, limita: int = Query(50, ge=1, le=500), u: Utilizator = afisaj):
        if minor(u):
            jurnal(request, u, "refuzat (sub 18 ani)")
            raise interzis("Alertele nu sunt disponibile pentru acest cont")
        return db.lista_alerte(neconfirmate=neconfirmate, limita=limita)

    def poate_confirma(request: Request) -> Utilizator:
        """„Sunt bine”: pe ecranul casei merge si fara PIN (cine apasa e langa ecran, in casa: persoana
        in pericol trebuie sa poata opri alarma); de pe telefon cere un cont (vizitator+)."""
        if display_local(request):
            if token_din_cerere(request) is None:
                if db.mod_simplu():
                    return Utilizator(id=None, nume=NUME_SIMPLU, rol="vizitator")
                return Utilizator(id=None, nume="Display", rol="afisaj")
            return autentifica(request)
        return cere("vizitator")(request)

    def cerere_ajutor_deschisa(alerta_id: int) -> dict | None:
        """Alerta, daca e o cerere de ajutor neconfirmata (din motor; altfel din baza de date)."""
        a = next((x for x in nucleu.motor.alerte_active() if x.get("id") == alerta_id), None) or db.alerta(alerta_id)
        return a if a and a.get("regula") == "ajutor" and not a.get("confirmata") else None

    def exista_ajutor_deschis() -> bool:
        """O cerere de ajutor asteapta deja confirmarea: alta nu se mai deschide (fara bucla
        „Sunt bine” -> „Cheama ajutor” -> alerta noua)."""
        return any(a.get("regula") == "ajutor" and not a.get("confirmata") for a in nucleu.motor.alerte_active())

    def poate_confirma_ajutor(u: Utilizator, alerta: dict) -> bool:
        """O cerere de ajutor o confirma doar ALT locatar (sau adminul), cu contul lui: nu cine a cerut
        ajutorul, nu ecranul fara PIN, nu vizitatorul si nu un locatar cu acces redus. Altfel persoana
        ar putea apasa „Sunt bine” si alerta ar disparea fara ca cineva sa fi verificat."""
        if u.id is None or u.rol not in ("locatar", "admin") or acces_redus(u) or minor(u):
            return False
        return alerta.get("locatar_id") is None or int(alerta["locatar_id"]) != u.id

    @app.post("/alerte/{alerta_id}/confirma")
    async def confirma(alerta_id: int, request: Request, u: Utilizator = Depends(poate_confirma)):
        ajutor_deschis = cerere_ajutor_deschisa(alerta_id)
        if ajutor_deschis is not None and not poate_confirma_ajutor(u, ajutor_deschis):
            jurnal(request, u, "refuzat (cererea de ajutor o confirma alt locatar)")
            raise interzis("Cererea de ajutor o confirma un alt locatar, cu PIN-ul lui")
        alerta = db.confirma_alerta(alerta_id, u.nume)
        if alerta is None:
            raise HTTPException(status_code=404, detail="Alerta inexistenta")
        jurnal(request, u, "permis")
        mesaje = nucleu.motor.confirma(alerta_id, utilizator=u.nume)
        if not any(m.get("tip") == "alerta_confirmata" for m in mesaje):
            mesaje.append({"tip": "alerta_confirmata", "id": alerta_id, "utilizator": u.nume, "timp": time.time()})
        await nucleu.distribuie(mesaje)
        return alerta

    @app.post("/ajutor")
    async def ajutor(request: Request, cerere: CerereAjutor | None = None,
                     u: Utilizator = Depends(afisaj_sau_display_local)):
        """Butonul „Cheama ajutor” de pe display: merge fara PIN, intentionat."""
        cerere = cerere or CerereAjutor()
        if cerere.camera is not None:
            verifica_camera(cerere.camera)
        jurnal(request, u, "permis")
        if exista_ajutor_deschis():
            return {"ok": True, "deja_cerut": True}   # ajutorul e deja chemat; ecranul ramane blocat
        await nucleu.distribuie(nucleu.motor.cere_ajutor(locatar_id=cerere.locatar_id, camera=cerere.camera))
        return {"ok": True}

    @app.get("/demo/praguri")
    async def demo_praguri(request: Request):
        """Prezentare: pragul de cadere in baie al fiecarei persoane (din profil vs invatat din rutina).
        Doar de pe ecranul casei sau cu cont de admin: pragurile trec drept date despre profil."""
        if not (token_din_cerere(request) is None and display_local(request)):
            cere("admin")(request)
        return nucleu.motor.praguri_baie()

    @app.post("/demo/scenariu")
    async def demo_scenariu(cerere: CerereScenariu, request: Request):
        """Prezentare: camerele simulate (CAMERE_SIMULATE) joaca un scenariu. Doar de pe ecranul
        casei sau cu cont de admin; placa reala nu e atinsa."""
        u = (Utilizator(id=None, nume="Display", rol="afisaj")
             if token_din_cerere(request) is None and display_local(request) else cere("admin")(request))
        if cerere.nume in ("pana", "pana_stop"):
            # pana de curent SIMULATA de placa (SIMULARE_ALIMENTARE): bateria scade singura
            ack = await nucleu.comanda("PANA:ON" if cerere.nume == "pana" else "PANA:OFF")
            if not ack or not ack.get("ok"):
                raise HTTPException(status_code=409, detail="Placa nu poate simula pana de curent")
            jurnal(request, u, "permis", f"DEMO:{cerere.nume}")
            return {"ok": True, "scenariu": cerere.nume}
        if cerere.nume == "profile":
            # 3 persoane (normal, medie, grava) cad in baie; motor separat, nu atinge casa reala
            if nucleu._demo_profile_activ:
                raise HTTPException(status_code=409, detail="Demo-ul ruleaza deja")
            jurnal(request, u, "permis", "DEMO:profile")
            nucleu.in_fundal(nucleu.joaca_demo_profile())
            return {"ok": True, "scenariu": "profile", "durata_s": 240 / 3}
        if not setari.camere_simulate:
            raise HTTPException(status_code=409, detail="Nu exista camere simulate (CAMERE_SIMULATE)")
        try:
            durata = nucleu.porneste_scenariu(cerere.nume)
        except ValueError as e:
            raise HTTPException(status_code=422, detail=str(e))
        jurnal(request, u, "permis", f"DEMO:{cerere.nume}")
        return {"ok": True, "scenariu": cerere.nume, "durata_s": durata}

    # ------------------------------------------------------------ locatari

    @app.get("/locatari")
    def lista_locatari(request: Request, u: Utilizator = locatar):
        pozitii = nucleu.motor.pozitii()
        if not display_local(request):
            # telefonul: doar cine e acasa si unde (starea casei), fara profil, varsta sau date medicale
            jurnal(request, u, "permis (telefon: doar nume si camera)")
            return [{"id": l["id"], "nume": l["nume"], "rol": l["rol"], "camera": pozitii.get(l["id"])}
                    for l in db.lista_locatari()]
        if acces_redus(u) or minor(u):
            # fara pagina Persoane: ceilalti apar doar cu nume si camera (planul casei), el insusi complet
            jurnal(request, u, "permis (acces redus: doar nume si camera)")
            return [{**l, "camera": pozitii.get(l["id"]), "fata": l["are_fata"]} if l["id"] == u.id
                    else {"id": l["id"], "nume": l["nume"], "rol": l["rol"], "camera": pozitii.get(l["id"])}
                    for l in db.lista_locatari()]
        rezultat = []
        for l in db.lista_locatari():
            l = {**l, "camera": pozitii.get(l["id"]), "fata": l["are_fata"]}
            # afectiunile si contactul (pentru interfata): doar ale lui, iar adminul le vede pe toate
            # (fara stick nu se pot citi: lista ramane, fara ele)
            if db.deblocat and (u.rol == "admin" or u.id == l["id"]):
                sensibil = db.locatar(l["id"], cu_date_sensibile=True) or {}
                l["afectiuni"] = _text_afectiuni(sensibil.get("date_medicale"))
                l["contact"] = _text_contact(sensibil.get("contact_urgenta"))
            rezultat.append(l)
        jurnal(request, u, "permis (lista, date medicale doar proprii)" if u.rol != "admin" else "permis (lista cu date medicale)")
        return rezultat

    @app.get("/locatari/{locatar_id}", dependencies=ECRAN)
    def un_locatar(locatar_id: int, request: Request, u: Utilizator = locatar):
        if u.rol != "admin" and u.id != locatar_id:
            jurnal(request, u, "refuzat (date medicale ale altcuiva)")
            raise interzis("Poti vedea doar datele tale")
        gasit = db.locatar(locatar_id, cu_date_sensibile=True)
        if gasit is None:
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        jurnal(request, u, "permis (date medicale)")
        return {**gasit, "camera": nucleu.motor.pozitii().get(locatar_id)}

    @app.post("/locatari", status_code=201, dependencies=ECRAN_STICK)
    def adauga_locatar(cerere: LocatarNou, request: Request, u: Utilizator = admin):
        try:
            lid = db.adauga_locatar(**cerere.pentru_db())
        except EroareDate as e:
            cod = 409 if "deja folosit" in str(e) else 422
            raise HTTPException(status_code=cod, detail=str(e)) from None
        nucleu.locatari_schimbati()
        jurnal(request, u, f"permis (locatar #{lid} creat)")
        return db.locatar(lid, cu_date_sensibile=True)

    @app.post("/locatari/{locatar_id}/fata", status_code=201, dependencies=ECRAN_STICK)
    async def inroleaza_fata(locatar_id: int, cerere: CerereInrolare, request: Request, u: Utilizator = admin):
        """Butonul „Inregistreaza fata”: viziunea face pozele, backend-ul cripteaza si salveaza embedding-ul."""
        if not cerere.consimtamant:
            raise HTTPException(status_code=400, detail="Lipseste consimtamantul")
        gasit = db.locatar(locatar_id)
        if gasit is None:
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        rezultat = await viziune.inroleaza(locatar_id, gasit["nume"])
        if rezultat is None:
            raise HTTPException(status_code=503, detail="Camera nu este disponibila")
        if "_eroare" in rezultat:
            raise HTTPException(status_code=422, detail=rezultat.get("detail") or "Inrolarea a esuat")
        db.salveaza_fata(locatar_id, rezultat["embedding"])
        await nucleu.sincronizeaza_fete()
        jurnal(request, u, f"permis (fata inregistrata pentru #{locatar_id}, cu consimtamant)")
        return {"ok": True, "poze_folosite": rezultat.get("poze_folosite")}

    @app.get("/locatari/{locatar_id}/pin", dependencies=ECRAN_STICK)
    def vezi_pin(locatar_id: int, request: Request, u: Utilizator = admin):
        """Adminul vede PIN-ul unei persoane (ecranul casei, date deblocate). PIN-ul nu ajunge in jurnal."""
        try:
            pin = db.pin_locatar(locatar_id)
        except EroareDate:
            raise HTTPException(status_code=404, detail="Locatar inexistent") from None
        jurnal(request, u, f"permis (PIN-ul lui #{locatar_id} afisat)", "VEZI PIN")
        return {"pin": pin}

    @app.post("/locatari/{locatar_id}/pin", dependencies=ECRAN_STICK)
    def schimba_pin_locatar(locatar_id: int, cerere: CererePin, request: Request, u: Utilizator = admin):
        try:
            db.schimba_pin(locatar_id, cerere.pin)
        except EroareDate as e:
            mesaj = str(e)
            cod = 404 if "inexistent" in mesaj else 409 if "deja folosit" in mesaj else 422
            jurnal(request, u, f"refuzat ({mesaj})", "SCHIMBA PIN")
            raise HTTPException(status_code=cod, detail=mesaj) from None
        jurnal(request, u, f"permis (PIN nou pentru #{locatar_id})", "SCHIMBA PIN")
        return {"ok": True}

    @app.post("/locatari/{locatar_id}/cartela", status_code=201, dependencies=ECRAN)
    async def inroleaza_cartela(locatar_id: int, request: Request, u: Utilizator = admin):
        """Butonul „Inregistreaza cartela”: urmatoarea cartela apropiata de cititor (in 20 s) e a lui."""
        if db.locatar(locatar_id) is None:
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        if not cititor.conectat:
            raise HTTPException(status_code=503, detail="Arduino neconectat")
        if nucleu.inrolare_cartela_activa:
            raise HTTPException(status_code=409, detail="O inregistrare de cartela e deja in curs")
        uid = await nucleu.asteapta_cartela()
        if uid is None:
            raise HTTPException(status_code=408, detail="Nicio cartela apropiata de cititor")
        try:
            db.adauga_cartela(locatar_id, uid)
        except EroareDate as e:
            raise HTTPException(status_code=409, detail=str(e)) from None
        jurnal(request, u, f"permis (cartela inregistrata pentru #{locatar_id})")
        await nucleu.difuzeaza({"tip": "cartela_inrolare", "stare": "gata", "id": locatar_id})
        return {"ok": True}

    @app.delete("/locatari/{locatar_id}/cartele", status_code=204, dependencies=ECRAN)
    def sterge_cartele(locatar_id: int, request: Request, u: Utilizator = admin):
        """Cartela pierduta: toate cartelele locatarului nu mai deschid usa."""
        if db.locatar(locatar_id) is None:
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        n = db.sterge_cartele(locatar_id)
        jurnal(request, u, f"permis ({n} cartele sterse pentru #{locatar_id})")
        return Response(status_code=204)

    @app.post("/locatari/{locatar_id}/usa-fata", dependencies=ECRAN_STICK)
    def usa_fata(locatar_id: int, cerere: CerereUsaFata, request: Request, u: Utilizator = admin):
        """Comutatorul „Usa se deschide cu fata”: are efect doar pentru persoanele cu dizabilitati."""
        gasit = db.locatar(locatar_id)
        if gasit is None or not db.seteaza_usa_fata(locatar_id, cerere.pornit):
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        eligibil = bool(DIZABILITATI.intersection(gasit.get("categorii") or []))
        jurnal(request, u, f"permis (usa cu fata {'pornita' if cerere.pornit else 'oprita'} pentru #{locatar_id})",
               "USA CU FATA")
        return {"ok": True, "usa_fata": cerere.pornit, "eligibil": eligibil}

    @app.post("/locatari/{locatar_id}/asistenta", dependencies=ECRAN)
    async def asistenta_locatar(locatar_id: int, cerere: CerereAsistenta, request: Request, u: Utilizator = admin):
        """Alegerea „Modul de asistenta cand ramane singur(a) acasa”: da / nu / automat. De la 65 de ani
        modul porneste oricum, deci raspunsul spune si valoarea efectiva."""
        if not db.seteaza_asistenta(locatar_id, cerere.valoare):
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        nucleu.locatari_schimbati()
        await nucleu.retrimite_persoane()   # ecranul casei isi recalculeaza modul de asistenta
        efectiv = bool((db.locatar(locatar_id) or {}).get("asistenta"))
        jurnal(request, u, f"permis (mod asistenta {'automat' if cerere.valoare is None else 'da' if cerere.valoare else 'nu'} pentru #{locatar_id})",
               "MOD ASISTENTA")
        return {"ok": True, "asistenta_aleasa": cerere.valoare, "asistenta": efectiv}

    @app.post("/locatari/{locatar_id}/checkin", dependencies=ECRAN)
    async def seteaza_checkin(locatar_id: int, cerere: CerereCheckin, request: Request, u: Utilizator = admin):
        """„Sunt bine” zilnic: ora pana la care persoana confirma (null = oprit). Fara confirmare, familia e anuntata."""
        try:
            gasit = db.seteaza_checkin(locatar_id, cerere.ora)
        except EroareDate as e:
            raise HTTPException(status_code=422, detail=str(e)) from None
        if not gasit:
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        jurnal(request, u, f"permis (Sunt bine zilnic {cerere.ora or 'oprit'} pentru #{locatar_id})", "SUNT BINE")
        return {"ok": True, "ora": cerere.ora}

    @app.get("/checkin")
    def lista_checkin(_u: Utilizator = Depends(afisaj_sau_display_local)):
        """Cine are „Sunt bine” zilnic si daca a confirmat azi (doar id + ora; numele vin din /locatari)."""
        miezul = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        return [{"locatar_id": c["locatar_id"], "ora": c["ora"], "confirmat_azi": (c["confirmat_la"] or 0) >= miezul}
                for c in db.lista_checkin()]

    @app.post("/checkin/{locatar_id}")
    async def confirma_checkin(locatar_id: int, request: Request, u: Utilizator = Depends(afisaj_sau_display_local)):
        """Butonul „Sunt bine” al zilei: merge fara PIN pe ecranul casei (ca „Cheama ajutor”)."""
        if not await nucleu.confirma_checkin(locatar_id):
            raise HTTPException(status_code=404, detail="Persoana nu are „Sunt bine” zilnic")
        jurnal(request, u, "permis", "SUNT BINE")
        return {"ok": True}

    @app.delete("/locatari/{locatar_id}", status_code=204, dependencies=ECRAN_STICK)
    @app.post("/locatari/{locatar_id}/sterge", status_code=204, dependencies=ECRAN_STICK)  # forma interfetei
    async def sterge_locatar(locatar_id: int, request: Request, u: Utilizator = admin):
        if not db.sterge_locatar(locatar_id):
            raise HTTPException(status_code=404, detail="Locatar inexistent")
        nucleu.reincarca_locatari()
        await nucleu.distribuie(nucleu.motor.sterge_locatar(locatar_id))
        await viziune.sterge_fata(locatar_id)
        jurnal(request, u, f"permis (locatar #{locatar_id} sters complet)")
        return Response(status_code=204)

    # ------------------------------------------------------------ comenzi

    ultima_comutare: dict[str, float] = {}   # lumina (camera sau "RELEU2") -> cand s-a comutat ultima oara

    def pauza_lumina(cheie: str, request: Request, u: Utilizator, cmd: str) -> None:
        """Refuza comutarea daca lumina s-a comutat acum mai putin de PAUZA_LUMINA_S (429, cu secundele ramase)."""
        ramas = PAUZA_LUMINA_S - (time.monotonic() - ultima_comutare.get(cheie, -PAUZA_LUMINA_S))
        if ramas > 0:
            jurnal(request, u, "refuzat (pauza lumina)", cmd)
            raise HTTPException(status_code=429, detail=f"Asteptati {math.ceil(ramas)} s: lumina tocmai a fost comutata (protejeaza becul)",
                                headers={"Retry-After": str(math.ceil(ramas))})

    @app.post("/comenzi/releu")
    async def comanda_releu(cerere: ComandaReleu, request: Request, u: Utilizator = locatar):
        if cerere.releu == RELEU_PI:
            raise HTTPException(status_code=409, detail="Releul 3 alimenteaza Pi-ul si nu poate fi comandat")
        if cerere.releu == RELEU_ELECTROVALVA and not display_local(request):
            jurnal(request, u, "refuzat (electrovalva de gaz: doar de pe ecranul casei)", f"RELEU:{cerere.releu}")
            raise interzis("Electrovalva de gaz se comanda doar de pe ecranul din casa")
        if cerere.stare == "CLIPESTE" and cerere.releu != RELEU_LUMINI:
            raise HTTPException(status_code=422, detail="Doar luminile (releul 2) pot clipi")
        cmd = f"RELEU:{cerere.releu}:{cerere.stare}"
        if cerere.releu == RELEU_LUMINI:
            pauza_lumina("RELEU2", request, u, cmd)
        ack = await nucleu.comanda(cmd)
        if cerere.releu == RELEU_LUMINI and ack and ack.get("ok"):
            ultima_comutare["RELEU2"] = time.monotonic()
        jurnal(request, u, "permis" if ack and ack.get("ok") else "esuat", cmd)
        return raspuns_ack(ack, cmd)

    @app.post("/comenzi/usa")
    async def comanda_usa(request: Request, u: Utilizator = locatar):
        ack = await nucleu.deschide_usa()
        jurnal(request, u, "permis" if ack and ack.get("ok") else "esuat", "USA:DESCHIDE")
        return raspuns_ack(ack, "USA:DESCHIDE")

    @app.post("/comenzi")
    async def comanda_text(cerere: Comanda, request: Request, u: Utilizator = Depends(locatar_sau_simplu)):
        """Forma interfetei: {"comanda": "RELEU:2:ON" | "USA:DESCHIDE" | "LUMINA:BAIE:ON"}.
        Doar aceste trei comenzi; restul (WATCHDOG, SURSA, LOG...) raman ale backend-ului."""
        cmd = cerere.comanda.strip().upper()
        if u.nume == NUME_SIMPLU and u.id is None and not re.fullmatch(
                r"RELEU:[12]:(ON|OFF)|LUMINA:[A-Z]+:(ON|OFF)", cmd):
            # fara PIN, in modul simplu: doar lumini si ventilator (nu usa, nu apa/gazul)
            jurnal(request, u, "refuzat (mod simplu: cere PIN)", cmd)
            raise interzis("In modul simplu fara PIN merg doar luminile si ventilatorul")
        if cmd == "USA:DESCHIDE":
            return await comanda_usa(request, u)
        releu = re.fullmatch(r"RELEU:([1-4]):(ON|OFF|CLIPESTE)", cmd)
        if releu:
            return await comanda_releu(ComandaReleu(releu=int(releu[1]), stare=releu[2]), request, u)
        lumina = re.fullmatch(r"LUMINA:([A-Z]+):(ON|OFF)", cmd)
        if lumina and lumina[1].lower() in setari.camere:
            pauza_lumina(lumina[1], request, u, cmd)
            ack = await nucleu.comanda(cmd)
            if ack and ack.get("ok"):
                ultima_comutare[lumina[1]] = time.monotonic()
            jurnal(request, u, "permis" if ack and ack.get("ok") else "esuat", cmd)
            return raspuns_ack(ack, cmd)
        jurnal(request, u, "refuzat (comanda nepermisa)", cmd)
        raise HTTPException(status_code=422, detail="Comanda nepermisa")

    # ------------------------------------------------------------ remindere (interfata)

    # Reminderele se CREEAZA (si se sterg) de pe telefon / laptop, cu PIN de locatar sau admin; ecranul
    # casei doar le arata (calendarul) si le bifeaza („Am facut”, „Peste 10 minute”). Vizitatorii nu le vad.

    @app.get("/remindere")
    def remindere(_u: Utilizator = Depends(locatar_sau_simplu)):
        return db.remindere()

    @app.post("/remindere", dependencies=[Depends(cu_stick)])
    async def salveaza_remindere(request: Request, u: Utilizator = Depends(locatar_sau_simplu)):
        if len(await request.body()) > 200_000:
            raise HTTPException(status_code=413, detail="Lista e prea mare")
        try:
            lista = await request.json()
        except ValueError:
            raise HTTPException(status_code=422, detail="JSON invalid") from None
        if not isinstance(lista, list) or len(lista) > 500 or not all(isinstance(r, dict) for r in lista):
            raise HTTPException(status_code=422, detail="Se asteapta o lista de remindere")
        if display_local(request) and not doar_bifari(db.remindere(), lista):
            jurnal(request, u, "refuzat (reminderele se creeaza de pe telefon)", "REMINDERE")
            raise interzis("Reminderele se adauga si se sterg de pe telefon; pe ecranul casei doar se vad si se bifeaza")
        db.salveaza_remindere(lista)
        await nucleu.difuzeaza({"tip": "remindere"})   # fara continut: ecranele isi cer din nou lista
        return {"ok": True}

    # ------------------------------------------------------------ administratie (cheia casei)
    # Doar pe ecranul casei si doar cu cont de admin. Contul de admin intra cu PIN-ul si fara stick
    # (rolul si hash-ul PIN-ului nu sunt criptate), ca sa poata repara un stick pierdut.

    def foldere_stick() -> list[Path]:
        """Unde se poate scrie cheia: folderele in care cauta paza (stick-urile montate acum)."""
        gasite: list[Path] = []
        for model in setari.stick_cauta:
            for f in sorted(glob.glob(str(Path(model).parent))):
                cale = Path(f)
                if cale.is_dir() and cale not in gasite:
                    gasite.append(cale)
        return gasite

    # ---- de pe telefon / laptop: PIN de admin + cheia generata pe ecran; sesiune scurta, fara stick
    sesiuni_distanta: dict[str, float] = {}   # amprenta token-ului -> cand expira (time.monotonic)
    blocare_distanta = Blocare(RECUPERARE_MAX_INCERCARI, RECUPERARE_BLOCARE_S)

    def amprenta_token(request: Request) -> str:
        return hashlib.sha256((token_din_cerere(request) or "").encode()).hexdigest()

    def distanta_ramas(request: Request) -> int:
        """Secundele ramase din sesiunea de administrare de la distanta a acestui token (0 = nu are)."""
        pana = sesiuni_distanta.get(amprenta_token(request))
        if pana is None:
            return 0
        ramas = pana - time.monotonic()
        if ramas <= 0:
            sesiuni_distanta.pop(amprenta_token(request), None)
            return 0
        return math.ceil(ramas)

    def ecran_sau_distanta(request: Request) -> None:
        """Ecranul casei, sau un telefon / laptop cu sesiune de administrare deschisa cu cheia generata."""
        if display_local(request) or distanta_ramas(request) > 0:
            return
        jurnal(request, None, "refuzat (administratie: cheia de acces lipseste sau a expirat)")
        raise interzis("De pe telefon / laptop, Administratia cere cheia de acces generata pe ecranul casei")

    ADMIN_ORIUNDE = [Depends(ecran_sau_distanta)]

    @app.post("/admin/distanta/cheie", dependencies=ECRAN)
    def admin_cheie_distanta(request: Request, u: Utilizator = admin):
        """Pe ecranul casei: o cheie noua pentru administrarea de pe telefon / laptop (aratata o data).
        Cea veche nu mai merge, iar sesiunile deschise cu ea se inchid."""
        cheie = db.cheie_distanta_noua()
        sesiuni_distanta.clear()
        jurnal(request, u, "permis (cheia veche nu mai merge)", "CHEIE ACCES DISTANTA NOUA")
        return {"cheie": cheie, "durata_s": ADMIN_DISTANTA_S}

    @app.post("/admin/distanta/sterge", dependencies=ECRAN)
    def admin_sterge_cheie_distanta(request: Request, u: Utilizator = admin):
        db.sterge_cheie_distanta()
        sesiuni_distanta.clear()
        jurnal(request, u, "permis", "CHEIE ACCES DISTANTA STEARSA")
        return {"ok": True}

    @app.post("/admin/distanta/intra")
    async def admin_intra_distanta(cerere: CerereCheieDistanta, request: Request, u: Utilizator = admin):
        """De pe telefon / laptop, dupa PIN-ul de admin: cheia generata deschide Administratia ADMIN_DISTANTA_S."""
        if display_local(request):
            return {"ok": True, "expira_in": None}           # pe ecranul casei nu e nevoie
        ramas = blocare_distanta.ramas_blocat("distanta")
        if ramas:
            jurnal(request, u, "refuzat (blocat)", "CHEIE ACCES DISTANTA")
            return JSONResponse(status_code=429, content={
                "detail": f"Prea multe incercari. Mai incearca peste {max(1, round(ramas / 60))} minute.", "deblocare_in": ramas})
        if not db.are_cheie_distanta:
            raise HTTPException(status_code=409, detail="Nu exista cheie de acces: generati una pe ecranul casei (Administratie)")
        if not await asyncio.to_thread(db.verifica_cheie_distanta, cerere.cheie):   # Argon2id: in alt fir
            incercari = blocare_distanta.esec("distanta")
            jurnal(request, u, "refuzat (cheie gresita)", "CHEIE ACCES DISTANTA")
            return JSONResponse(status_code=401, content={"detail": "Cheie gresita", "incercari_ramase": incercari})
        blocare_distanta.succes("distanta")
        sesiuni_distanta[amprenta_token(request)] = time.monotonic() + ADMIN_DISTANTA_S
        jurnal(request, u, "permis", "ADMINISTRATIE DE LA DISTANTA")
        return {"ok": True, "expira_in": ADMIN_DISTANTA_S}

    @app.post("/admin/distanta/iesi")
    def admin_iesi_distanta(request: Request, u: Utilizator = admin):
        if sesiuni_distanta.pop(amprenta_token(request), None) is not None:
            jurnal(request, u, "permis", "ADMINISTRATIE DE LA DISTANTA: IESIRE")
        return {"ok": True}

    @app.get("/admin/securitate", dependencies=ADMIN_ORIUNDE)
    def admin_securitate(request: Request, _u: Utilizator = admin):
        seif = db.seif
        return {
            "distanta": {"are_cheie": db.are_cheie_distanta, "expira_in": None if display_local(request) else distanta_ramas(request)},
            "date_deblocate": seif.deblocat,
            "deblocat_prin": seif.deblocat_prin,
            "recuperare_expira_in": nucleu.paza.recuperare_ramas_s,
            "are_recuperare": db.are_recuperare,
            "recuperare_blocata_in": blocare_recuperare.ramas_blocat("casa"),
            "blocat_manual": nucleu.paza.tinut_blocat,   # blocat din buton, cu cheia inca in Pi
            "stickuri": [{"folder": str(f), "are_cheie": (f / NUME_FISIER_STICK).is_file()} for f in foldere_stick()],
        }

    @app.get("/admin/paza", dependencies=ADMIN_ORIUNDE)
    def admin_paza(_u: Utilizator = admin):
        """Santinela: tentativele de atac (scanari, forta bruta, furt de date, distrugere), docs/api.md."""
        return santinela.raport()

    @app.get("/admin/paza/trafic", dependencies=ADMIN_ORIUNDE)
    def admin_paza_trafic(dupa: int = Query(0, ge=0), _u: Utilizator = admin):
        """Captura live (ca in Wireshark): pachetele cu nr > dupa si traficul placilor de retea."""
        return santinela.captura(dupa)

    @app.post("/admin/paza/deblocheaza", dependencies=ADMIN_ORIUNDE)
    def admin_paza_deblocheaza(cerere: CerereDeblocare, request: Request, u: Utilizator = admin):
        """Scoate o adresa din blocarea automata (de ex. un membru al familiei blocat din greseala)."""
        if not santinela.deblocheaza(cerere.ip):
            raise HTTPException(status_code=404, detail="Adresa nu e blocata")
        jurnal(request, u, f"permis ({cerere.ip})", "PAZA: adresa deblocata")
        return {"ok": True}

    @app.post("/admin/paza/sterge", dependencies=ADMIN_ORIUNDE)
    def admin_paza_sterge(request: Request, u: Utilizator = admin):
        santinela.sterge()
        jurnal(request, u, "permis", "PAZA: lista stearsa")
        return {"ok": True}

    @app.post("/admin/paza/demo", dependencies=ADMIN_ORIUNDE)
    def admin_paza_demo(request: Request, u: Utilizator = admin):
        """Prezentare: un atac simulat de la adrese de documentatie (203.0.113.x, RFC 5737)."""
        santinela.demonstratie()
        jurnal(request, u, "permis", "PAZA: atac simulat")
        return {"ok": True}

    @app.post("/admin/recuperare/deblocheaza", dependencies=ECRAN)
    async def admin_deblocheaza(cerere: CerereRecuperare, request: Request, u: Utilizator = admin):
        ramas = blocare_recuperare.ramas_blocat("casa")
        if ramas:
            jurnal(request, u, "refuzat (blocat)", "PAROLA RECUPERARE")
            return JSONResponse(status_code=429, content={
                "detail": f"Prea multe incercari. Mai incearca peste {max(1, round(ramas / 60))} minute.",
                "deblocare_in": ramas})
        if db.deblocat:
            return {"ok": True, "date_deblocate": True, "deblocat_prin": db.seif.deblocat_prin}
        try:
            # Argon2id (~0,5 s, 64 MB): in alt fir, ca serverul sa nu stea pe loc
            privata = await asyncio.to_thread(db.deschide_cu_recuperare, normalizeaza_parola(cerere.parola))
        except EroareCriptare:
            raise HTTPException(status_code=409, detail="Sistemul nu are parola de recuperare") from None
        except EroareStick:
            incercari = blocare_recuperare.esec("casa")
            jurnal(request, u, "refuzat (parola gresita)", "PAROLA RECUPERARE")
            if incercari == 0:
                return JSONResponse(status_code=429, content={
                    "detail": "Prea multe incercari. Parola e blocata 15 minute.",
                    "deblocare_in": blocare_recuperare.ramas_blocat("casa")})
            return JSONResponse(status_code=401, content={"detail": "Parola gresita", "incercari_ramase": incercari})
        blocare_recuperare.succes("casa")
        try:
            schimbare = nucleu.paza.deblocheaza_recuperare(privata)
        except EroareStick:  # parola e a unei chei vechi (de dinaintea unei „cheie noua”)
            raise HTTPException(status_code=409, detail="Parola e a unei chei vechi a casei") from None
        jurnal(request, u, "permis (date deblocate temporar)", "PAROLA RECUPERARE")
        await nucleu.schimbare_stick(schimbare)
        return {"ok": True, "date_deblocate": True, "deblocat_prin": "recuperare",
                "expira_in": nucleu.paza.recuperare_ramas_s}

    @app.post("/admin/blocheaza", dependencies=ADMIN_ORIUNDE)
    async def admin_blocheaza(request: Request, u: Utilizator = admin):
        jurnal(request, u, "permis", "BLOCHEAZA DATELE")
        await nucleu.schimbare_stick(nucleu.paza.blocheaza())
        return {"ok": True, "date_deblocate": db.deblocat}

    @app.post("/admin/redeschide", dependencies=ECRAN)
    async def admin_redeschide(request: Request, u: Utilizator = admin):
        """Dupa „Blocheaza”: cheia ramasa in Pi (card SD / stick lasat mereu) deschide iar datele."""
        schimbare = await asyncio.to_thread(nucleu.paza.redeschide)
        if schimbare is not None:
            await nucleu.schimbare_stick(schimbare)
        if not db.deblocat:
            jurnal(request, u, "refuzat (nicio cheie buna)", "REDESCHIDE DATELE")
            raise HTTPException(status_code=409, detail="Nu am gasit o cheie buna a casei")
        jurnal(request, u, "permis", "REDESCHIDE DATELE")
        return {"ok": True, "date_deblocate": True}

    @app.post("/admin/recuperare/noua", dependencies=ECRAN_STICK)
    async def admin_parola_noua(request: Request, u: Utilizator = admin):
        parola = await asyncio.to_thread(db.parola_recuperare_noua)
        jurnal(request, u, "permis (parola veche nu mai merge)", "PAROLA RECUPERARE NOUA")
        return {"parola": parola}   # afisata o singura data; nu se salveaza nicaieri in clar

    @app.post("/admin/cheie/noua", dependencies=ECRAN_STICK)
    async def admin_cheie_noua(cerere: CerereCheieNoua, request: Request, u: Utilizator = admin):
        if cerere.confirmare != "CHEIE NOUA":
            raise HTTPException(status_code=400, detail='Scrie „CHEIE NOUA” ca sa confirmi')
        parola = await asyncio.to_thread(db.cheie_noua)
        jurnal(request, u, "permis", "CHEIE NOUA")
        await nucleu.schimbare_stick(Schimbare("cheie_noua"))
        return {"parola": parola, "date_deblocate": db.deblocat, "deblocat_prin": db.seif.deblocat_prin}

    @app.post("/admin/stick/scrie", dependencies=ECRAN_STICK)
    async def admin_scrie_stick(cerere: CerereStick, request: Request, u: Utilizator = admin):
        # doar unul din folderele stick-urilor montate: niciodata o cale aleasa de client
        folder = next((f for f in foldere_stick() if str(f) == cerere.folder), None)
        if folder is None:
            raise HTTPException(status_code=404, detail="Stick-ul nu mai e montat")
        tinta = folder / NUME_FISIER_STICK
        serie = serie_stick(tinta)
        if serie is None and not setari.stick_fara_serie:
            raise HTTPException(status_code=409, detail="Nu pot citi seria stick-ului (e un stick USB montat?)")

        def scrie() -> None:
            temporar = tinta.with_suffix(".tmp")
            temporar.write_text(continut_fisier_stick(db.seif.privata(), setari.secret_pi, serie), encoding="utf-8")
            os.replace(temporar, tinta)
            if hasattr(os, "sync"):
                os.sync()

        await asyncio.to_thread(scrie)
        jurnal(request, u, "permis", "SCRIE CHEIA PE STICK")
        return {"ok": True, "folder": str(folder), "legat_de_serie": serie is not None}

    # ------------------------------------------------------------ admin

    # ------------------------------------------------------------ Divertisment: Spotify

    def ascultator(request: Request) -> Utilizator:
        """Muzica: ecranul casei si fara PIN; de pe telefon, doar un locatar."""
        if display_local(request):
            return afisaj_sau_display_local(request)
        u = autentifica(request)
        if not u.are_rol("locatar"):
            jurnal(request, u, "refuzat (403)")
            raise interzis()
        return u

    def pagina_simpla(titlu: str, text: str, cod: int = 200) -> HTMLResponse:
        corp = ("<!doctype html><html lang=ro><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                f"<title>{html.escape(titlu)}</title><body style='font-family:sans-serif;padding:2rem;max-width:30rem'>"
                f"<h1>{html.escape(titlu)}</h1><p>{html.escape(text)}</p></body></html>")
        return HTMLResponse(corp, status_code=cod,
                            headers={"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})

    # ------------------------------------------------------------ radio

    # ------------------------------------------------------------ chat (persoana de acasa <-> apartinatori)

    def emitent_mesaj(request: Request) -> tuple[Utilizator, str]:
        """Cine scrie: "persoana" (ecranul casei fara PIN, cont cu acces redus, modul simplu) are doar
        raspunsuri rapide; "apartinator" (locatar fara acces redus sau admin) poate si scrie."""
        if token_din_cerere(request) is None and display_local(request):
            return Utilizator(id=None, nume="Display", rol="afisaj"), "persoana"
        u = autentifica(request)
        if u.rol == "vizitator":
            jurnal(request, u, "refuzat (403)")
            raise interzis()
        if u.rol == "afisaj" or acces_redus(u) or (u.rol != "admin" and display_local(request) and db.mod_simplu()):
            return u, "persoana"
        return u, "apartinator"

    @app.get("/mesaje")
    def mesaje_chat(request: Request):
        _u, de = emitent_mesaj(request)
        return {"eu": de, "poate_scrie": de == "apartinator", "max_text": MAX_TEXT,
                "catalog": catalog_public(), "mesaje": nucleu.conversatie.lista()}

    @app.post("/mesaje")
    @limiter.limit("30/minute")
    async def trimite_mesaj(cerere: CerereMesaj, request: Request):
        """Un raspuns rapid (id) sau, doar pentru apartinatori, un mesaj propriu (text). Continutul nu
        intra in jurnal. „Am nevoie de ajutor” / „Ma doare” cheama ajutorul, „Sunt bine” confirma alertele."""
        u, de = emitent_mesaj(request)
        nume = None if u.rol == "afisaj" else u.nume
        acum = time.time()
        efect = None
        if (cerere.id is None) == (cerere.text is None):
            raise HTTPException(status_code=422, detail="Trimite fie un raspuns rapid (id), fie un text")
        if cerere.text is not None:
            if de != "apartinator":
                jurnal(request, u, "refuzat (403: text liber doar pentru apartinatori)")
                raise interzis("Pe acest cont se trimit doar raspunsuri rapide")
            m = nucleu.conversatie.adauga_text(de, cerere.text, acum, nume)
            if m is None:
                raise HTTPException(status_code=422, detail="Mesaj gol")
        else:
            rezultat = nucleu.conversatie.adauga(de, cerere.id, acum, nume)
            if rezultat is None:
                raise HTTPException(status_code=422, detail="Raspuns rapid necunoscut")
            m, efect = rezultat
        jurnal(request, u, "permis", "MESAJ CHAT")
        mesaje = [m]
        if efect == "ajutor":
            if not exista_ajutor_deschis():
                mesaje += nucleu.motor.cere_ajutor()
        elif efect == "bine":
            # „Sunt bine” vine de la persoana din casa: confirma alertele, dar nu si cererea de ajutor
            # (pe aceea o confirma alt locatar, cu PIN-ul lui: vezi poate_confirma_ajutor)
            for a in nucleu.motor.alerte_active():
                if not a.get("confirmata") and a.get("regula") != "ajutor":
                    db.confirma_alerta(a["id"], u.nume)
                    mesaje += nucleu.motor.confirma(a["id"], utilizator=u.nume)
        await nucleu.distribuie(mesaje)
        if nucleu.notificari.activ:   # telefoanele abonate, in afara de ale celui care a scris
            nucleu.in_fundal(nucleu.notificari.la_chat(m, u.id))
        return {"ok": True, "mesaj": m}

    # ------------------------------------------------------------ notificari pe telefon (Web Push)
    # Doar conturile de locatar / admin (vizitatorul nu primeste alertele casei). Pagina trebuie
    # sa fie pe https (adresa Tailscale): altfel browserul nu da voie la notificari.

    @app.get("/notificari")
    def stare_notificari(u: Utilizator = Depends(cere("locatar"))):
        n = nucleu.notificari
        return {"activ": n.activ, "cheie_publica": n.vapid.publica if n.vapid else None,
                "abonate": db.numar_abonamente_push(u.id) if u.id is not None else 0}

    @app.post("/notificari/abonare")
    def aboneaza_notificari(cerere: CerereAbonare, request: Request, u: Utilizator = Depends(cere("locatar"))):
        if not nucleu.notificari.activ:
            raise HTTPException(status_code=503, detail="Notificarile nu sunt configurate pe Raspberry Pi (VAPID_PRIVAT)")
        if u.id is None:
            raise interzis("Notificarile se activeaza de pe telefon, cu contul tau")
        motiv = verifica_abonament(cerere.endpoint, cerere.keys.p256dh, cerere.keys.auth)
        if motiv:
            raise HTTPException(status_code=422, detail=motiv)
        nucleu.notificari.aboneaza(u.id, cerere.endpoint, cerere.keys.p256dh, cerere.keys.auth)
        jurnal(request, u, "permis", "NOTIFICARI: telefon abonat")
        return {"ok": True, "abonate": db.numar_abonamente_push(u.id)}

    @app.post("/notificari/dezabonare")
    def dezaboneaza_notificari(cerere: CerereDezabonare, request: Request, u: Utilizator = Depends(cere("locatar"))):
        sters = nucleu.notificari.dezaboneaza(cerere.endpoint, u.id)
        jurnal(request, u, "permis", "NOTIFICARI: telefon dezabonat")
        return {"ok": True, "sters": sters}

    @app.post("/notificari/test")
    @limiter.limit("5/minute")
    async def test_notificari(request: Request, u: Utilizator = Depends(cere("locatar"))):
        """O notificare de proba, doar pe telefoanele contului tau."""
        if not nucleu.notificari.activ:
            raise HTTPException(status_code=503, detail="Notificarile nu sunt configurate pe Raspberry Pi (VAPID_PRIVAT)")
        ale_mele = [a for a in nucleu.notificari.abonamente() if a.locatar_id == u.id]
        trimise = await nucleu.notificari.trimite(
            {"titlu": "Dome: notificarile merg", "text": "Asa vor arata alertele, reminderele si mesajele.",
             "url": "/", "tag": "test", "urgent": False, "mereu": True}, ale_mele,   # testul se apasa din aplicatie: aratat si cu ea deschisa
            urgent=True)   # prioritate mare: Android nu il amana in economisirea bateriei
        return {"ok": trimise > 0, "trimise": trimise, "abonate": len(ale_mele)}

    @app.post("/radio/stare")
    async def radio_stare(cerere: CerereRadio, u: Utilizator = Depends(ascultator)):
        """Postul ales si pornit/oprit, comune pentru ecranul casei si telefoane (prin WebSocket)."""
        if cerere.post not in POSTURI_RADIO:
            raise HTTPException(status_code=422, detail="Post de radio necunoscut")
        nucleu.radio = {"tip": "radio", "post": cerere.post, "ruleaza": cerere.ruleaza, "de": cerere.de}
        await nucleu.difuzeaza(nucleu.radio)
        return {"ok": True}

    @app.get("/radio/{post}")
    async def radio(post: str, request: Request, token: str | None = None):
        """Releu pentru posturile din RADIO_HTTP. Elementul <audio> nu poate trimite antete:
        tokenul vine in adresa (ca la /ws); ecranul casei nu are nevoie de el."""
        adresa = RADIO_HTTP.get(post)
        if adresa is None:
            raise HTTPException(status_code=404, detail="Post de radio necunoscut")
        if tokenuri.verifica(token) is None and not (token is None and display_local(request)):
            raise HTTPException(status_code=401, detail="Autentificare necesara")
        try:
            sursa = await proxy.send(proxy.build_request("GET", adresa, timeout=httpx.Timeout(5.0, read=20.0)),
                                     stream=True)
        except httpx.HTTPError:
            raise HTTPException(status_code=503, detail="Postul de radio nu raspunde") from None
        if sursa.status_code != 200:
            await sursa.aclose()
            raise HTTPException(status_code=502, detail="Postul de radio nu raspunde")
        return StreamingResponse(sursa.aiter_raw(), media_type=sursa.headers.get("content-type", "audio/mpeg"),
                                 headers={"Cache-Control": "no-store"}, background=BackgroundTask(sursa.aclose))

    @app.get("/spotify/stare")
    def spotify_stare(u: Utilizator = Depends(ascultator)):
        raspuns = {"configurat": spotify.configurat, "conectat": False, "redare": None, "eroare": None,
                   "date_deblocate": db.deblocat}
        if not spotify.configurat or not db.deblocat:
            return raspuns
        raspuns["conectat"] = spotify.conectat
        if raspuns["conectat"]:
            try:
                raspuns["redare"] = spotify.stare()
            except EroareSpotify as e:
                raspuns["eroare"] = str(e)
                raspuns["conectat"] = spotify.conectat
        return raspuns

    @app.post("/spotify/comanda")
    def spotify_comanda(cerere: ComandaSpotify, u: Utilizator = Depends(ascultator)):
        try:
            spotify.comanda(cerere.actiune, cerere.valoare)
        except EroareSpotify as e:
            raise HTTPException(status_code=e.cod, detail=str(e)) from None
        return {"ok": True}

    @app.post("/spotify/conectare", dependencies=ECRAN_STICK)
    def spotify_conectare(request: Request, u: Utilizator = locatar):
        """Codul QR pentru telefon (5 minute, de unica folosinta)."""
        if not spotify.configurat:
            raise HTTPException(status_code=503, detail="Spotify nu e configurat: SPOTIFY_CLIENT_ID si "
                                                        "SPOTIFY_REDIRECT_URI in .env (vezi .env.example)")
        jurnal(request, u, "permis (cod QR)", "SPOTIFY CONECTARE")
        return {"url": f"{spotify.adresa_start}?cod={spotify.cod_nou()}", "expira_in": 300}

    @app.get("/spotify/start")
    def spotify_start(cod: str = Query("", max_length=64)):
        url = spotify.url_autorizare(cod) if spotify.configurat else None
        if url is None:
            return pagina_simpla("Cod expirat", "Generati un cod QR nou de pe ecranul casei (Acasa > Divertisment).", 400)
        return RedirectResponse(url, status_code=302)

    @app.get("/spotify/callback")
    def spotify_callback(state: str = Query("", max_length=64), code: str = Query("", max_length=2048),
                         error: str = Query("", max_length=100)):
        if error or not code:
            return pagina_simpla("Spotify nu a fost conectat", "Ati refuzat accesul sau a aparut o eroare. "
                                 "Incercati din nou cu un cod QR nou.", 400)
        try:
            spotify.finalizeaza(state, code)
        except EroareSpotify as e:
            return pagina_simpla("Spotify nu a fost conectat", str(e), 400)
        db.adauga_jurnal("telefon (cod QR)", "SPOTIFY CONECTAT", "permis")
        return pagina_simpla("Gata!", "Spotify e conectat la casa. Puteti inchide pagina si controla muzica de pe ecran.")

    @app.post("/spotify/deconectare", dependencies=ECRAN)
    def spotify_deconectare(request: Request, u: Utilizator = locatar):
        spotify.deconecteaza()
        jurnal(request, u, "permis", "SPOTIFY DECONECTAT")
        return {"ok": True}

    # jurnalul se vede si de pe telefon (dupa PIN); vizionarea de pe telefon intra in jurnal, cel mult o data la 10 min
    # pe cont (pagina se actualizeaza singura la 10 s si altfel ar umple jurnalul cu propriile citiri)
    jurnal_vazut_telefon: dict[int, float] = {}

    def noteaza_jurnal_telefon(request: Request, u: Utilizator) -> None:
        if display_local(request) or u.id is None:
            return
        acum = time.monotonic()
        if acum - jurnal_vazut_telefon.get(u.id, -1e9) >= 600:
            jurnal_vazut_telefon[u.id] = acum
            jurnal(request, u, "permis", "JURNAL vazut (telefon)")

    @app.get("/jurnal-acces")
    @limiter.limit("30/minute")
    def jurnal_acces(request: Request, limita: int = Query(100, ge=1, le=1000), _u: Utilizator = admin):
        noteaza_jurnal_telefon(request, _u)
        valid, compromis = db.verifica_jurnal()
        return {"lant_valid": valid, "prima_intrare_compromisa": compromis, "intrari": db.jurnal(limita)}

    @app.get("/jurnal")
    @limiter.limit("30/minute")
    def jurnal_interfata(request: Request, limita: int = Query(200, ge=1, le=1000), u: Utilizator = locatar):
        """Adminul si locatarul fara dizabilitati (acces_redus). Forma interfetei. Integritatea o verifica backend-ul (GET /jurnal-acces -> lant_valid):
        hash-urile sunt ale lantului real, nu se recalculeaza pentru afisare."""
        if acces_redus(u) or minor(u):
            jurnal(request, u, "refuzat (acces redus)" if acces_redus(u) else "refuzat (sub 18 ani)")
            raise interzis("Jurnalul nu e disponibil pentru acest cont")
        noteaza_jurnal_telefon(request, u)
        return [{"id": i["id"], "timp": int(i["timp"] * 1000), "cine": i["utilizator"], "ce": i["actiune"],
                 "rezultat": "permis" if str(i["rezultat"]).startswith("permis") else "refuzat",
                 "detaliu": i["rezultat"], "prev": i["hash_anterior"], "hash": i["hash"]}
                for i in reversed(db.jurnal(limita))]

    @app.get("/diagnostic/serial", dependencies=ECRAN)
    def diagnostic_serial(_u: Utilizator = admin):
        return {"url": setari.serial_url, "conectat": cititor.conectat, "statistici": cititor.stat.ca_dict(),
                "sistem": nucleu.sistem_arduino, "config": nucleu.config_arduino,
                "raport_ultima_pana": nucleu.raport_pana, "viziune": viziune.disponibila}

    @app.post("/sistem/watchdog", dependencies=ECRAN)
    async def watchdog_pi(cerere: StareWatchdog, request: Request, u: Utilizator = admin):
        """Inainte de o oprire planificata a Pi-ului: altfel Arduino il reporneste dupa 2 minute.
        Watchdog-ul revine singur la urmatoarea pornire a Pi-ului."""
        cmd = "WATCHDOG:ON" if cerere.activ else "WATCHDOG:OFF"
        ack = await nucleu.comanda(cmd)
        jurnal(request, u, "permis" if ack and ack.get("ok") else "esuat", cmd)
        return raspuns_ack(ack, cmd)

    @app.get("/clipuri", dependencies=ECRAN)
    async def clipuri(_u: Utilizator = Depends(cere_unul("locatar", "admin"))):
        rezultat = await viziune.clipuri()
        if rezultat is None:
            raise HTTPException(status_code=503, detail="Camera nu este disponibila")
        return rezultat

    @app.post("/camera/mod", dependencies=ECRAN)
    async def mod_camera(cerere: ModCamera, request: Request, u: Utilizator = admin):
        rezultat = await viziune.seteaza_mod(cerere.mod)
        if rezultat is None:
            raise HTTPException(status_code=503, detail="Camera nu este disponibila")
        jurnal(request, u, "permis", f"MOD CAMERA {cerere.mod}")
        return rezultat

    # ------------------------------------------------------------ video prin proxy (docs/protocol_viziune.md)

    async def prin_proxy(cale: str, utilizator: Utilizator, rol_pentru_viziune: str) -> StreamingResponse:
        """Backend-ul a verificat deja drepturile; viziunea primeste un token propriu, scurt,
        cu rolul pe care il accepta (display-ul are rolul „afisaj”, pe care viziunea nu il cunoaste)."""
        exp = min(utilizator.expira or time.time() + 600, time.time() + 600)
        token = jwt.encode({"sub": f"proxy:{utilizator.eticheta}", "rol": rol_pentru_viziune, "exp": int(exp)},
                           setari.jwt_secret, algorithm=ALGORITM)
        try:
            sursa = await proxy.send(proxy.build_request("GET", setari.viziune_url + cale, params={"token": token}),
                                     stream=True)
        except httpx.HTTPError:
            raise HTTPException(status_code=503, detail="Camera nu este disponibila") from None
        return StreamingResponse(sursa.aiter_raw(), status_code=sursa.status_code,
                                 media_type=sursa.headers.get("content-type"),
                                 headers={"Cache-Control": "no-store"}, background=BackgroundTask(sursa.aclose))

    @app.get("/video/usa", dependencies=ECRAN)
    async def video_usa(u: Utilizator = Depends(cere_unul("afisaj", "locatar", "admin"))):
        return await prin_proxy("/video/usa", u, "locatar")

    @app.get("/avatar/{pid}", dependencies=ECRAN)
    async def avatar(pid: int, u: Utilizator = afisaj):
        return await prin_proxy(f"/avatar/{pid}", u, "vizitator")

    @app.get("/clip/{cid}", dependencies=ECRAN)
    async def clip(cid: str, u: Utilizator = Depends(cere_unul("locatar", "admin"))):
        if not re.fullmatch(r"[A-Za-z0-9_\-]{1,64}", cid):
            raise HTTPException(status_code=404, detail="Clip inexistent")
        return await prin_proxy(f"/clip/{cid}", u, "locatar")

    # ------------------------------------------------------------ evenimente de la viziune (doar 127.0.0.1)

    @app.post("/intern/auth/amprenta", dependencies=[Depends(doar_intern)])
    def auth_amprenta(cerere: CerereAmprenta, request: Request):
        """Conectarea cu amprenta de pe telefon: puntea (deploy/acces.py) a verificat semnatura WebAuthn
        cu cheia publica a telefonului; aici se emite token-ul, ca la PIN (15 min, aceleasi drepturi)."""
        gasit = db.locatar(cerere.id)
        if gasit is None:
            raise HTTPException(status_code=404, detail="Persoana nu mai e in baza de date a casei")
        utilizator = Utilizator(id=gasit["id"], nume=gasit["nume"], rol=gasit["rol"])
        jurnal(request, utilizator, "permis", "LOGIN AMPRENTA (telefon)")
        return raspuns_token(utilizator)

    @app.get("/intern/locatari", dependencies=[Depends(doar_intern)])
    def locatari_interne():
        """Pentru puntea de pe Pi (amprenta, deploy/acces.py): numele sunt criptate in baza de date,
        deci puntea le cere de aici. Fara stick: "Locatar #id" si date_blocate."""
        return [{"id": l["id"], "nume": l["nume"], "rol": l["rol"], "date_blocate": l.get("date_blocate", False)}
                for l in db.lista_locatari()]

    @app.post("/intern/viziune", dependencies=[Depends(doar_intern)])
    async def eveniment_viziune(ev: dict):
        if not isinstance(ev.get("tip"), str):
            raise HTTPException(status_code=422, detail="Lipseste tip")
        await nucleu.eveniment_viziune(ev)
        return {"ok": True}

    # ------------------------------------------------------------ WebSocket

    voce_deschise: set[int] = set()   # o singura sesiune de voce pe persoana

    @app.websocket("/voce")
    async def voce_ws(websocket: WebSocket):
        """Comenzi vocale de pe telefon: sunet PCM (16 kHz, 16 biti, mono) in, {"actiune","text"} inapoi.
        Vosk ruleaza pe Pi, offline; doar locatar sau admin, o sesiune pe persoana, cel mult 5 minute."""
        ip = ip_real(websocket)
        utilizator = tokenuri.verifica(websocket.query_params.get("token"))
        if utilizator is not None and (utilizator.id is None or db.rol_locatar(utilizator.id) != utilizator.rol
                                       or utilizator.rol not in ("locatar", "admin")):
            utilizator = None
        if utilizator is None:
            santinela.ws_refuzat(ip)
            await websocket.close(code=4401)
            return
        if not display_local(websocket) and santinela.blocat_pentru(ip):
            await websocket.close(code=4403)
            return
        await websocket.accept()
        if not nucleu.voce.disponibil() or utilizator.id in voce_deschise:
            await websocket.send_json({"eroare": "indisponibil" if not nucleu.voce.disponibil() else "deja_pornit"})
            await websocket.close(code=4404)
            return
        voce_deschise.add(utilizator.id)
        try:
            sesiune = await asyncio.to_thread(nucleu.voce.sesiune)
            await websocket.send_json({"gata": True})
            inceput = time.monotonic()
            while time.monotonic() - inceput < MAX_VOCE_S:
                pcm = await asyncio.wait_for(websocket.receive_bytes(), timeout=30)
                if not pcm or len(pcm) > MAX_BLOC_VOCE:
                    continue
                actiune = await asyncio.to_thread(sesiune.proceseaza, pcm)
                if actiune:
                    text = await nucleu.comanda_vocala(actiune, utilizator.id)
                    await websocket.send_json({"actiune": actiune, "text": text})
        except (WebSocketDisconnect, asyncio.TimeoutError, RuntimeError, KeyError):
            pass
        except Exception:
            log.exception("Eroare la comenzile vocale")
        finally:
            voce_deschise.discard(utilizator.id)
            try:
                await websocket.close()
            except Exception:
                pass

    @app.websocket("/ws")
    async def ws(websocket: WebSocket):
        token = websocket.query_params.get("token")
        utilizator = tokenuri.verifica(token)
        if utilizator is None and token is None and display_local(websocket):
            utilizator = Utilizator(id=None, nume="Display", rol="afisaj")  # display-ul de pe Pi
        if utilizator is None:
            db.adauga_jurnal(f"necunoscut ({websocket.client.host if websocket.client else '?'})", "WS /ws",
                             "refuzat (401)")
            santinela.ws_refuzat(ip_real(websocket))
            await websocket.close(code=4401)  # inainte de accept: conexiunea e refuzata
            return
        if not display_local(websocket) and santinela.blocat_pentru(ip_real(websocket)):
            await websocket.close(code=4403)  # adresa blocata automat
            return
        await websocket.accept()
        client = nucleu.inscrie_ws(websocket, utilizator, telefon=not display_local(websocket))
        santinela.ws_acceptat(ip_real(websocket), utilizator.rol)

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

    # ------------------------------------------------------------ interfata (ULTIMA: dupa toate rutele)

    if setari.interfata_dir.is_dir():
        app.mount("/", StaticFiles(directory=setari.interfata_dir, html=True), name="interfata")
    else:
        log.info("Interfata nu e construita (%s): doar API-ul", setari.interfata_dir)

    if setari.cors_origini:  # doar adresele din .env (ex. http://localhost:3000), niciodata "*"
        app.add_middleware(CORSMiddleware, allow_origins=list(setari.cors_origini),
                           allow_methods=["GET", "POST", "DELETE"], allow_headers=["Authorization", "Content-Type"])
    app.add_middleware(FaraPrefixApi)
    return app


app = creeaza_app()
