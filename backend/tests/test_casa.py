import pytest

from simulator.casa import CAMERE, PRAG_GAZ, SCENARII, Casa


def ruleaza(casa: Casa, secunde: float, dt: float = 1.0) -> list[dict]:
    evenimente = []
    for _ in range(int(secunde / dt)):
        evenimente += casa.pas(dt)
    return evenimente


def nume(evenimente):
    return [e["ev"] for e in evenimente]


@pytest.mark.parametrize("scenariu", list(SCENARII))
def test_citirile_au_formatul_din_protocol(scenariu):
    casa = Casa(scenariu, seed=1)
    ruleaza(casa, 5)
    for camera in CAMERE:
        c = casa.citire(camera)
        assert list(c) == ["camera", "t", "h", "gaz", "co", "aer", "flacara", "pir", "apa", "pat", "curent"]
        assert 0 <= c["gaz"] <= 1023


def test_scenariu_necunoscut():
    with pytest.raises(ValueError):
        Casa("nu-exista")


def test_alarma_gaz_porneste_local_si_se_opreste():
    casa = Casa("gaz", seed=1)
    ev = ruleaza(casa, 35)
    assert "ALARMA_GAZ" in nume(ev)
    assert casa.alarma_gaz and casa.buzzer and casa.relee[1]  # ventilatorul
    ev = ruleaza(casa, 25)
    assert "ALARMA_GAZ_OPRITA" in nume(ev)
    assert not casa.buzzer and not casa.relee[1]


def test_alarma_gaz_o_singura_data_per_episod():
    casa = Casa("gaz", seed=1)
    assert nume(ruleaza(casa, 60)).count("ALARMA_GAZ") == 1


def test_cadere_persoana_nemiscata_in_baie():
    casa = Casa("cadere", seed=1)
    ruleaza(casa, 20)
    assert casa.stare.persoana == "baie"
    assert casa.citire("baie")["pir"] == 0


def test_pana_de_curent_jurnal_si_relee():
    casa = Casa("pana_curent", seed=1)
    casa.comanda("RELEU:3:ON")
    ev = ruleaza(casa, 16)
    assert "CURENT_OFF" in nume(ev)
    assert casa.curent == 0 and not casa.relee[3]
    assert casa.comanda("RELEU:3:ON")["ok"] == 0  # neesențial, blocat pe baterie
    assert casa.comanda("RELEU:1:ON")["ok"] == 1  # ventilatorul merge

    baterie_inainte = casa.baterie
    ev = ruleaza(casa, 30)
    assert casa.baterie < baterie_inainte
    assert "CURENT_ON" in nume(ev)

    log = casa.comanda("LOG:CITESTE")
    assert log["tip"] == "log"
    assert [i["ev"] for i in log["intrari"]] == ["CURENT_OFF", "CURENT_ON"]
    assert log["intrari"][-1]["s"] == 30
    assert log["incidente"] == 0

    casa.comanda("LOG:STERGE")
    assert casa.comanda("LOG:CITESTE")["intrari"] == []


def test_demo_contine_toti_pasii():
    casa = Casa("demo", seed=1)
    ev = nume(ruleaza(casa, 130))
    for asteptat in ("SONERIE", "ALARMA_GAZ", "ALARMA_GAZ_OPRITA", "CURENT_OFF", "CURENT_ON"):
        assert asteptat in ev


@pytest.mark.parametrize("cmd,ok", [
    ("HEARTBEAT", 1),
    ("BUZZER:ON", 1),
    ("buzzer:off", 1),
    ("RELEU:2:ON", 1),
    ("RELEU:9:ON", 0),
    ("RELEU:x:ON", 0),
    ("USA:DESCHIDE", 1),
    ("CEVA", 0),
    ("BUZZER:POATE", 0),
])
def test_comenzi(cmd, ok):
    assert Casa("normal").comanda(cmd)["ok"] == ok


def test_usa_se_inchide_singura():
    casa = Casa("normal")
    casa.comanda("USA:DESCHIDE")
    assert casa.usa_deschisa
    ruleaza(casa, 6)
    assert not casa.usa_deschisa
