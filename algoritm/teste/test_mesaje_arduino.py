"""Mesajele de control ale Arduino nu sunt citiri de cameră."""
import unittest

from algoritm import Config, MotorReguli


class TestMesajeArduino(unittest.TestCase):
    def setUp(self):
        self.m = MotorReguli(Config(mod_demo=False))

    def test_baterie_necunoscuta_nu_e_alerta(self):
        out = self.m.analizeaza({"seq": 7, "tip": "sistem", "curent": 1, "baterie": -1}, acum=100.0)
        self.assertEqual(out, [])

    def test_baterie_reala_mica_alerteaza(self):
        out = self.m.analizeaza({"tip": "sistem", "curent": 0, "baterie": 10}, acum=100.0)
        self.assertTrue(any(x.get("regula") == "baterie_critica" for x in out))

    def test_mesaje_fara_camera_nu_sunt_invalide(self):
        for tip in ("config", "ack", "pornire", "log", "log_sfarsit", "config_gresita"):
            self.assertEqual(self.m.analizeaza({"seq": 1, "tip": tip}, acum=100.0), [])
        self.assertEqual(self.m.statistici["invalide"], 0)

    def test_camera_in_economie_nu_da_alerte(self):
        self.assertEqual(self.m.analizeaza({"camera": "baie", "economie": 1, "curent": 1}, acum=100.0), [])

    def test_ventilatorul_e_releul_1(self):
        out = self.m.analizeaza({"camera": "bucatarie", "gaz": 400, "curent": 1}, acum=100.0)
        self.assertIn("RELEU:1:ON", [x["comanda"] for x in out if x["tip"] == "comanda"])


if __name__ == "__main__":
    unittest.main()
