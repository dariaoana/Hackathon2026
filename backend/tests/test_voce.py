"""Comenzi vocale: se testeaza doar logica (text -> actiune), fara Vosk si fara microfon."""
import pytest

import json

from app.voce import FRAZE, Decident, ModelVosk, SesiuneVoce, interpreteaza


@pytest.mark.parametrize("text,actiune", [
    ("aprinde lumina", "lumina_on"),
    ("Aprinde luminile", "lumina_on"),
    ("stinge lumina", "lumina_off"),
    ("pornește ventilatorul", "ventilator_on"),
    ("oprește ventilatorul", "ventilator_off"),
    ("sunt bine", "bine"),
    ("ajutor", "ajutor"),
    ("", None),
    ("[unk]", None),
    ("aprinde si stinge lumina", None),     # contradictoriu: nu ghicim
    ("deschide usa", None),                  # usa nu se comanda cu vocea
    ("inchide gazul", None),
])
def test_interpreteaza(text, actiune):
    assert interpreteaza(text) == actiune


def test_gramatica_nu_cuprinde_usa_sau_gaz():
    toate = " ".join(FRAZE)
    assert "usa" not in toate and "gaz" not in toate and "valva" not in toate


def test_ajutor_cere_doua_rostiri():
    t = [0.0]
    d = Decident(ceas=lambda: t[0])
    assert d.decide("ajutor") is None            # prima data: asteptam confirmarea
    t[0] = 3.0
    assert d.decide("ajutor") == "ajutor"        # a doua oara, in 6 s
    t[0] = 20.0
    assert d.decide("ajutor") is None            # a trecut mult timp: iar de la capat


def test_ajutor_rostit_dublu_dintr_odata():
    d = Decident(ceas=lambda: 0.0)
    assert d.decide("ajutor ajutor") == "ajutor"


def test_ajutor_prea_tarziu_nu_conteaza():
    t = [0.0]
    d = Decident(ceas=lambda: t[0])
    d.decide("ajutor")
    t[0] = 10.0
    assert d.decide("ajutor") is None


def test_aceeasi_comanda_nu_se_repeta_imediat():
    t = [0.0]
    d = Decident(ceas=lambda: t[0])
    assert d.decide("aprinde lumina") == "lumina_on"
    t[0] = 1.0
    assert d.decide("aprinde lumina") is None
    t[0] = 5.0
    assert d.decide("aprinde lumina") == "lumina_on"
    assert d.decide("stinge lumina") == "lumina_off"   # alta comanda: merge


def test_fara_model_nu_e_disponibil(tmp_path):
    assert ModelVosk("").disponibil() is False
    assert ModelVosk(str(tmp_path / "nu_exista")).disponibil() is False


class RecunoscatorFals:
    """In loc de Vosk: de fiecare bloc de sunet „aude” urmatorul text din lista."""
    def __init__(self, texte):
        self.texte = list(texte)
        self._ultim = ""

    def AcceptWaveform(self, pcm):
        self._ultim = self.texte.pop(0) if self.texte else ""
        return True

    def Result(self):
        return json.dumps({"text": self._ultim})


def test_sesiunea_de_voce_da_actiuni_si_cere_ajutor_de_doua_ori():
    t = [0.0]
    s = SesiuneVoce(RecunoscatorFals(["aprinde lumina", "", "ajutor", "ajutor"]), Decident(ceas=lambda: t[0]))
    assert s.proceseaza(b"\0\0") == "lumina_on"
    assert s.proceseaza(b"\0\0") is None
    assert s.proceseaza(b"\0\0") is None            # prima data „ajutor”
    t[0] = 2.0
    assert s.proceseaza(b"\0\0") == "ajutor"        # a doua, in 6 s
