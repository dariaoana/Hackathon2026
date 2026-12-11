"""Testele API-ului: securitate, roluri, fluxurile din demo, WebSocket.

Arduino e inlocuit de un cititor fals care raspunde cu ack-uri ca firmware-ul real,
iar viziunea de un client fals. Mesajele „de la Arduino” sunt injectate in nucleu.
"""
import dataclasses
import logging
import time

import pytest
from fastapi.testclient import TestClient
from jose import jwt
from starlette.websockets import WebSocketDisconnect

from app.config import incarca_setari
from app.db import BazaDate
from app.main import FaraTokenInLoguri, creeaza_app
from app.nucleu import FARA_ACK
from app.serial_arduino import Statistici
from tests import chei
from tests.ajutoare import asteapta

LOCAL = ("127.0.0.1", 50000)
TELEFON = ("100.64.0.7", 50000)  # adresa Tailscale
INTERN = {"X-Cheie-Interna": "intern-test"}


class CititorFals:
    """Noteaza comenzile si raspunde ca Arduino: ack cu sursa "pi"."""

    def __init__(self):
        self.conectat = True
        self.comenzi: list[str] = []
        self.la_mesaj = None
        self.la_conectare = None
        self.stat = Statistici()
        self.raspunde = True
        self.refuzuri: dict[str, str] = {}  # comanda -> motiv

    def porneste(self): pass
    def opreste(self): pass

    def trimite_comanda(self, comanda: str) -> bool:
        if not self.conectat:
            return False
        self.comenzi.append(comanda)
        if self.raspunde and comanda not in FARA_ACK and self.la_mesaj:
            motiv = self.refuzuri.get(comanda)
            ack = {"tip": "ack", "cmd": comanda, "ok": 0 if motiv else 1, "sursa": "pi"}
            if motiv:
                ack["motiv"] = motiv
            self.la_mesaj(ack)
        return True


class ViziuneFalsa:
    def __init__(self):
        self.disponibila = True
        self.verificare = None
        self.inrolare = None
        self.fete: list[dict] = []
        self.sterse: list[int] = []
        self.alerte: list[tuple] = []
        self.mesaje_arduino: list[dict] = []

    async def mesaj_arduino(self, m): self.mesaj_arduino_ = self.mesaje_arduino.append(m)
    async def seteaza_fete(self, fete): self.fete = fete; return True
    async def sterge_fata(self, pid): self.sterse.append(pid)
    async def inroleaza(self, pid, nume): return self.inrolare
    async def verifica(self): return self.verificare
    async def alerta(self, camera, motiv): self.alerte.append((camera, motiv))
    async def clipuri(self): return {"clipuri": []}
    async def seteaza_mod(self, mod): return {"mod": mod}
    async def seteaza_locatie(self, camera): self.locatie = camera; return {"camera": camera}


class Mediu:
    def __init__(self, deblocat: bool = True, **setari):
        # setarile de demo din .env-ul Pi-ului (camere simulate / mutate) nu intra in teste
        self.setari = dataclasses.replace(incarca_setari(), **{"camere_simulate": (), "muta_camere": {}, **setari})
        # deblocat = stick-ul cu cheia e in Pi
        self.db = BazaDate(":memory:", chei.seif(deblocat), secret_pin="test")
        self.ion = self.db.adauga_locatar("Ion", "locatar", pin="111111", categorii=["varstnic"], varsta=78,
                                          date_medicale={"afectiuni": ["diabet"]})
        self.maria = self.db.adauga_locatar("Maria", "admin", pin="222222")
        self.vizitator = self.db.adauga_locatar("Ana", "vizitator", pin="333333")
        self.cititor = CititorFals()
        self.viziune = ViziuneFalsa()
        self.app = creeaza_app(self.setari, db=self.db, cititor=self.cititor, viziune=self.viziune)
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


def citire(camera, **valori):
    baza = {"camera": camera, "t": 22.0, "h": 45, "gaz": 150, "co": 40, "aer": 200,
            "flacara": 0, "pir": 0, "apa": 0, "pat": 0, "curent": 1}
    return {**baza, **valori}


def sistem(**valori):
    baza = {"tip": "sistem", "curent": 1, "baterie": -1, "mod": "normal", "pi": 1, "esp": 1, "autonom": 0,
            "alarma": "", "erori": "", "relee": "0010"}
    return {**baza, **valori}


def asteapta_ws(ws, conditie, maxim=300):
    for _ in range(maxim):
        x = ws.receive_json()
        if conditie(x):
            return x
    raise AssertionError("mesajul WebSocket asteptat nu a venit")


# ---------------------------------------------------------------- public si antete

def test_public(c):
    assert c.get("/health").json()["status"] == "ok"
    camere = c.get("/camere").json()
    assert [x["id"] for x in camere] == ["hol", "living", "bucatarie", "baie", "dormitor"]
    assert "Ion" not in str(camere)  # ruta publica: fara nume


def test_antete_de_securitate_si_fara_cors(c):
    r = c.get("/camere", headers={"Origin": "https://atacator.example"})
    for antet in ("content-security-policy", "x-frame-options", "strict-transport-security",
                  "x-content-type-options"):
        assert antet in r.headers
    assert "access-control-allow-origin" not in r.headers


def test_tokenul_nu_ajunge_in_loguri():
    rec = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s"', ("1.2.3.4", "GET", "/video/usa?token=SECRET&x=1"), None)
    FaraTokenInLoguri().filter(rec)
    assert "SECRET" not in rec.getMessage() and "token=***" in rec.getMessage()


# ---------------------------------------------------------------- autentificare

def test_token_afisaj_doar_de_pe_pi(m, c):
    assert c.post("/auth/dispozitiv").status_code == 200
    with m.client(TELEFON) as telefon:
        assert telefon.post("/auth/dispozitiv").status_code == 403


def test_login_pin(m, c):
    r = c.post("/auth/pin", json={"pin": "111111"})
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
    assert c.post("/auth/pin", json={"pin": "000000"}).json()["incercari_ramase"] == 4
    assert c.post("/auth/pin", json={"pin": "111111"}).status_code == 200
    assert c.post("/auth/pin", json={"pin": "000000"}).json()["incercari_ramase"] == 4


def test_blocat_chiar_cu_pin_corect(m):
    with m.client(TELEFON) as c:
        for i in range(5):
            c.post("/auth/pin", json={"pin": f"900{i}"})
        m.app.state.limiter.reset()
        r = c.post("/auth/pin", json={"pin": "111111"})
    assert r.status_code == 423 and r.json()["deblocare_in"] > 0


def test_login_cu_fata_cere_vivacitate(m, c):
    m.viziune.verificare = {"id": m.ion, "nume": "Ion", "incredere": 0.7, "viu": True}
    assert c.post("/auth/fata").json()["utilizator"]["nume"] == "Ion"
    m.viziune.verificare = {"id": m.ion, "nume": "Ion", "incredere": 0.7, "viu": False}  # o poza
    assert c.post("/auth/fata").status_code == 401
    m.viziune.verificare = {"id": None, "incredere": 0.2, "viu": False}
    assert c.post("/auth/fata").status_code == 401
    m.viziune.verificare = None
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
    viz = m.antet(c, "333333")
    ion = m.antet(c, "111111")
    admin = m.antet(c, "222222")

    asteptat = {
        ("GET", "/alerte"): (401, 200, 200, 200, 200),
        ("GET", "/locatari"): (401, 403, 403, 200, 200),
        ("GET", f"/locatari/{m.maria}"): (401, 403, 403, 403, 200),
        ("GET", "/jurnal-acces"): (401, 403, 403, 403, 200),
        ("GET", "/diagnostic/serial"): (401, 403, 403, 403, 200),
        ("GET", "/clipuri"): (401, 403, 403, 200, 200),
        ("GET", "/video/usa"): (401, 503, 403, 503, 503),  # 503: viziunea nu ruleaza in teste
    }
    for (metoda, cale), coduri in asteptat.items():
        obtinut = tuple(c.request(metoda, cale, headers=h).status_code for h in (fara, afisaj, viz, ion, admin))
        assert obtinut == coduri, (cale, obtinut)


def test_sub_18_ani_fara_alerte_persoane_si_jurnal(m, c):
    andrei = m.db.adauga_locatar("Andrei", "locatar", pin="555555", categorii=["autism"], varsta=12)
    m.db.adauga_locatar("Tudor", "locatar", pin="666666", categorii=["copil"])        # fara varsta, dar copil
    r = c.post("/api/auth/pin", json={"pin": "555555"}).json()
    assert r["minor"] is True and r["acces_redus"] is False                            # autismul nu e acces redus
    assert c.post("/api/auth/pin", json={"pin": "666666"}).json()["minor"] is True
    ion = c.post("/api/auth/pin", json={"pin": "111111"}).json()
    assert ion["minor"] is False                                                       # Ion, 78 de ani
    assert c.post("/api/auth/pin", json={"pin": "222222"}).json()["minor"] is False    # adminul

    andrei_h = {"Authorization": f"Bearer {r['token']}"}
    assert c.get("/alerte", headers=andrei_h).status_code == 403
    assert c.get("/jurnal", headers=andrei_h).status_code == 403
    lista = c.get("/locatari", headers=andrei_h).json()
    assert all(set(l) == {"id", "nume", "rol", "camera"} for l in lista if l["id"] != andrei)   # doar planul casei
    # adultii vad in continuare tot
    ion_h = {"Authorization": f"Bearer {ion['token']}"}
    assert c.get("/alerte", headers=ion_h).status_code == 200
    assert c.get("/jurnal", headers=ion_h).status_code == 200


def test_jurnalul_se_vede_si_de_pe_telefon(m, c):
    m.db.adauga_locatar("Andrei", "locatar", pin="555555", varsta=12)
    with m.client(TELEFON) as t:
        assert t.get("/api/jurnal").status_code == 401
        assert t.get("/api/jurnal", headers=m.antet(t, "333333")).status_code == 403   # vizitator
        assert t.get("/api/jurnal", headers=m.antet(t, "555555")).status_code == 403   # sub 18 ani
        admin = m.antet(t, "222222")
        for _ in range(2):
            r = t.get("/api/jurnal", headers=admin)
            assert r.status_code == 200 and isinstance(r.json(), list)
        assert t.get("/api/jurnal-acces?limita=1", headers=admin).json()["lant_valid"] is True
    vazut = [i for i in m.db.jurnal(50) if i["actiune"] == "JURNAL vazut (telefon)"]
    assert len(vazut) == 1                                   # o singura data in 10 minute, nu la fiecare citire


