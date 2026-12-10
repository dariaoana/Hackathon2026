"""Notificarile pe telefon (app/notificari.py, /notificari/*): criptarea, semnatura, cine primeste ce."""
import json
import os
import time

from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.notificari import (Vapid, b64u, cripteaza, din_b64u, genereaza_cheie_vapid, remindere_de_sunat,
                            verifica_abonament)
from tests.ajutoare import asteapta
from tests.test_api import LOCAL, TELEFON, Mediu


# ------------------------------------------------------------------ telefonul (partea care primeste)

class Telefon:
    """Ca browserul: cheile abonarii si decriptarea (RFC 8291), ca sa verificam ce ar vedea telefonul."""

    def __init__(self, endpoint="https://fcm.googleapis.com/fcm/send/abc123"):
        self.k = ec.generate_private_key(ec.SECP256R1())
        self.auth = os.urandom(16)
        self.endpoint = endpoint
        pub = self.k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        self.p256dh = b64u(pub)

    def abonare(self):
        return {"endpoint": self.endpoint, "keys": {"p256dh": self.p256dh, "auth": b64u(self.auth)}}

    def decripteaza(self, corp: bytes) -> dict:
        def h(k, d):
            x = hmac.HMAC(k, hashes.SHA256()); x.update(d); return x.finalize()
        sare, idlen = corp[:16], corp[20]
        as_public, criptat = corp[21:21 + idlen], corp[21 + idlen:]
        secret = self.k.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_public))
        ikm = h(h(self.auth, secret), b"WebPush: info\x00" + din_b64u(self.p256dh) + as_public + b"\x01")
        prk = h(sare, ikm)
        text = AESGCM(h(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]).decrypt(
            h(prk, b"Content-Encoding: nonce\x00\x01")[:12], criptat, None)
        assert text.endswith(b"\x02")
        return json.loads(text[:-1])


class HttpFals:
    """In locul serviciului Google / Apple: noteaza cererile, raspunde 201 (sau ce ii spunem)."""

    def __init__(self):
        self.cereri: list[tuple[str, bytes, dict]] = []
        self.cod = 201

    async def post(self, url, content=b"", headers=None):
        self.cereri.append((url, content, dict(headers or {})))
        return type("R", (), {"status_code": self.cod})()


# ------------------------------------------------------------------ criptarea si semnatura

def test_criptarea_reproduce_exemplul_din_rfc_8291():
    # RFC 8291, Anexa A: aceleasi chei si aceeasi sare -> exact acelasi corp
    efemera = ec.derive_private_key(int.from_bytes(din_b64u("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), "big"),
                                    ec.SECP256R1())
    corp = cripteaza(b"When I grow up, I want to be a watermelon",
                     "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
                     "BTBZMqHH6r4Tts7J_aSIgg", _sare=din_b64u("DGv6ra1nlYgDCS1FRnbzlw"), _efemera=efemera)
    assert b64u(corp) == ("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYW"
                          "AmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj"
                          "_Qulcy4a-fN")


def test_telefonul_decripteaza_ce_trimitem():
    t = Telefon()
    corp = cripteaza(json.dumps({"titlu": "Test"}).encode(), t.p256dh, b64u(t.auth))
    assert t.decripteaza(corp) == {"titlu": "Test"}


def test_semnatura_vapid_e_valida_pentru_serviciu():
    v = Vapid(genereaza_cheie_vapid(), "mailto:admin@example.com")
    antet = v.antet("https://fcm.googleapis.com/fcm/send/abc", acum=1_000_000)
    t, k = antet.removeprefix("vapid t=").split(", k=")
    cap, corp, sem = t.split(".")
    assert json.loads(din_b64u(corp)) == {"aud": "https://fcm.googleapis.com", "exp": 1_000_000 + 12 * 3600,
                                          "sub": "mailto:admin@example.com"}
    assert json.loads(din_b64u(cap))["alg"] == "ES256" and k == v.publica
    raw = din_b64u(sem)
    publica = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), din_b64u(k))
    publica.verify(encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")),
                   f"{cap}.{corp}".encode(), ec.ECDSA(hashes.SHA256()))   # arunca daca semnatura e gresita


