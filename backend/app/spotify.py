"""Spotify (secțiunea Divertisment din Acasă): ce se ascultă, play/pauză, piesa următoare, volum.

Conectarea: ecranul casei arată un cod QR (5 minute, de unică folosință). Telefonul îl scanează,
deschide /api/spotify/start pe adresa HTTPS a casei (Tailscale) și e trimis la Spotify; după login,
Spotify întoarce la /api/spotify/callback. Login cu PKCE: în .env stă doar SPOTIFY_CLIENT_ID, fără
secretul aplicației. Tokenul de reîmprospătare se păstrează CRIPTAT în baza de date (ca reminderele):
cu datele blocate, divertismentul nu merge. Tokenul de acces (1 oră) stă doar în memorie.

Controlul redării (Spotify Web API) cere cont Spotify Premium și o aplicație Spotify pornită
(telefon, laptop, boxă): sistemul o comandă de la distanță, nu redă el sunetul.
"""
from __future__ import annotations

import base64
import hashlib
import logging
import secrets
import threading
import time
from urllib.parse import urlencode

import httpx

log = logging.getLogger(__name__)

AUTORIZARE = "https://accounts.spotify.com/authorize"
TOKEN = "https://accounts.spotify.com/api/token"
API = "https://api.spotify.com/v1"
SCOPURI = "user-read-playback-state user-modify-playback-state user-read-currently-playing"
COD_S = 5 * 60
ACTIUNI = ("play", "pauza", "urmatoarea", "anterioara", "volum")


class EroareSpotify(Exception):
    def __init__(self, mesaj: str, cod: int = 502):
        super().__init__(mesaj)
        self.cod = cod


def _provocare(verificator: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verificator.encode()).digest()).rstrip(b"=").decode()


