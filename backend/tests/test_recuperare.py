"""Stick pierdut: parola de recuperare, cheia noua a casei si pagina Administratie (docs/securitate.md)."""
import json
import sqlite3

import pytest

from app.db import BazaDate, publica_salvata, scrie_cheia_casei
from app.seif import (EroareStick, Seif, citeste_fisier_stick, genereaza_pereche, genereaza_parola_recuperare,
                      invelire_recuperare, normalizeaza_parola)
from tests import chei
from tests.test_api import LOCAL, PROXY, TELEFON, Mediu

SECRET = "test"


def baza(cale, deblocat=True) -> BazaDate:
    return BazaDate(cale, chei.seif(deblocat), secret_pin=SECRET)


# ---------------------------------------------------------------- parola

def test_parola_are_100_de_biti_si_se_scrie_usor():
    p = genereaza_parola_recuperare()
    grupe = p.split("-")
    assert len(grupe) == 4 and all(len(g) == 5 for g in grupe)
    assert genereaza_parola_recuperare() != p
    # tastata cu litere mici, fara cratime, cu O in loc de 0: tot merge
    assert normalizeaza_parola(p.lower().replace("-", " ")) == normalizeaza_parola(p)


def test_parola_deschide_cheia_iar_alta_nu(tmp_path):
    db = baza(tmp_path / "casa.db")
    assert not db.are_recuperare
    parola = db.parola_recuperare_noua()
    assert db.are_recuperare
    assert db.deschide_cu_recuperare(normalizeaza_parola(parola)) == chei.PRIVATA
    with pytest.raises(EroareStick):
        db.deschide_cu_recuperare(normalizeaza_parola(genereaza_parola_recuperare()))
    # in baza de date nu sta nici parola, nici cheia in clar
    brut = (tmp_path / "casa.db").read_bytes() + (tmp_path / "casa.db-wal").read_bytes()
    assert normalizeaza_parola(parola).encode() not in brut and chei.PRIVATA not in brut


def test_parola_noua_cere_datele_deblocate(tmp_path):
    from app.seif import DateBlocate
    with pytest.raises(DateBlocate):
        baza(tmp_path / "casa.db", deblocat=False).parola_recuperare_noua()


# ---------------------------------------------------------------- cheie noua

def test_cheie_noua_pastreaza_datele_si_scoate_stickul_vechi(tmp_path):
    cale = tmp_path / "casa.db"
    db = baza(cale)
    ion = db.adauga_locatar("Ion", "locatar", pin="111111", date_medicale={"afectiuni": ["diabet"]})
    parola_veche = db.parola_recuperare_noua()

    parola = db.cheie_noua()
    assert db.seif.publica_b64 != chei.PUBLICA
    assert db.locatar(ion, cu_date_sensibile=True)["date_medicale"] == {"afectiuni": ["diabet"]}
    db.adauga_locatar("Maria", "admin", pin="222222")          # scrie mai departe, cu cheia noua
    with pytest.raises(EroareStick):
        db.deschide_cu_recuperare(normalizeaza_parola(parola_veche))
    db.inchide()

    # dupa repornire: .env-ul are inca cheia veche, baza de date o stie pe cea noua
    db = baza(cale, deblocat=False)
    assert db.seif.publica_b64 == publica_salvata(cale) != chei.PUBLICA
    with pytest.raises(EroareStick):
        db.seif.deblocheaza(chei.PRIVATA)                    # stick-ul vechi nu mai merge
    db.seif.deblocheaza(db.deschide_cu_recuperare(normalizeaza_parola(parola)))
    assert db.locatar(ion)["nume"] == "Ion"
    assert {l["nume"] for l in db.lista_locatari()} == {"Ion", "Maria"}


def test_cheie_noua_cere_datele_deblocate(tmp_path):
    from app.seif import DateBlocate
    db = baza(tmp_path / "casa.db", deblocat=False)
    with pytest.raises(DateBlocate):
        db.cheie_noua()
    assert db.seif.publica_b64 == chei.PUBLICA


def test_cheia_publica_din_baza_nu_poate_fi_inlocuita(tmp_path):
    cale = tmp_path / "casa.db"
    baza(cale).inchide()
    _, cheia_hotului = genereaza_pereche()
    con = sqlite3.connect(cale)
    con.execute("UPDATE meta SET valoare = ? WHERE cheie = 'publica'",
                (json.dumps({"cheie": cheia_hotului, "semnatura": "0" * 64}),))
    con.commit()
    con.close()
    with pytest.raises(RuntimeError):
        baza(cale)


def test_instalarea_scrie_cheia_si_parola_in_baza(tmp_path):
    cale = tmp_path / "casa.db"
    privata, publica = genereaza_pereche()
    parola = genereaza_parola_recuperare()
    scrie_cheia_casei(cale, SECRET, publica, invelire_recuperare(privata, parola))
    db = BazaDate(cale, Seif(chei.PUBLICA), secret_pin=SECRET)   # .env vechi: castiga baza
    assert db.seif.publica_b64 == publica
    db.seif.deblocheaza(db.deschide_cu_recuperare(normalizeaza_parola(parola)))
    assert db.deblocat


