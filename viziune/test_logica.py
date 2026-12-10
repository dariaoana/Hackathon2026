"""Teste pentru logică, fără cameră și fără modele:  python -m unittest test_logica -v"""
import os
import tempfile
import time
import unittest
from pathlib import Path

import numpy as np
from cryptography.fernet import Fernet

os.environ.setdefault("JWT_SECRET", "secret-de-test")
os.environ.setdefault("CHEIE_INTERNA", "cheie-de-test")

import securitate  # noqa: E402
from arduino import crc8, cu_crc, parseaza_linie  # noqa: E402
from baza_fete import BazaFete, emb_in_text, text_in_emb  # noqa: E402
from clipuri import Clipuri, despacheteaza, impacheteaza  # noqa: E402
from fete import Vivacitate, media_embedding, potriveste  # noqa: E402
from pozitie import AnalizaPoza  # noqa: E402
from urmarire import Urmarire  # noqa: E402


def emb(seed):
    e = np.random.default_rng(seed).normal(size=128).astype(np.float32)
    return e / np.linalg.norm(e)


class TestProtocolArduino(unittest.TestCase):
    def test_crc_ca_pe_arduino(self):
        self.assertEqual(crc8(b"123456789"), 0xF4)
        self.assertEqual(crc8(b'{"seq":152,"camera":"bucatarie","gaz":180,"co":40,"flacara":0,"curent":1}'), 0x01)
        self.assertEqual(cu_crc("relEU:1:on"), b"RELEU:1:ON*21\n")

    def test_linie(self):
        self.assertEqual(parseaza_linie(b'{"seq":1,"camera":"hol","sonerie":1}*' + b"%02X" % crc8(b'{"seq":1,"camera":"hol","sonerie":1}') + b"\n")["sonerie"], 1)
        self.assertIsNone(parseaza_linie(b'{"seq":1}*00\n'))
        self.assertIsNone(parseaza_linie(b"gunoi"))


class TestRecunoastere(unittest.TestCase):
    def test_potrivire(self):
        baza = {1: {"nume": "Ion", "emb": emb(1)}, 2: {"nume": "Ana", "emb": emb(2)}}
        zgomot = emb(1) + 0.02 * emb(99)
        pid, nume, scor = potriveste(zgomot / np.linalg.norm(zgomot), baza, 0.363)
        self.assertEqual((pid, nume), (1, "Ion"))
        self.assertGreater(scor, 0.9)
        self.assertIsNone(potriveste(emb(50), baza, 0.363)[0])   # străin
        self.assertIsNone(potriveste(emb(1), {}, 0.363)[0])      # bază goală

    def test_media(self):
        m = media_embedding([emb(1), emb(1)])
        self.assertAlmostEqual(float(np.linalg.norm(m)), 1.0, places=5)

    def test_embedding_text(self):
        e = emb(3)
        self.assertTrue(np.allclose(text_in_emb(emb_in_text(e)), e, atol=1e-6))
        with self.assertRaises(ValueError):
            text_in_emb(emb_in_text(np.zeros(10, np.float32)))


class TestVivacitate(unittest.TestCase):
    @staticmethod
    def fata(nas_x, dx=0.0):
        # x,y,w,h, ochi dr, ochi st, nas, gură, scor
        return np.array([100 + dx, 100, 80, 80, 120 + dx, 120, 160 + dx, 120, nas_x + dx, 145, 0, 0, 0, 0, 0.9], np.float32)

    def test_poza_miscata_nu_trece(self):
        v = Vivacitate(0.12, 3.0)
        for i in range(10):
            v.adauga(self.fata(140, dx=i * 5), acum=i * 0.1)   # translație pură
        self.assertFalse(v.viu())

    def test_cap_intors_trece(self):
        v = Vivacitate(0.12, 3.0)
        for i, nx in enumerate([140, 133, 128, 135, 146, 152]):
            v.adauga(self.fata(nx), acum=i * 0.2)
        self.assertTrue(v.viu())


