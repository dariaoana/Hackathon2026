import sqlite3
import time

import pytest

from app.seif import DateBlocate, EroareCriptare, Seif, genereaza_pereche
from tests import chei
from app.db import BazaDate, EroareDate

MEDICAL = {"afectiuni": ["diabet"], "medicatie": ["metformin"]}
CONTACT = {"nume": "Maria", "telefon": "+40700000000"}


@pytest.fixture
def db(tmp_path):
    baza = BazaDate(tmp_path / "casa.db", chei.seif(), secret_pin="secret-test")
    yield baza
    baza.inchide()


def adauga_ion(db, pin="123456"):
    return db.adauga_locatar("Ion", "locatar", pin=pin, categorii=["varstnic", "astm"], varsta=78,
                             date_medicale=MEDICAL, contact_urgenta=CONTACT)


# ---------------------------------------------------------------- 2.5 WAL

def test_mod_wal(db):
    assert db.mod_jurnal == "wal"


# ---------------------------------------------------------------- 2.11 criptare

def test_datele_sensibile_sunt_criptate_pe_disc(db, tmp_path):
    adauga_ion(db)
    db.salveaza_fata(1, [0.125, -0.5, 0.75])
    brut = sqlite3.connect(tmp_path / "casa.db")
    rand = brut.execute("SELECT date_medicale, contact_urgenta, pin_hash FROM locatari").fetchone()
    fata = brut.execute("SELECT embedding FROM fete").fetchone()[0]
    brut.close()
    for camp in (*rand[:2], fata):
        assert b"diabet" not in camp and b"Maria" not in camp and b"0.125" not in camp
    assert "123456" not in rand[2] and rand[2].startswith("$argon2id$")


def test_datele_se_decripteaza_doar_la_cerere(db):
    lid = adauga_ion(db)
    public = db.locatar(lid)
    assert "date_medicale" not in public and "contact_urgenta" not in public
    complet = db.locatar(lid, cu_date_sensibile=True)
    assert complet["date_medicale"] == MEDICAL and complet["contact_urgenta"] == CONTACT


def test_cheie_gresita_nu_decripteaza(db, tmp_path):
    adauga_ion(db)
    db.inchide()
    # alt stick (cheia altei case) nu deschide seiful
    _, alta_publica = genereaza_pereche()
    alta_privata, _ = genereaza_pereche()
    with pytest.raises(Exception):
        chei.seif(deblocat=False).deblocheaza(alta_privata)
    # fara stick: baza furata (fisierul + cheia publica) nu se poate citi
    furata = BazaDate(tmp_path / "casa.db", chei.seif(deblocat=False), secret_pin="secret-test")
    with pytest.raises(DateBlocate):
        furata.locatar(1, cu_date_sensibile=True)
    furata.inchide()


def test_lista_locatari_fara_date_sensibile(db):
    adauga_ion(db)
    (ion,) = db.lista_locatari()
    assert ion == {"id": 1, "nume": "Ion", "rol": "locatar", "categorii": ["varstnic", "astm"],
                   "varsta": 78, "are_fata": False, "are_cartela": False, "usa_fata": True,
                   "asistenta": True, "asistenta_aleasa": None}


def test_asistenta_dupa_varsta_si_alegere(db):
    from app.db import PRAG_VARSTA_ASISTENTA, are_nevoie_de_asistenta
    # automat: dizabilitate sau varstnic da, altfel nu
    assert are_nevoie_de_asistenta(["scaun_rotile"], 30, None) is True
    assert are_nevoie_de_asistenta(["varstnic"], None, None) is True
    assert are_nevoie_de_asistenta(["astm"], 30, None) is False
    assert are_nevoie_de_asistenta([], None, None) is False
    # alegerea adminului conteaza sub prag
    assert are_nevoie_de_asistenta([], 40, True) is True
    assert are_nevoie_de_asistenta(["scaun_rotile"], 40, False) is False
    # de la prag in sus porneste MEREU, indiferent de afectiuni sau de alegere
    assert are_nevoie_de_asistenta([], PRAG_VARSTA_ASISTENTA, None) is True
    assert are_nevoie_de_asistenta(["astm"], 70, False) is True
    assert are_nevoie_de_asistenta([], PRAG_VARSTA_ASISTENTA - 1, None) is False


