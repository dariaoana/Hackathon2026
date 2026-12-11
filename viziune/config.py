"""Setările serviciului de viziune (Persoana 4). Se citesc din viziune/.env."""
import os
from pathlib import Path

AICI = Path(__file__).resolve().parent


def _incarca_env(cale: Path) -> None:
    if not cale.exists():
        return
    for rand in cale.read_text(encoding="utf-8").splitlines():
        rand = rand.strip()
        if rand and not rand.startswith("#") and "=" in rand:
            cheie, valoare = rand.split("=", 1)
            os.environ.setdefault(cheie.strip(), valoare.strip())


_incarca_env(AICI / ".env")


def _text(nume: str, implicit: str = "") -> str:
    return os.environ.get(nume, implicit)


def _bool(nume: str, implicit: bool) -> bool:
    return os.environ.get(nume, "1" if implicit else "0").strip().lower() in ("1", "true", "da", "yes")


def _real(nume: str, implicit: float) -> float:
    return float(os.environ.get(nume, implicit))


# ---- de unde vin evenimentele Arduino (sonerie, PIR) ----
#   backend   = varianta FINALĂ: backend-ul (Persoana 2) deține portul serial și
#               trimite mesajele Arduino la POST /intern/arduino
#   serial    = DEZVOLTARE: serviciul citește direct Arduino-ul (backend-ul să NU ruleze)
#   simulator = fără Arduino: comenzi de la tastatură (s = sonerie, p baie = PIR)
SURSA_ARDUINO = _text("SURSA_ARDUINO", "simulator")
PORT_SERIAL = _text("PORT_SERIAL", "/dev/ttyUSB0")

# ---- legătura cu backend-ul ----
BACKEND_URL = _text("BACKEND_URL", "")             # ex. https://localhost:8443 ; gol = doar afișează
BACKEND_CA = _text("BACKEND_CA", "")               # rootCA.pem de la mkcert (mkcert -CAROOT)
CHEIE_INTERNA = _text("CHEIE_INTERNA", "")         # secret comun cu backend-ul pentru /intern/*
JWT_SECRET = _text("JWT_SECRET", "")               # același cu al backend-ului (verifică token-urile)

# ---- chei și fișiere ----
CALE_CHEIE_FERNET = Path(_text("CALE_CHEIE_FERNET", "/etc/casa/cheie.key"))
DIR_MODELE = Path(_text("DIR_MODELE", str(AICI / "modele")))
DIR_DATE = Path(_text("DIR_DATE", str(AICI / "date")))
DIR_CLIPURI = Path(_text("DIR_CLIPURI", str(AICI / "date" / "clipuri")))
# Dezvoltare fără backend: embedding-urile se țin CRIPTAT în date/fete.enc.
# În varianta finală (0) le ține backend-ul, criptate în baza lui de date.
FETE_LOCAL = _bool("FETE_LOCAL", True)

# ---- camera ----
LOCATIE_CAMERA = _text("LOCATIE_CAMERA", "hol")    # unde e camera la pornire (backend-ul o schimba din interfata)
CAMERA_INTRARE = "hol"                              # incaperea cu usa de la intrare: doar acolo se deschide usa si suna soneria
MOD_IMPLICIT = _text("MOD_CAMERA", "intrare")      # intrare | supraveghere
LATIME, INALTIME = 640, 480                        # pas 4.4
ANALIZEAZA_DIN = 3                                 # 1 cadru din 3 (pas 4.4)

# ---- recunoaștere ----
# arcface = InsightFace ArcFace (cel mai bun pe Pi 4) | sface = OpenCV SFace | auto = ArcFace daca exista
MODEL_RECUNOASTERE = _text("MODEL_RECUNOASTERE", "auto")
PRAG_ARCFACE = _real("PRAG_ARCFACE", 0.35)              # similaritate cosinus ArcFace (mai mare = mai strict)
PRAG_RECUNOASTERE = _real("PRAG_RECUNOASTERE", 0.363)  # similaritate cosinus SFace
PRAG_DETECTIE = _real("PRAG_DETECTIE", 0.8)
POZE_INROLARE = 8                                       # 5-10 (pas 4.5)
PRAG_VIVACITATE = _real("PRAG_VIVACITATE", 0.12)        # cât trebuie să se întoarcă capul
FEREASTRA_VIVACITATE_S = 3.0
PRAG_INTUNERIC = _real("PRAG_INTUNERIC", 45)            # luminozitate medie 0-255
PAUZA_ACELASI_EVENIMENT_S = 30                          # nu repeta "Ion la ușă" la fiecare cadru
CADRE_NECUNOSCUT = 5                                    # fața necunoscută în 5 analize la rând
VALABILITATE_IDENTIFICARE_S = _real("VALABILITATE_IDENTIFICARE_S", 1800)  # tracking (pas 4.9)

# ---- gest de ajutor si persoana cazuta (pozitia corpului, MoveNet; vezi pozitie.py) ----
POZA_ACTIV = _bool("POZA_ACTIV", True)                  # fara model sau fara onnxruntime: se opreste singura, fara eroare
GEST_ACTIV = _bool("GEST_ACTIV", True)                  # mana ridicata, tinuta = cerere de ajutor
CADERE_ACTIV = _bool("CADERE_ACTIV", True)              # persoana intinsa si nemiscata = alarma (nu pentru camera din dormitor)
MODEL_POZA = _text("MODEL_POZA", "movenet_lightning.onnx")
POZA_LA_S = _real("POZA_LA_S", 0.4)                     # ~2,5 analize pe secunda: usor pentru Pi
SCOR_PUNCT_POZA = _real("SCOR_PUNCT_POZA", 0.3)
MANA_TINUTA_S = _real("MANA_TINUTA_S", 2.0)             # cat tine mana sus pana devine cerere de ajutor
JOS_NEMISCAT_S = _real("JOS_NEMISCAT_S", 8.0)           # intins si fara miscare: alarma
JOS_MISCARE_S = _real("JOS_MISCARE_S", 45.0)            # intins mult timp, chiar daca se misca: alarma
PRAG_MISCARE_POZA = _real("PRAG_MISCARE_POZA", 0.03)    # miscare medie / marimea persoanei, sub = „nu se misca”
PAUZA_ALARMA_POZA_S = _real("PAUZA_ALARMA_POZA_S", 60)  # aceeasi alarma nu se retrimite mai des
ID_VALABIL_POZA_S = _real("ID_VALABIL_POZA_S", 120)     # numele se ataseaza doar daca persoana a fost recunoscuta recent

# ---- sonerie și clipuri ----
SONERIE_ACTIVA_S = 20
USA_AUTOMAT_DEV = _bool("USA_AUTOMAT_DEV", True)   # doar în modul serial: deschide singur ușa
CLIP_SECUNDE, CLIP_FPS = 10, 5                     # pas 4.14
RETENTIE_CLIP_ORE = 24

# ---- serverul local ----
HOST, PORT = "127.0.0.1", 8001                     # DOAR local; backend-ul face proxy