def test_camera_pe_telefon_cu_bilet_de_unica_folosinta(m, c):
    m.db.adauga_locatar("Andrei", "locatar", pin="555555", varsta=12)
    with m.client(TELEFON) as t:
        assert t.post("/api/camera/bilet").status_code == 401                              # fara PIN
        assert t.post("/api/camera/bilet", headers=m.antet(t, "333333")).status_code == 403   # vizitator
        assert t.post("/api/camera/bilet", headers=m.antet(t, "555555")).status_code == 403   # sub 18 ani
        r = t.post("/api/camera/bilet", headers=m.antet(t, "111111"))
        assert r.status_code == 200 and r.json()["expira_in"] == 60
        bilet = r.json()["bilet"]
        assert t.post("/intern/camera/bilet", headers=INTERN, json={"bilet": bilet}).status_code == 403   # nu din retea
    assert c.post("/intern/camera/bilet", json={"bilet": bilet}).status_code == 403          # fara cheia interna
    assert c.post("/intern/camera/bilet", headers=INTERN, json={"bilet": bilet}).status_code == 200
    assert c.post("/intern/camera/bilet", headers=INTERN, json={"bilet": bilet}).status_code == 403   # o singura data
    assert c.post("/intern/camera/bilet", headers=INTERN, json={"bilet": "x" * 43}).status_code == 403
    assert any(i["actiune"] == "CAMERA LIVE (telefon)" and i["rezultat"] == "permis" for i in m.db.jurnal(50))


def test_minorul_nu_confirma_cererea_de_ajutor(m, c):
    m.db.adauga_locatar("Andrei", "locatar", pin="555555", varsta=12)
    assert c.post("/api/ajutor", json={"locatar_id": m.ion}).status_code == 200
    aid = next(a["id"] for a in m.nucleu.motor.alerte_active() if a.get("regula") == "ajutor")
    assert c.post(f"/api/alerte/{aid}/confirma", headers=m.antet(c, "555555")).status_code == 403
    assert c.post(f"/api/alerte/{aid}/confirma", headers=m.antet(c, "222222")).status_code == 200


def test_date_medicale_doar_pentru_el_si_admin(m, c):
    lista = c.get("/locatari", headers=m.antet(c, "111111")).json()
    assert "date_medicale" not in str(lista) and {l["nume"] for l in lista} == {"Ion", "Maria", "Ana"}
    al_lui = c.get(f"/locatari/{m.ion}", headers=m.antet(c, "111111")).json()
    assert al_lui["date_medicale"] == {"afectiuni": ["diabet"]}


def test_locatarul_cu_dizabilitati_nu_vede_jurnalul_si_persoanele(m, c):
    george = m.db.adauga_locatar("George", "locatar", pin="444444", categorii=["scaun_rotile", "deficiente_auz"])
    r = c.post("/api/auth/pin", json={"pin": "444444"}).json()
    assert r["acces_redus"] is True
    assert c.post("/api/auth/pin", json={"pin": "111111"}).json()["acces_redus"] is False   # varstnic: acces normal
    assert c.post("/api/auth/pin", json={"pin": "222222"}).json()["acces_redus"] is False

    george_h = {"Authorization": f"Bearer {r['token']}"}
    assert c.get("/jurnal", headers=george_h).status_code == 403
    assert c.get("/jurnal", headers=m.antet(c, "111111")).status_code == 200      # locatarul obisnuit vede jurnalul
    lista = c.get("/locatari", headers=george_h).json()
    altii = [l for l in lista if l["id"] != george]
    assert all(set(l) == {"id", "nume", "rol", "camera"} for l in altii)        # doar planul casei
    assert next(l for l in lista if l["id"] == george)["categorii"] == ["scaun_rotile", "deficiente_auz"]

    # datele blocate: categoriile nu se pot citi, deci accesul ramane redus
    m.db.seif.blocheaza()
    assert c.get("/jurnal", headers=m.antet(c, "111111")).status_code == 403


def test_refuzurile_ajung_in_jurnal_cu_lant_valid(m, c):
    c.get("/locatari")  # pasul 5 din demo: necunoscutul e refuzat
    c.get(f"/locatari/{m.maria}", headers=m.antet(c, "111111"))
    j = c.get("/jurnal-acces", headers=m.antet(c, "222222")).json()
    assert j["lant_valid"]
    rezultate = [(i["utilizator"], i["rezultat"]) for i in j["intrari"]]
    assert any(u.startswith("necunoscut") and r == "refuzat (401)" for u, r in rezultate)
    assert any(u.startswith("Ion") and "refuzat" in r for u, r in rezultate)


# ---------------------------------------------------------------- locatari si fete

def test_adauga_si_sterge_locatar(m, c):
    admin = m.antet(c, "222222")
    r = c.post("/locatari", headers=admin, json={"nume": "Elena", "rol": "locatar", "pin": "444444",
                                                 "categorii": ["imobilizat"], "contact_urgenta": {"tel": "1"}})
    assert r.status_code == 201
    lid = r.json()["id"]
    assert c.post("/locatari", headers=admin, json={"nume": "X", "rol": "locatar", "pin": "444444"}).status_code == 409
    assert c.post("/locatari", headers=admin, json={"nume": "X", "rol": "rege"}).status_code == 422
    assert c.post("/auth/pin", json={"pin": "444444"}).status_code == 200

    assert c.delete(f"/locatari/{lid}", headers=admin).status_code == 204
    assert m.viziune.sterse == [lid]
    assert c.delete(f"/locatari/{lid}", headers=admin).status_code == 404
    assert c.post("/auth/pin", json={"pin": "444444"}).status_code == 401


def test_inrolare_fata(m, c):
    admin = m.antet(c, "222222")
    assert c.post(f"/locatari/{m.ion}/fata", headers=admin, json={"consimtamant": False}).status_code == 400
    m.viziune.inrolare = {"embedding": [0.5] * 128, "poze_folosite": 8}
    r = c.post(f"/locatari/{m.ion}/fata", headers=admin, json={"consimtamant": True})
    assert r.status_code == 201 and r.json()["poze_folosite"] == 8
    assert m.db.toate_fetele()[0]["locatar_id"] == m.ion
    assert m.viziune.fete == [{"locatar_id": m.ion, "embedding": [0.5] * 128, "nume": "Ion", "id": m.ion}]
    m.viziune.inrolare = {"_eroare": 422, "detail": "nicio fata"}
    assert c.post(f"/locatari/{m.ion}/fata", headers=admin, json={"consimtamant": True}).status_code == 422
    m.viziune.inrolare = None
    assert c.post(f"/locatari/{m.ion}/fata", headers=admin, json={"consimtamant": True}).status_code == 503


def test_embedding_base64_dus_intors():
    from app.viziune import embedding_in_text, text_in_embedding
    valori = [i / 128 for i in range(128)]
    assert text_in_embedding(embedding_in_text(valori)) == valori
    with pytest.raises(ValueError):
        text_in_embedding(embedding_in_text([0.1] * 10))


# ---------------------------------------------------------------- intrari rauvoitoare

def test_injectii_dau_4xx_fara_detalii(m, c):
    afisaj = {"Authorization": f"Bearer {token_afisaj(c)}"}
    for cale in ["/camere/'%20OR%201=1--/istoric", "/camere/baie%3BDROP%20TABLE%20citiri/istoric"]:
        r = c.get(cale, headers=afisaj)
        assert r.status_code == 404 and "sqlite" not in r.text.lower()
    r = c.post("/alerte/1%20OR%201=1/confirma", headers=m.antet(c, "111111"))
    assert 400 <= r.status_code < 500 and "Traceback" not in r.text


# ---------------------------------------------------------------- mesajele reale ale Arduino-ului

def test_gaz_alerta_ajunge_la_display_baza_si_viziune(m, c):
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        initiale = {ws.receive_json()["tip"] for _ in range(1 + 3 + 5)}
        assert {"sistem", "persoana", "stare_camera"} <= initiale

        m.injecteaza(c, citire("bucatarie", gaz=650, alarma=1))
        alerta = asteapta_ws(ws, lambda x: x["tip"] == "alerta")
        assert alerta["nivel"] == "urgenta" and alerta["camera"] == "bucatarie"
        assert m.db.alerta(alerta["id"]) is not None
        assert asteapta(lambda: ("bucatarie", "gaz") in m.viziune.alerte)  # clipul de 10 s
        assert asteapta(lambda: any(x.get("gaz") == 650 for x in m.viziune.mesaje_arduino))

        r = c.post(f"/alerte/{alerta['id']}/confirma", headers=m.antet(c, "333333"))
        assert r.status_code == 200 and r.json()["confirmata_de"] == "Ana"
        assert asteapta_ws(ws, lambda x: x["tip"] == "alerta_confirmata")["id"] == alerta["id"]


def test_mesaje_de_control_nu_strica_nimic(m, c):
    m.injecteaza(c,
                 {"tip": "pornire", "motiv": "watchdog", "fw": "2.0"},
                 {"tip": "config", "senzori": "dht@living,mq2@bucatarie,pir@baie", "relee": "ventilator"},
                 {"tip": "config_gresita", "pin": 43, "ce": "pir", "motiv": "folosit_de_doua_ori"},
                 {"tip": "ack", "cmd": "RELEU:1:ON", "ok": 1, "sursa": "esp"},
                 {"camera": "baie", "economie": 1, "curent": 1},
                 sistem(baterie=-1))
    assert m.nucleu.config_arduino["senzori"].startswith("dht@living")
    assert m.nucleu.mesaj_sistem()["baterie"] is None  # -1 = necunoscut
    assert m.db.jurnal()[0]["actiune"] == "PORNIRE"


def test_comenzi_cu_ack(m, c):
    ion = m.antet(c, "111111")
    assert c.post("/comenzi/releu", headers=ion, json={"releu": 2, "stare": "CLIPESTE"}).status_code == 200
    assert "RELEU:2:CLIPESTE" in m.cititor.comenzi
    assert c.post("/comenzi/releu", headers=ion, json={"releu": 3, "stare": "OFF"}).status_code == 409
    assert c.post("/comenzi/releu", headers=ion, json={"releu": 1, "stare": "CLIPESTE"}).status_code == 422
    assert c.post("/comenzi/releu", headers=ion, json={"releu": 9, "stare": "ON"}).status_code == 422

    m.cititor.refuzuri["RELEU:1:OFF"] = "alarma_locala_activa"
    r = c.post("/comenzi/releu", headers=ion, json={"releu": 1, "stare": "OFF"})
    assert r.status_code == 409 and "alarma_locala_activa" in r.json()["detail"]

    m.cititor.raspunde = False  # ack pierdut: se retrimite o data, apoi 504
    m.nucleu.timeout_ack = 0.05
    assert c.post("/comenzi/releu", headers=ion, json={"releu": 4, "stare": "ON"}).status_code == 504
    assert m.cititor.comenzi.count("RELEU:4:ON") == 2

    m.cititor.raspunde = True
    m.cititor.refuzuri["USA:DESCHIDE"] = "fara_usa"
    assert c.post("/comenzi/usa", headers=ion).status_code == 409
    m.cititor.conectat = False
    assert c.post("/comenzi/usa", headers=ion).status_code == 503


def test_buton_ajutor_fara_pin(m, c):
    afisaj = {"Authorization": f"Bearer {token_afisaj(c)}"}
    assert c.post("/ajutor", headers=afisaj, json={"locatar_id": m.ion}).status_code == 200
    assert any(a["regula"] == "ajutor" for a in m.db.lista_alerte())