class Spotify:
    def __init__(self, client_id: str, redirect_uri: str, db, transport: httpx.BaseTransport | None = None,
                 ceas=time.time):
        self.client_id = client_id
        self.redirect_uri = redirect_uri
        self.db = db
        self._ceas = ceas
        self._http = httpx.Client(timeout=8, transport=transport)
        self._lacat = threading.Lock()
        self._cereri: dict[str, tuple[str, float]] = {}   # cod QR -> (verificator PKCE, expiră la)
        self._acces: tuple[str, float] | None = None      # (token de acces, expiră la)

    # ------------------------------------------------------------ conectare

    @property
    def configurat(self) -> bool:
        return bool(self.client_id and self.redirect_uri)

    @property
    def conectat(self) -> bool:
        return self.db.spotify_token() is not None

    @property
    def adresa_start(self) -> str:
        """https://<casa>/api/spotify/start (lângă callback, pe aceeași adresă HTTPS)."""
        return self.redirect_uri.rsplit("/", 1)[0] + "/start"

    def cod_nou(self) -> str:
        acum = self._ceas()
        with self._lacat:
            self._cereri = {c: v for c, v in self._cereri.items() if v[1] > acum}
            cod = secrets.token_urlsafe(16)
            self._cereri[cod] = (secrets.token_urlsafe(64), acum + COD_S)
        return cod

    def url_autorizare(self, cod: str) -> str | None:
        with self._lacat:
            cerere = self._cereri.get(cod)
        if cerere is None or cerere[1] < self._ceas():
            return None
        return AUTORIZARE + "?" + urlencode({
            "client_id": self.client_id, "response_type": "code", "redirect_uri": self.redirect_uri,
            "code_challenge_method": "S256", "code_challenge": _provocare(cerere[0]),
            "scope": SCOPURI, "state": cod,
        })

    def finalizeaza(self, cod: str, code: str) -> None:
        with self._lacat:
            cerere = self._cereri.pop(cod, None)
        if cerere is None or cerere[1] < self._ceas():
            raise EroareSpotify("Codul QR a expirat. Generați altul de pe ecranul casei.", 400)
        d = self._cere_token({"grant_type": "authorization_code", "code": code,
                              "redirect_uri": self.redirect_uri, "code_verifier": cerere[0]})
        if not d.get("refresh_token"):
            raise EroareSpotify("Spotify nu a dat acces", 502)
        self.db.salveaza_spotify(d["refresh_token"])
        log.info("Spotify conectat")

    def deconecteaza(self) -> None:
        self.db.sterge_spotify()
        self._acces = None

    # ------------------------------------------------------------ tokenuri

    def _cere_token(self, corp: dict) -> dict:
        try:
            r = self._http.post(TOKEN, data={**corp, "client_id": self.client_id})
        except httpx.HTTPError:
            raise EroareSpotify("Spotify nu răspunde (internet?)", 503) from None
        if r.status_code != 200:
            if r.status_code == 400 and corp["grant_type"] == "refresh_token":
                self.db.sterge_spotify()   # acces retras din contul Spotify: trebuie reconectat
                raise EroareSpotify("Accesul la Spotify a fost retras. Conectați din nou.", 409)
            raise EroareSpotify(f"Spotify a refuzat conectarea ({r.status_code})", 502)
        d = r.json()
        self._acces = (d["access_token"], self._ceas() + int(d.get("expires_in", 3600)) - 60)
        return d

    def _token(self) -> str:
        if self._acces and self._acces[1] > self._ceas():
            return self._acces[0]
        refresh = self.db.spotify_token()
        if refresh is None:
            raise EroareSpotify("Spotify nu e conectat", 409)
        d = self._cere_token({"grant_type": "refresh_token", "refresh_token": refresh})
        if d.get("refresh_token") and d["refresh_token"] != refresh:
            self.db.salveaza_spotify(d["refresh_token"])
        return d["access_token"]

    def _api(self, metoda: str, cale: str, **kw) -> httpx.Response:
        for incercare in range(2):
            try:
                r = self._http.request(metoda, API + cale, headers={"Authorization": f"Bearer {self._token()}"}, **kw)
            except httpx.HTTPError:
                raise EroareSpotify("Spotify nu răspunde (internet?)", 503) from None
            if r.status_code == 401 and incercare == 0:
                self._acces = None   # token expirat mai devreme: încă o dată, cu unul nou
                continue
            return r
        return r

    # ------------------------------------------------------------ redare

    def stare(self) -> dict:
        r = self._api("GET", "/me/player", params={"additional_types": "track,episode"})
        if r.status_code == 204 or not r.content:
            return {"activ": False}
        if r.status_code != 200:
            raise EroareSpotify(f"Spotify: eroare {r.status_code}", 502)
        d = r.json()
        piesa = d.get("item") or {}
        album = piesa.get("album") or piesa.get("show") or {}
        imagini = album.get("images") or piesa.get("images") or []
        dispozitiv = d.get("device") or {}
        mari = [i for i in imagini if (i.get("width") or 300) >= 200]   # cea mai mică de cel puțin 200 px
        coperta = (min(mari, key=lambda i: i.get("width") or 300) if mari else (imagini[0] if imagini else {})).get("url")
        return {
            "activ": True,
            "ruleaza": bool(d.get("is_playing")),
            "titlu": piesa.get("name") or "",
            "artist": ", ".join(a.get("name", "") for a in piesa.get("artists") or []) or album.get("publisher", ""),
            "album": album.get("name") or "",
            "coperta": coperta,
            "progres_ms": d.get("progress_ms") or 0,
            "durata_ms": piesa.get("duration_ms") or 0,
            "dispozitiv": dispozitiv.get("name") or "",
            "volum": dispozitiv.get("volume_percent"),
            "volum_reglabil": bool(dispozitiv.get("supports_volume", dispozitiv.get("volume_percent") is not None)),
        }

    def comanda(self, actiune: str, valoare: int | None = None) -> None:
        if actiune == "volum":
            if valoare is None:
                raise EroareSpotify("Lipsește volumul", 422)
            r = self._api("PUT", "/me/player/volume", params={"volume_percent": max(0, min(100, int(valoare)))})
        else:
            metoda, cale = {"play": ("PUT", "/me/player/play"), "pauza": ("PUT", "/me/player/pause"),
                            "urmatoarea": ("POST", "/me/player/next"),
                            "anterioara": ("POST", "/me/player/previous")}[actiune]
            r = self._api(metoda, cale)
        if r.status_code in (200, 202, 204):
            return
        motiv = ""
        try:
            motiv = str((r.json().get("error") or {}).get("reason", ""))
        except ValueError:
            pass
        if r.status_code == 403 or motiv == "PREMIUM_REQUIRED":
            raise EroareSpotify("Controlul de aici cere cont Spotify Premium", 403)
        if r.status_code == 404 or motiv == "NO_ACTIVE_DEVICE":
            raise EroareSpotify("Porniți muzica în aplicația Spotify (niciun dispozitiv activ)", 409)
        raise EroareSpotify(f"Spotify: eroare {r.status_code}", 502)
