"""Chat-ul dintre persoana de acasă și aparținători (app/mesaje.py, GET/POST /mesaje)."""
from app.mesaje import MAX_TEXT, curata_text
from tests.test_api import LOCAL, TELEFON, Mediu


def test_curatarea_textului():
    assert curata_text("  Vin   la\tora\n5 ​\x07 ") == "Vin la ora 5"
    assert curata_text("a" * 1000) == "a" * MAX_TEXT
    assert curata_text(" \n\t ") == ""


def test_ecranul_casei_doar_raspunsuri_rapide():
    m = Mediu(deblocat=True)
    with m.client(LOCAL) as c:
        r = c.get("/api/mesaje").json()
        assert r["eu"] == "persoana" and r["poate_scrie"] is False
        assert {x["id"] for x in r["catalog"]["persoana"]} >= {"ajutor", "bine", "da", "nu"}
        assert c.post("/api/mesaje", json={"id": "vino"}).status_code == 200
        assert c.post("/api/mesaje", json={"text": "salut"}).status_code == 403      # fără text liber
        assert c.post("/api/mesaje", json={"id": "vin"}).status_code == 422          # răspunsul aparținătorului
        assert c.post("/api/mesaje", json={}).status_code == 422
        mesaje = c.get("/api/mesaje").json()["mesaje"]
        assert [(x["de"], x["id"], x["text"]) for x in mesaje] == [("persoana", "vino", "Vino la mine")]


def test_persoana_cu_dizabilitati_doar_raspunsuri_rapide_si_pe_telefon():
    m = Mediu(deblocat=True)
    m.db.adauga_locatar("Vasile", "locatar", pin="444444", categorii=["scaun_rotile"])
    with m.client(TELEFON) as t:
        vasile = m.antet(t, "444444")
        assert t.get("/api/mesaje", headers=vasile).json()["eu"] == "persoana"
        assert t.post("/api/mesaje", json={"text": "salut"}, headers=vasile).status_code == 403
        r = t.post("/api/mesaje", json={"id": "da"}, headers=vasile)
        assert r.status_code == 200 and r.json()["mesaj"]["nume"] == "Vasile"


def test_apartinatorul_scrie_de_pe_telefon_iar_vizitatorul_nu_are_acces():
    m = Mediu(deblocat=True)
    with m.client(TELEFON) as t:
        assert t.get("/api/mesaje").status_code == 401                              # telefon fără PIN
        ion = m.antet(t, "111111")
        r = t.get("/api/mesaje", headers=ion).json()
        assert r["eu"] == "apartinator" and r["poate_scrie"] is True
        r = t.post("/api/mesaje", json={"text": "  Ajung în 10 minute <b>​ "}, headers=ion)
        assert r.status_code == 200
        assert r.json()["mesaj"] | {"timp": 0, "nr": 0} == {"tip": "mesaj_chat", "nr": 0, "de": "apartinator",
                                                           "id": "liber", "text": "Ajung în 10 minute <b>",
                                                           "nume": "Ion", "timp": 0}
        assert t.post("/api/mesaje", json={"id": "medicamente"}, headers=ion).status_code == 200
        assert t.post("/api/mesaje", json={"text": "   "}, headers=ion).status_code == 422
        ana = m.antet(t, "333333")
        assert t.get("/api/mesaje", headers=ana).status_code == 403
    # conținutul nu intră în jurnal
    assert not any("Ajung" in str(i) for i in m.db.jurnal(200))


def test_sunt_bine_confirma_alertele_si_ajutor_cheama_ajutorul():
    m = Mediu(deblocat=True)
    with m.client(LOCAL) as c:
        assert c.post("/api/mesaje", json={"id": "ajutor"}).status_code == 200
        active = m.app.state.nucleu.motor.alerte_active()
        assert active and not all(a.get("confirmata") for a in active)
        assert c.post("/api/mesaje", json={"id": "bine"}).status_code == 200
        assert all(a.get("confirmata") for a in m.app.state.nucleu.motor.alerte_active())


def test_istoricul_vine_la_conectarea_websocket():
    m = Mediu(deblocat=True)
    with m.client(LOCAL) as c:
        c.post("/api/mesaje", json={"id": "suna"})
        with c.websocket_connect("/ws") as ws:
            for _ in range(200):   # starea inițială e finită și conține istoricul
                x = ws.receive_json()
                if x.get("tip") == "chat_istoric":
                    break
            assert x["tip"] == "chat_istoric" and x["mesaje"][0]["id"] == "suna"


def test_demo_profile_trimite_alertele_celor_3_persoane_fara_sa_atinga_casa():
    m = Mediu(deblocat=True)
    primite: list[dict] = []

    async def aduna(mesaj):
        primite.append(mesaj)

    m.nucleu.difuzeaza = aduna
    with m.client(LOCAL) as c:
        arduino = len(m.cititor.comenzi)
        c.portal.call(m.nucleu.joaca_demo_profile, 5000.0)
    alerte = [x for x in primite if x["tip"] == "alerta"]
    assert [a["regula"] for a in alerte] == ["inactivitate_baie", "inactivitate_baie", "ajutor"]
    assert all(a["id"] >= 9000 for a in alerte)
    assert len(m.cititor.comenzi) == arduino               # fără buzzer / relee reale
    assert m.db.max_id_alerta() < 9000                      # nimic scris în baza de date