# ---------------------------------------------------------------- Administratie (API)

def mediu_fara_stick(**setari) -> tuple[Mediu, str]:
    """Casa cu parola de recuperare, apoi stick-ul pierdut."""
    m = Mediu(deblocat=True, **setari)
    parola = m.db.parola_recuperare_noua()
    m.db.seif.blocheaza()
    return m, parola


def test_adminul_deschide_datele_cu_parola_de_pe_ecran():
    m, parola = mediu_fara_stick()
    with m.client(LOCAL) as c:
        maria = m.antet(c, "222222")                       # adminul intra cu PIN-ul si fara stick
        s = c.get("/api/admin/securitate", headers=maria).json()
        assert s["date_deblocate"] is False and s["are_recuperare"] is True
        assert c.get(f"/api/locatari/{m.ion}", headers=maria).status_code == 423

        r = c.post("/api/admin/recuperare/deblocheaza", json={"parola": "AAAAA-BBBBB-CCCCC-DDDDD"}, headers=maria)
        assert r.status_code == 401 and r.json()["incercari_ramase"] == 4

        r = c.post("/api/admin/recuperare/deblocheaza", json={"parola": parola.lower()}, headers=maria)
        assert r.status_code == 200, r.text
        assert r.json()["deblocat_prin"] == "recuperare" and 0 < r.json()["expira_in"] <= 30 * 60
        assert c.get(f"/api/locatari/{m.ion}", headers=maria).json()["nume"] == "Ion"
        assert c.get("/api/admin/securitate", headers=maria).json()["deblocat_prin"] == "recuperare"

        assert c.post("/api/admin/blocheaza", headers=maria).status_code == 200
        assert c.get(f"/api/locatari/{m.ion}", headers=maria).status_code == 423
    m.db.seif.deblocheaza(chei.PRIVATA)
    actiuni = [i["actiune"] for i in m.db.jurnal(200)]
    assert "PAROLA RECUPERARE" in actiuni and "STICK RECUPERARE" in actiuni and "BLOCHEAZA DATELE" in actiuni


def test_administratia_doar_pentru_admin_si_doar_pe_ecran():
    m, parola = mediu_fara_stick()
    with m.client(LOCAL) as c:
        ion = m.antet(c, "111111")
        assert c.get("/api/admin/securitate", headers=ion).status_code == 403
        assert c.post("/api/admin/recuperare/deblocheaza", json={"parola": parola}, headers=ion).status_code == 403
        maria = m.antet(c, "222222")
        # prin Tailscale (proxy local), chiar si cu tokenul adminului
        for cerere in (lambda: c.get("/api/admin/securitate", headers={**maria, **PROXY}),
                       lambda: c.post("/api/admin/recuperare/deblocheaza", json={"parola": parola},
                                      headers={**maria, **PROXY}),
                       lambda: c.post("/api/admin/cheie/noua", json={"confirmare": "CHEIE NOUA"},
                                      headers={**maria, **PROXY})):
            assert cerere().status_code == 403
    with m.client(TELEFON) as t:
        maria = m.antet(t, "222222")
        assert t.post("/api/admin/recuperare/deblocheaza", json={"parola": parola}, headers=maria).status_code == 403
    assert not m.db.deblocat


def test_parola_se_blocheaza_dupa_5_greseli():
    m, parola = mediu_fara_stick()
    with m.client(LOCAL) as c:
        maria = m.antet(c, "222222")
        for _ in range(4):
            assert c.post("/api/admin/recuperare/deblocheaza", json={"parola": "X"}, headers=maria).status_code == 401
        assert c.post("/api/admin/recuperare/deblocheaza", json={"parola": "X"}, headers=maria).status_code == 429
        # blocata: nici parola buna nu mai e incercata
        r = c.post("/api/admin/recuperare/deblocheaza", json={"parola": parola}, headers=maria)
        assert r.status_code == 429 and r.json()["deblocare_in"] > 0
    assert not m.db.deblocat


def test_deblocarea_cu_parola_expira_singura():
    m, parola = mediu_fara_stick()
    paza = m.nucleu.paza
    acum = [1000.0]
    paza._ceas = lambda: acum[0]
    paza.deblocheaza_recuperare(m.db.deschide_cu_recuperare(normalizeaza_parola(parola)), durata_s=60)
    assert paza.verifica() is None and m.db.deblocat
    acum[0] += 61
    assert paza.verifica().eveniment == "expirat"
    assert not m.db.deblocat and m.db.seif.deblocat_prin is None


