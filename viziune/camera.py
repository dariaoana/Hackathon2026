"""Captura de la camera NoIR (pas 4.1). picamera2 dacă există, altfel OpenCV."""
import threading
import time

import cv2


class Camera:
    """Citește continuu într-un fir separat; ceilalți iau ultimul cadru."""

    def __init__(self, latime: int, inaltime: int, index: int = 0):
        self.latime, self.inaltime, self.index = latime, inaltime, index
        self._lacat = threading.Lock()
        self._cadru = None
        self._nr = 0
        self._ultim = 0.0
        self._oprit = threading.Event()
        self.tip = "niciuna"
        self._cam = None
        self._deschide()
        threading.Thread(target=self._bucla, name="camera", daemon=True).start()

    def _deschide(self) -> None:
        try:
            from picamera2 import Picamera2  # Raspberry Pi OS: sudo apt install python3-picamera2

            cam = Picamera2()
            # "RGB888" la picamera2 = octeți în ordinea BGR, exact ce vrea OpenCV
            cam.configure(cam.create_video_configuration(main={"size": (self.latime, self.inaltime), "format": "RGB888"}))
            cam.start()
            self._cam, self.tip = cam, "picamera2"
            return
        except Exception as e:  # nu e Pi sau nu e camera CSI
            print(f"[camera] picamera2 indisponibil ({e.__class__.__name__}), încerc OpenCV")
        cap = cv2.VideoCapture(self.index)
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.latime)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.inaltime)
        if cap.isOpened():
            self._cam, self.tip = cap, "opencv"
        else:
            print("[camera] NICIO CAMERĂ: tracking-ul rămâne doar pe PIR, login doar cu PIN")

    def _citeste(self):
        if self.tip == "picamera2":
            return self._cam.capture_array()[:, :, :3]
        if self.tip == "opencv":
            ok, cadru = self._cam.read()
            return cadru if ok else None
        return None

    def _bucla(self) -> None:
        while not self._oprit.is_set():
            try:
                cadru = self._citeste()
            except Exception as e:
                print(f"[camera] eroare la citire: {e}")
                cadru = None
            if cadru is None:
                time.sleep(0.2)
                continue
            with self._lacat:
                self._cadru = cadru
                self._nr += 1
                self._ultim = time.time()

    def cadru(self):
        """(copie a ultimului cadru sau None, numărul cadrului)."""
        with self._lacat:
            if self._cadru is None:
                return None, self._nr
            return self._cadru.copy(), self._nr

    def functioneaza(self) -> bool:
        return self._ultim > 0 and time.time() - self._ultim < 5

    def opreste(self) -> None:
        self._oprit.set()
        if self.tip == "picamera2":
            self._cam.stop()
        elif self.tip == "opencv":
            self._cam.release()
