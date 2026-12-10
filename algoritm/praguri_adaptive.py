"""Praguri adaptive de inactivitate, învățate pentru fiecare persoană (3.14 extins).

Ideea: pragul din profil (ex. 15 min în baie pentru mobilitate redusă) e o valoare
de pornire pentru „o persoană oarecare”. Cineva care stă de obicei 4 minute în
baie ar trebui alertat mai repede; cineva care stă de obicei 12 minute nu
trebuie alertat fals. Motorul învață deci, pentru fiecare persoană:
  - "baie": cât stă de obicei în baie (de la intrare până la ieșire);
  - "zi":   cât durează de obicei pauzele fără mișcare dintr-o cameră, în timpul zilei.
Fiecare tip e ținut separat pe perioade (zi / noapte), cu revenire la toate
datele dacă perioada are prea puține observații.

Pragul adaptiv = cuantila 95% a duratelor obișnuite x factor (1.5), dar:
  - nu e folosit înainte de `min_esantioane` observații; de acolo trece TREPTAT de la
    pragul din profil la cel învățat: pondere = n / esantioane_plin (1.0 de la
    `esantioane_plin` observații în sus), deci fără salt brusc;
  - rămâne între `min_frac` x și `max_frac` x pragul din profil (siguranța nu poate
    fi „învățată” până la dispariție, iar profilul rămâne reperul medical);
  - episoadele care au declanșat o alertă NECONFIRMATĂ nu se învață (altfel o
    cădere reală ar deveni „normală”).

Doar biblioteca standard, fără I/O. Starea se salvează/încarcă prin exporta()/importa().
"""
from __future__ import annotations

from collections import deque
from typing import Deque, Dict, List, Optional, Tuple

TIPURI = ("baie", "zi")
PERIOADE = ("zi", "noapte")


def cuantila(valori: List[float], q: float) -> float:
    """Cuantila q (0-1) cu interpolare liniară. `valori` nu trebuie să fie goală."""
    s = sorted(valori)
    if len(s) == 1:
        return s[0]
    poz = max(0.0, min(1.0, q)) * (len(s) - 1)
    jos = int(poz)
    sus = min(jos + 1, len(s) - 1)
    return s[jos] + (s[sus] - s[jos]) * (poz - jos)


class PraguriAdaptive:
    def __init__(self, memorie: int = 60, min_esantioane: int = 5,
                 cuantila_: float = 0.95, factor: float = 1.5,
                 min_frac: float = 0.5, max_frac: float = 1.5,
                 esantioane_plin: int = 15):
        self.memorie = memorie
        self.min_esantioane = min_esantioane
        self.esantioane_plin = max(esantioane_plin, min_esantioane)
        self.cuantila = cuantila_
        self.factor = factor
        self.min_frac = min_frac
        self.max_frac = max_frac
        # (pid, tip, perioada) -> ultimele durate, în secunde "reale"
        self._date: Dict[Tuple[int, str, str], Deque[float]] = {}

    # ------------------------------------------------------------ învățare
    def inregistreaza(self, pid: int, tip: str, perioada: str, durata_s: float) -> None:
        if tip not in TIPURI or perioada not in PERIOADE:
            return
        if not isinstance(durata_s, (int, float)) or durata_s != durata_s or durata_s <= 0:
            return
        d = self._date.setdefault((int(pid), tip, perioada), deque(maxlen=self.memorie))
        d.append(float(durata_s))

    def pondere(self, pid: int, tip: str, perioada: str) -> float:
        """Cât din pragul învățat se folosește: 0 (nimic) ... 1 (complet)."""
        e = self._esantioane(int(pid), tip, perioada)
        if e is None:
            return 0.0
        return min(1.0, len(e) / self.esantioane_plin)

    def _esantioane(self, pid: int, tip: str, perioada: str) -> Optional[List[float]]:
        proprii = self._date.get((pid, tip, perioada))
        if proprii and len(proprii) >= self.min_esantioane:
            return list(proprii)
        toate: List[float] = []
        for p in PERIOADE:
            toate += self._date.get((pid, tip, p), ())
        return toate if len(toate) >= self.min_esantioane else None

    # ------------------------------------------------------------ interogare
    def obisnuit_s(self, pid: int, tip: str, perioada: str) -> Optional[float]:
        """Cât durează de obicei (cuantila 95%), sau None dacă încă nu știm."""
        e = self._esantioane(int(pid), tip, perioada)
        return None if e is None else cuantila(e, self.cuantila)

    def limita(self, pid: int, tip: str, perioada: str,
               baza_s: Optional[float]) -> Optional[float]:
        """Pragul de folosit (secunde reale). `baza_s` = pragul din profil;
        None (regulă dezactivată în profil) rămâne None."""
        if not baza_s:
            return baza_s
        obisnuit = self.obisnuit_s(pid, tip, perioada)
        if obisnuit is None:
            return baza_s
        tinta = max(self.min_frac * baza_s, min(self.max_frac * baza_s, obisnuit * self.factor))
        w = self.pondere(pid, tip, perioada)
        return baza_s + w * (tinta - baza_s)

    def sterge(self, pid: int) -> None:
        """Dreptul de a fi uitat: șterge tot ce s-a învățat despre persoană."""
        for k in [k for k in self._date if k[0] == int(pid)]:
            del self._date[k]

    def descrie(self, pid: int) -> dict:
        """Pentru interfață / juriu: ce a învățat sistemul despre persoană."""
        rez = {}
        for tip in TIPURI:
            for per in PERIOADE:
                d = self._date.get((int(pid), tip, per))
                if d:
                    rez[f"{tip}_{per}"] = {
                        "observatii": len(d),
                        "obisnuit_s": round(cuantila(list(d), self.cuantila), 1),
                        "activ": len(d) >= self.min_esantioane,
                        "pondere": round(self.pondere(int(pid), tip, per), 2),
                    }
        return rez

    # ------------------------------------------------------------ persistență
    def exporta(self) -> dict:
        return {f"{p}|{t}|{per}": list(d) for (p, t, per), d in self._date.items()}

    def importa(self, d: dict) -> None:
        for cheie, valori in (d or {}).items():
            try:
                p, t, per = cheie.split("|")
                p = int(p)
            except ValueError:
                continue
            if t not in TIPURI or per not in PERIOADE or not isinstance(valori, list):
                continue
            ok = [float(v) for v in valori
                  if isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0]
            self._date[(p, t, per)] = deque(ok[-self.memorie:], maxlen=self.memorie)
