"""Spotify (Divertisment): conectare prin cod QR (PKCE), token criptat, comenzi. Spotify e simulat."""
import base64
import hashlib
from urllib.parse import parse_qs, urlparse

import httpx

from app.main import creeaza_app
from app.spotify import Spotify
from tests.test_api import LOCAL, TELEFON, CititorFals, Mediu, ViziuneFalsa

REDIRECT = "https://casa.exemplu.ts.net/api/spotify/callback"


class SpotifyFals:
    """Serverele Spotify: token (PKCE verificat), player, comenzi."""

    def __init__(self, premium=True):
        self.premium = premium
        self.provocare = None
        self.comenzi = []
        self.volum = 40

    def __call__(self, cerere: httpx.Request) -> httpx.Response:
        url = cerere.url
        if url.host == "accounts.spotify.com":
            corp = parse_qs(cerere.content.decode())
            if corp["grant_type"] == ["authorization_code"]:
                verif = corp["code_verifier"][0]
                calc = base64.urlsafe_b64encode(hashlib.sha256(verif.encode()).digest()).rstrip(b"=").decode()
                if calc != self.provocare or corp["code"] != ["cod-spotify"]:
                    return httpx.Response(400, json={"error": "invalid_grant"})
                return httpx.Response(200, json={"access_token": "A1", "refresh_token": "R1", "expires_in": 3600})
            if corp["refresh_token"] == ["R1"]:
                return httpx.Response(200, json={"access_token": "A2", "expires_in": 3600})
            return httpx.Response(400, json={"error": "invalid_grant"})
        assert cerere.headers["authorization"].startswith("Bearer A")
        if url.path == "/v1/me/player" and cerere.method == "GET":
            return httpx.Response(200, json={
                "is_playing": True, "progress_ms": 1000,
                "device": {"name": "Telefonul Mariei", "volume_percent": self.volum, "supports_volume": True},
                "item": {"name": "Ciocarlia", "duration_ms": 200000, "artists": [{"name": "Taraf"}],
                         "album": {"name": "Album", "images": [{"url": "https://i.scdn.co/mare", "width": 640},
                                                              {"url": "https://i.scdn.co/medie", "width": 300},
                                                              {"url": "https://i.scdn.co/mica", "width": 64}]}}})
        if not self.premium:
            return httpx.Response(403, json={"error": {"status": 403, "reason": "PREMIUM_REQUIRED"}})
        self.comenzi.append((cerere.method, url.path, dict(url.params)))
        if url.path == "/v1/me/player/volume":
            self.volum = int(url.params["volume_percent"])
        return httpx.Response(204)


def mediu(fals: SpotifyFals) -> Mediu:
    m = Mediu()
    sp = Spotify("client-test", REDIRECT, m.db, transport=httpx.MockTransport(fals))
    m.app = creeaza_app(m.setari, db=m.db, cititor=CititorFals(), viziune=ViziuneFalsa(), spotify=sp)
    m.nucleu = m.app.state.nucleu
    return m


def conecteaza(m: Mediu, fals: SpotifyFals) -> None:
    with m.client(LOCAL) as c:
        r = c.post("/api/spotify/conectare", headers=m.antet(c, "111111"))
        assert r.status_code == 200, r.text
        url = r.json()["url"]
        assert url.startswith("https://casa.exemplu.ts.net/api/spotify/start?cod=")
    cod = parse_qs(urlparse(url).query)["cod"][0]
    with m.client(TELEFON) as tel:
        r = tel.get("/api/spotify/start", params={"cod": cod}, follow_redirects=False)
        assert r.status_code == 302
        q = parse_qs(urlparse(r.headers["location"]).query)
        assert q["redirect_uri"] == [REDIRECT] and q["code_challenge_method"] == ["S256"] and q["state"] == [cod]
        fals.provocare = q["code_challenge"][0]
        r = tel.get("/api/spotify/callback", params={"state": cod, "code": "cod-spotify"})
        assert r.status_code == 200 and "Gata" in r.text
        # codul QR e de unica folosinta
        assert tel.get("/api/spotify/callback", params={"state": cod, "code": "cod-spotify"}).status_code == 400


def test_conectare_prin_qr_si_controlul_muzicii():
    fals = SpotifyFals()
    m = mediu(fals)
    conecteaza(m, fals)
    assert m.db.spotify_token() == "R1"
    assert b"R1" not in m.db._con.execute("SELECT date FROM spotify").fetchone()[0]   # criptat

    with m.client(LOCAL) as c:   # ecranul casei: fara PIN
        s = c.get("/api/spotify/stare").json()
        assert s["conectat"] and s["redare"]["titlu"] == "Ciocarlia" and s["redare"]["artist"] == "Taraf"
        assert s["redare"]["coperta"] == "https://i.scdn.co/medie" and s["redare"]["volum"] == 40
        for actiune in ("pauza", "play", "urmatoarea", "anterioara"):
            assert c.post("/api/spotify/comanda", json={"actiune": actiune}).status_code == 200
        assert c.post("/api/spotify/comanda", json={"actiune": "volum", "valoare": 70}).status_code == 200
        assert c.post("/api/spotify/comanda", json={"actiune": "volum", "valoare": 150}).status_code == 422
    assert [x[1] for x in fals.comenzi] == ["/v1/me/player/pause", "/v1/me/player/play", "/v1/me/player/next",
                                            "/v1/me/player/previous", "/v1/me/player/volume"]
    assert fals.volum == 70


def test_telefonul_controleaza_doar_cu_pin_de_locatar_si_conectarea_cere_ecranul():
    fals = SpotifyFals()
    m = mediu(fals)
    conecteaza(m, fals)
    with m.client(TELEFON) as tel:
        assert tel.get("/api/spotify/stare").status_code == 401
        assert tel.get("/api/spotify/stare", headers=m.antet(tel, "333333")).status_code == 403   # vizitator
        assert tel.get("/api/spotify/stare", headers=m.antet(tel, "111111")).json()["conectat"] is True
        assert tel.post("/api/spotify/conectare", headers=m.antet(tel, "111111")).status_code == 403
    with m.client(LOCAL) as c:
        assert c.post("/api/spotify/conectare").status_code == 401          # conectarea cere PIN
        assert c.get("/api/spotify/start", params={"cod": "inventat"}).status_code == 400
        assert c.post("/api/spotify/deconectare", headers=m.antet(c, "111111")).json() == {"ok": True}
        assert c.get("/api/spotify/stare").json()["conectat"] is False


def test_fara_premium_mesaj_clar_si_fara_configurare():
    fals = SpotifyFals(premium=False)
    m = mediu(fals)
    conecteaza(m, fals)
    with m.client(LOCAL) as c:
        r = c.post("/api/spotify/comanda", json={"actiune": "urmatoarea"})
        assert r.status_code == 403 and "Premium" in r.json()["detail"]

    gol = Mediu()   # fara SPOTIFY_CLIENT_ID
    with gol.client(LOCAL) as c:
        assert c.get("/api/spotify/stare").json()["configurat"] is False
        assert c.post("/api/spotify/conectare", headers=gol.antet(c, "111111")).status_code == 503
