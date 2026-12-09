"""Testele API-ului: securitate, roluri, fluxurile din demo, WebSocket.

Arduino e înlocuit de un cititor fals care doar notează comenzile; mesajele
„de la Arduino” sunt injectate direct în nucleu.
"""
import time

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from jose import jwt
from starlette.websockets import WebSocketDisconnect

from app.config import incarca_setari
from app.criptare import Criptor
from app.db import BazaDate
from app.main import creeaza_app
from app.serial_arduino import Statistici
from tests.ajutoare import asteapta

LOCAL = ("127.0.0.1", 50000)
TELEFON = ("100.64.0.7", 50000)  # adresă Tailscale


class CititorFals:
    def __init__(self):
        self.conectat = True
        self.comenzi: list[str] = []
        self.la_mesaj = None
        self.stat = Statistici()

    def porneste(self): pass
    def opreste(self): pass

    def trimite_comanda(self, comanda: str) -> bool:
        self.comenzi.append(comanda)
        return self.conectat


class Mediu:
    def __init__(self, recunoastere=None):
        self.setari = incarca_setari()
        self.db = BazaDate(":memory:", Criptor(Fernet.generate_key()), secret_pin="test")
        self.ion = self.db.adauga_locatar("Ion", "locatar", pin="1111", categorii=["varstnic"], varsta=78,
                                          date_medicale={"afectiuni": ["diabet"]})
        self.maria = self.db.adauga_locatar("Maria", "admin", pin="2222")
        self.vizitator = self.db.adauga_locatar("Ana", "vizitator", pin="3333")
        self.cititor = CititorFals()
        self.rezultat_recunoastere = None

        async def recunoaste():
            return self.rezultat_recunoastere

        self.app = creeaza_app(self.setari, db=self.db, cititor=self.cititor,
                               recunoastere=recunoastere or recunoaste)
        self.nucleu = self.app.state.nucleu

    def client(self, adresa=LOCAL) -> TestClient:
        return TestClient(self.app, client=adresa)

    def token(self, client: TestClient, pin: str) -> str:
        r = client.post("/auth/pin", json={"pin": pin})
        assert r.status_code == 200, r.text
        return r.json()["token"]

    def antet(self, client, pin):
        return {"Authorization": f"Bearer {self.token(client, pin)}"}

    def injecteaza(self, client: TestClient, *mesaje: dict):
        for m in mesaje:
            client.portal.call(self.nucleu.proceseaza, m)


@pytest.fixture
def m():
    return Mediu()


@pytest.fixture
def c(m):
    with m.client() as client:
        yield client


def token_afisaj(c) -> str:
    return c.post("/auth/dispozitiv").json()["token"]


# ---------------------------------------------------------------- public și antete

def test_public(c):
    assert c.get("/health").json()["status"] == "ok"
    camere = c.get("/camere").json()
    assert [x["id"] for x in camere] == ["hol", "living", "bucatarie", "baie", "dormitor"]
    assert "Ion" not in str(camere)  # rută publică: fără nume


def test_antete_de_securitate_si_fara_cors(c):
    r = c.get("/camere", headers={"Origin": "https://atacator.example"})
    for antet in ("content-security-policy", "x-frame-options", "strict-transport-security",
                  "x-content-type-options"):
        assert antet in r.headers
    assert "access-control-allow-origin" not in r.headers


# ---------------------------------------------------------------- autentificare

def test_token_afisaj_doar_de_pe_pi(m, c):
    assert c.post("/auth/dispozitiv").status_code == 200
    with m.client(TELEFON) as telefon:
        assert telefon.post("/auth/dispozitiv").status_code == 403


def test_login_pin(m, c):
    r = c.post("/auth/pin", json={"pin": "1111"})
    assert r.status_code == 200
    corp = r.json()
    assert corp["utilizator"] == {"id": m.ion, "nume": "Ion", "rol": "locatar"}
    assert corp["expira_in"] == 15 * 60
    date = jwt.get_unverified_claims(corp["token"])
    assert date["rol"] == "locatar" and date["sub"] == str(m.ion)


