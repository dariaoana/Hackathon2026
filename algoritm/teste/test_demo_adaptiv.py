import unittest

from algoritm import demo_adaptiv as d


class TestDemoAdaptiv(unittest.TestCase):
    def test_tabelul_demo(self):
        r = d.tabel(scrie=lambda *_: None)
        elena, mihai, vasile = r[1], r[2], r[3]
        self.assertIsNone(elena[12])
        self.assertAlmostEqual(elena[17], 15.0, delta=0.1)       # pragul din profil
        self.assertIsNone(mihai[6])
        self.assertLess(mihai[9], 9)                             # alertat mai devreme
        self.assertIsNone(vasile[17])                            # fără alarmă falsă

    def test_invata_pe_loc(self):
        linii = []
        d.invata(scrie=linii.append)
        self.assertTrue(any("7.5 min" in x for x in linii))


if __name__ == "__main__":
    unittest.main()
