import unittest

from algoritm import Config, MotorReguli
from algoritm.rutina import Rutina

T0 = 1_800_000_000 - (1_800_000_000 % 86400)  # început de zi (UTC)


class TestRutina(unittest.TestCase):
    def test_anomalie_dupa_7_zile(self):
        r = Rutina(["living"], min_zile=7, prag=0.8)
        rezultate = []
        for zi in range(9):
            for h in range(24):
                t = T0 + zi * 86400 + h * 3600
                r.tick(t, h)
                if h == 9 and zi < 8:  # ziua 8: nicio mișcare la ora 9
                    r.miscare("living")
                rezultate.append(r.tick(t + 1800, h))
        r.tick(T0 + 9 * 86400, 0)
        self.assertGreaterEqual(r.p_casa[9], 0.8)
        self.assertEqual(r.observatii[9], 9)

    def test_motorul_genereaza_alerta_rutina(self):
        m = MotorReguli(Config.din_dict({"mod_demo": False, "ora_fortata": 9,
                                         "rutina_min_zile": 2, "offline_s": 1e9,
                                         "offline_camera_s": 1e9}),
                        [{"id": 1, "nume": "Ion", "camera": "living"}])
        reguli = []
        for ora in range(0, 4 * 3600, 600):   # 4 ore: miscare in primele 3
            pir = 1 if ora < 3 * 3600 else 0
            msgs = m.analizeaza({"camera": "living", "pir": pir}, acum=T0 + ora)
            reguli += [x["regula"] for x in msgs if x["tip"] == "alerta"]
        m.tick(acum=T0 + 4 * 3600 + 1)
        self.assertNotIn("rutina", reguli)  # fără istoric suficient la începutul fiecărei ore
        st = m.rutina.exporta()
        r2 = Rutina(["living"])
        r2.importa(st)
        self.assertEqual(r2.observatii, m.rutina.observatii)


if __name__ == "__main__":
    unittest.main()
