"""Cheia fizica: criptarea tuturor datelor, stick-ul, migrarea datelor vechi."""
import json
import sqlite3

import pytest
from cryptography.fernet import Fernet

from app.db import MESAJ_BLOCAT, BazaDate
from app.seif import (
    NUME_FISIER_STICK, DateBlocate, EroareCriptare, EroareStick, Seif, citeste_fisier_stick,
    continut_fisier_stick, genereaza_pereche, genereaza_secret_pi,
)
from app.stick import PazaStick
from tests import chei

SECRETE = (b"Ion", b"diabet", b"metformin", b"varstnic", b"+40700", b"Maria", b"LOGIN", b"812",
           b"Gaz detectat", b"0.125", b"enalapril")


def umple(db: BazaDate) -> int:
    lid = db.adauga_locatar("Ion", "locatar", pin="123456", categorii=["varstnic"], varsta=78,
                            date_medicale={"afectiuni": ["diabet"], "medicatie": ["metformin"]},
                            contact_urgenta={"nume": "Maria", "telefon": "+40700000000"})
    db.salveaza_fata(lid, [0.125, -0.5])
    db.salveaza_citire({"camera": "bucatarie", "t": 21.5, "gaz": 812})
    db.salveaza_alerta({"id": 1, "nivel": "urgenta", "regula": "gaz", "camera": "bucatarie",
                        "locatar_id": lid, "mesaj": "Gaz detectat in bucatarie, Ion e acasa"})
    db.adauga_jurnal("Ion (#1)", "LOGIN PIN", "permis")
    db.salveaza_remindere([{"text": "enalapril", "ora": "08:00"}])
    return lid


@pytest.fixture
def cale(tmp_path):
    return tmp_path / "casa.db"


# ---------------------------------------------------------------- pe disc nu e nimic in clar

def test_nicio_data_personala_in_clar_pe_disc(cale):
    db = BazaDate(cale, chei.seif(), secret_pin="s")
    umple(db)
    db.checkpoint()
    db.inchide()
    brut = cale.read_bytes()
    for secret in SECRETE:
        assert secret not in brut, secret
    for secret in ("Ion".encode("utf-16-le"),):
        assert secret not in brut


def test_valorile_se_citesc_inapoi_cu_stick(cale):
    db = BazaDate(cale, chei.seif(), secret_pin="s")
    lid = umple(db)
    ion = db.locatar(lid, cu_date_sensibile=True)
    assert ion["nume"] == "Ion" and ion["categorii"] == ["varstnic"] and ion["varsta"] == 78
    assert ion["date_medicale"]["medicatie"] == ["metformin"]
    assert db.lista_alerte()[0]["mesaj"].startswith("Gaz detectat")
    assert db.jurnal()[0]["actiune"] == "LOGIN PIN"
    assert db.remindere()[0]["text"] == "enalapril"
    assert db.istoric("bucatarie", 0)[0]["gaz"] == 812
    assert db.verifica_jurnal() == (True, None)


# ---------------------------------------------------------------- fara stick

def test_fara_stick_casa_scrie_dar_nu_citeste(cale):
    db = BazaDate(cale, chei.seif(deblocat=False), secret_pin="s")
    lid = umple(db)                                       # siguranta merge: totul se scrie
    assert db.lista_locatari()[0]["nume"] == f"Locatar #{lid}"
    assert db.lista_locatari()[0]["categorii"] == [] and db.lista_locatari()[0]["date_blocate"]
    assert db.lista_alerte()[0]["mesaj"] == MESAJ_BLOCAT
    assert db.gaseste_dupa_pin("123456")["id"] == lid       # PIN-ul merge (butoanele merg)
    assert db.toate_fetele() == []                        # recunoasterea faciala e oprita
    for citire in (lambda: db.locatar(lid, cu_date_sensibile=True), db.jurnal, db.remindere,
                   lambda: db.istoric("bucatarie", 0), db.verifica_jurnal):
        with pytest.raises(DateBlocate):
            citire()
    # stick-ul revine: tot ce s-a scris intre timp se citeste
    db.seif.deblocheaza(chei.PRIVATA)
    assert db.locatar(lid, cu_date_sensibile=True)["date_medicale"]["afectiuni"] == ["diabet"]
    assert db.verifica_jurnal() == (True, None)


def test_stick_scos_sterge_cheile_din_memorie(cale):
    db = BazaDate(cale, chei.seif(), secret_pin="s")
    umple(db)
    assert db.remindere()
    db.seif.blocheaza()
    with pytest.raises(DateBlocate):
        db.remindere()
    db.salveaza_remindere([{"text": "scris fara stick"}])   # cheie de date noua
    db.seif.deblocheaza(chei.PRIVATA)
    assert db.remindere() == [{"text": "scris fara stick"}]
    assert sqlite3.connect(cale).execute("SELECT COUNT(*) FROM chei_date").fetchone()[0] == 2


def test_alt_stick_nu_deschide_seiful():
    alta, _ = genereaza_pereche()
    with pytest.raises(EroareStick):
        chei.seif(deblocat=False).deblocheaza(alta)


def test_valoare_mutata_in_alta_coloana_nu_se_decripteaza(cale):
    db = BazaDate(cale, chei.seif(), secret_pin="s")
    lid = umple(db)
    con = sqlite3.connect(cale)
    medical = con.execute("SELECT date_medicale FROM locatari").fetchone()[0]
    con.execute("UPDATE locatari SET contact_urgenta = ?", (medical,))
    con.commit()
    with pytest.raises(EroareCriptare):
        db.locatar(lid, cu_date_sensibile=True)