def test_doar_serviciile_de_notificari_cunoscute():
    t = Telefon()
    bune = ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/abc",
            "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=x"]
    for e in bune:
        assert verifica_abonament(e, t.p256dh, b64u(t.auth)) is None, e
    rele = ["http://fcm.googleapis.com/x", "https://127.0.0.1:8000/api/comenzi", "https://evil.com/push.apple.com",
            "https://push.apple.com.evil.com/x", "https://192.168.1.50/"]
    for e in rele:
        assert verifica_abonament(e, t.p256dh, b64u(t.auth)), e
    assert verifica_abonament(bune[0], "nu-e-cheie", b64u(t.auth))


def test_reminderele_sunt_o_data_la_ora_lor():
    acum = time.mktime((2026, 12, 10, 8, 5, 0, 0, 0, -1))
    azi = "2026-12-10"
    lista = [
        {"id": "a", "ora": "08:00", "data": azi, "repetare": "o_data", "facutLa": None, "amanatPana": None},
        {"id": "b", "ora": "08:00", "data": "2026-12-01", "repetare": "zilnic", "facutLa": None, "amanatPana": None},
        {"id": "c", "ora": "08:00", "data": azi, "repetare": "o_data", "alarma": False, "facutLa": None, "amanatPana": None},
        {"id": "d", "ora": "09:00", "data": azi, "repetare": "o_data", "facutLa": None, "amanatPana": None},
        {"id": "e", "ora": "08:00", "data": azi, "repetare": "o_data", "facutLa": (acum - 60) * 1000, "amanatPana": None},
        {"id": "f", "ora": "06:00", "data": azi, "repetare": "o_data", "facutLa": None, "amanatPana": None},
        {"id": "g", "ora": None, "data": azi, "repetare": "o_data", "facutLa": None, "amanatPana": None},
    ]
    trimise: set = set()
    assert [r["id"] for r in remindere_de_sunat(lista, acum, trimise)] == ["a", "b"]
    assert remindere_de_sunat(lista, acum + 30, trimise) == []                # o singura data
    assert [r["id"] for r in remindere_de_sunat(lista, acum + 3600, trimise)] == ["d"]


# ------------------------------------------------------------------ API-ul si cine primeste ce

def _mediu():
    m = Mediu(deblocat=True, vapid_privat=genereaza_cheie_vapid())
    m.http = HttpFals()
    m.nucleu.notificari._http = m.http
    return m


def _primite(m, telefon):
    return [telefon.decripteaza(c) for url, c, _ in m.http.cereri if url == telefon.endpoint]


def test_abonarea_cere_cont_de_locatar():
    m = _mediu()
    t = Telefon()
    with m.client(TELEFON) as c:
        assert c.get("/api/notificari").status_code == 401
        ana = m.antet(c, "333333")
        assert c.get("/api/notificari", headers=ana).status_code == 403            # vizitator
        assert c.post("/api/notificari/abonare", json=t.abonare(), headers=ana).status_code == 403
        maria = m.antet(c, "222222")
        r = c.get("/api/notificari", headers=maria).json()
        assert r["activ"] is True and r["cheie_publica"] and r["abonate"] == 0
        rau = {**t.abonare(), "endpoint": "https://127.0.0.1:8000/api/comenzi"}
        assert c.post("/api/notificari/abonare", json=rau, headers=maria).status_code == 422
        assert c.post("/api/notificari/abonare", json=t.abonare(), headers=maria).json()["abonate"] == 1
        assert c.post("/api/notificari/abonare", json=t.abonare(), headers=maria).json()["abonate"] == 1   # acelasi
    # cheile telefonului stau criptate in baza de date
    brut = m.db._exec("SELECT date FROM abonamente_push").fetchone()["date"]
    assert t.endpoint.encode() not in (brut if isinstance(brut, bytes) else str(brut).encode())


