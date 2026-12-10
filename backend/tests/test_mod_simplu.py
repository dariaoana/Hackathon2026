"""Modul simplu (persoane cu dizabilități): pornit de aparținător, fără PIN doar pe ecranul casei."""
from tests.test_api import LOCAL, TELEFON, Mediu, citire, sistem  # noqa: F401
import pytest


@pytest.fixture
def m():
    return Mediu()


@pytest.fixture
def c(m):
    with m.client() as client:
        yield client


def test_implicit_oprit_si_fara_pin_nu_merge_nimic(c):
    assert c.get("/setari/mod").json() == {"mod_simplu": False}
    assert c.get("/remindere").status_code == 401
    assert c.post("/comenzi", json={"comanda": "RELEU:1:ON"}).status_code == 401


def test_doar_adminul_il_porneste_si_doar_de_pe_ecranul_casei(m, c):
    assert c.post("/setari/mod", json={"mod_simplu": True}).status_code == 401
    ion = m.antet(c, "111111")
    assert c.post("/setari/mod", json={"mod_simplu": True}, headers=ion).status_code == 403
    with m.client(TELEFON) as telefon:
        maria_tel = m.antet(telefon, "222222")
        assert telefon.post("/setari/mod", json={"mod_simplu": True}, headers=maria_tel).status_code == 403
    maria = m.antet(c, "222222")
    r = c.post("/setari/mod", json={"mod_simplu": True}, headers=maria)
    assert r.status_code == 200 and r.json() == {"mod_simplu": True}
    assert c.get("/setari/mod").json() == {"mod_simplu": True}
    assert c.post("/setari/mod", json={"mod_simplu": False}, headers=maria).json() == {"mod_simplu": False}


def test_in_mod_simplu_ecranul_foloseste_butoane_si_remindere_fara_pin(m, c):
    c.post("/setari/mod", json={"mod_simplu": True}, headers=m.antet(c, "222222"))
    assert c.get("/remindere").status_code == 200
    assert c.post("/remindere", json=[]).status_code == 200
    assert c.post("/comenzi", json={"comanda": "RELEU:1:ON"}).status_code == 200
    assert c.post("/comenzi", json={"comanda": "LUMINA:LIVING:ON"}).status_code == 200


def test_in_mod_simplu_usa_si_apa_cer_in_continuare_pin(m, c):
    c.post("/setari/mod", json={"mod_simplu": True}, headers=m.antet(c, "222222"))
    for cmd in ("USA:DESCHIDE", "RELEU:4:ON", "RELEU:3:OFF", "RELEU:2:CLIPESTE"):
        assert c.post("/comenzi", json={"comanda": cmd}).status_code == 403, cmd
    assert "USA:DESCHIDE" not in m.cititor.comenzi
    # cu PIN de locatar, ușa merge ca înainte
    assert c.post("/comenzi", json={"comanda": "USA:DESCHIDE"}, headers=m.antet(c, "111111")).status_code == 200


def test_telefonul_nu_primeste_nimic_fara_pin_nici_in_mod_simplu(m, c):
    c.post("/setari/mod", json={"mod_simplu": True}, headers=m.antet(c, "222222"))
    with m.client(TELEFON) as telefon:
        assert telefon.get("/remindere").status_code in (401, 403)
        assert telefon.post("/comenzi", json={"comanda": "RELEU:1:ON"}).status_code in (401, 403)


def test_modul_ramane_dupa_repornire(m, c):
    c.post("/setari/mod", json={"mod_simplu": True}, headers=m.antet(c, "222222"))
    assert m.db.mod_simplu() is True


def test_sunt_bine_fara_pin_doar_in_mod_simplu(m, c):
    m.injecteaza(c, citire("bucatarie", gaz=900))
    alerte = c.get("/alerte", headers={"Authorization": f"Bearer {c.post('/auth/dispozitiv').json()['token']}"}).json()
    aid = alerte[0]["id"] if isinstance(alerte, list) else alerte["alerte"][0]["id"]
    # „Sunt bine” pe ecranul casei merge fără PIN în orice mod (cine apasă e lângă ecran, în casă);
    # prin Tailscale (telefon) cere un cont
    assert c.post(f"/alerte/{aid}/confirma", headers={"X-Forwarded-For": "100.64.0.7"}).status_code == 401
    assert c.post(f"/alerte/{aid}/confirma").status_code in (200, 409)
    c.post("/setari/mod", json={"mod_simplu": True}, headers=m.antet(c, "222222"))
    assert c.post(f"/alerte/{aid}/confirma").status_code == 200
