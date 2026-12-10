"""Profilurile de risc (pasii 3.1, 3.2, 3.4).

Un Profil = setul de praguri si reguli aplicate unei persoane.
Generatorul porneste de la PROFIL_BAZA si combina regulile fiecarei categorii
bifate. La conflict castiga regula CEA MAI STRICTA:
  - interval de temperatura/umiditate: cel mai ingust;
  - praguri de gaz: cel mai mic;
  - timpi de inactivitate: cel mai scurt;
  - nivelul unei reguli: cel mai sever;
  - optiunile booleene: activ daca le cere oricine.

Justificarea fiecarui prag: docs/surse.txt
"""
from __future__ import annotations

import logging
import unicodedata
from dataclasses import dataclass, fields, replace
from functools import lru_cache
from typing import Iterable, Optional, Tuple

log = logging.getLogger("algoritm.profiluri")

CATEGORII = (
    "varstnic", "imobilizat", "copil", "mobilitate_redusa",
    "astm", "cardiac", "deficiente_auz", "dementa",
    "orb", "scaun_rotile", "amputat", "hipertensiune",
    "autism", "mut",
)

# Sinonime acceptate (din formularul de profil al Persoanei 5 / baza de date)
_ALIAS = {
    "varstnic": "varstnic", "batran": "varstnic", "varstnic_peste_70": "varstnic",
    "imobilizat": "imobilizat", "imobilizat_la_pat": "imobilizat",
    "copil": "copil",
    "mobilitate_redusa": "mobilitate_redusa", "mobilitate": "mobilitate_redusa",
    "astm": "astm", "respirator": "astm", "astm_respirator": "astm",
    "astm_/_respirator": "astm", "boli_respiratorii": "astm",
    "cardiac": "cardiac", "boli_cardiace": "cardiac", "cardiace": "cardiac",
    "deficiente_auz": "deficiente_auz", "deficiente_de_auz": "deficiente_auz",
    "auz": "deficiente_auz", "surd": "deficiente_auz",
    "dementa": "dementa", "alzheimer": "dementa",
    "orb": "orb", "nevazator": "orb", "deficiente_de_vedere": "orb",
    "deficiente_vedere": "orb", "vedere": "orb",
    "scaun_rotile": "scaun_rotile", "scaun_cu_rotile": "scaun_rotile",
    "carucior": "scaun_rotile", "carucior_cu_rotile": "scaun_rotile",
    "persoana_in_scaun_cu_rotile": "scaun_rotile",
    "amputat": "amputat", "amputare": "amputat", "proteza": "amputat",
    "autism": "autism", "tulburare_de_spectru_autist": "autism", "tsa": "autism",
    "mut": "mut", "muta": "mut", "fara_vorbire": "mut", "nu_vorbeste": "mut", "afazie": "mut",
    "hipertensiune": "hipertensiune", "hipertensiv": "hipertensiune",
    "tensiune": "hipertensiune", "hta": "hipertensiune",
    "hipertensiune_arteriala": "hipertensiune",
}

_NIVEL_RANG = {None: -1, "info": 0, "atentie": 1, "urgenta": 2}


@dataclass(frozen=True)
class Profil:
    # 3.1 praguri de baza (pentru orice locatar)
    temp_min: float = 18.0
    temp_max: float = 30.0
    umid_min: float = 30.0
    umid_max: float = 70.0
    # fractiunea din marja (prag - baza) a senzorilor MQ; 0.7 = prag cu 30% mai mic
    factor_marja_gaz: float = 1.0
    # durate (secunde reale); None = regula nu se aplica
    inactivitate_zi_s: Optional[float] = None
    inactivitate_baie_s: Optional[float] = None
    pat_fara_miscare_s: Optional[float] = None
    usa_deschisa_max_s: Optional[float] = None
    copil_singur_s: Optional[float] = None
    # nivelul alertei la iesirea din casa noaptea (None = nu se verifica)
    iesire_noapte: Optional[str] = None
    # optiuni
    pat_noapte_gol: bool = False
    copil: bool = False
    ventilator_aer_prost: bool = False
    alerte_vizuale: bool = False
    # ponderea de vulnerabilitate pentru scorul de risc (3.7)
    pondere: float = 1.0
    categorii: Tuple[str, ...] = ()