def corp(mana_dr_sus=False, culcat=False, zgomot=0.0, deplasare=0.0, scor=0.9):
    """Cele 17 puncte MoveNet (x, y, scor) ale unei persoane in picioare; `culcat` o intinde pe jos."""
    p = np.zeros((17, 3), np.float32)
    p[:, 2] = scor
    p[0, :2] = (130, 60)                              # nas
    p[1, :2], p[2, :2] = (122, 52), (138, 52)         # ochi
    p[3, :2], p[4, :2] = (112, 58), (148, 58)         # urechi
    p[5, :2], p[6, :2] = (100, 100), (160, 100)       # umeri
    p[7, :2], p[8, :2] = (95, 140), (165, 140)        # coate
    p[9, :2], p[10, :2] = (95, 180), (165, 180)       # maini
    p[11, :2], p[12, :2] = (108, 200), (152, 200)     # solduri
    p[13, :2], p[14, :2] = (108, 270), (152, 270)     # genunchi
    p[15, :2], p[16, :2] = (108, 340), (152, 340)     # glezne
    if mana_dr_sus:
        p[8, :2], p[10, :2] = (170, 80), (172, 40)    # cotul si mana dreapta in sus, mai sus de umar
    if culcat:
        p[:, [0, 1]] = p[:, [1, 0]]                   # transpusa: trunchiul devine orizontal
    p[:, :2] += deplasare + np.random.default_rng(1).normal(0, zgomot, (17, 2)).astype(np.float32)
    return p


def ruleaza(analiza, secunde, cadru, pas=0.4, start=0.0):
    """Hrănește analiza cu `cadru` (o functie de timp) cate un pas; intoarce [(t, eveniment), ...]."""
    ev, t = [], start
    while t <= start + secunde + 1e-9:
        for e in analiza.actualizeaza(cadru(t), t):
            ev.append((round(t, 1), e))
        t += pas
    return ev


class TestPozitie(unittest.TestCase):
    def test_in_picioare_nu_da_nimic(self):
        self.assertEqual(ruleaza(AnalizaPoza(), 60, lambda t: corp(zgomot=1.0)), [])

    def test_mana_ridicata_tinuta_cheama_ajutor_o_data(self):
        ev = ruleaza(AnalizaPoza(), 10, lambda t: corp(mana_dr_sus=True))
        self.assertEqual([e for _, e in ev], ["gest_sos"])
        self.assertGreaterEqual(ev[0][0], 2.0)               # abia dupa MANA_TINUTA_S

    def test_mana_ridicata_scurt_nu_conteaza(self):
        a = AnalizaPoza()
        ev = ruleaza(a, 1.2, lambda t: corp(mana_dr_sus=True)) + ruleaza(a, 6, lambda t: corp(), start=1.6)
        self.assertEqual(ev, [])

    def test_gestul_se_poate_repeta_dupa_ce_mana_coboara(self):
        a = AnalizaPoza()
        ev = ruleaza(a, 3, lambda t: corp(mana_dr_sus=True))
        ev += ruleaza(a, 3, lambda t: corp(), start=3.2)
        ev += ruleaza(a, 3, lambda t: corp(mana_dr_sus=True), start=6.4)
        self.assertEqual([e for _, e in ev], ["gest_sos", "gest_sos"])

    def test_gestul_poate_fi_oprit(self):
        self.assertEqual(ruleaza(AnalizaPoza(gest=False), 10, lambda t: corp(mana_dr_sus=True)), [])

    def test_persoana_intinsa_si_nemiscata_da_alarma(self):
        ev = ruleaza(AnalizaPoza(), 30, lambda t: corp(culcat=True, zgomot=3.0))
        self.assertEqual([e for _, e in ev], ["cazut"])
        self.assertTrue(8.0 <= ev[0][0] <= 10.0)

    def test_aplecarea_scurta_nu_e_cadere(self):
        a = AnalizaPoza()
        ev = ruleaza(a, 5, lambda t: corp(culcat=True))
        ev += ruleaza(a, 20, lambda t: corp(), start=5.4)
        self.assertEqual(ev, [])

    def test_intinsa_dar_se_misca_alarma_abia_dupa_mult_timp(self):
        # se misca vizibil (cativa pixeli pe fiecare cadru): nu e „inconstienta”, dar nici nu se ridica
        miscare = lambda t: corp(culcat=True, deplasare=np.array([22 * np.sin(t * 3), 16 * np.cos(t * 3)], np.float32))
        ev = ruleaza(AnalizaPoza(), 60, miscare)
        self.assertEqual([e for _, e in ev], ["cazut_miscare"])
        self.assertGreaterEqual(ev[0][0], 45.0)

    def test_alarma_o_singura_data_pana_se_ridica(self):
        a = AnalizaPoza()
        ev = ruleaza(a, 30, lambda t: corp(culcat=True))
        ev += ruleaza(a, 6, lambda t: corp(), start=30.4)                 # s-a ridicat
        ev += ruleaza(a, 20, lambda t: corp(culcat=True), start=36.8)     # a cazut din nou
        self.assertEqual([e for _, e in ev], ["cazut", "cazut"])

    def test_iese_din_cadru_inainte_de_alarma_nu_ramane_pe_jumatate(self):
        a = AnalizaPoza()
        ev = ruleaza(a, 4, lambda t: corp(culcat=True))
        ev += ruleaza(a, 5, lambda t: None, start=4.4)                    # nu se mai vede
        ev += ruleaza(a, 5, lambda t: corp(culcat=True), start=9.8)       # reapare intinsa: socoteala reincepe
        self.assertEqual(ev, [])

    def test_cadere_oprita_pentru_camera_din_dormitor(self):
        self.assertEqual(ruleaza(AnalizaPoza(cadere=False), 60, lambda t: corp(culcat=True)), [])

    def test_puncte_nesigure_nu_declanseaza_nimic(self):
        self.assertEqual(ruleaza(AnalizaPoza(), 30, lambda t: corp(mana_dr_sus=True, culcat=True, scor=0.1)), [])