def test_asistenta_salvata_la_adaugare(db):
    tanar = db.adauga_locatar("Radu", "locatar", categorii=["scaun_rotile"], varsta=28, asistenta=False)
    altul = db.adauga_locatar("Ana", "locatar", categorii=[], varsta=30, asistenta=True)
    bun = db.adauga_locatar("Dan", "locatar", categorii=[], varsta=30)
    batran = db.adauga_locatar("Vlad", "locatar", categorii=[], varsta=82, asistenta=False)
    asist = {l["id"]: l["asistenta"] for l in db.lista_locatari()}
    assert asist == {tanar: False, altul: True, bun: False, batran: True}
    assert db.seteaza_asistenta(bun, True) and db.locatar(bun)["asistenta"] is True
    assert db.seteaza_asistenta(bun, None) and db.locatar(bun)["asistenta_aleasa"] is None
    assert db.seteaza_asistenta(999, True) is False


# ---------------------------------------------------------------- PIN

def test_login_cu_pin(db):
    adauga_ion(db, pin="654321")
    assert db.gaseste_dupa_pin("654321")["nume"] == "Ion"
    assert db.gaseste_dupa_pin("000000") is None


def test_pin_unic_si_valid(db):
    adauga_ion(db, pin="123456")
    with pytest.raises(EroareDate, match="deja folosit"):
        db.adauga_locatar("Maria", "admin", pin="123456")
    for gresit in ("12", "abcd", "1234", "12345", "1234567", "123456789"):
        with pytest.raises(EroareDate):
            db.adauga_locatar("X", "locatar", pin=gresit)


def test_rol_invalid(db):
    with pytest.raises(EroareDate):
        db.adauga_locatar("X", "hacker")


# ---------------------------------------------------------------- dreptul de a fi uitat

def test_stergerea_locatarului_sterge_tot_si_anonimizeaza(db):
    lid = adauga_ion(db)
    db.salveaza_fata(lid, [0.1, 0.2])
    db.salveaza_alerta({"id": 7, "nivel": "urgenta", "camera": "baie", "locatar_id": lid,
                        "mesaj": "Ion nu s-a mai miscat in baie"})
    assert db.sterge_locatar(lid)
    assert db.locatar(lid) is None and db.toate_fetele() == []
    alerta = db.alerta(7)
    assert alerta["locatar_id"] is None and "Ion" not in alerta["mesaj"]
    assert db.gaseste_dupa_pin("123456") is None
    assert not db.sterge_locatar(lid)


# ---------------------------------------------------------------- fete

def test_fete(db):
    lid = adauga_ion(db)
    db.salveaza_fata(lid, [0.1, 0.2, 0.3])
    assert db.toate_fetele() == [{"locatar_id": lid, "embedding": [0.1, 0.2, 0.3]}]
    assert db.locatar(lid)["are_fata"]
    with pytest.raises(EroareDate):
        db.salveaza_fata(99, [0.1])
    with pytest.raises(EroareDate):
        db.salveaza_fata(lid, ["x"])


# ---------------------------------------------------------------- citiri

def test_citiri_si_istoric(db):
    acum = time.time()
    for i in range(100):
        db.salveaza_citire({"camera": "baie", "t": 25.0, "h": 60, "gaz": 180 + i, "pir": 1}, timp=acum - 100 + i)
    db.salveaza_citire({"camera": "hol", "t": 20.0}, timp=acum)
    puncte = db.istoric("baie", de_la=acum - 3600)
    assert 1 <= len(puncte) <= 500
    assert all(p["t"] == 25.0 for p in puncte)
    assert db.istoric("dormitor", de_la=acum - 3600) == []


def test_curata_citiri_vechi(db):
    db.salveaza_citire({"camera": "hol"}, timp=time.time() - 10 * 86400)
    db.salveaza_citire({"camera": "hol"})
    assert db.curata_citiri_vechi(zile=7) == 1


# ---------------------------------------------------------------- alerte