PROFIL_BAZA = Profil()

# 3.2 - modificarile pe categorii (sursele: docs/surse.txt)
REGULI_CATEGORII = {
    "varstnic": dict(temp_min=20.0, temp_max=27.0, inactivitate_zi_s=60 * 60,
                     iesire_noapte="atentie"),
    "imobilizat": dict(pat_noapte_gol=True, pat_fara_miscare_s=2 * 3600),
    "copil": dict(copil=True, copil_singur_s=60),
    "mobilitate_redusa": dict(inactivitate_baie_s=15 * 60),
    "astm": dict(factor_marja_gaz=0.7, umid_min=40.0, umid_max=60.0,
                 ventilator_aer_prost=True),
    "cardiac": dict(inactivitate_zi_s=30 * 60, inactivitate_baie_s=20 * 60,
                    temp_max=27.0),
    "deficiente_auz": dict(alerte_vizuale=True),
    "dementa": dict(iesire_noapte="urgenta", usa_deschisa_max_s=2 * 60),
    # Nu vede fumul/flacara si nu observa usa lasata deschisa: praguri de gaz
    # mai mici, usa deschisa semnalata mai devreme.
    "orb": dict(factor_marja_gaz=0.8, usa_deschisa_max_s=5 * 60,
                inactivitate_baie_s=30 * 60, iesire_noapte="atentie"),
    # Risc la transferuri (pat/baie/toaleta): baia e locul cel mai periculos.
    "scaun_rotile": dict(inactivitate_baie_s=10 * 60, inactivitate_zi_s=2 * 3600),
    # Echilibru precar la trezire si la baie: baie scurta, inactivitate de zi mai scurta.
    "amputat": dict(inactivitate_baie_s=10 * 60, inactivitate_zi_s=60 * 60,
                    iesire_noapte="atentie"),
    # Ameteala/lesin (ortostatic, caldura): caderea in baie trebuie prinsa repede.
    "hipertensiune": dict(inactivitate_baie_s=8 * 60, inactivitate_zi_s=45 * 60,
                          temp_max=27.0, iesire_noapte="atentie"),
    # Nu schimba pragurile senzorilor: conteaza cum i se vorbeste (interfata fara zgomot si surprize,
    # panou de pictograme), nu cand se declanseaza o alarma.
    "autism": dict(),
    # Nu poate striga dupa ajutor: raspunde gestul cu mana ridicata si panoul de pictograme. Fara lumini
    # care clipesc (ar putea deranja o persoana cu autism), deci pragurile raman cele de baza.
    "mut": dict(),
}

# 3.7 - ponderea de vulnerabilitate pe categorie
PONDERI = {
    "varstnic": 1.2, "imobilizat": 1.4, "copil": 1.2, "mobilitate_redusa": 1.3,
    "astm": 1.2, "cardiac": 1.3, "deficiente_auz": 1.1, "dementa": 1.3,
    "orb": 1.2, "scaun_rotile": 1.3, "amputat": 1.3, "hipertensiune": 1.3,
    "autism": 1.1, "mut": 1.2,
}
PONDERE_MAX = 1.5
PONDERE_EXTRA = 0.05  # pentru fiecare categorie in plus (vulnerabilitati cumulate)

_MAX = {"temp_min", "umid_min"}                                   # mai strict = mai mare
_MIN = {"temp_max", "umid_max", "factor_marja_gaz"}               # mai strict = mai mic
_DURATE = {"inactivitate_zi_s", "inactivitate_baie_s", "pat_fara_miscare_s",
           "usa_deschisa_max_s", "copil_singur_s"}
