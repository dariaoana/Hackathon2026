import unittest

from algoritm import Config, MotorReguli
from algoritm.praguri_adaptive import PraguriAdaptive, cuantila

T0 = 1_800_000_000 - (1_800_000_000 % 86400)  # miezul noptii (UTC)
CFG = {"mod_demo": False, "ora_fortata": 11, "offline_s": 1e9, "offline_camera_s": 1e9,
       "rutina_activa": False}


def _motor(cat="mobilitate_redusa", **extra):
    return MotorReguli(Config.din_dict({**CFG, **extra}),
                       [{"id": 1, "nume": "Elena", "categorii": [cat]}])


def _sedere_baie(m, t, minute):
    """Intra in baie la t, miscare doar la inceput, iese dupa `minute`. -> alerte (reguli)."""
    reguli = []
    m.actualizeaza_persoana(1, "baie", acum=t)
    sec = int(minute * 60)
    for dt in range(0, sec, 2):
        msgs = m.analizeaza({"camera": "baie", "pir": 1 if dt == 0 else 0, "t": 24, "h": 50},
                            acum=t + dt)
        msgs += m.tick(acum=t + dt)
        for x in msgs:
            if x["tip"] == "alerta":
                reguli.append(x["regula"])
                m.ultimul_mesaj = x["mesaj"]
    m.actualizeaza_persoana(1, "living", acum=t + sec)
    return reguli


class TestCuantila(unittest.TestCase):
    def test_valori(self):
        self.assertEqual(cuantila([5], 0.95), 5)
        self.assertEqual(cuantila([1, 2, 3, 4, 5], 0.5), 3)
        self.assertAlmostEqual(cuantila([0, 10], 0.95), 9.5)


class TestPraguriAdaptive(unittest.TestCase):
    def test_fara_date_pragul_din_profil(self):
        a = PraguriAdaptive()
        self.assertEqual(a.limita(1, "baie", "zi", 900), 900)
        for _ in range(4):
            a.inregistreaza(1, "baie", "zi", 240)
        self.assertEqual(a.limita(1, "baie", "zi", 900), 900)   # 4 < 5

    def test_trecerea_e_treptata(self):
        a = PraguriAdaptive()       # min 5, plin 15
        for _ in range(5):
            a.inregistreaza(1, "baie", "zi", 400)               # tinta = 600
        self.assertAlmostEqual(a.pondere(1, "baie", "zi"), 5 / 15)
        self.assertAlmostEqual(a.limita(1, "baie", "zi", 900), 800)   # 900 + 1/3 x (600-900)
        for _ in range(10):
            a.inregistreaza(1, "baie", "zi", 400)
        self.assertEqual(a.limita(1, "baie", "zi", 900), 600)         # pondere 1

    def test_persoana_rapida_prag_mai_mic_dar_nu_sub_jumatate(self):
        a = PraguriAdaptive()
        for _ in range(15):
            a.inregistreaza(1, "baie", "zi", 120)
        # 120 x 1.5 = 180, dar minim 0.5 x 900 = 450
        self.assertEqual(a.limita(1, "baie", "zi", 900), 450)
        for _ in range(15):
            a.inregistreaza(2, "baie", "zi", 400)
        self.assertEqual(a.limita(2, "baie", "zi", 900), 600)   # 400 x 1.5

    def test_persoana_lenta_prag_mai_mare_dar_plafonat(self):
        a = PraguriAdaptive()
        for _ in range(15):
            a.inregistreaza(1, "baie", "zi", 800)
        self.assertEqual(a.limita(1, "baie", "zi", 900), 1200)  # 800 x 1.5
        for _ in range(15):
            a.inregistreaza(2, "baie", "zi", 950)
        self.assertEqual(a.limita(2, "baie", "zi", 900), 1350)  # plafon 1.5 x 900

    def test_regula_dezactivata_ramane_dezactivata(self):
        a = PraguriAdaptive()
        for _ in range(12):
            a.inregistreaza(1, "baie", "zi", 100)
        self.assertIsNone(a.limita(1, "baie", "zi", None))

    def test_perioada_cu_revenire_la_toate_datele(self):
        a = PraguriAdaptive()
        for _ in range(12):
            a.inregistreaza(1, "baie", "zi", 600)
        self.assertEqual(a.obisnuit_s(1, "baie", "noapte"), 600)  # fara date de noapte

    def test_export_import_si_stergere(self):
        a = PraguriAdaptive()
        for _ in range(12):
            a.inregistreaza(1, "baie", "zi", 300)
        b = PraguriAdaptive()
        b.importa(a.exporta())
        self.assertEqual(b.obisnuit_s(1, "baie", "zi"), 300)
        b.importa({"gunoi": [1], "1|nu|zi": [1], "x|baie|zi": [1]})  # ignorat
        b.sterge(1)
        self.assertIsNone(b.obisnuit_s(1, "baie", "zi"))
        self.assertEqual(b.exporta(), {})


class TestMotorAdaptiv(unittest.TestCase):
    def test_invata_si_alerteaza_mai_devreme(self):
        m = _motor()
        for zi in range(15):                     # 15 bai de 5 minute, fara alerte
            self.assertEqual(_sedere_baie(m, T0 + zi * 3600, 5), [])
        info = m.praguri_invatate()[1]["baie_zi"]
        self.assertTrue(info["activ"])
        self.assertEqual(info["pondere"], 1.0)
        self.assertEqual(info["obisnuit_s"], 300)
        # pragul: 300 x 1.5 = 450 s (profil: 900 s). Alerta apare la ~7.5 min, nu la 15.
        reguli = _sedere_baie(m, T0 + 20 * 3600, 9)
        self.assertIn("inactivitate_baie", reguli)
        self.assertIn("de obicei", m.ultimul_mesaj)

    def test_fara_istoric_ramane_pragul_profilului(self):
        m = _motor()
        self.assertEqual(_sedere_baie(m, T0, 10), [])           # 10 min < 15 min

    def test_persoana_lenta_nu_alerteaza_fals(self):
        m = _motor()
        for zi in range(12):                     # bai de 13 minute (aproape de 15)
            self.assertEqual(_sedere_baie(m, T0 + zi * 3 * 3600, 13), [])
        # prag = min(13 x 1.5, 22.5 min) = 19.5 min: 17 minute nu mai alerteaza
        self.assertEqual(_sedere_baie(m, T0 + 40 * 3600, 17), [])

    def test_alerta_neconfirmata_nu_se_invata(self):
        m = _motor()
        reguli = _sedere_baie(m, T0, 20)                         # cadere reala: 20 min
        self.assertIn("inactivitate_baie", reguli)
        self.assertEqual(m.praguri_invatate()[1], {})

    def test_stergerea_locatarului_sterge_si_ce_s_a_invatat(self):
        m = _motor()
        for zi in range(12):
            _sedere_baie(m, T0 + zi * 3600, 5)
        m.sterge_locatar(1, acum=T0 + 100000)
        self.assertEqual(m.adaptiv.exporta(), {})

    def test_dezactivat_din_config(self):
        m = _motor(adaptiv_activ=False)
        for zi in range(12):
            _sedere_baie(m, T0 + zi * 3600, 5)
        self.assertEqual(m.praguri_invatate()[1], {})


if __name__ == "__main__":
    unittest.main()
