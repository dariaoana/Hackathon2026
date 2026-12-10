"""Chat intre persoana de acasa (ecranul casei, persoane cu dizabilitati) si apartinatori.

Pornit de la propunerea din echipa (mesaje fixe, fara text liber). Persoana de acasa are doar
raspunsuri rapide: pe ecranul tactil e greu de scris, iar un buton nu are ce sa injecteze.
Locatarii fara acces redus si adminul (pe telefon sau pe ecran, cu PIN) au alte raspunsuri
rapide si pot scrie si un mesaj propriu (curatat si scurtat aici).

Mesajele stau doar in memorie (ultimele MAXIM): nu se scriu pe disc si nu ajung in jurnal sau
in loguri, pentru ca pot contine date despre sanatate.
"""
from __future__ import annotations

import re
import unicodedata
from collections import deque

MAX_TEXT = 300
MAXIM = 60

# id -> (text, efect). Efect: "ajutor" = cheama ajutor (escaladare), "bine" = confirma alertele active.
DE_LA_PERSOANA = {
    "ajutor": ("Am nevoie de ajutor", "ajutor"),
    "doare": ("Ma doare", "ajutor"),
    "bine": ("Sunt bine", "bine"),
    "vino": ("Vino la mine", None),
    "suna": ("Suna-ma", None),
    "mancare": ("Mi-e foame sau sete", None),
    "baie": ("Trebuie sa merg la baie", None),
    "da": ("Da", None),
    "nu": ("Nu", None),
    "multumesc": ("Multumesc", None),
}
DE_LA_APARTINATOR = {
    "vin": ("Vin acum", None),
    "te_sun": ("Te sun acum", None),
    "stai": ("Ramai pe loc, vin imediat", None),
    "112": ("Am sunat la 112", None),
    "esti_bine": ("Esti bine?", None),
    "medicamente": ("Ai luat medicamentele?", None),
    "apa": ("Bea un pahar cu apa", None),
    "respira": ("Respira adanc, esti in siguranta", None),
    "ok": ("Am vazut, multumesc", None),
}
CATALOG = {"persoana": DE_LA_PERSOANA, "apartinator": DE_LA_APARTINATOR}

_SPATII = re.compile(r"\s+")


def catalog_public() -> dict:
    return {de: [{"id": i, "text": t} for i, (t, _) in m.items()] for de, m in CATALOG.items()}


def curata_text(text: str) -> str:
    """Fara caractere de control sau invizibile, spatiile stranse, cel mult MAX_TEXT semne.
    Interfata il afiseaza ca text (React), niciodata ca HTML."""
    text = unicodedata.normalize("NFC", text)
    # spatiile albe (tab, rand nou) devin spatii; restul caracterelor de control / invizibile dispar
    text = "".join(" " if c.isspace() else c for c in text if c.isspace() or unicodedata.category(c)[0] != "C")
    text = _SPATII.sub(" ", text).strip()
    return text[:MAX_TEXT]


class Conversatie:
    def __init__(self, maxim: int = MAXIM):
        self._mesaje: deque[dict] = deque(maxlen=maxim)
        self._nr = 0

    def _pune(self, de: str, id_: str, text: str, nume: str | None, timp: float) -> dict:
        self._nr += 1
        m = {"tip": "mesaj_chat", "nr": self._nr, "de": de, "id": id_, "text": text,
             "nume": nume, "timp": round(timp, 1)}
        self._mesaje.append(m)
        return m

    def adauga(self, de: str, id_: str, timp: float, nume: str | None = None) -> tuple[dict, str | None] | None:
        """Un raspuns rapid din catalogul celui care trimite. None = id necunoscut pentru el."""
        intrare = CATALOG.get(de, {}).get(id_)
        if intrare is None:
            return None
        return self._pune(de, id_, intrare[0], nume, timp), intrare[1]

    def adauga_text(self, de: str, text: str, timp: float, nume: str | None = None) -> dict | None:
        """Mesaj scris de mana (doar apartinatorii). None = gol dupa curatare."""
        text = curata_text(text)
        if not text:
            return None
        return self._pune(de, "liber", text, nume, timp)

    def lista(self) -> list[dict]:
        return list(self._mesaje)
