import socket
import threading

import pytest

from app.protocol import formeaza_linie
from app.serial_arduino import CititorSerial, UrmaritorSeq
from tests.ajutoare import ArduinoInFundal, asteapta, port_liber


def linie(seq: int, **extra) -> bytes:
    return (formeaza_linie({"seq": seq, **extra}) + "\r\n").encode()


def cititor_rapid(url: str = "socket://127.0.0.1:1", **kwargs) -> CititorSerial:
    implicit = dict(timeout_citire=0.05, tacere_maxima=1.0, interval_heartbeat=0, pauza_min=0.05, pauza_max=0.2,
                    pauza_dupa_deschidere=0.05)
    return CititorSerial(url, **{**implicit, **kwargs})


# ---------------------------------------------------------------- seq

@pytest.mark.parametrize("secventa,rezultat_final,lipsa", [
    ([1, 2], "ok", 0),
    ([1, 4], "pierdute", 2),
    ([65535, 0], "ok", 0),          # uint16 revine la 0
    ([65534, 1], "pierdute", 2),     # 65535 si 0 lipsesc
    ([5, 5], "duplicat", 0),
    ([5000, 3], "resincronizare", 0),  # Arduino resetat
])
def test_urmaritor_seq(secventa, rezultat_final, lipsa):
    u = UrmaritorSeq()
    for s in secventa[:-1]:
        u.verifica(s)
    assert u.verifica(secventa[-1]) == (rezultat_final, lipsa)


def test_dupa_reset_primul_seq_e_acceptat():
    u = UrmaritorSeq()
    u.verifica(100)
    u.reseteaza()
    assert u.verifica(1) == ("ok", 0)


# ---------------------------------------------------------------- procesare fara I/O

def test_linie_venita_in_bucati():
    c = cititor_rapid()
    date = linie(1, camera="baie") + linie(2, camera="hol")
    mesaje = []
    for i in range(0, len(date), 7):  # bucati de cate 7 octeti, ca pe serial
        mesaje += c.proceseaza_date(date[i:i + 7])
    assert [m["camera"] for m in mesaje] == ["baie", "hol"]
    assert c.stat.primite == 2


def test_invalide_numarate_pe_tipuri():
    c = cititor_rapid()
    stricata = linie(2, gaz=180).replace(b"180", b"980")
    c.proceseaza_date(linie(1) + stricata + b"gunoi\r\n" + b"\r\n" + linie(3))
    assert c.stat.primite == 2
    assert c.stat.invalide == {"crc_invalid": 1, "fara_crc": 1}
    assert c.stat.pierdute == 1  # seq 2 a fost aruncat -> lipseste


def test_fara_seq_e_invalid():
    c = cititor_rapid()
    c.proceseaza_date((formeaza_linie({"camera": "hol"}) + "\n").encode())
    assert c.stat.invalide["fara_seq"] == 1


def test_duplicat_ignorat():
    c = cititor_rapid()
    assert len(c.proceseaza_date(linie(1) + linie(1) + linie(2))) == 2
    assert c.stat.duplicate == 1


def test_linie_prea_lunga_nu_umple_memoria():
    c = cititor_rapid()
    c.proceseaza_date(b"x" * 5000)
    assert c.stat.invalide["prea_lunga"] == 1
    assert len(c.proceseaza_date(linie(1))) == 1


def test_comanda_invalida_refuzata():
    c = cititor_rapid()
    # "U\u0219A" = litera cu virgula, scrisa ca escape: o comanda cu caractere non-ASCII e refuzata
    for gresita in ("", "BUZZER:ON\nRELEU:1:ON", "U\u0219A"):
        with pytest.raises(ValueError):
            c.trimite_comanda(gresita)
    assert c.trimite_comanda("HEARTBEAT") is False  # neconectat


# ---------------------------------------------------------------- cu Arduino-ul fals

def test_primeste_date_de_la_arduino_fals():
    a = ArduinoInFundal()
    primite = []
    c = cititor_rapid(a.url, la_mesaj=primite.append)
    c.porneste()
    try:
        assert asteapta(lambda: len(primite) >= 20)
        assert c.conectat
        assert c.stat.pierdute == 0 and not c.stat.invalide
        assert {"hol", "baie"} <= {m.get("camera") for m in primite}
    finally:
        c.opreste()
        a.opreste()