def test_pana_de_curent_raport_din_jurnalul_eeprom(m, c):
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        m.injecteaza(c, sistem(curent=0, mod="standby", baterie=90))
        x = asteapta_ws(ws, lambda x: x["tip"] == "sistem" and x["mod"] == "standby")
        assert x["baterie"] == 90

        m.injecteaza(c, sistem(curent=1))
        assert asteapta(lambda: "LOG:CITESTE" in m.cititor.comenzi)
        m.injecteaza(c,
                     {"tip": "log", "nr": 0, "min": 12, "ev": "cadere_curent", "gaz": 180, "co": 0, "t": 22},
                     {"tip": "log", "nr": 1, "min": 15, "ev": "revenire_curent", "gaz": 181, "co": 0, "t": 22},
                     {"tip": "log_sfarsit", "total": 2, "acum_min": 16, "ultima_pauza_min": 3,
                      "incidente_pauza": 0, "pauza_incompleta": 0, "pauza_in_curs": 0})
        raport = asteapta_ws(ws, lambda x: x["tip"] == "raport_curent")
    assert raport["mesaj"] == "In timpul pauzei de curent: 3 minute, fara incidente."
    assert len(raport["intrari"]) == 2
    assert asteapta(lambda: "LOG:STERGE" in m.cititor.comenzi)


def test_la_conectare_citeste_jurnalul_fara_raport_daca_nu_a_fost_pana(m, c):
    m.injecteaza(c, {"tip": "_conectat"})
    assert asteapta(lambda: "LOG:CITESTE" in m.cititor.comenzi)
    m.injecteaza(c, {"tip": "log_sfarsit", "total": 0, "acum_min": 3, "ultima_pauza_min": -1,
                     "incidente_pauza": -1, "pauza_incompleta": 0, "pauza_in_curs": 0})
    time.sleep(0.2)
    assert m.nucleu.raport_pana is None and "LOG:STERGE" not in m.cititor.comenzi


def test_oprire_controlata_la_pana(tmp_path):
    fisier = tmp_path / "oprit.txt"
    m = Mediu(oprire_la_pana=True, oprire_dupa_s=0.2, oprire_comanda=f'echo oprit > "{fisier}"')
    with m.client() as c:
        m.injecteaza(c, sistem(curent=0, mod="standby"))
        assert asteapta(lambda: fisier.exists(), timeout=5)
    assert any(i["actiune"].startswith("OPRIRE PI") for i in m.db.jurnal())


def test_curentul_revenit_anuleaza_oprirea(tmp_path):
    fisier = tmp_path / "oprit.txt"
    m = Mediu(oprire_la_pana=True, oprire_dupa_s=0.5, oprire_comanda=f'echo oprit > "{fisier}"')
    with m.client() as c:
        m.injecteaza(c, sistem(curent=0, mod="standby"), sistem(curent=1))
        time.sleep(1)
    assert not fisier.exists()


def test_oprire_cand_bateria_scade_sub_prag(tmp_path):
    """Pe baterie, Pi-ul merge (ecranul de standby) pana sub OPRIRE_BATERIE_PCT; Arduino taie la 50%."""
    fisier = tmp_path / "oprit.txt"
    m = Mediu(oprire_la_pana=True, oprire_dupa_s=100, oprire_baterie_pct=55,
              oprire_comanda=f'echo oprit > "{fisier}"')
    with m.client() as c:
        m.injecteaza(c, sistem(curent=0, mod="standby", baterie=70))
        time.sleep(2.5)
        assert not fisier.exists()
        m.injecteaza(c, sistem(curent=0, mod="standby", baterie=54))
        assert asteapta(lambda: fisier.exists(), timeout=6)
    assert any(i["actiune"].startswith("OPRIRE PI") for i in m.db.jurnal())


def test_bateria_masurata_peste_prag_nu_opreste_dupa_timp(tmp_path):
    """Timpul (OPRIRE_DUPA_S) conteaza doar cand bateria nu se poate masura."""
    fisier = tmp_path / "oprit.txt"
    m = Mediu(oprire_la_pana=True, oprire_dupa_s=0.2, oprire_baterie_pct=55,
              oprire_comanda=f'echo oprit > "{fisier}"')
    with m.client() as c:
        m.injecteaza(c, sistem(curent=0, mod="standby", baterie=80))
        time.sleep(1)
    assert not fisier.exists()


# ---------------------------------------------------------------- viziunea (docs/protocol_viziune.md)

def viziune(c, ev):
    return c.post("/intern/viziune", headers=INTERN, json={"timp": time.time(), **ev})


def test_rutele_interne_cer_cheia_si_localhost(m, c):
    ev = {"tip": "sonerie", "stream": "/video/usa", "identificat": None}
    assert c.post("/intern/viziune", json=ev).status_code == 403
    assert c.post("/intern/viziune", headers={"X-Cheie-Interna": "gresit"}, json=ev).status_code == 403
    with m.client(TELEFON) as telefon:
        assert telefon.post("/intern/viziune", headers=INTERN, json=ev).status_code == 403
    assert viziune(c, ev).status_code == 200


def _alerte_ajutor(m):
    return [a for a in m.db.lista_alerte() if a["regula"] == "ajutor"]


def test_gestul_cu_mana_ridicata_cheama_ajutorul_o_singura_data(m, c):
    assert viziune(c, {"tip": "gest_sos", "camera": "hol", "id": m.ion}).status_code == 200
    (a,) = _alerte_ajutor(m)
    assert a["nivel"] == "urgenta" and "Ion" in a["mesaj"] and "mana ridicata" in a["mesaj"]
    viziune(c, {"tip": "gest_sos", "camera": "hol", "id": m.ion})
    assert len(_alerte_ajutor(m)) == 1                       # ajutorul e deja chemat
    assert any("GEST SOS" in i["actiune"] for i in m.db.jurnal())


def test_persoana_cazuta_fara_miscare_da_alarma(m, c):
    viziune(c, {"tip": "cazut", "camera": "hol", "id": None, "miscare": False})
    (a,) = _alerte_ajutor(m)
    assert a["nivel"] == "urgenta" and "a cazut si nu misca" in a["mesaj"] and a["mesaj"].startswith("Cineva")
    assert "inconstient" not in a["mesaj"].lower()           # nimic medical in mesaj


def test_camera_necunoscuta_sau_id_necunoscut_nu_strica_alerta(m, c):
    viziune(c, {"tip": "cazut", "camera": "pod", "id": 12345, "miscare": True})
    (a,) = _alerte_ajutor(m)
    assert a["mesaj"].startswith("Cineva") and "e jos si nu se ridica" in a["mesaj"]


def test_persoana_spune_daca_are_nevoie_de_asistenta(m, c):
    radu = m.db.adauga_locatar("Radu", "locatar", pin="555555", categorii=["scaun_rotile"], varsta=28, asistenta=False)
    dan = m.db.adauga_locatar("Dan", "locatar", pin="666666", categorii=[], varsta=30)
    m.nucleu.locatari_schimbati()
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        for pid in (m.ion, radu, dan):
            viziune(c, {"tip": "persoana", "id": pid, "nume": "x", "camera": "hol"})
        vazut = {}
        while len(vazut) < 3:
            x = asteapta_ws(ws, lambda x: x["tip"] == "persoana" and x["id"] in (m.ion, radu, dan) and x["id"] not in vazut)
            vazut[x["id"]] = x["asistenta"]
    assert vazut == {m.ion: True, radu: False, dan: False}   # Ion: 78 de ani; Radu a ales „nu”; Dan: nimic


def test_adminul_schimba_modul_de_asistenta(m, c):
    dan = m.db.adauga_locatar("Dan", "locatar", pin="666666", categorii=[], varsta=30)
    m.nucleu.locatari_schimbati()
    maria = m.antet(c, "222222")
    r = c.post(f"/locatari/{dan}/asistenta", headers=maria, json={"valoare": True})
    assert r.status_code == 200 and r.json() == {"ok": True, "asistenta_aleasa": True, "asistenta": True}
    assert c.post(f"/locatari/{dan}/asistenta", headers=maria, json={"valoare": None}).json()["asistenta"] is False
    # Ion are 78 de ani: modul porneste oricum
    assert c.post(f"/locatari/{m.ion}/asistenta", headers=maria, json={"valoare": False}).json()["asistenta"] is True
    assert c.post("/locatari/999/asistenta", headers=maria, json={"valoare": True}).status_code == 404
    # doar adminul
    ion = m.antet(c, "111111")
    assert c.post(f"/locatari/{dan}/asistenta", headers=ion, json={"valoare": True}).status_code == 403


def test_identificare_persoana_cu_dizabilitati_deschide_usa(m, c):
    george = m.db.adauga_locatar("George", "locatar", pin="444444", categorii=["scaun_rotile"])
    m.nucleu.locatari_schimbati()
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        assert viziune(c, {"tip": "sonerie", "stream": "/video/usa", "identificat": None}).status_code == 200
        assert asteapta_ws(ws, lambda x: x["tip"] == "sonerie")["identificat"] is None
        viziune(c, {"tip": "identificare", "id": george, "nume": "George", "incredere": 0.71, "viu": True,
                    "camera": "hol", "avatar": f"/avatar/{george}"})
        assert asteapta_ws(ws, lambda x: x["tip"] == "persoana" and x["id"] == george)["camera"] == "hol"
    assert "USA:DESCHIDE" in m.cititor.comenzi
    assert any("recunoastere" in i["actiune"] and i["rezultat"] == "permis" for i in m.db.jurnal())


@pytest.mark.parametrize("cine,viu,motiv", [
    ("ion", True, "doar persoanelor cu dizabilitati"),     # varstnic, fara dizabilitate: cartela sau PIN-ul
    ("maria", True, "doar persoanelor cu dizabilitati"),   # nici adminul
    ("george", False, "fara vivacitate"),                   # o poza nu trece
    ("vizitator", True, "rol vizitator"),
])
def test_identificare_fara_drept_nu_deschide(m, c, cine, viu, motiv):
    pid = {"ion": m.ion, "maria": m.maria, "vizitator": m.vizitator}.get(cine) \
        or m.db.adauga_locatar("George", "locatar", pin="444444", categorii=["orb"])
    viziune(c, {"tip": "identificare", "id": pid, "viu": viu, "camera": "hol"})
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    assert m.db.jurnal()[0]["rezultat"].startswith("refuzat") and motiv in m.db.jurnal()[0]["rezultat"]


def test_adminul_opreste_usa_cu_fata(m, c):
    george = m.db.adauga_locatar("George", "locatar", pin="444444", categorii=["dementa"])
    admin = m.antet(c, "222222")
    assert next(l for l in c.get("/locatari", headers=admin).json() if l["id"] == george)["usa_fata"] is True
    assert c.post(f"/locatari/{george}/usa-fata", headers=m.antet(c, "444444"), json={"pornit": False}).status_code == 403
    r = c.post(f"/locatari/{george}/usa-fata", headers=admin, json={"pornit": False})
    assert r.json() == {"ok": True, "usa_fata": False, "eligibil": True}
    assert c.post(f"/locatari/{m.ion}/usa-fata", headers=admin, json={"pornit": True}).json()["eligibil"] is False
    assert c.post("/locatari/999/usa-fata", headers=admin, json={"pornit": True}).status_code == 404
    viziune(c, {"tip": "identificare", "id": george, "viu": True, "camera": "hol"})
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    assert "oprit de administrator" in m.db.jurnal()[0]["rezultat"]
    with m.client(TELEFON) as telefon:   # comutatorul e doar pe ecranul casei
        assert telefon.post(f"/locatari/{george}/usa-fata", headers=m.antet(telefon, "222222"),
                            json={"pornit": True}).status_code == 403


