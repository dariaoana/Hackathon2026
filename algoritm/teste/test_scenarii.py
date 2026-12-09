"""Rulează toate scenariile JSON din algoritm/scenarii ca teste (3.12)."""
import glob
import os
import unittest

from algoritm.ruleaza_scenariu import DIR_SCENARII, incarca, ruleaza, verifica


class TestScenarii(unittest.TestCase):
    def test_toate_scenariile(self):
        fisiere = sorted(glob.glob(os.path.join(DIR_SCENARII, "*.json")))
        self.assertTrue(fisiere)
        for cale in fisiere:
            with self.subTest(scenariu=os.path.basename(cale)):
                sc = incarca(cale)
                self.assertEqual(verifica(sc, ruleaza(sc)), [])


if __name__ == "__main__":
    unittest.main()
