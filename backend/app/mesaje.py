"""Chat cu mesaje fixe între persoana de pe display și aparținător. Fără text liber:
de pe telefon sau de pe ecran se trimite doar un id din catalog (nimic de injectat, nimic medical în loguri)."""
from collections import deque

# id -> (text, efect). Efect: "ajutor" = cere ajutor (escaladare), "bine" = confirmă alertele active.
DE_LA_PERSOANA = {
    "ajutor": ("Am nevoie de ajutor", "ajutor"),
    "doare": ("Mă doare", "ajutor"),
    "suna": ("Sună-mă", None),
    "vino": ("Vino la mine", None),
    "bine": ("Sunt bine", "bine"),
    "mancare": ("Mi-e foame sau sete", None),
}
DE_LA_APARTINATOR = {
    "vin": ("Vin acum", None),
    "112": ("Am sunat la 112", None),
    "stai": ("Rămâi pe loc, vin imediat", None),
    "te_sun": ("Te sun acum", None),
    "ok": ("Am văzut, mulțumesc", None),
    "respira": ("Respiră adânc, ești în siguranță", None),
}
CATALOG = {"persoana": DE_LA_PERSOANA, "apartinator": DE_LA_APARTINATOR}


def catalog_public() -> dict:
    return {de: [{"id": i, "text": t} for i, (t, _) in m.items()] for de, m in CATALOG.items()}


class Conversatie:
    """Ultimele mesaje, doar în memorie (nu se scriu pe disc, nu se pierd la un restart important)."""
    def __init__(self, maxim: int = 30):
        self._mesaje: deque[dict] = deque(maxlen=maxim)

    def adauga(self, de: str, id_: str, timp: float) -> tuple[dict, str | None] | None:
        intrare = CATALOG.get(de, {}).get(id_)
        if intrare is None:
            return None
        m = {"tip": "mesaj_chat", "de": de, "id": id_, "text": intrare[0], "timp": round(timp, 1)}
        self._mesaje.append(m)
        return m, intrare[1]

    def lista(self) -> list[dict]:
        return list(self._mesaje)
