"""Pozitia corpului: gestul de ajutor (mana ridicata) si persoana cazuta, fara miscare.

Doua parti, separate ca logica sa poata fi testata fara camera si fara model:
  * DetectorPoza  - MoveNet Lightning (ONNX, ~9 MB) prin onnxruntime, care e deja pe Pi pentru ArcFace.
                    Da 17 puncte ale corpului (nas, umeri, coate, maini, solduri...). NU se salveaza nimic:
                    nici imaginea, nici punctele (ca si la recunoasterea faciala, totul ramane in RAM).
  * AnalizaPoza   - din puncte scoate evenimentele:
        "gest_sos"      mana tinuta ridicata (mai sus de umar, antebratul in sus) cel putin MANA_TINUTA_S;
        "cazut"         persoana e intinsa (trunchiul orizontal) si NU se misca de cel putin JOS_NEMISCAT_S;
        "cazut_miscare" persoana e intinsa de cel putin JOS_MISCARE_S, chiar daca se misca (a cazut, e constienta,
                        dar nu se poate ridica si nu a facut gestul).

Limite declarate (de spus juriului):
  * Gestul NU verifica palma deschisa: cere o mana tinuta sus doua secunde. E mai sigur asa, pentru ca oamenii
    cu mobilitate redusa nu pot deschide mereu palma, iar ridicarea mainii se vede de departe.
  * O singura persoana (MoveNet SinglePose). Cu doua persoane in cadru, punctele se amesteca.
  * Cazutul se vede doar daca persoana e in cadrul camerei (cea de la intrare); in rest raman senzorii din camere.
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np

# ordinea punctelor MoveNet (COCO)
NAS, OCHI_ST, OCHI_DR, URECHE_ST, URECHE_DR = 0, 1, 2, 3, 4
UMAR_ST, UMAR_DR, COT_ST, COT_DR, MANA_ST, MANA_DR = 5, 6, 7, 8, 9, 10
SOLD_ST, SOLD_DR = 11, 12

DIM_MODEL = 192


class DetectorPoza:
    """MoveNet Lightning single-pose. Intrare 192x192 RGB (int32, NHWC), iesire [1,1,17,3] = (y, x, scor) in 0..1."""

    def __init__(self, cale: Path, scor_punct: float = 0.3, puncte_minime: int = 6):
        import onnxruntime as ort   # ca la ArcFace: importat doar daca avem nevoie

        opt = ort.SessionOptions()
        opt.intra_op_num_threads = 1   # un singur nucleu: recunoasterea fetei il foloseste pe celalalt
        self._sesiune = ort.InferenceSession(str(cale), opt, providers=["CPUExecutionProvider"])
        self._intrare = self._sesiune.get_inputs()[0].name
        self.scor_punct, self.puncte_minime = scor_punct, puncte_minime

    def detecteaza(self, cadru: np.ndarray):
        """Intoarce (17, 3) = x, y (pixeli din cadru), scor; sau None daca nu se vede nicio persoana."""
        import cv2

        h, w = cadru.shape[:2]
        latura = max(h, w)
        patrat = np.zeros((latura, latura, 3), np.uint8)       # cadrul in coltul stanga-sus: coordonatele
        patrat[:h, :w] = cadru                                 # se aduc inapoi doar inmultind cu `latura`
        mic = cv2.cvtColor(cv2.resize(patrat, (DIM_MODEL, DIM_MODEL)), cv2.COLOR_BGR2RGB)
        iesire = self._sesiune.run(None, {self._intrare: mic[None].astype(np.int32)})[0].reshape(17, 3)
        puncte = np.stack([iesire[:, 1] * latura, iesire[:, 0] * latura, iesire[:, 2]], axis=1).astype(np.float32)
        if int((puncte[:, 2] >= self.scor_punct).sum()) < self.puncte_minime:
            return None
        return puncte


def _dist(a, b) -> float:
    return float(math.hypot(a[0] - b[0], a[1] - b[1]))


class AnalizaPoza:
    """Masina de stari pentru gest si cadere. `actualizeaza` se apeleaza de cateva ori pe secunda cu punctele
    (sau None cand nu se vede nimeni) si momentul `t` (secunde); intoarce lista de evenimente noi."""

    def __init__(self, gest: bool = True, cadere: bool = True, scor_min: float = 0.3,
                 mana_tinuta_s: float = 2.0, jos_nemiscat_s: float = 8.0, jos_miscare_s: float = 45.0,
                 prag_miscare: float = 0.03, unghi_culcat: float = 60.0,
                 pauza_gest_s: float = 0.6, pauza_persoana_s: float = 3.0, fereastra_miscare_s: float = 4.0):
        self.gest, self.cadere, self.scor = gest, cadere, scor_min
        self.mana_tinuta_s, self.jos_nemiscat_s, self.jos_miscare_s = mana_tinuta_s, jos_nemiscat_s, jos_miscare_s
        self.prag_miscare, self.unghi_culcat = prag_miscare, unghi_culcat
        self.pauza_gest_s, self.pauza_persoana_s, self.fereastra = pauza_gest_s, pauza_persoana_s, fereastra_miscare_s
        self.reset()

    def reset(self) -> None:
        self._mana_din = None        # de cand tine mana sus (continuu)
        self._mana_vazuta = 0.0      # ultima data cand mana era sus (toleram clipiri scurte ale detectiei)
        self._gest_dat = False
        self._jos_din = None         # de cand e intinsa
        self._vazut = 0.0            # ultima data cand am vazut persoana
        self._miscat = 0.0           # ultima data cand s-a miscat cat de cat, cat timp e jos
        self._in_picioare_din = None
        self._alarmat = False
        self._anterior = None
        self._miscari = []           # (t, miscare) din ultimele secunde

    # ------------------------------------------------------------------ masuratori
    def _ok(self, kp, i: int) -> bool:
        return float(kp[i][2]) >= self.scor

    def _umeri(self, kp):
        return (self._ok(kp, UMAR_ST) and self._ok(kp, UMAR_DR))

    def marime(self, kp) -> float:
        """Cat de mare e persoana in cadru (pentru a masura miscarea indiferent de distanta): latura cea
        mai lunga a casetei punctelor sigure."""
        sigure = kp[kp[:, 2] >= self.scor]
        if len(sigure) < 2:
            return 1.0
        return max(float(np.ptp(sigure[:, 0])), float(np.ptp(sigure[:, 1])), 1.0)

    def mana_ridicata(self, kp) -> bool:
        """O mana mai sus de umar, cu antebratul in sus. Merge si cu mana la nivelul capului, nu doar deasupra lui
        (cine nu poate ridica mana sus tot poate ridica antebratul)."""
        if not self._umeri(kp):
            return False
        latime_umeri = max(_dist(kp[UMAR_ST], kp[UMAR_DR]), 1.0)
        for umar, cot, mana in ((UMAR_ST, COT_ST, MANA_ST), (UMAR_DR, COT_DR, MANA_DR)):
            if not (self._ok(kp, umar) and self._ok(kp, cot) and self._ok(kp, mana)):
                continue
            peste_umar = kp[umar][1] - kp[mana][1]          # y creste in jos: pozitiv = mana mai sus decat umarul
            peste_cot = kp[cot][1] - kp[mana][1]
            if peste_umar >= 0.2 * latime_umeri and peste_cot >= 0.2 * latime_umeri:
                return True
        return False

    def culcat(self, kp) -> bool:
        """Trunchiul (mijlocul umerilor -> mijlocul soldurilor) mai aproape de orizontala decat de verticala."""
        if self._umeri(kp) and self._ok(kp, SOLD_ST) and self._ok(kp, SOLD_DR):
            um = (kp[UMAR_ST][:2] + kp[UMAR_DR][:2]) / 2
            so = (kp[SOLD_ST][:2] + kp[SOLD_DR][:2]) / 2
            dx, dy = abs(float(so[0] - um[0])), abs(float(so[1] - um[1]))
            if dx + dy < 1.0:
                return False
            return math.degrees(math.atan2(dx, dy)) >= self.unghi_culcat
        # fara solduri in cadru (camera vede doar partea de sus): caseta punctelor mult mai lata decat inalta
        sigure = kp[kp[:, 2] >= self.scor]
        if len(sigure) < 5:
            return False
        lat, inalt = float(np.ptp(sigure[:, 0])), float(np.ptp(sigure[:, 1]))
        return lat >= 1.4 * max(inalt, 1.0)

    def _miscare(self, kp, t: float) -> float:
        """Miscarea medie a punctelor sigure fata de cadrul anterior, impartita la marimea persoanei,
        mediata pe ultimele secunde (zgomotul MoveNet ramane mult sub PRAG_MISCARE)."""
        if self._anterior is not None:
            comune = (kp[:, 2] >= self.scor) & (self._anterior[:, 2] >= self.scor)
            if comune.sum() >= 3:
                d = np.hypot(kp[comune, 0] - self._anterior[comune, 0], kp[comune, 1] - self._anterior[comune, 1])
                self._miscari.append((t, float(d.mean()) / self.marime(kp)))
        self._anterior = kp
        self._miscari = [(ti, m) for ti, m in self._miscari if t - ti <= self.fereastra]
        return float(np.mean([m for _, m in self._miscari])) if self._miscari else 0.0

    # ------------------------------------------------------------------ masina de stari
    def actualizeaza(self, kp, t: float) -> list[str]:
        evenimente: list[str] = []
        if kp is None:
            # nu se vede nimeni: o persoana de pe jos poate iesi din cadru; asteptam putin inainte sa uitam
            if t - self._vazut > self.pauza_persoana_s:
                self._mana_din, self._gest_dat = None, False
                if self._jos_din is not None and not self._alarmat:
                    self._jos_din = None
                self._anterior, self._miscari = None, []
            return evenimente
        self._vazut = t

        # ---- gestul: mana ridicata, tinuta
        if self.gest:
            if self.mana_ridicata(kp):
                self._mana_vazuta = t
                if self._mana_din is None:
                    self._mana_din = t
                if not self._gest_dat and t - self._mana_din >= self.mana_tinuta_s:
                    self._gest_dat = True
                    evenimente.append("gest_sos")
            elif self._mana_din is not None and t - self._mana_vazuta > self.pauza_gest_s:
                self._mana_din, self._gest_dat = None, False   # mana a coborat: urmatorul gest conteaza din nou

        # ---- caderea: intins si nemiscat
        miscare = self._miscare(kp, t)
        if not self.cadere:
            return evenimente
        if self.culcat(kp):
            self._in_picioare_din = None
            if self._jos_din is None:
                self._jos_din, self._miscat = t, t
            if miscare > self.prag_miscare:
                self._miscat = t
            if not self._alarmat:
                if t - self._miscat >= self.jos_nemiscat_s:
                    self._alarmat = True
                    evenimente.append("cazut")
                elif t - self._jos_din >= self.jos_miscare_s:
                    self._alarmat = True
                    evenimente.append("cazut_miscare")
        else:
            if self._in_picioare_din is None:
                self._in_picioare_din = t
            # s-a ridicat (sau a fost doar o aplecare scurta): reluam de la zero dupa cateva secunde
            if t - self._in_picioare_din >= self.pauza_persoana_s:
                self._jos_din, self._alarmat = None, False
        return evenimente