def test_alerte_din_motor(db):
    db.salveaza_alerta({"tip": "alerta", "id": 17, "regula": "gaz", "nivel": "urgenta",
                        "camera": "bucatarie", "locatar_id": None, "mesaj": "Gaz!", "timp": 1000.0})
    db.salveaza_alerta({"id": 18, "nivel": "info", "mesaj": "x", "locatar_id": 999})  # locatar inexistent
    assert db.max_id_alerta() == 18
    assert db.alerta(18)["locatar_id"] is None
    assert [a["id"] for a in db.lista_alerte(neconfirmate=True)] == [18, 17]

    a = db.confirma_alerta(17, "Maria")
    assert a["confirmata"] and a["confirmata_de"] == "Maria"
    assert [a["id"] for a in db.lista_alerte(neconfirmate=True)] == [18]
    assert db.confirma_alerta(17, "Altcineva")["confirmata_de"] == "Maria"  # nu se suprascrie
    assert db.confirma_alerta(404, "Maria") is None


# ---------------------------------------------------------------- 2.12 jurnal cu lant de hash-uri

def test_jurnal_lant_intact(db):
    for i in range(5):
        db.adauga_jurnal("Ion", f"GET /locatari/{i}", "permis")
    assert db.verifica_jurnal() == (True, None)
    assert db.jurnal(limita=2)[0]["actiune"] == "GET /locatari/4"


@pytest.mark.parametrize("atac", [
    "UPDATE jurnal_acces SET rezultat = 'permis' WHERE id = 3",
    "DELETE FROM jurnal_acces WHERE id = 3",
    "UPDATE jurnal_acces SET utilizator = 'admin' WHERE id = 1",
])
def test_jurnal_modificat_e_detectat(db, tmp_path, atac):
    for i in range(5):
        db.adauga_jurnal("necunoscut", f"GET /locatari/{i}", "refuzat")
    brut = sqlite3.connect(tmp_path / "casa.db")
    brut.execute(atac)
    brut.commit()
    brut.close()
    valid, primul_compromis = db.verifica_jurnal()
    assert not valid and primul_compromis is not None


# ---------------------------------------------------------------- pene de curent

def test_pana_de_curent(db):
    db.incepe_pana(timp=100.0)
    pana = db.termina_pana({"intrari": [{"s": 0, "ev": "CURENT_OFF"}], "incidente": 0}, timp=160.0)
    assert pana["inceput"] == 100.0 and pana["sfarsit"] == 160.0
    assert pana["jurnal_arduino"]["incidente"] == 0
    assert db.termina_pana(None) is None  # nicio pana deschisa


# ---------------------------------------------------------------- injectie SQL

def test_injectie_sql_e_doar_text(db):
    adauga_ion(db)
    rau = "x'); DROP TABLE locatari; --"
    db.adauga_locatar(rau, "vizitator")
    db.salveaza_citire({"camera": rau})
    assert db.istoric(rau, de_la=0)
    assert len(db.lista_locatari()) == 2


# ---------------------------------------------------------------- cartele RFID

def test_cartela_se_salveaza_doar_ca_amprenta(db, tmp_path):
    ion = adauga_ion(db)
    db.adauga_cartela(ion, "04a1b2c3")  # literele mici sunt acceptate
    assert db.gaseste_dupa_cartela("04A1B2C3")["nume"] == "Ion"
    assert db.lista_locatari()[0]["are_cartela"] is True
    continut = (tmp_path / "casa.db").read_bytes() + (tmp_path / "casa.db-wal").read_bytes()
    assert b"04A1B2C3" not in continut.upper()


def test_cartela_unica_si_validata(db):
    ion = adauga_ion(db)
    maria = db.adauga_locatar("Maria", "admin", pin="222222")
    db.adauga_cartela(ion, "04A1B2C3")
    with pytest.raises(EroareDate, match="deja"):
        db.adauga_cartela(maria, "04A1B2C3")
    for gresit in ("", "XYZ", "04A1", "04A1B2C3'; DROP TABLE cartele;--"):
        with pytest.raises(EroareDate):
            db.adauga_cartela(ion, gresit)
        assert db.gaseste_dupa_cartela(gresit) is None
    with pytest.raises(EroareDate, match="inexistent"):
        db.adauga_cartela(999, "AABBCCDD")


def test_cartelele_dispar_cu_locatarul(db):
    ion = adauga_ion(db)
    db.adauga_cartela(ion, "04A1B2C3")
    db.adauga_cartela(ion, "11223344556677")
    assert db.sterge_cartele(ion) == 2
    db.adauga_cartela(ion, "04A1B2C3")
    db.sterge_locatar(ion)
    assert db.gaseste_dupa_cartela("04A1B2C3") is None


