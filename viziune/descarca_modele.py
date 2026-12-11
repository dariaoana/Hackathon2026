"""Descarcă modelele YuNet, SFace și ArcFace (pas 4.2). Rulați ÎNAINTE de hackathon:
    python descarca_modele.py
ArcFace: w600k_mbf.onnx (~13 MB) din arhiva InsightFace buffalo_sc (~15 MB).
Licența modelelor InsightFace: doar cercetare / necomercial (ok pentru hackathon).
"""
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

import config

BAZA = "https://github.com/opencv/opencv_zoo/raw/main/models/"
MODELE = {
    "face_detection_yunet_2023mar.onnx": BAZA + "face_detection_yunet/face_detection_yunet_2023mar.onnx",
    "face_detection_yunet_2022mar.onnx": BAZA + "face_detection_yunet/face_detection_yunet_2022mar.onnx",
    "face_recognition_sface_2021dec.onnx": BAZA + "face_recognition_sface/face_recognition_sface_2021dec.onnx",
    # pozitia corpului (gest de ajutor + persoana cazuta): MoveNet Lightning, ~9 MB. Optional: fara el, restul merge.
    "movenet_lightning.onnx": "https://huggingface.co/Xenova/movenet-singlepose-lightning/resolve/main/onnx/model.onnx",
}
OPTIONALE = ("2022mar", "movenet")   # lipsa lor nu strica restul (2022mar: doar OpenCV < 4.8)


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
        try:
            urllib.request.urlretrieve(url, cale)
        except Exception as e:   # ex. 404: modelul vechi (2022mar) nu mai e pe GitHub
            print(f"  GREȘIT: {e}")
            gresite += 0 if any(o in nume for o in OPTIONALE) else 1
            continue
        cap = cale.read_bytes()[:40]
        # dacă GitHub a dat pointerul Git LFS în loc de model, fișierul e mic și text
        if cale.stat().st_size < 100_000 or cap.startswith(b"version https://git-lfs"):
            print(f"  GREȘIT: {nume} nu e modelul (doar {cale.stat().st_size} bytes). Descarcă-l manual din {url}")
            cale.unlink()
            gresite += 0 if any(o in nume for o in OPTIONALE) else 1
        else:
            print(f"  ok ({cale.stat().st_size // 1024} KB)")
    gresite += descarca_arcface(d)
    return 1 if gresite else 0


ARCFACE_ZIP = "https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_sc.zip"


def descarca_arcface(d: Path) -> int:
    cale = d / "w600k_mbf.onnx"
    if cale.exists() and cale.stat().st_size > 1_000_000:
        print("există deja: w600k_mbf.onnx")
        return 0
    print("descarc ArcFace (InsightFace buffalo_sc) ...")
    try:
        date = urllib.request.urlopen(ARCFACE_ZIP, timeout=120).read()
        with zipfile.ZipFile(io.BytesIO(date)) as z:
            nume = next(n for n in z.namelist() if n.endswith("w600k_mbf.onnx"))
            cale.write_bytes(z.read(nume))
        print(f"  ok ({cale.stat().st_size // 1024} KB)")
        return 0
    except Exception as e:
        print(f"  GREȘIT: {e}. Fără ArcFace, serviciul folosește SFace.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
