import threading
import time
import unittest

from algoritm import Config, MotorReguli, desparte_citire, nivel_din_scor

T0 = 1_800_000_000.0


def motor(locatari=(), **cfg):
    cfg.setdefault("mod_demo", False)
    cfg.setdefault("ora_fortata", 14)
    return MotorReguli(Config.din_dict(cfg), list(locatari))


def tipuri(msgs, tip):
    return [m for m in msgs if m["tip"] == tip]


class TestMotor(unittest.TestCase):
    def test_nivel(self):
        self.assertEqual(nivel_din_scor(30), "info")
        self.assertEqual(nivel_din_scor(31), "atentie")
        self.assertEqual(nivel_din_scor(70), "atentie")
        self.assertEqual(nivel_din_scor(71), "urgenta")

    def test_gaz_imediat_si_fara_dubluri(self):
        m = motor()
        a = tipuri(m.analizeaza({"camera": "bucatarie", "gaz": 500}, acum=T0), "alerta")
        self.assertEqual(len(a), 1)
        self.assertEqual(a[0]["nivel"], "urgenta")
        # aceeasi conditie nu mai genereaza alerte noi
        self.assertEqual(tipuri(m.analizeaza({"camera": "bucatarie", "gaz": 500}, acum=T0 + 2),
                                "alerta"), [])

    def test_mesaj_telefon_fara_date_personale(self):
        m = motor([{"id": 1, "nume": "Ion", "categorii": ["mobilitate_redusa"]}])
        m.actualizeaza_persoana(1, "baie", acum=T0)
        msgs = []
        for i in range(1, 1000, 2):
            msgs += m.analizeaza({"camera": "baie", "pir": 0}, acum=T0 + i)
        a = tipuri(msgs, "alerta")[0]
        self.assertIn("Ion", a["mesaj"])
        self.assertNotIn("Ion", a["mesaj_telefon"])
        self.assertNotIn("mobilitate", a["mesaj_telefon"])

    def test_format_casa_intreaga(self):
        c = {"camera": "living", "t": 22, "pir": {"hol": 0, "baie": 1},
             "gaz": {"bucatarie": 180}, "eroare": {"dormitor": "dht"}}
        parti = {p["camera"]: p for p in desparte_citire(c)}
        self.assertEqual(parti["baie"]["pir"], 1)
        self.assertEqual(parti["bucatarie"]["gaz"], 180)
        self.assertEqual(parti["living"]["t"], 22)
        self.assertEqual(parti["dormitor"]["eroare"], "dht")

    def test_camera_necunoscuta_ignorata(self):
        m = motor()
        self.assertEqual(m.analizeaza({"camera": "pivnita", "gaz": 900}, acum=T0), [])
        self.assertEqual(m.statistici["invalide"], 1)

    def test_valori_absurde_sunt_defect_nu_alarma(self):
        m = motor()
        msgs = m.analizeaza({"camera": "bucatarie", "gaz": "abc", "co": -5}, acum=T0)
        reguli = {a["regula"] for a in tipuri(msgs, "alerta")}
        self.assertEqual(reguli, {"senzor_defect"})
        self.assertEqual(len(tipuri(msgs, "alerta")), 2)

    def test_confirmare_opreste_escaladarea(self):
        m = motor()
        a = tipuri(m.analizeaza({"camera": "bucatarie", "co": 900}, acum=T0), "alerta")[0]
        msgs = m.confirma(a["id"], acum=T0 + 5)
        self.assertIn("BUZZER:OFF", [c["comanda"] for c in tipuri(msgs, "comanda")])
        msgs = m.analizeaza({"camera": "bucatarie", "co": 900}, acum=T0 + 500)
        self.assertEqual(tipuri(msgs, "escaladare"), [])

    def test_escaladare_dupa_2_minute(self):
        m = motor()
        m.analizeaza({"camera": "bucatarie", "co": 900}, acum=T0)
        self.assertEqual(tipuri(m.analizeaza({"camera": "bucatarie", "co": 900}, acum=T0 + 119),
                                "escaladare"), [])
        self.assertEqual(len(tipuri(m.analizeaza({"camera": "bucatarie", "co": 900},
                                                 acum=T0 + 121), "escaladare")), 1)

    def test_sterge_locatar(self):
        m = motor([{"id": 1, "nume": "Ion", "categorii": ["mobilitate_redusa"]}])
        m.actualizeaza_persoana(1, "baie", acum=T0)
        for i in range(0, 1000, 2):
            m.analizeaza({"camera": "baie", "pir": 0}, acum=T0 + i)
        self.assertTrue(m.alerte_active())
        msgs = m.sterge_locatar(1, acum=T0 + 1000)
        self.assertTrue(tipuri(msgs, "alerta_rezolvata"))
        self.assertEqual(m.alerte_active(), [])
        self.assertEqual(m.pozitii(), {})

    def test_locatari_prezenti_parametru(self):
        m = motor([{"id": 1, "nume": "Ion"}, {"id": 2, "nume": "Ana"}])
        m.analizeaza({"camera": "hol", "pir": 1}, locatari_prezenti={1: "hol", 2: "baie"}, acum=T0)
        self.assertEqual(m.pozitii(), {1: "hol", 2: "baie"})
        m.analizeaza({"camera": "hol"}, locatari_prezenti=[{"id": 1, "camera": "living"}], acum=T0 + 1)
        self.assertEqual(m.pozitii(), {1: "living"})

    def test_tracking_rezerva_doar_cu_o_persoana(self):
        m = motor([{"id": 1, "nume": "Ion"}, {"id": 2, "nume": "Ana"}])
        m.actualizeaza_persoana(1, "hol", acum=T0)
        m.analizeaza({"camera": "baie", "pir": 1}, acum=T0 + 1)
        self.assertEqual(m.pozitii(), {1: "baie"})
        m.actualizeaza_persoana(2, "living", acum=T0 + 2)
        m.analizeaza({"camera": "dormitor", "pir": 1}, acum=T0 + 3)
        self.assertEqual(m.pozitii(), {1: "baie", 2: "living"})  # nu ghicim

    def test_stare_camere_initiala(self):
        m = motor()
        st = m.stare_camere()
        self.assertEqual(len(st), 5)
        self.assertTrue(all(s["culoare"] == "verde" for s in st))

    def test_fir_de_executie_sigur(self):
        m = motor([{"id": 1, "nume": "Ion", "categorii": ["varstnic"]}])
        erori = []

        def lucru(k):
            try:
                for i in range(500):
                    m.analizeaza({"camera": "living", "t": 22, "pir": i % 2}, acum=T0 + i)
                    m.tick(acum=T0 + i)
            except Exception as e:  # pragma: no cover
                erori.append(e)
        fire = [threading.Thread(target=lucru, args=(k,)) for k in range(4)]
        for f in fire:
            f.start()
        for f in fire:
            f.join()
        self.assertEqual(erori, [])

    def test_performanta(self):
        """Pe un PC: zeci de mii de citiri/s. Pe Pi 4 (~5-8x mai lent) ramane
        de sute de ori peste necesar (5 camere x 0.5 citiri/s)."""
        m = motor([{"id": 1, "nume": "Ion", "categorii": ["varstnic", "astm"]},
                   {"id": 2, "nume": "Ana", "categorii": []}])
        m.actualizeaza_persoana(1, "living", acum=T0)
        m.actualizeaza_persoana(2, "dormitor", acum=T0)
        camere = ("hol", "living", "bucatarie", "baie", "dormitor")
        n = 20000
        start = time.perf_counter()
        for i in range(n):
            m.analizeaza({"camera": camere[i % 5], "t": 22.0, "h": 45, "gaz": 160, "co": 90,
                          "aer": 180, "flacara": 0, "pir": 1, "apa": 0, "pat": 0},
                         acum=T0 + i * 0.4)
        durata = time.perf_counter() - start
        print(f"\n  performanta: {n / durata:,.0f} citiri/s ({durata / n * 1e6:.0f} us/citire)")
        self.assertLess(durata / n, 0.002)


if __name__ == "__main__":
    unittest.main()