def test_fara_cheie_vapid_notificarile_sunt_oprite():
    m = Mediu(deblocat=True)
    with m.client(TELEFON) as c:
        maria = m.antet(c, "222222")
        assert c.get("/api/notificari", headers=maria).json()["activ"] is False
        assert c.post("/api/notificari/abonare", json=Telefon().abonare(), headers=maria).status_code == 503


def test_alerta_de_urgenta_ajunge_pe_telefon_fara_date_medicale():
    m = _mediu()
    t = Telefon()
    with m.client(TELEFON) as c:
        c.post("/api/notificari/abonare", json=t.abonare(), headers=m.antet(c, "222222"))
    with m.client(LOCAL) as c:
        assert c.post("/api/ajutor", json={"locatar_id": m.ion, "camera": "baie"}).status_code == 200
        assert asteapta(lambda: _primite(m, t))
    n = _primite(m, t)[0]
    assert n["titlu"] == "URGENTA: cerere de ajutor" and n["text"].startswith("In baie") and n["urgent"] is True
    assert "diabet" not in json.dumps(n) and "Ion" not in json.dumps(n)
    _, _, antete = m.http.cereri[0]
    assert antete["Urgency"] == "high" and antete["Content-Encoding"] == "aes128gcm"
    assert antete["Authorization"].startswith("vapid t=")


def test_chat_ajunge_la_ceilalti_nu_si_la_cel_care_scrie():
    m = _mediu()
    t_maria, t_ion = Telefon("https://fcm.googleapis.com/fcm/send/maria"), Telefon("https://web.push.apple.com/ion")
    with m.client(TELEFON) as c:
        maria, ion = m.antet(c, "222222"), m.antet(c, "111111")
        c.post("/api/notificari/abonare", json=t_maria.abonare(), headers=maria)
        c.post("/api/notificari/abonare", json=t_ion.abonare(), headers=ion)
        assert c.post("/api/mesaje", json={"text": "Ajung in 10 minute"}, headers=maria).status_code == 200
        assert asteapta(lambda: _primite(m, t_ion))
    assert _primite(m, t_ion)[0]["titlu"] == "Mesaj nou de la Maria"
    assert "Ajung" not in json.dumps(_primite(m, t_ion)[0])       # textul se vede doar in aplicatie
    assert _primite(m, t_maria) == []


def test_reminder_la_ora_lui_si_abonament_expirat_sters():
    m = _mediu()
    t = Telefon()
    with m.client(TELEFON) as c:
        c.post("/api/notificari/abonare", json=t.abonare(), headers=m.antet(c, "222222"))
    acum = time.time()
    ora = time.strftime("%H:%M", time.localtime(acum - 60))
    m.db.salveaza_remindere([{"id": "r1", "text": "Pastila", "ora": ora, "data": time.strftime("%Y-%m-%d"),
                              "repetare": "o_data", "pentru": "Ion", "discret": False, "facutLa": None, "amanatPana": None}])
    import asyncio
    assert asyncio.run(m.nucleu.notificari.verifica_remindere(acum)) == 1
    n = _primite(m, t)[0]
    assert n["titlu"] == f"Reminder la {ora}" and "Pastila" not in json.dumps(n)   # fara textul reminderului
    # serviciul spune ca telefonul s-a dezabonat (410): abonamentul se sterge
    m.http.cod = 410
    asyncio.run(m.nucleu.notificari.trimite({"titlu": "x"}, m.nucleu.notificari.abonamente()))
    assert m.nucleu.notificari.abonamente() == []


def test_notificarea_de_test_si_dezabonarea():
    m = _mediu()
    t = Telefon()
    with m.client(TELEFON) as c:
        maria = m.antet(c, "222222")
        c.post("/api/notificari/abonare", json=t.abonare(), headers=maria)
        r = c.post("/api/notificari/test", headers=maria).json()
        assert r == {"ok": True, "trimise": 1, "abonate": 1}
        assert _primite(m, t)[0]["titlu"] == "Dome: notificarile merg"
        assert c.post("/api/notificari/dezabonare", json={"endpoint": t.endpoint}, headers=maria).json()["sters"] is True
        assert c.get("/api/notificari", headers=maria).json()["abonate"] == 0