def test_blocare_dupa_5_greseli_apoi_limitare(m):
    with m.client(TELEFON) as c:
        coduri = [c.post("/auth/pin", json={"pin": f"900{i}"}).status_code for i in range(6)]
    assert coduri == [401, 401, 401, 401, 423, 429]


def test_incercari_ramase_si_reset_dupa_succes(c):
    assert c.post("/auth/pin", json={"pin": "0000"}).json()["incercari_ramase"] == 4
    assert c.post("/auth/pin", json={"pin": "1111"}).status_code == 200
    assert c.post("/auth/pin", json={"pin": "0000"}).json()["incercari_ramase"] == 4


def test_blocat_chiar_cu_pin_corect(m):
    with m.client(TELEFON) as c:
        for i in range(5):
            c.post("/auth/pin", json={"pin": f"900{i}"})
        m.app.state.limiter.reset()
        r = c.post("/auth/pin", json={"pin": "1111"})
    assert r.status_code == 423 and r.json()["deblocare_in"] > 0


def test_login_cu_fata(m, c):
    m.rezultat_recunoastere = {"gasit": True, "locatar_id": m.ion, "scor": 0.9}
    assert c.post("/auth/fata").json()["utilizator"]["nume"] == "Ion"
    m.rezultat_recunoastere = {"gasit": False}
    assert c.post("/auth/fata").status_code == 401
    m.rezultat_recunoastere = None
    assert c.post("/auth/fata").status_code == 503