class TestUrmarire(unittest.TestCase):
    def test_recunoscut_recent(self):
        u = Urmarire(lambda ev: None, 1800)
        self.assertIsNone(u.recunoscut_recent(120))
        u.identificat(3, "Ion", "hol")
        self.assertEqual(u.recunoscut_recent(120), 3)
        u.persoana = (3, "Ion", time.time() - 500)
        self.assertIsNone(u.recunoscut_recent(120))   # a plecat de mult: alarma nu se pune pe numele lui

    def test_traseu(self):
        ev = []
        u = Urmarire(ev.append, 1800)
        u.prezenta("baie")                       # nimeni identificat încă
        self.assertEqual(ev, [])
        u.identificat(3, "Ion", "hol")
        u.prezenta("hol")                        # aceeași cameră: fără eveniment nou
        u.prezenta("baie")
        self.assertEqual([e["camera"] for e in ev], ["hol", "baie"])
        self.assertEqual(ev[-1], {"tip": "persoana", "id": 3, "nume": "Ion", "camera": "baie"})


class TestDate(unittest.TestCase):
    def test_baza_criptata(self):
        with tempfile.TemporaryDirectory() as d:
            f = Fernet(Fernet.generate_key())
            cale = Path(d) / "fete.enc"
            b = BazaFete(f, cale)
            b.adauga(1, "Ion", emb(1))
            self.assertNotIn(b"Ion", cale.read_bytes())   # pe disc nu se vede nimic
            self.assertEqual(len(BazaFete(f, cale)), 1)
            self.assertTrue(b.sterge(1))
            self.assertEqual(len(BazaFete(f, cale)), 0)

    def test_clipuri(self):
        self.assertEqual(despacheteaza(impacheteaza([b"a", b"bcd", b""])), [b"a", b"bcd", b""])
        with tempfile.TemporaryDirectory() as d:
            c = Clipuri(Path(d), Fernet(Fernet.generate_key()), 10, 5, 24)
            self.assertEqual(c.citeste("../../etc/passwd"), [])
            vechi = Path(d) / f"{int(time.time()) - 25 * 3600}_abcdef12.clip"
            vechi.write_bytes(b"x")
            self.assertEqual(c.curata(), 1)


class TestSecuritate(unittest.TestCase):
    def test_token(self):
        from jose import jwt

        bun = jwt.encode({"rol": "locatar", "exp": int(time.time()) + 60}, "secret-de-test", algorithm="HS256")
        expirat = jwt.encode({"rol": "locatar", "exp": int(time.time()) - 60}, "secret-de-test", algorithm="HS256")
        vizitator = jwt.encode({"rol": "vizitator", "exp": int(time.time()) + 60}, "secret-de-test", algorithm="HS256")
        fals = jwt.encode({"rol": "admin", "exp": int(time.time()) + 60}, "alt-secret", algorithm="HS256")
        roluri = ("admin", "locatar")
        self.assertIsNotNone(securitate.verifica_token(bun, roluri))
        self.assertIsNone(securitate.verifica_token(expirat, roluri))
        self.assertIsNone(securitate.verifica_token(vizitator, roluri))   # vizitatorul nu vede camera
        self.assertIsNone(securitate.verifica_token(fals, roluri))
        self.assertTrue(securitate.cheie_interna_ok("cheie-de-test"))
        self.assertFalse(securitate.cheie_interna_ok("gresit"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
