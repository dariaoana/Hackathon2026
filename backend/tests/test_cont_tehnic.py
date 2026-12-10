"""Cartela „de casă”: deschide ușa, dar contul tehnic nu apare în listă, pe plan sau în reguli."""
import pytest

from app.db import CONT_TEHNIC
from tests.test_api import Mediu, asteapta, rfid  # noqa: F401


@pytest.fixture
def m():
    return Mediu()


@pytest.fixture
def c(m):
    with m.client() as client:
        yield client


def cont_tehnic(m):
    lid = m.db.adauga_locatar("Cartela casa", "locatar", categorii=[CONT_TEHNIC])
    m.db.adauga_cartela(lid, "136F9BFA")
    m.nucleu.locatari_schimbati()
    return lid


def test_cartela_de_casa_deschide_usa(m, c):
    cont_tehnic(m)
    m.injecteaza(c, rfid("136F9BFA"))
    assert asteapta(lambda: "USA:DESCHIDE" in m.cititor.comenzi)
    assert any(i["rezultat"] == "permis" for i in m.db.jurnal())


def test_nu_apare_in_lista_de_persoane(m, c):
    lid = cont_tehnic(m)
    assert lid not in [l["id"] for l in c.get("/locatari", headers=m.antet(c, "222222")).json()]
    assert lid in [l["id"] for l in m.db.lista_locatari(cu_tehnice=True)]


def test_nu_apare_pe_plan_si_nu_conteaza_ca_adult(m, c):
    lid = cont_tehnic(m)
    m.injecteaza(c, rfid("136F9BFA"))
    assert asteapta(lambda: "USA:DESCHIDE" in m.cititor.comenzi)
    assert lid not in m.nucleu.motor.pozitii()
    assert lid not in m.nucleu._nume
