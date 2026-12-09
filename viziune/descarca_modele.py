"""Descarcă modelele YuNet și SFace (pas 4.2). Rulați ÎNAINTE de hackathon:
    python descarca_modele.py
"""
import sys
import urllib.request
from pathlib import Path

import config

BAZA = "https://github.com/opencv/opencv_zoo/raw/main/models/"
MODELE = {
    "face_detection_yunet_2023mar.onnx": BAZA + "face_detection_yunet/face_detection_yunet_2023mar.onnx",
    "face_detection_yunet_2022mar.onnx": BAZA + "face_detection_yunet/face_detection_yunet_2022mar.onnx",
    "face_recognition_sface_2021dec.onnx": BAZA + "face_recognition_sface/face_recognition_sface_2021dec.onnx",
}


def main() -> int:
    d: Path = config.DIR_MODELE
    d.mkdir(parents=True, exist_ok=True)
    gresite = 0
    for nume, url in MODELE.items():
        cale = d / nume
        if cale.exists() and cale.stat().st_size > 100_000:
            print(f"există deja: {nume}")
            continue
        print(f"descarc {nume} ...")
        urllib.request.urlretrieve(url, cale)
        cap = cale.read_bytes()[:40]
        # dacă GitHub a dat pointerul Git LFS în loc de model, fișierul e mic și text
        if cale.stat().st_size < 100_000 or cap.startswith(b"version https://git-lfs"):
            print(f"  GREȘIT: {nume} nu e modelul (doar {cale.stat().st_size} bytes). Descarcă-l manual din {url}")
            cale.unlink()
            gresite += 1
        else:
            print(f"  ok ({cale.stat().st_size // 1024} KB)")
    return 1 if gresite else 0


if __name__ == "__main__":
    sys.exit(main())