def test_fara_stick_fata_nu_deschide_usa():
    """Categoriile sunt criptate: fara stick nu se stie cine are dizabilitati, deci usa ramane inchisa."""
    from app.nucleu import Nucleu
    blocat = {"id": 4, "rol": "locatar", "date_blocate": True, "categorii": [], "usa_fata": True}
    assert Nucleu.refuz_usa_fata(blocat, True).startswith("date blocate")
    assert Nucleu.refuz_usa_fata({**blocat, "date_blocate": False, "categorii": ["orb"]}, True) is None


def test_necunoscut_la_usa(m, c):
    viziune(c, {"tip": "necunoscut", "camera": "hol", "incredere": 0.21, "la_sonerie": True})
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    assert m.db.jurnal()[0]["rezultat"] == "usa ramane inchisa"


def test_viziunea_poate_cere_doar_lumina(m, c):
    viziune(c, {"tip": "cerere_comanda", "cmd": "LUMINA:INTRARE:ON", "motiv": "intuneric"})
    viziune(c, {"tip": "cerere_comanda", "cmd": "USA:DESCHIDE", "motiv": "incercare"})
    assert asteapta(lambda: "LUMINA:INTRARE:ON" in m.cititor.comenzi)
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    assert m.db.jurnal()[0]["rezultat"] == "refuzat (comanda nepermisa)"


def test_tracking_de_la_viziune(m, c):
    viziune(c, {"tip": "persoana", "id": m.ion, "nume": "Ion", "camera": "baie"})
    assert m.nucleu.motor.pozitii()[m.ion] == "baie"


def test_fara_urmarire_dupa_miscare_persoana_se_muta_doar_cand_e_recunoscuta(m, c):
    from dataclasses import replace
    m.nucleu.setari = replace(m.nucleu.setari, urmarire_din_miscare=False)
    viziune(c, {"tip": "persoana", "id": m.ion, "nume": "Ion", "camera": "baie"})       # PIR-ul din baie
    assert m.nucleu.motor.pozitii().get(m.ion) != "baie"
    viziune(c, {"tip": "identificare", "id": m.ion, "nume": "Ion", "incredere": 0.7, "viu": True, "camera": "living"})
    assert asteapta(lambda: m.nucleu.motor.pozitii().get(m.ion) == "living")


# ---------------------------------------------------------------- cartela RFID

def rfid(uid):
    return {"tip": "rfid", "uid": uid}


def test_cartela_locatarului_deschide_usa(m, c):
    m.db.adauga_cartela(m.ion, "04A1B2C3")
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        # prin coada de mesaje, ca de la placa reala: ack-ul usii vine tot pe acolo
        m.nucleu.primeste_din_fir(rfid("04A1B2C3"))
        x = asteapta_ws(ws, lambda x: x["tip"] == "cartela")
    assert x == {"tip": "cartela", "rezultat": "permis", "id": m.ion, "nume": "Ion"}
    assert "USA:DESCHIDE" in m.cititor.comenzi
    assert m.nucleu.motor.pozitii()[m.ion] == "hol"
    intrare = m.db.jurnal()[0]
    assert intrare["actiune"] == "USA:DESCHIDE (cartela)" and intrare["rezultat"] == "permis"
    assert "04A1B2C3" not in str(m.db.jurnal())  # UID-ul nu ajunge in jurnal


def test_cartela_necunoscuta_sau_de_vizitator_nu_deschide(m, c):
    m.db.adauga_cartela(m.vizitator, "AABBCCDD")
    m.injecteaza(c, rfid("AABBCCDD"), rfid("DEADBEEF"), rfid("gunoi"))
    assert asteapta(lambda: len(m.db.jurnal()) >= 3)
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    rezultate = [i["rezultat"] for i in m.db.jurnal()]
    assert rezultate.count("refuzat (cartela necunoscuta)") == 2 and "refuzat (rol vizitator)" in rezultate


def test_cititorul_se_blocheaza_dupa_5_cartele_gresite(m, c):
    m.db.adauga_cartela(m.ion, "04A1B2C3")
    m.injecteaza(c, *[rfid(f"0000000{i}") for i in range(5)], rfid("04A1B2C3"))
    assert asteapta(lambda: any("blocat" in i["rezultat"] for i in m.db.jurnal()))
    assert "USA:DESCHIDE" not in m.cititor.comenzi  # chiar si cartela buna e refuzata cat e blocat
    actiuni = [i["actiune"] for i in m.db.jurnal()]
    assert "BLOCARE CITITOR" in actiuni
    m.nucleu._cartele_blocate_pana = 0
    m.injecteaza(c, rfid("04A1B2C3"))
    assert asteapta(lambda: "USA:DESCHIDE" in m.cititor.comenzi)


def test_inrolare_cartela(m, c):
    admin = m.antet(c, "222222")
    m.nucleu.timeout_inrolare_cartela = 0.3
    assert c.post(f"/locatari/{m.ion}/cartela", headers=admin).status_code == 408
    assert c.post(f"/locatari/{m.ion}/cartela", headers=m.antet(c, "111111")).status_code == 403
    assert c.post("/locatari/999/cartela", headers=admin).status_code == 404

    m.nucleu.timeout_inrolare_cartela = 5

    def apropie_cartela():
        time.sleep(0.3)
        m.injecteaza(c, rfid("04A1B2C3"))

    import threading
    threading.Thread(target=apropie_cartela).start()
    assert c.post(f"/locatari/{m.ion}/cartela", headers=admin).status_code == 201
    time.sleep(0.2)
    assert "USA:DESCHIDE" not in m.cititor.comenzi  # la inrolare usa nu se deschide
    assert m.db.gaseste_dupa_cartela("04A1B2C3")["id"] == m.ion

    assert c.delete(f"/locatari/{m.ion}/cartele", headers=admin).status_code == 204
    assert m.db.gaseste_dupa_cartela("04A1B2C3") is None
    m.cititor.conectat = False
    assert c.post(f"/locatari/{m.ion}/cartela", headers=admin).status_code == 503


# ---------------------------------------------------------------- watchdog pentru Pi

def test_repornirea_facuta_de_arduino_apare_in_jurnal_si_pe_display(m, c):
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        m.injecteaza(c, {"tip": "_conectat"})
        assert asteapta(lambda: "LOG:CITESTE" in m.cititor.comenzi)
        m.injecteaza(c,
                     {"tip": "log", "nr": 0, "min": 3, "ev": "restart_pi", "incercare": 1},
                     {"tip": "log", "nr": 1, "min": 3, "ev": "pornire", "motiv": "reset_extern"},
                     {"tip": "log_sfarsit", "total": 2, "acum_min": 4, "ultima_pauza_min": -1,
                      "incidente_pauza": 0, "pauza_incompleta": 0, "pauza_in_curs": 0})
        x = asteapta_ws(ws, lambda x: x["tip"] == "restart_pi")
    assert x["numar"] == 1 and "repornit automat" in x["mesaj"]
    assert asteapta(lambda: "LOG:STERGE" in m.cititor.comenzi)
    assert any(i["actiune"] == "RESTART PI (watchdog)" for i in m.db.jurnal())


def test_watchdog_oprit_pentru_mentenanta(m, c):
    admin = m.antet(c, "222222")
    assert c.post("/sistem/watchdog", headers=m.antet(c, "111111"), json={"activ": False}).status_code == 403
    assert c.post("/sistem/watchdog", headers=admin, json={"activ": False}).status_code == 200
    assert c.post("/sistem/watchdog", headers=admin, json={"activ": True}).status_code == 200
    assert m.cititor.comenzi[-2:] == ["WATCHDOG:OFF", "WATCHDOG:ON"]


def test_systemd_fara_socket_nu_face_nimic(monkeypatch):
    from app.systemd import notifica
    monkeypatch.delenv("NOTIFY_SOCKET", raising=False)
    assert notifica("WATCHDOG=1") is False


# ---------------------------------------------------------------- master-slave: ordinele Pi-ului

CONFIG_COMPLET = {"tip": "config", "senzori": "dht@living", "relee": "ventilator,pi_display",
                  "rfid": 1, "sursa_pi": 1, "watchdog_pi": 1}


def test_pi_ul_porneste_watchdogul_si_sursa_la_conectare(m, c):
    m.injecteaza(c, CONFIG_COMPLET)
    assert asteapta(lambda: {"WATCHDOG:ON", "SURSA:ON"} <= set(m.cititor.comenzi))


def test_ordinele_vin_din_env_si_doar_daca_placa_are_functia():
    m = Mediu(watchdog_pi=False, sursa_pi=True)
    with m.client() as c:
        m.injecteaza(c, {**CONFIG_COMPLET, "sursa_pi": 0})
        assert asteapta(lambda: "WATCHDOG:OFF" in m.cititor.comenzi)
        time.sleep(0.2)
    assert not any(cmd.startswith("SURSA") for cmd in m.cititor.comenzi)


def test_camerele_simulate_completeaza_placa_reala(monkeypatch):
    """Doar bucataria (si PIR-ul din hol) sunt reale; restul camerelor vin din simulator."""
    monkeypatch.setattr("app.nucleu.SIMULARE_PAS_S", 0.05)
    m = Mediu(camere_simulate=("hol", "living"))
    with m.client() as c:
        m.injecteaza(c, {"tip": "config", "senzori": "dht@bucatarie,mq2@bucatarie,pir@hol", "relee": ""},
                     {"camera": "hol", "pir": 1, "curent": 1})
        assert asteapta(lambda: "t" in m.nucleu.ultimele.get("living", {}) and "t" in m.nucleu.ultimele["hol"])
        hol = m.nucleu.ultimele["hol"]
        assert hol["pir"] == 1                      # PIR-ul real nu e suprascris de simulator
        assert "bucatarie" not in m.nucleu.ultimele  # bucataria nu e simulata
        # viziunea primeste doar mesajele placii, nu pe cele simulate
        assert all(x.get("camera") != "living" for x in m.viziune.mesaje_arduino)


def test_muta_camere_senzorii_placii_in_living_usa_ramane_in_hol(monkeypatch):
    """MUTA_CAMERE: ce raporteaza placa din bucatarie si hol apare in living; usa ramane in hol."""
    monkeypatch.setattr("app.nucleu.SIMULARE_PAS_S", 0.05)
    m = Mediu(camere_simulate=("hol", "bucatarie", "baie", "dormitor"),
              muta_camere={"bucatarie": "living", "hol": "living"})
    with m.client() as c:
        m.injecteaza(c, {"tip": "config", "senzori": "dht@bucatarie,mq2@bucatarie,pir@hol", "relee": ""},
                     {"camera": "bucatarie", "t": 23.5, "h": 40, "gaz": 120, "curent": 1},
                     {"camera": "hol", "pir": 1, "usa": 1})
        assert asteapta(lambda: m.nucleu.ultimele.get("living", {}).get("pir") == 1
                        and "t" in m.nucleu.ultimele.get("bucatarie", {}))
        living = m.nucleu.ultimele["living"]
        assert (living["t"], living["gaz"]) == (23.5, 120)          # valorile reale ale placii
        assert m.nucleu.config_arduino["senzori"] == "dht@living,mq2@living,pir@living"
        assert m.nucleu.ultimele["hol"]["usa"] == 1                  # usa e tot la intrare
        assert m.nucleu.ultimele["bucatarie"]["t"] != 23.5           # bucataria e acum simulata
        assert all(x.get("camera") != "bucatarie" for x in m.viziune.mesaje_arduino)


