"""Model de rutina gata invatat, pentru test si prezentare: N zile de viata simulate, ca motorul
sa nu astepte 7 zile pana recunoaste o abatere si sa aiba deja pragurile unei persoane.

    python scripts/model_rutina.py --locatar 5                  # 21 de zile, programul „Elena”
    python scripts/model_rutina.py --locatar 5 --zile 30 --arata # doar afiseaza, nu scrie

Ce se scrie (criptat cu cheia publica a casei, merge si fara stick):
  - rutina casei: pentru fiecare ora, cat de des e miscare (algoritm/rutina.py). Dupa 7 zile de
    observatii, o ora „mereu activa” fara nicio miscare devine alerta de rutina;
  - pragurile invatate ale persoanei (algoritm/praguri_adaptive.py): cat sta de obicei in baie
    (zi / noapte) si cat tin pauzele fara miscare ziua. Pragul de alerta devine 1,5 x durata
    obisnuita, intre 0,5x si 1,5x pragul din profilul ei (categoriile).

Modelul inlocuieste modelul casei din baza de date. Backend-ul il incarca la pornire (sau la
introducerea stick-ului): reporniti-l dupa script. Datele sunt simulate, nu ale cuiva real.
"""
from __future__ import annotations

import argparse
import random
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
sys.path.insert(0, str(BACKEND_DIR.parent))

from algoritm import Config, genereaza_profil  # noqa: E402
from algoritm.praguri_adaptive import PraguriAdaptive  # noqa: E402
from algoritm.rutina import Rutina  # noqa: E402
from app.config import incarca_setari  # noqa: E402
from app.db import BazaDate  # noqa: E402
from app.nucleu import greutate_model  # noqa: E402
from app.seif import Seif  # noqa: E402

# Ziua obisnuita a „Elenei” (81 de ani, dementa usoara, mobilitate redusa): pentru fiecare ora,
# probabilitatea de miscare in fiecare camera. Ziua 7-21 e plina; noaptea doar drumul la baie.
NOAPTE = {"dormitor": 0.15, "baie": 0.1, "hol": 0.05}
PROGRAM_ELENA: dict[int, dict[str, float]] = {
    **{h: NOAPTE for h in (0, 1, 4, 5)},
    2: {"dormitor": 0.3, "baie": 0.35, "hol": 0.1},
    3: {"dormitor": 0.25, "baie": 0.3, "hol": 0.08},
    6: {"dormitor": 0.6, "baie": 0.45},
    7: {"dormitor": 0.95, "baie": 0.95, "bucatarie": 0.55},
    8: {"bucatarie": 0.97, "living": 0.45, "baie": 0.2},
    9: {"living": 0.96, "bucatarie": 0.3, "baie": 0.3},
    10: {"living": 0.96, "bucatarie": 0.35},
    11: {"living": 0.95, "bucatarie": 0.5, "baie": 0.3},
    12: {"bucatarie": 0.97, "living": 0.5},
    13: {"dormitor": 0.85, "baie": 0.3},
    14: {"dormitor": 0.8, "living": 0.4},
    15: {"living": 0.95, "bucatarie": 0.4, "baie": 0.3},
    16: {"living": 0.9, "hol": 0.65},
    17: {"living": 0.93, "hol": 0.45, "bucatarie": 0.3},
    18: {"living": 0.95, "bucatarie": 0.6},
    19: {"bucatarie": 0.96, "living": 0.6},
    20: {"living": 0.92, "baie": 0.6},
    21: {"baie": 0.85, "dormitor": 0.92},
    22: {"dormitor": 0.6, "baie": 0.2},
    23: {"dormitor": 0.3, "baie": 0.1},
}
CATEGORII_ELENA = ["varstnic", "mobilitate_redusa", "dementa"]


def simuleaza_rutina(cfg: Config, zile: int, rng: random.Random) -> dict:
    """Ruleaza algoritmul real al rutinei peste `zile` zile simulate."""
    r = Rutina(cfg.camere, min_zile=cfg.rutina_min_zile, prag=cfg.rutina_prag)
    t = 0.0
    r.tick(t, 0)
    for _ in range(zile):
        for ora in range(24):
            for camera, p in PROGRAM_ELENA[ora].items():
                if camera in cfg.camere and rng.random() < p:
                    r.miscare(camera)
            t += 3600
            r.tick(t, (ora + 1) % 24)
    return r.exporta()