def test_cheie_noua_din_administratie_si_scrisa_pe_stick(tmp_path):
    stick = tmp_path / "stick"
    stick.mkdir()
    m, parola = mediu_fara_stick(stick_cauta=(str(stick / "casa-sigura.cheie"),), stick_fara_serie=True)
    with m.client(LOCAL) as c:
        maria = m.antet(c, "222222")
        # fara date deblocate nu se poate face cheie noua
        assert c.post("/api/admin/cheie/noua", json={"confirmare": "CHEIE NOUA"}, headers=maria).status_code == 423
        assert c.post("/api/admin/recuperare/deblocheaza", json={"parola": parola}, headers=maria).status_code == 200

        assert c.post("/api/admin/cheie/noua", json={"confirmare": "da"}, headers=maria).status_code == 400
        r = c.post("/api/admin/cheie/noua", json={"confirmare": "CHEIE NOUA"}, headers=maria)
        assert r.status_code == 200, r.text
        parola_noua = r.json()["parola"]
        assert parola_noua != parola and r.json()["date_deblocate"] is True
        assert c.get(f"/api/locatari/{m.ion}", headers=maria).json()["nume"] == "Ion"

        s = c.get("/api/admin/securitate", headers=maria).json()
        assert s["stickuri"] == [{"folder": str(stick), "are_cheie": False}]
        # doar folderele stick-urilor: nicio cale aleasa de client
        assert c.post("/api/admin/stick/scrie", json={"folder": str(tmp_path)}, headers=maria).status_code == 404
        r = c.post("/api/admin/stick/scrie", json={"folder": str(stick)}, headers=maria)
        assert r.status_code == 200, r.text

    privata_noua = citeste_fisier_stick(stick / "casa-sigura.cheie", chei.SECRET_PI, None)
    assert privata_noua != chei.PRIVATA
    assert m.db.deschide_cu_recuperare(normalizeaza_parola(parola_noua)) == privata_noua
    nou = Seif(m.db.seif.publica_b64)
    with pytest.raises(EroareStick):
        nou.deblocheaza(chei.PRIVATA)                     # stick-ul pierdut nu mai deschide nimic
    nou.deblocheaza(privata_noua)
    assert "CHEIE NOUA" in [i["actiune"] for i in m.db.jurnal(200)]


def test_scrierea_pe_stick_cere_seria_usb(tmp_path):
    stick = tmp_path / "stick"
    stick.mkdir()
    m = Mediu(deblocat=True, stick_cauta=(str(stick / "casa-sigura.cheie"),))
    with m.client(LOCAL) as c:
        r = c.post("/api/admin/stick/scrie", json={"folder": str(stick)}, headers=m.antet(c, "222222"))
        assert r.status_code == 409
    assert not (stick / "casa-sigura.cheie").exists()


def test_blocarea_din_buton_tine_chiar_daca_cheia_ramane_in_pi(tmp_path):
    """Cheia sta mereu in Pi (card SD / stick lasat acolo): „Blocheaza” nu se anuleaza singur la 2 s."""
    from app.seif import continut_fisier_stick
    from app.stick import PazaStick

    cheie = tmp_path / "casa-sigura.cheie"
    cheie.write_text(continut_fisier_stick(chei.PRIVATA, chei.SECRET_PI, None), encoding="utf-8")
    paza = PazaStick(chei.seif(deblocat=False), chei.SECRET_PI, (str(cheie),), citeste_serie=lambda _c: None)
    assert paza.verifica().eveniment == "introdus" and paza.seif.deblocat

    assert paza.blocheaza().eveniment == "blocat"
    for _ in range(3):
        assert paza.verifica() is None
    assert not paza.seif.deblocat and paza.tinut_blocat

    assert paza.redeschide().eveniment == "introdus"
    assert paza.seif.deblocat and not paza.tinut_blocat

    # scoasa si pusa la loc dupa blocare: deschide ca de obicei
    paza.blocheaza()
    continut = cheie.read_text(encoding="utf-8")
    cheie.unlink()
    assert paza.verifica() is None and not paza.tinut_blocat
    cheie.write_text(continut, encoding="utf-8")
    assert paza.verifica().eveniment == "introdus"


def test_redeschide_din_administratie(tmp_path):
    from app.seif import continut_fisier_stick

    stick = tmp_path / "stick"
    stick.mkdir()
    (stick / "casa-sigura.cheie").write_text(continut_fisier_stick(chei.PRIVATA, chei.SECRET_PI, None), encoding="utf-8")
    m = Mediu(deblocat=False, stick_cauta=(str(stick / "casa-sigura.cheie"),), stick_fara_serie=True)
    with m.client(LOCAL) as c:
        maria = m.antet(c, "222222")
        m.nucleu.paza.verifica()
        assert c.get("/api/admin/securitate", headers=maria).json()["date_deblocate"] is True
        assert c.post("/api/admin/blocheaza", headers=maria).json()["date_deblocate"] is False
        m.nucleu.paza.verifica()
        s = c.get("/api/admin/securitate", headers=maria).json()
        assert s["date_deblocate"] is False and s["blocat_manual"] is True
        assert c.post("/api/admin/redeschide", headers=m.antet(c, "111111")).status_code == 403
        assert c.post("/api/admin/redeschide", headers=maria).json()["date_deblocate"] is True
