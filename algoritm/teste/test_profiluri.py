import unittest

from algoritm.profiluri import (PROFIL_BAZA, combina_profile, genereaza_profil,
                                normalizeaza_categorii)


class TestProfiluri(unittest.TestCase):
    def test_baza(self):
        p = genereaza_profil([])
        self.assertEqual((p.temp_min, p.temp_max), (18.0, 30.0))
        self.assertEqual((p.umid_min, p.umid_max), (30.0, 70.0))
        self.assertEqual(p.pondere, 1.0)
        self.assertIsNone(p.inactivitate_zi_s)

    def test_varstnic(self):
        p = genereaza_profil(["varstnic"])
        self.assertEqual((p.temp_min, p.temp_max), (20.0, 27.0))
        self.assertEqual(p.inactivitate_zi_s, 3600)
        self.assertEqual(p.iesire_noapte, "atentie")

    def test_cel_mai_strict_castiga(self):
        p = genereaza_profil(["varstnic", "cardiac", "dementa", "astm"])
        self.assertEqual(p.inactivitate_zi_s, 30 * 60)   # cardiac < vârstnic
        self.assertEqual(p.iesire_noapte, "urgenta")    # demență > vârstnic
        self.assertEqual(p.temp_max, 27.0)
        self.assertEqual((p.umid_min, p.umid_max), (40.0, 60.0))
        self.assertEqual(p.factor_marja_gaz, 0.7)
        self.assertLessEqual(p.pondere, 1.5)
        self.assertGreater(p.pondere, 1.3)

    def test_ordinea_nu_conteaza(self):
        a = genereaza_profil(["astm", "varstnic", "cardiac"])
        b = genereaza_profil(["cardiac", "varstnic", "astm"])
        self.assertEqual(a, b)

    def test_normalizare(self):
        self.assertEqual(normalizeaza_categorii("Vârstnic, Astm / respirator"),
                         ("astm", "varstnic"))
        self.assertEqual(normalizeaza_categorii(["Boli cardiace", "Deficiențe de auz"]),
                         ("cardiac", "deficiente_auz"))
        self.assertEqual(normalizeaza_categorii(["nu_exista"]), ())
        self.assertEqual(normalizeaza_categorii([], varsta=78), ("varstnic",))

    def test_categorii_noi(self):
        orb = genereaza_profil(["orb"])
        self.assertEqual(orb.factor_marja_gaz, 0.8)
        self.assertEqual(orb.usa_deschisa_max_s, 300)
        sr = genereaza_profil(["scaun cu rotile"])
        self.assertEqual(sr.categorii, ("scaun_rotile",))
        self.assertEqual(sr.inactivitate_baie_s, 600)
        self.assertEqual(genereaza_profil(["Amputat"]).inactivitate_baie_s, 600)
        h = genereaza_profil(["Hipertensiune"])
        self.assertEqual(h.inactivitate_baie_s, 480)
        self.assertEqual(h.temp_max, 27.0)

    def test_hipertensiune_varstnic_cea_mai_stricta(self):
        p = genereaza_profil(["varstnic", "hipertensiune", "cardiac"])
        self.assertEqual(p.inactivitate_baie_s, 8 * 60)    # hipertensiune < cardiac
        self.assertEqual(p.inactivitate_zi_s, 30 * 60)     # cardiac < hipertensiune

    def test_toate_categoriile_au_reguli_si_pondere(self):
        from algoritm.profiluri import CATEGORII, PONDERI, REGULI_CATEGORII
        for c in CATEGORII:
            self.assertIn(c, REGULI_CATEGORII)
            self.assertIn(c, PONDERI)

    def test_combina_camera(self):
        ion = genereaza_profil(["varstnic"])
        ana = genereaza_profil([])
        p = combina_profile([ion, ana])
        self.assertEqual(p.temp_max, 27.0)
        self.assertEqual(p.pondere, ion.pondere)
        self.assertEqual(combina_profile([]), PROFIL_BAZA)


if __name__ == "__main__":
    unittest.main()