def test_asteapta_resetarea_apoi_cere_stare():
    """Deschiderea portului reseteaza Arduino: 2 s fara comenzi, apoi STARE (config + camere + sistem)."""
    a = ArduinoInFundal(interval=10)  # citirile periodice nu vin in timpul testului
    primite, conectari = [], []
    c = cititor_rapid(a.url, la_mesaj=primite.append, pauza_dupa_deschidere=0.3, tacere_maxima=30)
    c.la_conectare = lambda: conectari.append(1)
    c.porneste()
    try:
        assert asteapta(lambda: c._port is not None)
        assert not c.conectat and c.trimite_comanda("BUZZER:ON") is False  # inca in cele 2 s
        assert asteapta(lambda: c.conectat and conectari == [1])
        assert asteapta(lambda: sum(m.get("tip") == "config" for m in primite) >= 2)  # la pornire + STARE
        assert primite[0]["tip"] == "pornire" and primite[0]["seq"] == 0
        assert c.stat.resincronizari == 0 and c.stat.pierdute == 0
    finally:
        c.opreste()
        a.opreste()


def test_pornire_nu_e_mesaje_pierdute():
    c = cititor_rapid()
    c.proceseaza_date(linie(500) + linie(0, tip="pornire") + linie(1))
    assert c.stat.primite == 3 and c.stat.pierdute == 0 and c.stat.resincronizari == 0


def test_tacere_implicita_45s():
    assert CititorSerial("socket://x:1").tacere_maxima >= 45  # pe baterie, in modul critic, vin mesaje la 30 s


def test_comanda_primeste_ack():
    a = ArduinoInFundal()
    primite = []
    c = cititor_rapid(a.url, la_mesaj=primite.append)
    c.porneste()
    try:
        assert asteapta(lambda: c.conectat)
        assert c.trimite_comanda("BUZZER:ON")
        assert asteapta(lambda: any(m.get("cmd") == "BUZZER:ON" and m["ok"] == 1 and m["sursa"] == "pi"
                                    for m in primite))
        assert a.arduino.casa.buzzer
    finally:
        c.opreste()
        a.opreste()


def test_heartbeat_periodic():
    a = ArduinoInFundal()
    c = cititor_rapid(a.url, interval_heartbeat=0.1)
    c.porneste()
    try:
        assert asteapta(lambda: a.arduino.heartbeaturi >= 3)  # HEARTBEAT nu are ack
    finally:
        c.opreste()
        a.opreste()


def test_numara_mesajele_pierdute_si_corupte():
    a = ArduinoInFundal(p_corupt=0.1, p_pierdut=0.1)
    c = cititor_rapid(a.url)
    c.porneste()
    try:
        assert asteapta(lambda: c.stat.primite >= 100, timeout=10)
        assert c.stat.pierdute > 0
        assert c.stat.invalide["crc_invalid"] > 0
    finally:
        c.opreste()
        a.opreste()


def test_reconectare_dupa_scoaterea_cablului():
    port = port_liber()
    a = ArduinoInFundal(port=port)
    c = cititor_rapid(a.url)
    c.porneste()
    try:
        assert asteapta(lambda: c.stat.primite > 5)
        a.opreste()  # „scoatem cablul”
        assert asteapta(lambda: not c.conectat)

        a = ArduinoInFundal(port=port)  # „il punem la loc”
        primite_inainte = c.stat.primite
        assert asteapta(lambda: c.stat.conectari == 2 and c.stat.primite > primite_inainte + 5)
        assert c.stat.deconectari >= 1
    finally:
        c.opreste()
        a.opreste()


def test_reconectare_cand_arduino_tace():
    """Portul ramane deschis, dar nu vine nimic (Arduino blocat)."""
    server = socket.socket()
    server.bind(("127.0.0.1", 0))
    server.listen()
    conexiuni = []

    def accepta():
        while True:
            try:
                conexiuni.append(server.accept()[0])
            except OSError:
                return

    threading.Thread(target=accepta, daemon=True).start()
    c = cititor_rapid(f"socket://127.0.0.1:{server.getsockname()[1]}", tacere_maxima=0.3)
    c.porneste()
    try:
        assert asteapta(lambda: c.stat.tacere >= 1 and c.stat.conectari >= 2)
    finally:
        c.opreste()
        server.close()
        for s in conexiuni:
            s.close()


def test_se_reconecteaza_singur_daca_arduino_porneste_mai_tarziu():
    port = port_liber()
    c = cititor_rapid(f"socket://127.0.0.1:{port}")
    c.porneste()
    try:
        assert asteapta(lambda: not c.conectat, timeout=0.5)
        a = ArduinoInFundal(port=port)
        assert asteapta(lambda: c.stat.primite > 5)
        a.opreste()
    finally:
        c.opreste()
