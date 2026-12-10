import unittest

from algoritm.config import Config
from algoritm.evalueaza_adaptiv import evalueaza


class TestEvalueaza(unittest.TestCase):
    def test_adaptiv_reduce_alarmele_false(self):
        r = evalueaza(persoane=120, zile=30, seed=1)
        self.assertLess(r["adaptiv"]["fals_pe_luna"], r["fix"]["fals_pe_luna"] * 0.5)

    def test_varianta_doar_mai_strict_nu_intarzie_caderea(self):
        cfg = Config(mod_demo=False)
        cfg.adaptiv_max_frac = 1.0
        r = evalueaza(persoane=120, zile=30, seed=1, cfg=cfg)
        self.assertLessEqual(r["adaptiv"]["intarziere_min"], r["fix"]["intarziere_min"])
        self.assertLessEqual(r["adaptiv"]["fals_pe_luna"], r["fix"]["fals_pe_luna"] * 1.05)

    def test_determinist(self):
        self.assertEqual(evalueaza(50, 20, seed=7), evalueaza(50, 20, seed=7))


if __name__ == "__main__":
    unittest.main()
