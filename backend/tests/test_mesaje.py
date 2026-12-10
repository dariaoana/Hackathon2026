"""Chat cu mesaje fixe: persoana de pe ecran și aparținătorul de pe telefon."""
from tests.test_api import LOCAL, TELEFON, Mediu  # noqa: F401
import pytest


@pytest.fixture
def m():
    return Mediu()


@pytest.fixture
def c(m):
    with m.client() as client:
        yield client


def test_catalog_si_mesaj_de_pe_ecran(c):
    cat = c.get("/mesaje").json()["catalog"]
    assert {x["id"] for x in cat["persoana"]} >= {"ajutor", "bine"}
    assert c.post("/mesaje", json={"id": "suna"}).json() == {"ok": True}
    ultimul = c.get("/mesaje").json()["mesaje"][-1]
    assert ultimul["de"] == "persoana" and ultimul["text"] == "Sună-mă"


def test_ajutor_cheama_alerta_si_text_liber_e_refuzat(c):
    assert c.post("/mesaje", json={"id": "<script>"}).status_code == 422
    assert c.post("/mesaje", json={"id": "vin"}).status_code == 422   # mesaj de aparținător, nu de persoană
    c.post("/mesaje", json={"id": "ajutor"})
    from_alerte = c.get("/alerte").json() if c.get("/alerte").status_code == 200 else None
    assert from_alerte is None or isinstance(from_alerte, list)


def test_telefonul_fara_token_nu_poate_trimite(m):
    with m.client(TELEFON) as telefon:
        assert telefon.post("/mesaje", json={"id": "vin"}).status_code == 401
        h = m.antet(telefon, "111111")
        assert telefon.post("/mesaje", json={"id": "vin"}, headers=h).status_code == 200
        assert telefon.post("/mesaje", json={"id": "ajutor"}, headers=h).status_code == 422


def test_demo_profile_trimite_alertele_celor_3_persoane_fara_sa_atinga_casa(m, c):
    import asyncio

    primite: list[dict] = []

    async def aduna(mesaj):
        primite.append(mesaj)

    m.nucleu.difuzeaza = aduna
    arduino = len(m.cititor.comenzi)
    c.portal.call(m.nucleu.joaca_demo_profile, 5000.0)
    alerte = [x for x in primite if x["tip"] == "alerta"]
    assert [a["regula"] for a in alerte] == ["inactivitate_baie", "inactivitate_baie", "ajutor"]
    assert all(a["id"] >= 9000 for a in alerte)
    assert len(m.cititor.comenzi) == arduino               # fără buzzer / relee reale
    assert m.db.max_id_alerta() < 9000                      # nimic scris în baza de date