@pytest.mark.parametrize("token", [
    "abc.def.ghi",
    jwt.encode({"sub": "2", "rol": "admin", "exp": time.time() + 600}, "cheie-ghicita", algorithm="HS256"),
    jwt.encode({"sub": "2", "rol": "admin", "exp": time.time() + 600}, "", algorithm="HS256").rsplit(".", 1)[0] + ".",
])
def test_tokenuri_false_refuzate(c, token):
    for metoda, cale in [("GET", "/locatari"), ("GET", "/jurnal-acces"), ("POST", "/comenzi/usa")]:
        assert c.request(metoda, cale, headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_token_expirat(m, c):
    expirat = jwt.encode({"sub": str(m.maria), "rol": "admin", "exp": int(time.time()) - 60},
                         m.setari.jwt_secret, algorithm="HS256")
    assert c.get("/jurnal-acces", headers={"Authorization": f"Bearer {expirat}"}).status_code == 401


# ---------------------------------------------------------------- roluri (RBAC)

def test_roluri(m, c):
    fara = {}
    afisaj = {"Authorization": f"Bearer {token_afisaj(c)}"}
    viz = m.antet(c, "3333")
    ion = m.antet(c, "1111")
    admin = m.antet(c, "2222")

    asteptat = {
        ("GET", "/alerte"): (401, 200, 200, 200, 200),
        ("GET", "/locatari"): (401, 403, 403, 200, 200),
        ("GET", f"/locatari/{m.maria}"): (401, 403, 403, 403, 200),
        ("GET", "/jurnal-acces"): (401, 403, 403, 403, 200),
        ("GET", "/diagnostic/serial"): (401, 403, 403, 403, 200),
    }
    for (metoda, cale), coduri in asteptat.items():
        obtinut = tuple(c.request(metoda, cale, headers=h).status_code for h in (fara, afisaj, viz, ion, admin))
        assert obtinut == coduri, (cale, obtinut)


def test_date_medicale_doar_pentru_el_si_admin(m, c):
    lista = c.get("/locatari", headers=m.antet(c, "1111")).json()
    assert "date_medicale" not in str(lista) and {l["nume"] for l in lista} == {"Ion", "Maria", "Ana"}
    al_lui = c.get(f"/locatari/{m.ion}", headers=m.antet(c, "1111")).json()
    assert al_lui["date_medicale"] == {"afectiuni": ["diabet"]}


def test_refuzurile_ajung_in_jurnal_cu_lant_valid(m, c):
    c.get("/locatari")  # pasul 5 din demo: necunoscutul e refuzat
    c.get(f"/locatari/{m.maria}", headers=m.antet(c, "1111"))
    j = c.get("/jurnal-acces", headers=m.antet(c, "2222")).json()
    assert j["lant_valid"]
    rezultate = [(i["utilizator"], i["rezultat"]) for i in j["intrari"]]
    assert any(u.startswith("necunoscut") and r == "refuzat (401)" for u, r in rezultate)
    assert any(u.startswith("Ion") and "refuzat" in r for u, r in rezultate)


# ---------------------------------------------------------------- locatari

def test_adauga_si_sterge_locatar(m, c):
    admin = m.antet(c, "2222")
    r = c.post("/locatari", headers=admin, json={"nume": "Elena", "rol": "locatar", "pin": "4444",
                                                 "categorii": ["imobilizat"], "contact_urgenta": {"tel": "1"}})
    assert r.status_code == 201
    lid = r.json()["id"]
    assert c.post("/locatari", headers=admin, json={"nume": "X", "rol": "locatar", "pin": "4444"}).status_code == 409
    assert c.post("/locatari", headers=admin, json={"nume": "X", "rol": "rege"}).status_code == 422
    assert c.post("/auth/pin", json={"pin": "4444"}).status_code == 200

    assert c.delete(f"/locatari/{lid}", headers=admin).status_code == 204
    assert c.delete(f"/locatari/{lid}", headers=admin).status_code == 404
    assert c.post("/auth/pin", json={"pin": "4444"}).status_code == 401


# ---------------------------------------------------------------- intrări răuvoitoare

def test_injectii_dau_4xx_fara_detalii(m, c):
    afisaj = {"Authorization": f"Bearer {token_afisaj(c)}"}
    for cale in ["/camere/'%20OR%201=1--/istoric", "/camere/baie%3BDROP%20TABLE%20citiri/istoric"]:
        r = c.get(cale, headers=afisaj)
        assert r.status_code == 404 and "sqlite" not in r.text.lower()
    r = c.post("/alerte/1%20OR%201=1/confirma", headers=m.antet(c, "1111"))
    assert 400 <= r.status_code < 500 and "Traceback" not in r.text


# ---------------------------------------------------------------- fluxuri din demo

def citire(camera, **valori):
    baza = {"camera": camera, "t": 22.0, "h": 45, "gaz": 150, "co": 40, "aer": 200,
            "flacara": 0, "pir": 0, "apa": 0, "pat": 0, "curent": 1}
    return {**baza, **valori}


def test_gaz_alerta_ajunge_la_display_si_in_baza(m, c):
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        tipuri_initiale = {ws.receive_json()["tip"] for _ in range(1 + 3 + 5)}
        assert {"sistem", "persoana", "stare_camera"} <= tipuri_initiale

        m.injecteaza(c, citire("bucatarie", gaz=650))
        primite = []
        while not any(x["tip"] == "alerta" for x in primite):
            primite.append(ws.receive_json())
        alerta = next(x for x in primite if x["tip"] == "alerta")
        assert alerta["nivel"] == "urgenta" and alerta["camera"] == "bucatarie"
        assert any(x["tip"] == "senzori" and x["date"]["gaz"] == 650 for x in primite)

        assert m.db.alerta(alerta["id"]) is not None
        assert "BUZZER:ON" in m.cititor.comenzi

        r = c.post(f"/alerte/{alerta['id']}/confirma", headers=m.antet(c, "3333"))
        assert r.status_code == 200 and r.json()["confirmata_de"] == "Ana"
        while (x := ws.receive_json())["tip"] != "alerta_confirmata":
            pass
        assert x["id"] == alerta["id"]


def test_ws_fara_token_refuzat(c):
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/ws") as ws:
            ws.receive_json()
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/ws?token=gunoi") as ws:
            ws.receive_json()


def test_sonerie_recunoscut_deschide_usa(m, c):
    m.rezultat_recunoastere = {"gasit": True, "locatar_id": m.ion, "scor": 0.9}
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        m.injecteaza(c, {"tip": "eveniment", "ev": "SONERIE", "camera": "hol"})
        while (x := ws.receive_json())["tip"] != "sonerie":
            pass
    assert x["identificat"] == "Ion"
    assert "USA:DESCHIDE" in m.cititor.comenzi
    j = m.db.jurnal()
    assert any("recunoaștere" in i["actiune"] and i["rezultat"] == "permis" for i in j)


def test_sonerie_necunoscut_nu_deschide(m, c):
    m.rezultat_recunoastere = {"gasit": False, "fata_detectata": True}
    m.injecteaza(c, {"tip": "eveniment", "ev": "SONERIE"})
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    assert m.db.jurnal()[0]["rezultat"].startswith("ușa rămâne închisă")


def test_comenzi(m, c):
    ion = m.antet(c, "1111")
    assert c.post("/comenzi/releu", headers=ion, json={"releu": 2, "stare": "ON"}).status_code == 200
    assert "RELEU:2:ON" in m.cititor.comenzi
    assert c.post("/comenzi/releu", headers=ion, json={"releu": 9, "stare": "ON"}).status_code == 422
    assert c.post("/comenzi/usa", headers=ion).status_code == 200
    m.cititor.conectat = False
    assert c.post("/comenzi/usa", headers=ion).status_code == 503


def test_buton_ajutor_fara_pin(m, c):
    afisaj = {"Authorization": f"Bearer {token_afisaj(c)}"}
    assert c.post("/ajutor", headers=afisaj, json={"locatar_id": m.ion}).status_code == 200
    assert any(a["regula"] == "ajutor" for a in m.db.lista_alerte())


def test_pana_de_curent_si_raport(m, c):
    ion = m.antet(c, "1111")
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        m.injecteaza(c, citire("hol", curent=0))
        while not ((x := ws.receive_json())["tip"] == "sistem" and x["mod"] == "standby"):
            pass
        assert c.post("/comenzi/releu", headers=ion, json={"releu": 3, "stare": "ON"}).status_code == 409

        m.injecteaza(c, citire("hol", curent=1))
        assert asteapta(lambda: "LOG:CITESTE" in m.cititor.comenzi)
        m.injecteaza(c, {"tip": "log", "intrari": [{"s": 0, "ev": "CURENT_OFF"}, {"s": 120, "ev": "CURENT_ON"}],
                         "incidente": 0})
        while (x := ws.receive_json())["tip"] != "raport_curent":
            pass
    assert x["mesaj"] == "În timpul pauzei de curent: 2.0 minute, fără incidente."
    assert asteapta(lambda: "LOG:STERGE" in m.cititor.comenzi)


# ---------------------------------------------------------------- rute interne (viziune)

def test_rute_interne(m, c):
    intern = {"X-Intern-Token": "intern-test"}
    assert c.get("/intern/fete").status_code == 403
    assert c.get("/intern/fete", headers={"X-Intern-Token": "gresit"}).status_code == 403
    assert c.post("/intern/fete", headers=intern, json={"locatar_id": m.ion, "embedding": [0.5, 0.25]}).status_code == 201
    assert c.get("/intern/fete", headers=intern).json() == [{"locatar_id": m.ion, "embedding": [0.5, 0.25]}]
    with m.client(TELEFON) as telefon:
        assert telefon.get("/intern/fete", headers=intern).status_code == 403
    assert c.post("/intern/persoana", headers=intern, json={"id": m.ion, "camera": "baie"}).status_code == 200
    assert m.nucleu.motor.pozitii()[m.ion] == "baie"