def test_scenariu_demo_pe_camerele_simulate(monkeypatch):
    monkeypatch.setattr("app.nucleu.SIMULARE_PAS_S", 0.05)
    m = Mediu(camere_simulate=("bucatarie", "dormitor"))
    with m.client(LOCAL) as c:
        assert c.post("/api/demo/scenariu", json={"nume": "senzor"}).json()["durata_s"] == 30
        assert asteapta(lambda: m.nucleu.ultimele.get("dormitor", {}).get("eroare") == "dht")
        assert c.post("/api/demo/scenariu", json={"nume": "inexistent"}).status_code == 422
        assert c.post("/api/demo/scenariu", json={"nume": "gaz"}, headers={"X-Forwarded-For": "100.64.0.7"}).status_code == 401
    with m.client(TELEFON) as c:                                     # de pe telefon: doar adminul
        assert c.post("/api/demo/scenariu", json={"nume": "gaz"}, headers=m.antet(c, "111111")).status_code == 403
        assert c.post("/api/demo/scenariu", json={"nume": "gaz"}, headers=m.antet(c, "222222")).status_code == 200


def test_scenariu_cadere_duce_locatarul_in_baie_si_il_aduce_inapoi(monkeypatch):
    import app.nucleu as nucleu_mod
    monkeypatch.setattr("app.nucleu.SIMULARE_PAS_S", 0.05)
    monkeypatch.setitem(nucleu_mod.DURATA_SCENARIU_S, "cadere", 1.0)
    m = Mediu(camere_simulate=("baie", "dormitor"))
    with m.client(LOCAL) as c:
        assert c.post("/api/demo/scenariu", json={"nume": "cadere"}).status_code == 200
        assert asteapta(lambda: m.nucleu.motor.pozitii().get(m.ion) == "baie")
        m.injecteaza(c, {"camera": "living", "pir": 1, "t": 22.0})       # cineva in fata placii reale
        assert asteapta(lambda: m.nucleu.ultimele.get("living", {}).get("t") == 22.0)
        assert "pir" not in m.nucleu.ultimele["living"]                  # PIR-ul real e ignorat in demo
        assert asteapta(lambda: m.ion not in m.nucleu.motor.pozitii(), timeout=4)  # la final revine (era afara)


# ---------------------------------------------------------------- forma interfetei (interfata/, /api/...)

def test_prefixul_api_si_raspunsul_la_pin_pentru_interfata(m, c):
    r = c.post("/api/auth/pin", json={"pin": "111111"}).json()
    assert r["token"] and (r["id"], r["nume"], r["rol"]) == (m.ion, "Ion", "locatar")
    assert c.get("/api/health").json()["status"] == "ok"


def test_display_local_fara_token_doar_pe_ws_si_sos(m):
    with m.client(LOCAL) as c:
        with c.websocket_connect("/api/ws") as ws:          # display-ul de pe Pi: fara token
            assert ws.receive_json()["tip"] == "sistem"
        assert c.post("/api/ajutor").status_code == 200       # SOS fara PIN
        assert c.get("/api/alerte").status_code == 401        # restul cere token, ca inainte
    with m.client(TELEFON) as c:
        assert c.post("/api/ajutor").status_code == 401
        with pytest.raises(Exception):
            with c.websocket_connect("/api/ws") as ws:
                ws.receive_json()
    with m.client(LOCAL) as c:                                # in spatele unui proxy nu mai e „local”
        assert c.post("/api/ajutor", headers={"X-Forwarded-For": "100.64.0.7"}).status_code == 401


def test_comenzi_text_din_interfata(m, c):
    ion = m.antet(c, "111111")
    assert c.post("/api/comenzi", json={"comanda": "RELEU:2:ON"}, headers=ion).status_code == 200
    assert c.post("/api/comenzi", json={"comanda": "USA:DESCHIDE"}, headers=ion).status_code == 200
    assert c.post("/api/comenzi", json={"comanda": "LUMINA:BAIE:ON"}, headers=ion).status_code == 200
    assert {"RELEU:2:ON", "USA:DESCHIDE", "LUMINA:BAIE:ON"} <= set(m.cititor.comenzi)
    for nepermis in ("RELEU:3:OFF", "WATCHDOG:OFF", "LOG:STERGE", "LUMINA:GARAJ:ON"):
        assert c.post("/api/comenzi", json={"comanda": nepermis}, headers=ion).status_code in (409, 422), nepermis
    assert c.post("/api/comenzi", json={"comanda": "USA:DESCHIDE"}, headers=m.antet(c, "333333")).status_code == 403


def test_remindere_criptate(m, c):
    lista = [{"id": "a1", "text": "Pastila de tensiune", "ora": "20:00", "pentru": "Ion"}]
    with m.client(TELEFON) as t:                               # se creeaza de pe telefon
        ion = m.antet(t, "111111")
        assert t.get("/api/remindere", headers=ion).json() == []
        assert t.post("/api/remindere", json=lista, headers=ion).status_code == 200
    assert c.get("/api/remindere", headers=m.antet(c, "111111")).json() == lista
    brut = m.db._exec("SELECT date FROM remindere").fetchone()["date"]
    assert b"Pastila" not in brut                              # criptat in baza de date
    assert c.get("/api/remindere", headers=m.antet(c, "333333")).status_code == 403


def test_reminderele_se_creeaza_de_pe_telefon_iar_ecranul_doar_le_bifeaza(m, c):
    r1 = {"id": "a1", "text": "Pastila", "ora": "08:00", "data": "2026-12-10", "repetare": "zilnic",
          "pentru": "Ion", "discret": False, "facutLa": None, "amanatPana": None}
    with m.client(TELEFON) as t:
        ion = m.antet(t, "111111")
        with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
            assert t.post("/api/remindere", json=[r1], headers=ion).status_code == 200
            asteapta_ws(ws, lambda x: x["tip"] == "remindere")           # ecranul isi cere lista din nou
        assert t.get("/api/remindere", headers=m.antet(t, "333333")).status_code == 403   # vizitator
    ion = m.antet(c, "111111")
    nou = {**r1, "id": "a2", "text": "Altceva"}
    r = c.post("/api/remindere", json=[r1, nou], headers=ion)
    assert r.status_code == 403 and "telefon" in r.json()["detail"]      # ecranul nu adauga
    assert c.post("/api/remindere", json=[], headers=ion).status_code == 403             # nici nu sterge
    assert c.post("/api/remindere", json=[{**r1, "text": "Schimbat"}], headers=ion).status_code == 403
    bifat = {**r1, "facutLa": 1_765_350_000_000}
    assert c.post("/api/remindere", json=[bifat], headers=ion).status_code == 200        # bifa: da
    assert c.get("/api/remindere", headers=ion).json() == [bifat]


def test_locatari_in_forma_interfetei(m, c):
    admin = m.antet(c, "222222")
    r = c.post("/api/locatari", json={"nume": "Elena", "rol": "locatar", "categorii": [], "varsta": 80,
                                      "afectiuni": "astm, diabet", "contact": "Dan – 0722", "fata": False},
               headers=admin)
    assert r.status_code == 201 and r.json()["date_medicale"] == {"afectiuni": ["astm", "diabet"]}
    elena = r.json()["id"]
    lista = {l["nume"]: l for l in c.get("/api/locatari", headers=admin).json()}
    assert lista["Elena"]["afectiuni"] == "astm, diabet" and lista["Elena"]["contact"] == "Dan – 0722"
    assert lista["Elena"]["fata"] is False
    al_lui_ion = {l["nume"]: l for l in c.get("/api/locatari", headers=m.antet(c, "111111")).json()}
    assert al_lui_ion["Ion"]["afectiuni"] == "diabet" and "afectiuni" not in al_lui_ion["Elena"]
    assert c.post(f"/api/locatari/{elena}/sterge", headers=admin).status_code == 204
    assert m.db.locatar(elena) is None


def test_jurnal_pentru_interfata_cu_lantul_real(m, c):
    admin = m.antet(c, "222222")
    intrari = c.get("/api/jurnal", headers=admin).json()
    assert intrari and set(intrari[0]) >= {"id", "timp", "cine", "ce", "rezultat", "prev", "hash"}
    assert all(b["prev"] == a["hash"] for a, b in zip(intrari, intrari[1:]))  # ordine cronologica, lant real
    assert c.get("/api/jurnal", headers=m.antet(c, "111111")).status_code == 200   # locatar fara dizabilitati
    assert c.get("/api/jurnal", headers=m.antet(c, "333333")).status_code == 403   # vizitator


def test_backendul_serveste_interfata(tmp_path):
    (tmp_path / "index.html").write_text("<html><script>1</script>casa</html>", encoding="utf-8")
    m = Mediu(interfata_dir=tmp_path)
    with m.client() as c:
        r = c.get("/")
        assert r.status_code == 200 and "casa" in r.text
        assert "'unsafe-inline'" in r.headers["content-security-policy"]   # scripturile inline ale Next.js
        assert "'unsafe-inline'" not in c.get("/health").headers["content-security-policy"]
        assert c.get("/api/health").json()["status"] == "ok"               # API-ul are prioritate