def test_schimba_pin(db):
    ion = adauga_ion(db)
    maria = db.adauga_locatar("Maria", "admin", pin="222222")
    db.schimba_pin(ion, "482913")
    assert db.gaseste_dupa_pin("123456") is None
    assert db.gaseste_dupa_pin("482913")["id"] == ion
    with pytest.raises(EroareDate):
        db.schimba_pin(ion, "222222")      # al Mariei
    with pytest.raises(EroareDate):
        db.schimba_pin(ion, "1111")        # 4 cifre: nu mai e voie
    with pytest.raises(EroareDate):
        db.schimba_pin(999, "777777")
    db.schimba_pin(maria, "222222")        # acelasi PIN, acelasi cont: merge


def test_modelul_rutinei_se_salveaza_criptat_si_doar_cu_datele_deblocate(tmp_path):
    from tests import chei
    from app.db import BazaDate

    db = BazaDate(tmp_path / "casa.db", chei.seif(deblocat=False), secret_pin="test")
    model = {"rutina": {"p_casa": [0.9] * 24, "observatii": [21] * 24}, "adaptiv": {"5|baie|zi": [400.0, 380.5]}}
    db.salveaza_model_rutina(model)               # scris fara stick (cheia publica)
    assert db.model_rutina() is None              # citit doar cu stick-ul
    db.seif.deblocheaza(chei.PRIVATA)
    assert db.model_rutina() == model
    db.inchide()
    brut = b"".join(f.read_bytes() for f in tmp_path.glob("casa.db*"))   # WAL-ul dispare la inchidere
    assert brut and b"380.5" not in brut


def test_ultimul_admin_nu_poate_fi_retrogradat(tmp_path):
    import pytest
    from tests import chei
    from app.db import BazaDate, EroareDate

    db = BazaDate(":memory:", chei.seif(), secret_pin="test")
    maria = db.adauga_locatar("Maria", "admin", pin="222222")
    with pytest.raises(EroareDate):
        db.schimba_rol(maria, "locatar")
    daria = db.adauga_locatar("Daria", "admin", pin="555555")
    db.schimba_rol(maria, "locatar")
    assert db.rol_locatar(maria) == "locatar" and db.rol_locatar(daria) == "admin"


def test_citirile_din_fire_diferite_nu_se_incurca():
    """O singura conexiune pentru toate firele: fiecare cerere isi primeste randurile ei
    (inainte, rolul contului iesea uneori None -> 401 fals cand veneau doua cereri deodata)."""
    import threading
    from tests import chei
    from app.db import BazaDate

    db = BazaDate(":memory:", chei.seif(), secret_pin="test")
    ids = [db.adauga_locatar(f"P{i}", "locatar" if i % 2 else "admin", pin=f"{100000 + i}") for i in range(6)]
    gresite = []

    def citeste():
        for _ in range(300):
            for i, lid in enumerate(ids):
                if db.rol_locatar(lid) != ("locatar" if i % 2 else "admin"):
                    gresite.append(lid)
            db.lista_locatari()

    fire = [threading.Thread(target=citeste) for _ in range(6)]
    for f in fire:
        f.start()
    for f in fire:
        f.join()
    assert gresite == []


def test_pinul_e_pastrat_criptat_iar_bazele_vechi_primesc_coloana(tmp_path):
    import sqlite3
    from tests import chei
    from app.db import BazaDate

    cale = tmp_path / "casa.db"
    db = BazaDate(cale, chei.seif(), secret_pin="test")
    ion = db.adauga_locatar("Ion", "locatar", pin="135790")
    assert db.pin_locatar(ion) == "135790"
    db.inchide()
    assert b"135790" not in b"".join(f.read_bytes() for f in tmp_path.glob("casa.db*"))

    # baza de dinainte: fara coloana -> se adauga; PIN-ul vechi (doar hash) nu se poate arata
    con = sqlite3.connect(cale)
    con.execute("ALTER TABLE locatari DROP COLUMN pin_criptat")
    con.commit()
    con.close()
    db = BazaDate(cale, chei.seif(), secret_pin="test")
    assert db.pin_locatar(ion) is None
    db.schimba_pin(ion, "246802")
    assert db.pin_locatar(ion) == "246802"
