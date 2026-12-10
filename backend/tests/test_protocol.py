import pytest

from app.protocol import EroareProtocol, crc8, formeaza_linie, parseaza_linie


def test_crc8_valoare_de_verificare():
    # Valoarea standard pentru CRC-8/SMBUS; Arduino trebuie sa dea acelasi rezultat.
    assert crc8(b"123456789") == 0xF4


def test_crc8_gol():
    assert crc8(b"") == 0x00


def test_dus_intors():
    mesaj = {"seq": 152, "camera": "baie", "t": 23.4, "gaz": 180, "curent": 1}
    assert parseaza_linie(formeaza_linie(mesaj)) == mesaj


def test_crc_mereu_doua_cifre_hex():
    # Capcana Serial.print(crc, HEX) pe Arduino: "7" in loc de "07"
    for i in range(300):
        crc = formeaza_linie({"seq": i}).rsplit("*", 1)[1]
        assert len(crc) == 2 and crc == crc.upper()


def test_accepta_terminator_crlf_si_hex_mic():
    text, crc = formeaza_linie({"seq": 1}).rsplit("*", 1)
    assert parseaza_linie(f"{text}*{crc.lower()}\r\n") == {"seq": 1}


def test_respinge_crc_gresit():
    linie = formeaza_linie({"seq": 1, "gaz": 180})
    stricata = linie.replace("180", "980")
    with pytest.raises(EroareProtocol) as e:
        parseaza_linie(stricata)
    assert e.value.motiv == "crc_invalid"


@pytest.mark.parametrize("linie,motiv", [
    ('{"seq":1}', "fara_crc"),
    ('{"seq":1}*ZZ', "crc_invalid"),
    ('{"seq":1}*7', "crc_invalid"),
    ("", "fara_crc"),
])
def test_linii_invalide(linie, motiv):
    with pytest.raises(EroareProtocol) as e:
        parseaza_linie(linie)
    assert e.value.motiv == motiv


def test_json_invalid_cu_crc_corect():
    text = '{"seq":1,'
    with pytest.raises(EroareProtocol) as e:
        parseaza_linie(f"{text}*{crc8(text.encode()):02X}")
    assert e.value.motiv == "json_invalid"
