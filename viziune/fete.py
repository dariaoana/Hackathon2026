"""Detectarea (YuNet), recunoașterea (SFace), anti-spoofing și analiza imaginii.
Pașii 4.2, 4.3, 4.8, 4.12, 4.13. Nicio imagine nu se scrie pe disc."""
import threading
import time
from collections import deque
from pathlib import Path

import cv2
import numpy as np

MODEL_SFACE = "face_recognition_sface_2021dec.onnx"
MODEL_YUNET_NOU = "face_detection_yunet_2023mar.onnx"   # OpenCV >= 4.8
MODEL_YUNET_VECHI = "face_detection_yunet_2022mar.onnx"  # OpenCV 4.5.4 - 4.7


def versiune_opencv() -> tuple:
    return tuple(int(x) for x in cv2.__version__.split(".")[:2])


class Recunoastere:
    """YuNet + SFace. Un singur obiect, protejat cu lacăt (OpenCV DNN nu e thread-safe)."""

    def __init__(self, dir_modele: Path, prag: float, prag_detectie: float):
        yunet = MODEL_YUNET_NOU if versiune_opencv() >= (4, 8) else MODEL_YUNET_VECHI
        for nume in (yunet, MODEL_SFACE):
            if not (dir_modele / nume).exists():
                raise FileNotFoundError(f"Lipsește {dir_modele / nume}. Rulează: python descarca_modele.py")
        self._det = cv2.FaceDetectorYN.create(str(dir_modele / yunet), "", (320, 320), prag_detectie, 0.3, 5000)
        self._rec = cv2.FaceRecognizerSF.create(str(dir_modele / MODEL_SFACE), "")
        self.prag = prag
        self.lacat = threading.Lock()

    def detecteaza(self, cadru: np.ndarray) -> np.ndarray:
        """Rânduri: x, y, w, h, ochi_dr(x,y), ochi_st(x,y), nas(x,y), gură(2 puncte), scor."""
        h, w = cadru.shape[:2]
        with self.lacat:
            self._det.setInputSize((w, h))
            _, fete = self._det.detect(cadru)
        return np.empty((0, 15), np.float32) if fete is None else fete

    def embedding(self, cadru: np.ndarray, fata: np.ndarray) -> np.ndarray:
        """128 de numere, normalizat. Din el NU se poate reconstrui fața (pas 4.6)."""
        with self.lacat:
            aliniat = self._rec.alignCrop(cadru, fata)
            e = self._rec.feature(aliniat).flatten().astype(np.float32)
        return e / (np.linalg.norm(e) + 1e-9)


def cea_mai_mare(fete: np.ndarray):
    if len(fete) == 0:
        return None
    return fete[int(np.argmax(fete[:, 2] * fete[:, 3]))]


def potriveste(e: np.ndarray, baza: dict, prag: float):
    """baza: {id: {"nume":..., "emb": np.ndarray}}. Întoarce (id, nume, scor);
    id = None dacă nimeni nu trece pragul."""
    cel_mai_bun, scor_max = None, -1.0
    for pid, p in baza.items():
        scor = float(np.dot(e, p["emb"]))   # ambele normalizate -> cosinus
        if scor > scor_max:
            cel_mai_bun, scor_max = pid, scor
    if cel_mai_bun is not None and scor_max >= prag:
        return cel_mai_bun, baza[cel_mai_bun]["nume"], scor_max
    return None, None, scor_max


def media_embedding(lista: list) -> np.ndarray:
    m = np.mean(np.stack(lista), axis=0).astype(np.float32)
    return m / (np.linalg.norm(m) + 1e-9)


def avatar(cadru: np.ndarray, fata: np.ndarray) -> bytes:
    """Fața decupată la 96x96, ca JPEG în memorie (pas 4.8). Nu se salvează."""
    x, y, w, h = (int(v) for v in fata[:4])
    m = int(0.25 * max(w, h))
    H, W = cadru.shape[:2]
    decupat = cadru[max(0, y - m):min(H, y + h + m), max(0, x - m):min(W, x + w + m)]
    if decupat.size == 0:
        return b""
    ok, jpg = cv2.imencode(".jpg", cv2.resize(decupat, (96, 96)), [cv2.IMWRITE_JPEG_QUALITY, 80])
    return jpg.tobytes() if ok else b""


class Vivacitate:
    """Anti-spoofing simplu (pas 4.12): capul trebuie să se ÎNTOARCĂ puțin.
    O poză mișcată sau rotită în plan păstrează poziția nasului față de ochi;
    un cap care se întoarce o schimbă. Se măsoară (nas - mijlocul ochilor) /
    distanța dintre ochi și se cere o variație minimă în ultimele secunde."""

    def __init__(self, prag: float, fereastra_s: float):
        self.prag, self.fereastra = prag, fereastra_s
        self._valori = deque()

    @staticmethod
    def rotatie(fata: np.ndarray) -> float:
        ox_dr, oy_dr, ox_st, oy_st, nx = fata[4], fata[5], fata[6], fata[7], fata[8]
        dist = float(np.hypot(ox_st - ox_dr, oy_st - oy_dr)) + 1e-6
        return float((nx - (ox_dr + ox_st) / 2) / dist)

    def adauga(self, fata: np.ndarray, acum: float = None) -> None:
        acum = time.time() if acum is None else acum
        self._valori.append((acum, self.rotatie(fata)))
        while self._valori and acum - self._valori[0][0] > self.fereastra:
            self._valori.popleft()

    def viu(self) -> bool:
        if len(self._valori) < 4:
            return False
        r = [v for _, v in self._valori]
        return max(r) - min(r) >= self.prag

    def reset(self) -> None:
        self._valori.clear()


def luminozitate(cadru: np.ndarray) -> float:
    mic = cv2.resize(cadru, (80, 60))
    return float(cv2.cvtColor(mic, cv2.COLOR_BGR2GRAY).mean())


class DetectorMiscare:
    """Modul „Supraveghere” și întuneric (pas 4.11, 4.13): doar prezență și
    mișcare, fără recunoaștere și fără înregistrare."""

    def __init__(self, prag_pixel: int = 25, procent: float = 0.02):
        self.prag_pixel, self.procent = prag_pixel, procent
        self._anterior = None

    def actualizeaza(self, cadru: np.ndarray) -> bool:
        gri = cv2.GaussianBlur(cv2.cvtColor(cv2.resize(cadru, (160, 120)), cv2.COLOR_BGR2GRAY), (5, 5), 0)
        if self._anterior is None:
            self._anterior = gri
            return False
        dif = cv2.absdiff(gri, self._anterior)
        self._anterior = gri
        return float(np.count_nonzero(dif > self.prag_pixel)) / dif.size >= self.procent