def simuleaza_praguri(pid: int, zile: int, rng: random.Random) -> dict:
    """Duratele obisnuite ale persoanei (secunde): baia ~6 min ziua, ~4 min noaptea,
    pauze fara miscare ziua ~20 min (citit, televizor)."""
    def durate(n, medie_min, abatere_min, minim_min, maxim_min):
        return [round(60 * min(maxim_min, max(minim_min, rng.gauss(medie_min, abatere_min))), 1) for _ in range(n)]

    return {
        f"{pid}|baie|zi": durate(min(60, 2 * zile), 6.5, 1.3, 3.5, 10),
        f"{pid}|baie|noapte": durate(min(60, zile), 4.0, 1.0, 2, 7),
        f"{pid}|zi|zi": durate(min(60, 3 * zile), 20, 7, 6, 38),
    }


def minute(s: float | None) -> str:
    return "—" if not s else f"{s / 60:.0f} min"


def descrie(pid: int, model: dict, categorii: list[str], cfg: Config) -> None:
    rutina = model["rutina"]
    active = [h for h in range(24) if rutina["p_casa"][h] >= cfg.rutina_prag]
    print(f"Rutina casei: {min(rutina['observatii'])} zile observate; orele cu miscare aproape sigura "
          f"(alerta daca trec fara nicio miscare): {', '.join(f'{h:02d}' for h in active)}")

    profil = genereaza_profil(categorii)
    adaptiv = PraguriAdaptive(memorie=cfg.adaptiv_memorie, min_esantioane=cfg.adaptiv_min_esantioane,
                              cuantila_=cfg.adaptiv_cuantila, factor=cfg.adaptiv_factor,
                              min_frac=cfg.adaptiv_min_frac, max_frac=cfg.adaptiv_max_frac)
    adaptiv.importa(model["adaptiv"])
    print(f"Pragurile persoanei #{pid} (profil: {', '.join(categorii)}):")
    for tip, per, baza, text in (("baie", "zi", profil.inactivitate_baie_s, "baie, ziua"),
                                 ("baie", "noapte", profil.inactivitate_baie_s, "baie, noaptea"),
                                 ("zi", "zi", profil.inactivitate_zi_s, "fara miscare, ziua")):
        print(f"  {text:<20} de obicei {minute(adaptiv.obisnuit_s(pid, tip, per)):>7}   "
              f"profil {minute(baza):>7} -> alerta dupa {minute(adaptiv.limita(pid, tip, per, baza))}")


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--locatar", type=int, required=True, help="id-ul persoanei (scripts/schimba_pin.py --lista)")
    p.add_argument("--zile", type=int, default=21, help="cate zile simulate (minim 7, cat cere rutina)")
    p.add_argument("--categorii", default=",".join(CATEGORII_ELENA), help="pentru afisarea pragurilor")
    p.add_argument("--seed", type=int, default=2026)
    p.add_argument("--arata", action="store_true", help="doar afiseaza modelul, nu-l scrie")
    a = p.parse_args()
    if a.zile < 7:
        p.error("--zile: minim 7 (sub atat rutina nu e folosita)")

    cfg = Config()
    rng = random.Random(a.seed)
    model = {"rutina": simuleaza_rutina(cfg, a.zile, rng), "adaptiv": simuleaza_praguri(a.locatar, a.zile, rng)}
    descrie(a.locatar, model, [c for c in a.categorii.split(",") if c], cfg)
    if a.arata:
        return 0

    setari = incarca_setari()
    db = BazaDate(setari.db_path, Seif(setari.cheie_publica, setari.fernet_key or None), secret_pin=setari.jwt_secret)
    try:
        if not db._exec("SELECT 1 FROM locatari WHERE id = ?", (a.locatar,)).fetchone():
            print(f"Nu exista persoana #{a.locatar}.")
            return 1
        db.salveaza_model_rutina(model)
    finally:
        db.inchide()
    print(f"Model scris ({greutate_model(model)} observatii). Reporniti backend-ul ca sa-l incarce.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
