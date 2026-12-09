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
    casa.comanda("RELEU:2:ON")
    ev = ruleaza(casa, 16)
    assert "CURENT_OFF" in nume(ev)
    assert casa.curent == 0 and not casa.relee[2]
    assert casa.comanda("RELEU:2:ON") == {"tip": "ack", "cmd": "RELEU:2:ON", "ok": 0, "motiv": "standby", "sursa": "pi"}
    assert casa.comanda("RELEU:1:ON")["ok"] == 1  # ventilatorul merge pe baterie

    baterie_inainte = casa.baterie
    ev = ruleaza(casa, 30)
    assert casa.baterie < baterie_inainte
    assert "CURENT_ON" in nume(ev)

    raport = casa.raport_jurnal()
    assert [i["ev"] for i in raport["intrari"]] == ["CURENT_OFF", "CURENT_ON"]
    assert raport["ultima_pauza_s"] == 30 and raport["incidente_pauza"] == 0 and not raport["pauza_in_curs"]

    assert casa.comanda("LOG:STERGE")["ok"] == 1
    assert casa.raport_jurnal()["intrari"] == [] and casa.raport_jurnal()["incidente_pauza"] == -1


def test_ventilatorul_nu_se_opreste_in_alarma():
    casa = Casa("gaz", seed=1)
    ruleaza(casa, 35)
    assert casa.alarma_gaz
    assert casa.comanda("RELEU:1:OFF")["motiv"] == "alarma_locala_activa"


def test_demo_contine_toti_pasii():
    casa = Casa("demo", seed=1)
    ev = nume(ruleaza(casa, 130))
    for asteptat in ("SONERIE", "ALARMA_GAZ", "ALARMA_GAZ_OPRITA", "CURENT_OFF", "CURENT_ON"):
        assert asteptat in ev


@pytest.mark.parametrize("cmd,ok,motiv", [
    ("BUZZER:ON", 1, None),
    ("RELEU:2:ON", 1, None),
    ("RELEU:2:CLIPESTE", 1, None),
    ("RELEU:1:CLIPESTE", 0, "format"),
    ("RELEU:3:OFF", 0, "rezervat"),
    ("RELEU:9:ON", 0, "releu_inexistent"),
    ("RELEU:x:ON", 0, "releu_inexistent"),
    ("USA:DESCHIDE", 1, None),
    ("LUMINA:INTRARE:ON", 1, None),
    ("CEVA", 0, "necunoscuta"),
    ("BUZZER:POATE", 0, "format"),
])
def test_comenzi(cmd, ok, motiv):
    ack = Casa("normal").comanda(cmd)
    assert ack["ok"] == ok and ack.get("motiv") == motiv and ack["sursa"] == "pi"


@pytest.mark.parametrize("cmd", ["HEARTBEAT", "STARE", "LOG:CITESTE"])
def test_comenzi_fara_ack(cmd):
    assert Casa("normal").comanda(cmd) is None


def test_usa_se_inchide_singura():
    casa = Casa("normal")
    casa.comanda("USA:DESCHIDE")
    assert casa.usa_deschisa
    ruleaza(casa, 6)
    assert not casa.usa_deschisa