def test_cors_doar_pentru_adresele_din_env():
    m = Mediu(cors_origini=("http://localhost:3000",))
    with m.client() as c:
        ok = c.options("/api/auth/pin", headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "POST"})
        assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
        rau = c.options("/api/auth/pin", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST"})
        assert rau.headers.get("access-control-allow-origin") is None


# ---------------------------------------------------------------- telefonul: vede starea, apasa butoane

PROXY = {"X-Forwarded-For": "100.64.0.7"}   # tailscale serve: cererea vine de la 127.0.0.1, prin proxy


def test_telefonul_nu_primeste_token_de_display_prin_tailscale(c):
    assert c.post("/api/auth/dispozitiv", headers=PROXY).status_code == 403
    assert c.post("/api/auth/dispozitiv", headers={"Tailscale-User-Login": "ion@exemplu"}).status_code == 403


def test_telefonul_apasa_butoanele(m):
    with m.client(TELEFON) as c:
        ion = m.antet(c, "111111")
        for comanda in ("LUMINA:BAIE:ON", "USA:DESCHIDE", "RELEU:1:ON"):
            assert c.post("/api/comenzi", json={"comanda": comanda}, headers=ion).status_code == 200
        assert c.post("/api/comenzi/usa", headers=ion).status_code == 200
        assert c.get("/api/alerte", headers=ion).status_code == 200
        assert c.get("/api/camere", headers=ion).status_code == 200
        assert c.post("/api/ajutor", json={}, headers=ion).status_code == 200


def test_telefonul_nu_vede_datele_personale(m):
    with m.client(TELEFON) as c:
        ion, maria = m.antet(c, "111111"), m.antet(c, "222222")
        lista = c.get("/api/locatari", headers=maria).json()
        assert all(set(l) == {"id", "nume", "rol", "camera"} for l in lista)   # fara afectiuni, varsta
        # (jurnalul se vede si de pe telefon: test_jurnalul_se_vede_si_de_pe_telefon)
        for cale, antet in ((f"/api/locatari/{m.ion}", ion), ("/api/camere/bucatarie/istoric", ion),
                            (f"/api/avatar/{m.ion}", ion), ("/api/video/usa", ion), ("/api/clipuri", ion),
                            ("/api/diagnostic/serial", maria)):
            r = c.get(cale, headers=antet)
            assert r.status_code == 403, cale
            assert "ecranul din casa" in r.json()["detail"]
        assert c.post("/api/locatari", json={"nume": "X", "rol": "locatar"}, headers=maria).status_code == 403
        assert c.post(f"/api/locatari/{m.ion}/sterge", headers=maria).status_code == 403
        assert c.get("/api/remindere", headers=ion).headers["cache-control"] == "no-store"
    with m.client(LOCAL) as c:                         # pe ecranul din casa: totul, ca inainte
        assert c.get(f"/api/locatari/{m.ion}", headers=m.antet(c, "111111")).json()["date_medicale"]


def test_websocket_pe_telefon_fara_fete_si_video(m):
    with m.client(TELEFON) as c:
        with c.websocket_connect(f"/api/ws?token={m.token(c, '111111')}") as ws:
            assert ws.receive_json()["tip"] == "sistem"
            assert ws.receive_json() == {"tip": "securitate", "date_deblocate": True, "stick_gresit": False,
                                           "deblocat_prin": "stick"}
            c.portal.call(m.nucleu.eveniment_viziune, {"tip": "identificare", "id": m.ion, "nume": "Ion",
                                                       "viu": True, "camera": "hol", "avatar": "/avatar/1"})
            c.portal.call(m.nucleu.eveniment_viziune, {"tip": "camera_stare", "activa": True})
            m.injecteaza(c, citire("bucatarie"))
            primite = []
            x = {}
            while x.get("tip") != "senzori":
                x = ws.receive_json()
                primite.append(x)
    tipuri = {p["tip"] for p in primite}
    assert not tipuri & {"identificare", "camera_stare"}
    assert all("avatar" not in p for p in primite)


# ---------------------------------------------------------------- fara stick: siguranta merge, datele sunt blocate

def test_fara_stick_butoanele_merg_datele_nu():
    m = Mediu(deblocat=False)
    with m.client(LOCAL) as c:
        assert c.get("/api/health").json()["date_deblocate"] is False
        ion, maria = m.antet(c, "111111"), m.antet(c, "222222")              # PIN-ul merge fara stick
        assert c.post("/api/comenzi", json={"comanda": "LUMINA:BAIE:ON"}, headers=ion).status_code == 200
        assert c.post("/api/comenzi/usa", headers=ion).status_code == 200
        r = c.get("/api/remindere", headers=ion)
        assert r.status_code == 423 and r.json()["cod"] == "date_blocate"
        assert c.get(f"/api/locatari/{m.ion}", headers=ion).status_code == 423
        assert c.get("/api/jurnal", headers=maria).status_code == 423
        assert c.post("/api/remindere", json=[], headers=ion).status_code == 423   # nu suprascrie orbeste
        assert c.post("/api/locatari", json={"nume": "X", "rol": "locatar"}, headers=maria).status_code == 423
        nume = {l["nume"] for l in c.get("/api/locatari", headers=maria).json()}
        assert nume == {f"Locatar #{m.ion}", f"Locatar #{m.maria}", f"Locatar #{m.vizitator}"}
        # alarma de gaz merge si fara stick
        m.injecteaza(c, citire("bucatarie", gaz=900))
        assert asteapta(lambda: any(a["regula"] == "gaz" for a in m.nucleu.motor.alerte_active()) or
                        any("gaz" in str(a.get("mesaj", "")).lower() for a in m.nucleu.motor.alerte_active()))


def test_stick_introdus_deblocheaza_si_anunta_ecranul():
    from app.stick import Schimbare
    m = Mediu(deblocat=False)
    with m.client(LOCAL) as c:
        with c.websocket_connect("/api/ws") as ws:
            asteapta_ws(ws, lambda x: x["tip"] == "securitate" and x["date_deblocate"] is False)
            m.db.seif.deblocheaza(chei.PRIVATA)
            c.portal.call(m.nucleu.schimbare_stick, Schimbare("introdus"))
            asteapta_ws(ws, lambda x: x["tip"] == "persoana" and x["id"] == m.ion and x["nume"] == "Ion")
            asteapta_ws(ws, lambda x: x["tip"] == "securitate" and x["date_deblocate"] is True)
        assert c.get("/api/remindere", headers=m.antet(c, "111111")).status_code == 200
        intrari = c.get("/api/jurnal-acces", headers=m.antet(c, "222222")).json()["intrari"]
        assert any(i["actiune"] == "STICK INTRODUS" for i in intrari)


# ---------------------------------------------------------------- atacuri gasite la testul de intruziune (docs/securitate.md)

def test_token_semnat_dar_fara_cont_nu_e_admin(m, c):
    """Puntea (deploy/server_interfata.py) semneaza cu acelasi secret un token video {sub:"ecran", rol:"admin"}.
    Scapat intr-un log, nu are voie sa fie admin pe backend."""
    acum = int(time.time())
    for corp in ({"sub": "ecran", "rol": "admin"}, {"sub": "proxy:Display", "rol": "locatar"},
                 {"sub": "afisaj", "rol": "admin"}, {"sub": "999", "rol": "admin"}):
        t = jwt.encode({**corp, "nume": "x", "exp": acum + 600}, m.setari.jwt_secret, algorithm="HS256")
        assert c.get("/api/jurnal-acces", headers={"Authorization": f"Bearer {t}"}).status_code == 401, corp


def test_token_nu_mai_merge_dupa_stergerea_contului(m, c):
    maria = m.antet(c, "222222")
    ana = m.antet(c, "333333")
    assert c.post("/api/alerte/1/confirma", headers=ana).status_code in (200, 404)
    assert c.post(f"/api/locatari/{m.vizitator}/sterge", headers=maria).status_code == 204
    assert c.post("/api/alerte/1/confirma", headers=ana).status_code == 401


def test_pagina_straina_din_browserul_pi_nu_e_ecranul(m, c):
    with pytest.raises(Exception):
        with c.websocket_connect("/api/ws", headers={"Origin": "http://site-rau.ro"}) as ws:
            ws.receive_json()
    with c.websocket_connect("/api/ws", headers={"Origin": "http://localhost:3000"}) as ws:
        assert ws.receive_json()["tip"] == "sistem"
    assert c.post("/api/ajutor", json={}, headers={"Origin": "http://site-rau.ro"}).status_code == 401
    assert c.post("/api/auth/dispozitiv", headers={"Origin": "http://site-rau.ro"}).status_code == 403


def test_documentatia_api_doar_pe_ecranul_casei(c):
    assert c.get("/openapi.json").status_code == 200
    assert c.get("/openapi.json", headers=PROXY).status_code == 404
    assert c.get("/docs", headers=PROXY).status_code == 404


def test_electrovalva_de_gaz_doar_de_pe_ecran(m, c):
    assert c.post("/api/comenzi", json={"comanda": "RELEU:4:OFF"}, headers=m.antet(c, "111111")).status_code == 200
    with m.client(TELEFON) as t:
        assert t.post("/api/comenzi", json={"comanda": "RELEU:4:OFF"}, headers=m.antet(t, "111111")).status_code == 403
        assert t.post("/api/comenzi", json={"comanda": "RELEU:1:ON"}, headers=m.antet(t, "111111")).status_code == 200


def test_rutele_interne_refuza_cererile_prin_proxy(m, c):
    assert [l["nume"] for l in c.get("/intern/locatari", headers=INTERN).json()] == ["Ion", "Maria", "Ana"]
    assert c.get("/intern/locatari", headers={**INTERN, **PROXY}).status_code == 403
    assert c.post("/intern/viziune", headers={**INTERN, **PROXY}, json={"tip": "sonerie"}).status_code == 403


def test_demo_fara_pin_doar_pe_ecranul_pi_ului_si_doar_cand_e_pornit():
    pornit = Mediu(demo_fara_pin=True)
    with pornit.client(LOCAL) as c:
        r = c.post("/api/auth/pin", json={"pin": "0"})
        assert r.status_code == 200 and r.json()["rol"] == "admin"
        assert c.get("/api/jurnal", headers={"Authorization": f"Bearer {r.json()['token']}"}).status_code == 200
        assert c.post("/api/auth/pin", json={"pin": "0"}, headers={"X-Forwarded-For": "1.2.3.4"}).status_code == 401
    with pornit.client(TELEFON) as c:
        assert c.post("/api/auth/pin", json={"pin": "0"}).status_code == 401   # nu de pe telefon
    oprit = Mediu()
    with oprit.client(LOCAL) as c:
        assert c.post("/api/auth/pin", json={"pin": "0"}).status_code == 401   # implicit: oprit


def test_pana_simulata_trimite_comanda_placii(m, c):
    """Butonul „Pana de curent” (prezentare): backend-ul cere placii sa simuleze pana."""
    for nume, cmd in (("pana", "PANA:ON"), ("pana_stop", "PANA:OFF")):
        r = c.post("/demo/scenariu", json={"nume": nume})
        assert r.status_code in (200, 409)
        assert cmd in m.cititor.comenzi


def test_modelul_rutinei_se_incarca_la_pornire_si_nu_e_suprascris_de_unul_mai_sarac():
    from app.nucleu import greutate_model

    m0 = Mediu()
    pid = m0.ion
    model = {"rutina": {"p_camera": {}, "p_casa": [0.95] * 24, "observatii": [21] * 24},
             "adaptiv": {f"{pid}|baie|zi": [390.0] * 30}}
    m0.db.salveaza_model_rutina(model)
    # backend nou pe aceeasi baza: porneste cu modelul gata invatat
    app2 = creeaza_app(m0.setari, db=m0.db, cititor=CititorFals(), viziune=ViziuneFalsa())
    n2 = app2.state.nucleu
    assert n2.motor.exporta_model()["rutina"]["observatii"] == [21] * 24
    assert n2.motor.praguri_invatate()[pid]["baie_zi"]["activ"] is True

    # un motor cu mai putine observatii (pornit inainte de script) nu sterge modelul bogat
    assert m0.nucleu.salveaza_model() is False
    assert greutate_model(m0.db.model_rutina()) == greutate_model(model)
    # cel incarcat invata mai departe si se salveaza
    n2.motor.adaptiv.inregistreaza(pid, "baie", "zi", 400.0)
    assert n2.salveaza_model() is True


def test_adminul_vede_si_schimba_pinul_unei_persoane():
    m = Mediu()
    with m.client(LOCAL) as c:
        maria = m.antet(c, "222222")
        assert c.get(f"/api/locatari/{m.ion}/pin", headers=maria).json() == {"pin": "111111"}
        assert c.get(f"/api/locatari/{m.ion}/pin", headers=m.antet(c, "111111")).status_code == 403   # nu si locatarul
        assert c.get("/api/locatari/999/pin", headers=maria).status_code == 404

        assert c.post(f"/api/locatari/{m.ion}/pin", json={"pin": "12ab"}, headers=maria).status_code == 422
        assert c.post(f"/api/locatari/{m.ion}/pin", json={"pin": "222222"}, headers=maria).status_code == 409  # al Mariei
        assert c.post(f"/api/locatari/{m.ion}/pin", json={"pin": "654321"}, headers=maria).json() == {"ok": True}
        assert c.get(f"/api/locatari/{m.ion}/pin", headers=maria).json() == {"pin": "654321"}
        assert c.post("/api/auth/pin", json={"pin": "654321"}).json()["nume"] == "Ion"
        assert c.post("/api/auth/pin", json={"pin": "111111"}).status_code == 401
    # PIN-ul nu apare nici in jurnal, nici in clar in baza de date
    assert "654321" not in str(m.db.jurnal(200))
    assert any(i["actiune"] == "VEZI PIN" for i in m.db.jurnal(200))


def test_pinul_nu_se_vede_de_pe_telefon_si_nici_cu_datele_blocate():
    m = Mediu()
    with m.client(TELEFON) as c:
        assert c.get(f"/api/locatari/{m.ion}/pin", headers=m.antet(c, "222222")).status_code == 403
    with m.client(LOCAL) as c:
        maria = m.antet(c, "222222")
        m.db.seif.blocheaza()
        assert c.get(f"/api/locatari/{m.ion}/pin", headers=maria).status_code == 423
        assert c.post(f"/api/locatari/{m.ion}/pin", json={"pin": "654321"}, headers=maria).status_code == 423


def test_sunt_bine_merge_pe_ecran_fara_pin_dar_nu_de_pe_telefon():
    m = Mediu()
    with m.client(LOCAL) as c:
        m.injecteaza(c, citire("bucatarie", gaz=650, alarma=1))
        assert asteapta(lambda: m.db.lista_alerte(neconfirmate=True))
        aid = m.db.lista_alerte(neconfirmate=True)[0]["id"]
    with m.client(TELEFON) as tel:
        assert tel.post(f"/api/alerte/{aid}/confirma").status_code == 401
    with m.client(LOCAL) as c:
        r = c.post(f"/api/alerte/{aid}/confirma")            # fara token, ca butonul de pe display
        assert r.status_code == 200 and r.json()["confirmata_de"] == "Display"
        assert c.post(f"/api/alerte/{aid}/confirma", headers={"Authorization": "Bearer stricat"}).status_code == 401


def test_ecranul_isi_reinnoieste_tokenul_telefonul_nu():
    m = Mediu()
    with m.client(LOCAL) as c:
        vechi = m.antet(c, "111111")
        r = c.post("/api/auth/reinnoieste", headers=vechi)
        assert r.status_code == 200 and r.json()["nume"] == "Ion" and r.json()["token"]
        assert c.get("/api/remindere", headers={"Authorization": f"Bearer {r.json()['token']}"}).status_code == 200
        assert c.post("/api/auth/reinnoieste").status_code == 401
        afisaj = c.post("/api/auth/dispozitiv").json()["token"]
        assert c.post("/api/auth/reinnoieste", headers={"Authorization": f"Bearer {afisaj}"}).status_code == 403
    with m.client(TELEFON) as tel:
        assert tel.post("/api/auth/reinnoieste", headers=m.antet(tel, "111111")).status_code == 403


def test_lumina_aprinsa_de_pe_telefon_apare_pe_display(m, c, monkeypatch):
    """Telefon (Tailscale) si ecranul casei vad aceeasi stare: luminile pe care placa nu le are
    sunt tinute de backend si trimise tuturor; cele montate merg la Arduino."""
    monkeypatch.setattr("app.main.PAUZA_LUMINA_S", 0.0)   # aici comutam repede; pauza are testul ei
    m.injecteaza(c, sistem(relee="-1-0-", lumini="-1---"))  # placa: lumina din living si releele 2, 4
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        inceput = asteapta_ws(ws, lambda x: x["tip"] == "sistem")
        assert inceput["lumini"] == "01000" and inceput["relee"] == "01100"
        telefon = {**m.antet(c, "111111"), **PROXY}  # prin tailscale serve
        assert c.post("/api/comenzi", json={"comanda": "LUMINA:BAIE:ON"}, headers=telefon).status_code == 200
        assert asteapta_ws(ws, lambda x: x["tip"] == "sistem")["lumini"] == "01010"
        assert c.post("/api/comenzi", json={"comanda": "RELEU:1:ON"}, headers=telefon).status_code == 200
        assert asteapta_ws(ws, lambda x: x["tip"] == "sistem")["relee"] == "11100"
        # montate: la Arduino, nu in starea tinuta de backend
        assert c.post("/api/comenzi", json={"comanda": "LUMINA:LIVING:OFF"}, headers=telefon).status_code == 200
        assert "LUMINA:LIVING:OFF" in m.cititor.comenzi
        assert "LUMINA:BAIE:ON" not in m.cititor.comenzi and "RELEU:1:ON" not in m.cititor.comenzi
    # un ecran nou primeste direct starea curenta
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws2:
        assert asteapta_ws(ws2, lambda x: x["tip"] == "sistem")["lumini"] == "01010"
    # pana de curent (Arduino doar semnaleaza): luminile raman cum erau si se pot comanda
    m.injecteaza(c, sistem(curent=0, relee="-1-0-", lumini="-0---"))
    assert m.nucleu.mesaj_sistem()["lumini"] == "00010"      # living: cum raporteaza placa; baie: ramane aprinsa
    assert c.post("/api/comenzi", json={"comanda": "LUMINA:BAIE:OFF"}, headers=m.antet(c, "111111")).status_code == 200
    m.injecteaza(c, sistem(relee="-1-0-", lumini="-0---"))
    assert m.nucleu.mesaj_sistem()["lumini"] == "00000"


def test_fara_arduino_luminile_se_comuta_tot_pe_backend(m, c):
    m.cititor.conectat = False
    assert c.post("/api/comenzi", json={"comanda": "LUMINA:HOL:ON"}, headers=m.antet(c, "111111")).status_code == 200
    assert m.nucleu.mesaj_sistem()["lumini"] == "10000"
    assert c.post("/api/comenzi", json={"comanda": "USA:DESCHIDE"}, headers=m.antet(c, "111111")).status_code == 503


def test_radio_doar_posturile_din_lista_si_cu_token_prin_tailscale(m, c, monkeypatch):
    import httpx

    cerute = []

    async def trimite_fals(self, cerere, **_):
        cerute.append(str(cerere.url))
        return httpx.Response(200, headers={"content-type": "audio/mpeg"}, stream=httpx.ByteStream(b"ID3-sunet"))

    monkeypatch.setattr(httpx.AsyncClient, "send", trimite_fals)
    assert c.get("/api/radio/oriunde").status_code == 404
    assert c.get("/api/radio/actualitati", headers=PROXY).status_code == 401  # telefon fara token
    r = c.get("/api/radio/actualitati")  # ecranul casei
    assert r.status_code == 200 and r.content == b"ID3-sunet" and r.headers["content-type"] == "audio/mpeg"
    token = m.token(c, "333333")
    assert c.get(f"/api/radio/muzical?token={token}", headers=PROXY).status_code == 200
    assert cerute == ["http://stream2.srr.ro:8000/;stream.mp3", "http://stream2.srr.ro:8022/;stream.mp3"]


def test_radio_comun_intre_telefon_si_ecran(m, c):
    """Postul ales pe telefon ajunge la ecranul casei (si invers), prin WebSocket."""
    cerere = {"post": "kiss", "ruleaza": True, "de": "abc"}
    with c.websocket_connect("/ws") as ws:
        assert c.post("/api/radio/stare", json=cerere, headers=PROXY).status_code == 401  # telefon fara PIN
        token = m.token(c, "111111")
        antet = {**PROXY, "Authorization": f"Bearer {token}"}
        assert c.post("/api/radio/stare", json={**cerere, "post": "oriunde"}, headers=antet).status_code == 422
        assert c.post("/api/radio/stare", json=cerere, headers=antet).status_code == 200
        assert asteapta_ws(ws, lambda x: x.get("tip") == "radio")["post"] == "kiss"
    with c.websocket_connect("/ws") as ws:  # cine se conecteaza mai tarziu afla ce canta
        assert asteapta_ws(ws, lambda x: x.get("tip") == "radio")["ruleaza"] is True


def test_lumina_nu_se_poate_comuta_din_nou_imediat(m, c, monkeypatch):
    """Pauza dintre comutari protejeaza becurile: a doua comanda pe aceeasi lumina, prea repede = 429."""
    m.cititor.conectat = False
    ion = m.antet(c, "111111")
    assert c.post("/api/comenzi", json={"comanda": "LUMINA:HOL:ON"}, headers=ion).status_code == 200
    r = c.post("/api/comenzi", json={"comanda": "LUMINA:HOL:OFF"}, headers=ion)
    assert r.status_code == 429 and "Asteptati" in r.json()["detail"] and int(r.headers["Retry-After"]) >= 1
    assert m.nucleu.mesaj_sistem()["lumini"] == "10000"                       # a ramas aprinsa
    # alta lumina: nu e afectata
    assert c.post("/api/comenzi", json={"comanda": "LUMINA:BAIE:ON"}, headers=ion).status_code == 200
    # dupa pauza merge
    monkeypatch.setattr("app.main.PAUZA_LUMINA_S", 0.0)
    assert c.post("/api/comenzi", json={"comanda": "LUMINA:HOL:OFF"}, headers=ion).status_code == 200


def test_administratia_de_pe_telefon_cere_cheia_generata_si_expira(m, monkeypatch):
    with m.client(LOCAL) as ecran:
        maria = m.antet(ecran, "222222")
        r = ecran.post("/api/admin/distanta/cheie", headers=maria)
        assert r.status_code == 200
        cheie = r.json()["cheie"]
        assert len(cheie.replace("-", "")) == 20
        assert ecran.get("/api/admin/securitate", headers=maria).json()["distanta"]["are_cheie"] is True
    with m.client(TELEFON) as t:
        maria, ion = m.antet(t, "222222"), m.antet(t, "111111")
        assert t.get("/api/admin/securitate", headers=maria).status_code == 403              # doar PIN: nu
        assert t.post("/api/admin/distanta/cheie", headers=maria).status_code == 403         # cheia se face doar pe ecran
        assert t.post("/api/admin/distanta/intra", json={"cheie": cheie}, headers=ion).status_code == 403   # nu e admin
        r = t.post("/api/admin/distanta/intra", json={"cheie": "AAAAA-BBBBB-CCCCC-DDDDD"}, headers=maria)
        assert r.status_code == 401 and r.json()["incercari_ramase"] == 4
        r = t.post("/api/admin/distanta/intra", json={"cheie": cheie.lower()}, headers=maria)
        assert r.status_code == 200 and r.json()["expira_in"] == 15 * 60
        s = t.get("/api/admin/securitate", headers=maria).json()
        assert 0 < s["distanta"]["expira_in"] <= 15 * 60
        assert t.get("/api/admin/paza", headers=maria).status_code == 200
        assert t.post("/api/setari/mod", json={"mod_simplu": True}, headers=maria).status_code == 200
        # fara stick, de la distanta: nu se scrie cheia, nu se face cheie noua / parola noua
        assert t.post("/api/admin/recuperare/noua", headers=maria).status_code == 403
        assert t.post("/api/admin/stick/scrie", json={"folder": "/tmp"}, headers=maria).status_code == 403
        # iesire: sesiunea se inchide
        assert t.post("/api/admin/distanta/iesi", headers=maria).status_code == 200
        assert t.get("/api/admin/paza", headers=maria).status_code == 403
        # expirare: dupa ADMIN_DISTANTA_S nu mai merge
        t.post("/api/admin/distanta/intra", json={"cheie": cheie}, headers=maria)
        acum = time.monotonic()
        monkeypatch.setattr("app.main.time.monotonic", lambda: acum + 15 * 60 + 1)
        assert t.get("/api/admin/paza", headers=maria).status_code == 403


def test_sunt_bine_zilnic_seteaza_confirma_si_cere_admin(m, c):
    maria = m.antet(c, "222222")
    ion = m.antet(c, "111111")
    assert c.post(f"/locatari/{m.ion}/checkin", headers=maria, json={"ora": "10:30"}).json() == {"ok": True, "ora": "10:30"}
    assert c.post(f"/locatari/{m.ion}/checkin", headers=maria, json={"ora": "25:99"}).status_code == 422
    assert c.post("/locatari/999/checkin", headers=maria, json={"ora": "10:30"}).status_code == 404
    assert c.post(f"/locatari/{m.ion}/checkin", headers=ion, json={"ora": "10:30"}).status_code == 403
    token = token_afisaj(c)
    lista = c.get("/checkin", headers={"Authorization": f"Bearer {token}"}).json()
    assert lista == [{"locatar_id": m.ion, "ora": "10:30", "confirmat_azi": False}]
    assert c.post(f"/checkin/{m.ion}", headers={"Authorization": f"Bearer {token}"}).status_code == 200
    assert c.get("/checkin", headers={"Authorization": f"Bearer {token}"}).json()[0]["confirmat_azi"] is True
    assert c.post("/checkin/999", headers={"Authorization": f"Bearer {token}"}).status_code == 404
    assert c.post(f"/locatari/{m.ion}/checkin", headers=maria, json={"ora": None}).json()["ora"] is None
    assert c.get("/checkin", headers={"Authorization": f"Bearer {token}"}).json() == []


def test_fara_sunt_bine_familia_e_anuntata_o_singura_data(m, c):
    import asyncio
    from datetime import datetime
    m.db.seteaza_checkin(m.ion, "10:00")
    m.nucleu.motor.actualizeaza_persoana(m.ion, "living")
    azi = datetime.now().replace(hour=10, minute=0, second=0, microsecond=0).timestamp()
    asyncio.run(m.nucleu._verifica_checkin(azi - 60))             # inainte de ora: nimic
    assert not any(a["regula"] == "ajutor" for a in m.nucleu.motor.alerte_active())
    asyncio.run(m.nucleu._verifica_checkin(azi + 60))             # dupa ora, neconfirmat: urgenta
    ajutor = [a for a in m.nucleu.motor.alerte_active() if a["regula"] == "ajutor"]
    assert len(ajutor) == 1 and "Sunt bine" in ajutor[0]["mesaj"] and "10:00" in ajutor[0]["mesaj"]
    asyncio.run(m.nucleu._verifica_checkin(azi + 120))            # a doua oara: nu se repeta
    assert len([a for a in m.nucleu.motor.alerte_active() if a["regula"] == "ajutor"]) == 1


def test_sunt_bine_confirmat_sau_persoana_plecata_nu_da_alarma(m, c):
    import asyncio
    from datetime import datetime
    azi = datetime.now().replace(hour=10, minute=0, second=0, microsecond=0).timestamp()
    m.db.seteaza_checkin(m.ion, "10:00")
    asyncio.run(m.nucleu._verifica_checkin(azi + 60))             # nu e acasa: nu alarmam
    assert not any(a["regula"] == "ajutor" for a in m.nucleu.motor.alerte_active())
    m.nucleu.motor.actualizeaza_persoana(m.ion, "living")
    assert asyncio.run(m.nucleu.confirma_checkin(m.ion, azi - 3600)) is True   # a confirmat inainte de ora
    asyncio.run(m.nucleu._verifica_checkin(azi + 60))
    assert not any(a["regula"] == "ajutor" for a in m.nucleu.motor.alerte_active())


def test_comanda_vocala_aprinde_luminile_si_cere_ajutor(m, c):
    import asyncio
    asyncio.run(m.nucleu.comanda_vocala("lumina_on"))
    assert "RELEU:2:ON" in m.cititor.comenzi
    asyncio.run(m.nucleu.comanda_vocala("ajutor"))
    assert len([a for a in m.nucleu.motor.alerte_active() if a["regula"] == "ajutor"]) == 1
    asyncio.run(m.nucleu.comanda_vocala("ajutor"))                # deja chemat: nu se dubleaza
    assert len([a for a in m.nucleu.motor.alerte_active() if a["regula"] == "ajutor"]) == 1
    assert not any(cm.startswith("USA") for cm in m.cititor.comenzi)


def test_adresa_blocata_primeste_403_dar_ecranul_casei_nu(m):
    with m.client(LOCAL) as ecran:
        ecran.app.state.santinela.blocheaza("203.0.113.77", "test")
        assert ecran.get("/api/health").status_code == 200                 # ecranul casei (local) merge mereu
    with m.client(TELEFON) as t:
        t.app.state.santinela.blocheaza("203.0.113.77", "test")
        r = t.get("/api/health", headers={"X-Forwarded-For": "203.0.113.77"})
        assert r.status_code == 403 and int(r.headers["Retry-After"]) > 0
        assert t.get("/api/health", headers={"X-Forwarded-For": "100.101.1.1"}).status_code == 200   # alta adresa: ok


def test_sesiune_expirata_cu_multe_401_nu_blocheaza_telefonul(m):
    with m.client(TELEFON) as t:
        for _ in range(30):
            t.get("/api/remindere", headers={"Authorization": "Bearer expirat", "X-Forwarded-For": "100.101.2.2"})
        assert t.get("/api/health", headers={"X-Forwarded-For": "100.101.2.2"}).status_code == 200


def test_deblocare_admin_cere_admin(m, c):
    c.app.state.santinela.blocheaza("203.0.113.78", "test")
    ion, maria = m.antet(c, "111111"), m.antet(c, "222222")
    assert c.post("/admin/paza/deblocheaza", headers=ion, json={"ip": "203.0.113.78"}).status_code in (401, 403)
    assert c.get("/admin/paza", headers=maria).json()["blocate"][0]["ip"] == "203.0.113.78"
    assert c.post("/admin/paza/deblocheaza", headers=maria, json={"ip": "203.0.113.78"}).status_code == 200
    assert c.post("/admin/paza/deblocheaza", headers=maria, json={"ip": "203.0.113.78"}).status_code == 404


def test_voce_pe_telefon_cere_login_si_model(m):
    from app.voce import Decident, SesiuneVoce
    from tests.test_voce import RecunoscatorFals

    class ModelFals:
        def __init__(self, texte): self.texte = texte
        def disponibil(self): return True
        def sesiune(self): return SesiuneVoce(RecunoscatorFals(self.texte), Decident(ceas=lambda: 0.0))

    with m.client(TELEFON) as t:
        # fara token: refuzat
        with pytest.raises(Exception):
            with t.websocket_connect("/api/voce"):
                pass
        token = m.antet(t, "111111")["Authorization"].split()[1]
        # fara model: raspunde „indisponibil”
        with t.websocket_connect(f"/api/voce?token={token}") as ws:
            assert ws.receive_json() == {"eroare": "indisponibil"}
        # cu model: „aprinde lumina” -> lumina porneste si telefonul primeste raspunsul; usa nu se poate comanda
        m.nucleu.voce = ModelFals(["aprinde lumina", "deschide usa"])
        with t.websocket_connect(f"/api/voce?token={token}") as ws:
            assert ws.receive_json() == {"gata": True}
            ws.send_bytes(b"\x00" * 3200)
            r = ws.receive_json()
            assert r["actiune"] == "lumina_on" and "luminile" in r["text"]
            ws.send_bytes(b"\x00" * 3200)             # „deschide usa” nu e o comanda
    assert "RELEU:2:ON" in m.cititor.comenzi
    assert not any(c.startswith("USA") for c in m.cititor.comenzi)


def test_demo_praguri_doar_ecranul_casei_sau_adminul():
    m = Mediu()
    with m.client(LOCAL) as ecran:
        r = ecran.get("/api/demo/praguri")
        assert r.status_code == 200 and isinstance(r.json(), list)
        assert all({"nume", "baza_min", "prag_min", "observatii"} <= set(x) for x in r.json())
    with m.client(TELEFON) as t:
        assert t.get("/api/demo/praguri").status_code in (401, 403)       # fara token
        h = {"Authorization": f"Bearer {m.token_locatar(t)}"} if hasattr(m, "token_locatar") else None
        if h:
            assert t.get("/api/demo/praguri", headers=h).status_code == 403   # locatar obisnuit


def test_camera_mutata_in_alta_incapere_nu_deschide_usa_si_urmareste(m, c):
    george = m.db.adauga_locatar("George", "locatar", pin="444444", categorii=["scaun_rotile"])
    m.nucleu.locatari_schimbati()
    admin = m.antet(c, "222222")
    assert c.get("/camera/locatie").json() == {"camera": "hol"}
    assert c.post("/camera/locatie", headers=admin, json={"camera": "pivnita"}).status_code == 422
    with c.websocket_connect(f"/ws?token={token_afisaj(c)}") as ws:
        r = c.post("/camera/locatie", headers=admin, json={"camera": "living"})
        assert r.status_code == 200 and r.json() == {"camera": "living"}
        asteapta_ws(ws, lambda x: x["tip"] == "camera_locatie" and x["camera"] == "living")   # (la conectare vine locul vechi)
        assert m.viziune.locatie == "living"
        assert m.db.camera_locatie() == "living"
        # camera din living recunoaste fata: persoana e urmarita acolo, dar usa NU se deschide
        viziune(c, {"tip": "identificare", "id": george, "nume": "George", "incredere": 0.71, "viu": True, "camera": "living"})
        assert asteapta_ws(ws, lambda x: x["tip"] == "persoana" and x["id"] == george and x["camera"] == "living")
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    # inapoi la intrare: recunoasterea deschide din nou usa
    assert c.post("/camera/locatie", headers=admin, json={"camera": "hol"}).status_code == 200
    viziune(c, {"tip": "identificare", "id": george, "nume": "George", "incredere": 0.71, "viu": True, "camera": "hol"})
    assert "USA:DESCHIDE" in m.cititor.comenzi


def test_doar_adminul_muta_camera(m, c):
    ion = m.antet(c, "111111")
    assert c.post("/camera/locatie", headers=ion, json={"camera": "baie"}).status_code == 403
    assert c.post("/camera/locatie", json={"camera": "baie"}).status_code in (401, 403)
    assert m.db.camera_locatie() == "hol"


def test_adminul_muta_camera_si_de_pe_telefon(m, c):
    with m.client(TELEFON) as t:
        assert t.post("/api/camera/locatie", headers=m.antet(t, "111111"), json={"camera": "baie"}).status_code == 403
        r = t.post("/api/camera/locatie", headers=m.antet(t, "222222"), json={"camera": "baie"})
        assert r.status_code == 200 and r.json() == {"camera": "baie"}
    assert m.db.camera_locatie() == "baie"