_NIVEL = {"iesire_noapte"}
_BOOL = {"pat_noapte_gol", "copil", "ventilator_aer_prost", "alerte_vizuale"}


def _cheie(text) -> str:
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return text.strip().lower().replace("-", "_").replace(" ", "_")


def normalizeaza_categorii(categorii, varsta: Optional[int] = None) -> Tuple[str, ...]:
    """Accepta lista sau text "varstnic, astm"; ignora (cu avertisment) ce nu cunoaste."""
    if categorii is None:
        categorii = ()
    if isinstance(categorii, str):
        categorii = categorii.replace(";", ",").split(",")
    rezultat = set()
    for c in categorii:
        if not str(c).strip():
            continue
        k = _ALIAS.get(_cheie(c))
        if k is None:
            log.warning("Categorie necunoscuta ignorata: %r", c)
        else:
            rezultat.add(k)
    if varsta is not None:
        try:
            if int(varsta) >= 70:
                rezultat.add("varstnic")
        except (TypeError, ValueError):
            pass
    return tuple(sorted(rezultat))


def _combina_doua(a: Profil, b: Profil) -> Profil:
    """Combina doua profiluri; castiga valoarea cea mai stricta."""
    noi = {}
    for f in fields(Profil):
        n = f.name
        va, vb = getattr(a, n), getattr(b, n)
        if n in _MAX:
            noi[n] = max(va, vb)
        elif n in _MIN:
            noi[n] = min(va, vb)
        elif n in _DURATE:
            noi[n] = vb if va is None else (va if vb is None else min(va, vb))
        elif n in _NIVEL:
            noi[n] = va if _NIVEL_RANG[va] >= _NIVEL_RANG[vb] else vb
        elif n in _BOOL:
            noi[n] = va or vb
    rez = replace(a, **noi)
    # siguranta: un interval combinat nu poate deveni vid
    if rez.temp_min > rez.temp_max:
        m = (rez.temp_min + rez.temp_max) / 2
        rez = replace(rez, temp_min=m, temp_max=m)
    if rez.umid_min > rez.umid_max:
        m = (rez.umid_min + rez.umid_max) / 2
        rez = replace(rez, umid_min=m, umid_max=m)
    return rez


def _pondere(categorii: Iterable[str]) -> float:
    p = [PONDERI[c] for c in categorii]
    if not p:
        return 1.0
    return round(min(PONDERE_MAX, max(p) + PONDERE_EXTRA * (len(p) - 1)), 3)


@lru_cache(maxsize=64)
def _genereaza(cats: Tuple[str, ...]) -> Profil:
    p = PROFIL_BAZA
    for c in cats:
        p = _combina_doua(p, replace(PROFIL_BAZA, **REGULI_CATEGORII[c]))
    return replace(p, pondere=_pondere(cats), categorii=cats)


def genereaza_profil(categorii=(), varsta: Optional[int] = None) -> Profil:
    """3.4 - GENERATORUL DE PROFIL: baza + regulile fiecarei categorii bifate."""
    return _genereaza(normalizeaza_categorii(categorii, varsta))


def combina_profile(profile: Iterable[Profil]) -> Profil:
    """Profilul unei camere cu mai multe persoane: cel mai strict + ponderea maxima."""
    profile = list(profile)
    if not profile:
        return PROFIL_BAZA
    rez = profile[0]
    for p in profile[1:]:
        rez = _combina_doua(rez, p)
    cats = tuple(sorted({c for p in profile for c in p.categorii}))
    return replace(rez, pondere=max(p.pondere for p in profile), categorii=cats)


def descrie_profil(p: Profil) -> dict:
    """Pentru afisare (Persoana 5) si pentru juriu: ce reguli se aplica."""
    return {f.name: getattr(p, f.name) for f in fields(Profil)}
