"""Conectarea cu amprenta (WebAuthn) de pe telefon: deploy/acces.py + POST /intern/auth/amprenta.

Telefonul e simulat cu o cheie P-256, semnand exact ca senzorul de amprenta al unui telefon.
"""
import base64
import hashlib
import json
import os
import struct
import sys
import time
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "deploy"))

RP = "casa.exemplu.ts.net"
ORIGINE = f"https://{RP}"


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def cbor_cheie(cheie: ec.EllipticCurvePrivateKey) -> bytes:
    """Cheia publica in formatul COSE (EC2, P-256, ES256), cum o trimite telefonul."""
    nr = cheie.public_key().public_numbers()
    x, y = nr.x.to_bytes(32, "big"), nr.y.to_bytes(32, "big")
    return (bytes([0xA5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]) + x + bytes([0x22, 0x58, 0x20]) + y)


class Telefon:
    def __init__(self):
        self.cheie = ec.generate_private_key(ec.SECP256R1())
        self.cred_id = os.urandom(16)
        self.contor = 0

    def semneaza(self, provocare: str, uv: bool = True, origine: str = ORIGINE, rp: str = RP) -> dict:
        self.contor += 1
        client = json.dumps({"type": "webauthn.get", "challenge": provocare, "origin": origine}).encode()
        flags = 0x01 | (0x04 if uv else 0)
        auth = hashlib.sha256(rp.encode()).digest() + bytes([flags]) + struct.pack(">I", self.contor)
        semn = self.cheie.sign(auth + hashlib.sha256(client).digest(), ec.ECDSA(hashes.SHA256()))
        return {"id": b64u(self.cred_id), "response": {"clientDataJSON": b64u(client),
                                                       "authenticatorData": b64u(auth), "signature": b64u(semn)}}


@pytest.fixture
def acces(tmp_path, monkeypatch):
    monkeypatch.setenv("ACCES_DB", str(tmp_path / "casa.db"))
    import importlib
    import acces as modul
    modul = importlib.reload(modul)
    persoane = [{"id": 1, "nume": "Ion", "rol": "locatar", "date_blocate": False}]
    monkeypatch.setattr(modul, "persoane", lambda: persoane)
    return modul


@pytest.fixture
def telefon(acces):
    t = Telefon()
    with acces._db() as con:
        con.execute("CREATE TABLE IF NOT EXISTS locatari (id INTEGER PRIMARY KEY)")
        con.execute("INSERT INTO locatari (id) VALUES (1)")
        con.execute("INSERT INTO chei_biometrice (locatar_id, credential_id, cheie_publica, contor, creat_la) "
                    "VALUES (1, ?, ?, 0, ?)", (b64u(t.cred_id), cbor_cheie(t.cheie), time.time()))
    return t


def test_conectare_cu_amprenta(acces, telefon):
    a = acces.Acces()
    provocare = a.login_start(RP)["publicKey"]["challenge"]
    assert a.login_final(telefon.semneaza(provocare), ORIGINE) == {"locatar_id": 1, "nume": "Ion", "rol": "locatar"}


def test_amprenta_de_login_nu_deschide_usa_si_invers(acces, telefon):
    a = acces.Acces()
    provocare = a.login_start(RP)["publicKey"]["challenge"]
    with pytest.raises(acces.EroareAcces):
        a.usa_final(telefon.semneaza(provocare), ORIGINE)
    provocare = a.usa_start(RP)["publicKey"]["challenge"]
    with pytest.raises(acces.EroareAcces):
        a.login_final(telefon.semneaza(provocare), ORIGINE)


def test_amprenta_respinsa(acces, telefon):
    a = acces.Acces()
    # fara amprenta (doar telefon deblocat): refuzat
    with pytest.raises(acces.EroareAcces, match="Amprenta"):
        a.login_final(telefon.semneaza(a.login_start(RP)["publicKey"]["challenge"], uv=False), ORIGINE)
    # pagina falsa (alt site) care cere semnatura
    with pytest.raises(acces.EroareAcces, match="origine"):
        a.login_final(telefon.semneaza(a.login_start(RP)["publicKey"]["challenge"], origine="https://rau.ro"), ORIGINE)
    # alt telefon, neinregistrat
    with pytest.raises(acces.EroareAcces, match="inregistrata"):
        a.login_final(Telefon().semneaza(a.login_start(RP)["publicKey"]["challenge"]), ORIGINE)
    # aceeasi provocare folosita de doua ori (replay)
    provocare = a.login_start(RP)["publicKey"]["challenge"]
    raspuns = telefon.semneaza(provocare)
    a.login_final(raspuns, ORIGINE)
    with pytest.raises(acces.EroareAcces, match="expirat"):
        a.login_final(raspuns, ORIGINE)
    # semnatura falsificata
    provocare = a.login_start(RP)["publicKey"]["challenge"]
    raspuns = telefon.semneaza(provocare)
    raspuns["response"]["signature"] = b64u(Telefon().cheie.sign(b"x", ec.ECDSA(hashes.SHA256())))
    with pytest.raises(acces.EroareAcces, match="Semnatura"):
        a.login_final(raspuns, ORIGINE)


# ---------------------------------------------------------------- backend: token-ul dupa amprenta

from tests.test_api import INTERN, LOCAL, PROXY, TELEFON, Mediu  # noqa: E402


def test_backend_da_token_dupa_amprenta_doar_puntii():
    m = Mediu()
    with m.client(LOCAL) as c:
        assert c.post("/intern/auth/amprenta", json={"id": m.ion}).status_code == 403          # fara cheia interna
        assert c.post("/intern/auth/amprenta", json={"id": m.ion}, headers={**INTERN, **PROXY}).status_code == 403
        c.app.state.santinela.deblocheaza("100.64.0.7")   # incercarea prin proxy a blocat telefonul (corect)
        assert c.post("/intern/auth/amprenta", json={"id": 999}, headers=INTERN).status_code == 404
        r = c.post("/intern/auth/amprenta", json={"id": m.ion}, headers=INTERN)
        assert r.status_code == 200 and r.json()["rol"] == "locatar" and r.json()["expira_in"] == 15 * 60
        token = r.json()["token"]
        jurnal = c.get("/api/jurnal-acces", headers=m.antet(c, "222222")).json()["intrari"]
        assert any(i["actiune"] == "LOGIN AMPRENTA (telefon)" for i in jurnal)
    with m.client(TELEFON) as t:                                   # pe telefon: aceleasi reguli ca la PIN
        h = {"Authorization": f"Bearer {token}"}
        assert t.post("/api/comenzi", json={"comanda": "LUMINA:BAIE:ON"}, headers=h).status_code == 200
        assert t.get(f"/api/locatari/{m.ion}", headers=h).status_code == 403