def test_jurnal_modificat_se_vede(cale):
    db = BazaDate(cale, chei.seif(), secret_pin="s")
    db.adauga_jurnal("Ion", "USA:DESCHIDE", "refuzat (rol vizitator)")
    db.adauga_jurnal("Ion", "LOGIN PIN", "permis")
    con = sqlite3.connect(cale)
    # „refuzat” devine „permis”: valoarea criptata e copiata din alta intrare, nu falsificata
    alt = con.execute("SELECT rezultat FROM jurnal_acces WHERE id = 2").fetchone()[0]
    con.execute("UPDATE jurnal_acces SET rezultat = ? WHERE id = 1", (alt,))
    con.commit()
    assert db.verifica_jurnal() == (False, 1)


# ---------------------------------------------------------------- migrarea datelor de dinainte de stick

def test_datele_vechi_se_cripteaza_la_pornire(cale):
    fernet_key = Fernet.generate_key()
    f = Fernet(fernet_key)
    con = sqlite3.connect(cale)
    con.executescript("""
        CREATE TABLE locatari (id INTEGER PRIMARY KEY, nume TEXT NOT NULL, rol TEXT NOT NULL,
            categorii TEXT NOT NULL DEFAULT '', varsta INTEGER, date_medicale BLOB, contact_urgenta BLOB,
            pin_hash TEXT, pin_amprenta TEXT UNIQUE, creat_la REAL NOT NULL);
        CREATE TABLE citiri (id INTEGER PRIMARY KEY, camera TEXT NOT NULL, timp REAL NOT NULL,
            t REAL, h REAL, gaz INTEGER, co INTEGER, aer INTEGER, flacara INTEGER, pir INTEGER,
            apa INTEGER, pat INTEGER, curent INTEGER);
        CREATE TABLE jurnal_acces (id INTEGER PRIMARY KEY, timp REAL NOT NULL, utilizator TEXT NOT NULL,
            actiune TEXT NOT NULL, rezultat TEXT NOT NULL, hash_anterior TEXT NOT NULL, hash TEXT NOT NULL);
    """)
    con.execute("INSERT INTO locatari VALUES (1, 'Ion', 'locatar', 'varstnic,astm', 78, ?, NULL, NULL, NULL, 0)",
                (f.encrypt(json.dumps({"afectiuni": ["diabet"]}).encode()),))
    import time
    con.execute("INSERT INTO citiri (camera, timp, t, gaz) VALUES ('bucatarie', ?, 21.5, 812)", (time.time(),))
    con.commit()
    con.close()

    db = BazaDate(cale, Seif(chei.PUBLICA, fernet_key), secret_pin="s")   # fara stick: doar cheia publica
    db.adauga_jurnal("Ion", "LOGIN", "permis")
    db.checkpoint()
    for secret in (b"Ion", b"varstnic", b"diabet", b"812"):
        assert secret not in cale.read_bytes(), secret
    db.inchide()

    db = BazaDate(cale, chei.seif(), secret_pin="s")
    ion = db.locatar(1, cu_date_sensibile=True)
    assert ion["nume"] == "Ion" and ion["categorii"] == ["varstnic", "astm"]
    assert ion["date_medicale"] == {"afectiuni": ["diabet"]}
    assert db.istoric("bucatarie", 0)[0]["gaz"] == 812
    assert db.migreaza() == 0                              # a doua oara: nimic de facut


# ---------------------------------------------------------------- fisierul de pe stick

def test_fisierul_de_pe_stick_cere_secretul_pi_si_seria(tmp_path):
    secret = genereaza_secret_pi()
    fisier = tmp_path / NUME_FISIER_STICK
    fisier.write_text(continut_fisier_stick(chei.PRIVATA, secret, "SERIE123"), encoding="utf-8")
    assert citeste_fisier_stick(fisier, secret, "SERIE123") == chei.PRIVATA
    assert chei.PRIVATA.hex() not in fisier.read_text()
    with pytest.raises(EroareStick):
        citeste_fisier_stick(fisier, secret, "ALT-STICK")              # fisier copiat pe alt stick
    with pytest.raises(EroareStick):
        citeste_fisier_stick(fisier, genereaza_secret_pi(), "SERIE123")  # stick dus la alt Pi
    with pytest.raises(EroareStick):
        citeste_fisier_stick(fisier, secret, None)                     # seria nu se poate citi
    fisier.write_text("stricat", encoding="utf-8")
    with pytest.raises(EroareStick):
        citeste_fisier_stick(fisier, secret, "SERIE123")


def test_paza_stick_introdus_scos_gresit(tmp_path):
    secret = genereaza_secret_pi()
    seif = chei.seif(deblocat=False)
    stick = tmp_path / "STICK"
    paza = PazaStick(seif, secret, (str(tmp_path / "*" / NUME_FISIER_STICK),), citeste_serie=lambda _c: "S1")
    assert paza.verifica() is None and not seif.deblocat

    stick.mkdir()
    (stick / NUME_FISIER_STICK).write_text(continut_fisier_stick(chei.PRIVATA, secret, "S1"), encoding="utf-8")
    assert paza.verifica().eveniment == "introdus" and seif.deblocat
    assert paza.verifica() is None

    (stick / NUME_FISIER_STICK).unlink()
    assert paza.verifica().eveniment == "scos" and not seif.deblocat

    alta, _ = genereaza_pereche()
    (stick / NUME_FISIER_STICK).write_text(continut_fisier_stick(alta, secret, "S1"), encoding="utf-8")
    gresit = paza.verifica()
    assert gresit.eveniment == "gresit" and "altei case" in gresit.motiv and not seif.deblocat
    assert paza.verifica() is None                     # acelasi fisier nu e reincercat la fiecare pas
