"""Serviciul de viziune (Persoana 4): camera, recunoaștere facială, sonerie, tracking.

Pornire:  python serviciu.py        (setările sunt în viziune/.env)
Ascultă DOAR pe 127.0.0.1:8001. Telefonul și display-ul ajung aici prin
backend (proxy), care verifică deja autentificarea; noi o verificăm din nou.
"""
import threading
import time

import cv2
import uvicorn
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

import config
from arduino import creeaza_sursa
from baza_fete import BazaFete, emb_in_text
from camera import Camera
from clipuri import Clipuri
from evenimente import Publicator
from fete import (DetectorMiscare, Recunoastere, Vivacitate, avatar, cea_mai_mare,
                  luminozitate, media_embedding, potriveste)
from pozitie import AnalizaPoza, DetectorPoza
from securitate import cheie_interna_ok, incarca_fernet, verifica_token
from urmarire import Urmarire

CAMERE = {"hol", "living", "bucatarie", "baie", "dormitor"}
ROLURI_CAMERA = ("admin", "locatar")              # tabelul 10.4: vizitatorul NU vede camera
ROLURI_AVATAR = ("admin", "locatar", "vizitator")
LIMITA_FLUX = b"cadru"


class Viziune:
    def __init__(self):
        self.publica = Publicator()
        fernet = incarca_fernet()
        self.camera = Camera(config.LATIME, config.INALTIME)
        self.rec = Recunoastere(config.DIR_MODELE, config.PRAG_RECUNOASTERE, config.PRAG_DETECTIE,
                                config.MODEL_RECUNOASTERE, config.PRAG_ARCFACE)
        self.baza = BazaFete(fernet, config.DIR_DATE / "fete.enc" if config.FETE_LOCAL else None)
        self.clipuri = Clipuri(config.DIR_CLIPURI, fernet, config.CLIP_SECUNDE, config.CLIP_FPS, config.RETENTIE_CLIP_ORE)
        self.urmarire = Urmarire(self.publica, config.VALABILITATE_IDENTIFICARE_S)
        self.viv = Vivacitate(config.PRAG_VIVACITATE, config.FEREASTRA_VIVACITATE_S)
        self.miscare = DetectorMiscare()
        self.poza = self._incarca_poza()
        self.analiza_poza = AnalizaPoza(config.GEST_ACTIV, config.CADERE_ACTIV, config.SCOR_PUNCT_POZA,
                                        config.MANA_TINUTA_S, config.JOS_NEMISCAT_S, config.JOS_MISCARE_S,
                                        config.PRAG_MISCARE_POZA)
        self._poza_t = 0.0
        self.arduino = creeaza_sursa(config.SURSA_ARDUINO, config.PORT_SERIAL, self.la_mesaj_arduino, self.publica)
        self.mod = config.MOD_IMPLICIT if config.MOD_IMPLICIT in ("intrare", "supraveghere") else "intrare"
        self.intuneric = False
        self.camera_ok = None
        # Unde e camera in casa. La intrare (hol): recunoastere la usa + sonerie. In alta incapere: urmarirea persoanelor,
        # gestul de ajutor si caderea; usa nu se deschide si soneria nu porneste fluxul video (backend-ul schimba locul).
        self.locatie = config.LOCATIE_CAMERA if config.LOCATIE_CAMERA in CAMERE else config.CAMERA_INTRARE
        self.avatare = {}                 # id -> JPEG 96x96, DOAR în memorie (pas 4.8)
        self.sonerie_pana = 0.0
        self.sonerie_identificat = False
        self.sonerie_tip = "sonerie"      # "sonerie" (buton) sau "prezenta_usa" (PIR / senzorul de la intrare)
        self.ultima_fata = None           # pentru chenarele din fluxul video: {t, box, nume, scor, viu}
        self.inrolare_activa = threading.Event()
        self._ultim = {}                  # anti-repetare evenimente
        self.necunoscut_la_rand = 0

    @staticmethod
    def _incarca_poza():
        """Modelul pentru gest si cadere e optional: fara el, restul viziunii merge neschimbat."""
        if not config.POZA_ACTIV or not (config.GEST_ACTIV or config.CADERE_ACTIV):
            return None
        cale = config.DIR_MODELE / config.MODEL_POZA
        if not cale.exists():
            print(f"[poza] lipseste {cale}: gestul de ajutor si detectia caderii sunt oprite (rulati descarca_modele.py)")
            return None
        try:
            return DetectorPoza(cale, config.SCOR_PUNCT_POZA)
        except Exception as e:   # onnxruntime lipsa sau model stricat
            print(f"[poza] indisponibil ({e.__class__.__name__}): gestul de ajutor si detectia caderii sunt oprite")
            return None

    def _analizeaza_poza(self, cadru) -> None:
        """Mana ridicata = cerere de ajutor; persoana intinsa si nemiscata = a cazut. Nimic nu se salveaza.
        Backend-ul ridica urgenta (aceeasi ca butonul „Cheama ajutor”) si cere clipul de 10 s."""
        acum = time.time()
        if acum - self._poza_t < config.POZA_LA_S:
            return
        self._poza_t = acum
        for ev in self.analiza_poza.actualizeaza(self.poza.detecteaza(cadru), acum):
            tip = "gest_sos" if ev == "gest_sos" else "cazut"
            if self._repetat(tip, config.PAUZA_ALARMA_POZA_S):
                continue
            mesaj = {"tip": tip, "camera": self.locatie,
                     "id": self.urmarire.recunoscut_recent(config.ID_VALABIL_POZA_S)}
            if tip == "cazut":
                mesaj["miscare"] = ev == "cazut_miscare"   # False = nu se misca deloc
            self.publica(mesaj)

    # ------------------------------------------------------------------
    def porneste(self) -> None:
        self.arduino.porneste()
        threading.Thread(target=self._bucla, name="viziune", daemon=True).start()
        threading.Thread(target=self._curatenie, name="curatenie", daemon=True).start()

    def _repetat(self, cheie: str, pauza: float = config.PAUZA_ACELASI_EVENIMENT_S) -> bool:
        acum = time.time()
        if acum - self._ultim.get(cheie, 0) < pauza:
            return True
        self._ultim[cheie] = acum
        return False

    def cere_lumina(self, motiv: str) -> None:
        """LED-ul alb de la intrare (Arduino, LUMINA:INTRARE:ON) - pas 4.13."""
        if not self._repetat("lumina", 20):
            self.arduino.comanda("LUMINA:INTRARE:ON", motiv)

    @property
    def la_intrare(self) -> bool:
        return self.locatie == config.CAMERA_INTRARE

    def muta_camera(self, camera: str) -> None:
        """Camera e mutata in alta incapere (sau inapoi la intrare). Se reiau analiza fetei si vivacitatea."""
        if camera not in CAMERE:
            raise ValueError(camera)
        self.locatie = camera
        self.sonerie_pana = 0.0
        self.viv.reset()
        self.necunoscut_la_rand = 0
        self.ultima_fata = None
        self.publica({"tip": "camera_stare", "camera": self.locatie, "functioneaza": self.camera.functioneaza(), "mod": self.mod})

    # ------------------------- evenimente Arduino -------------------------
    def la_mesaj_arduino(self, msg: dict) -> None:
        tip = msg.get("tip")
        if tip == "config":
            print(f"[arduino] senzori montați: {msg.get('senzori')}")
            if not msg.get("sonerie"):
                print("[arduino] fără buton de sonerie: merge doar identificarea automată la ușă")
            return
        if tip is not None:          # sistem, ack, log, pornire: nu ne privesc
            return
        camera = msg.get("camera")
        if camera not in CAMERE:
            return
        if msg.get("sonerie") == 1:
            self.la_sonerie()
        if msg.get("prezenta") == 1 and self.la_intrare and camera == config.CAMERA_INTRARE:
            self.la_prezenta()
        if msg.get("pir") == 1:
            self.urmarire.prezenta(camera)
            if self.la_intrare and camera == config.CAMERA_INTRARE:
                # mișcare la ușa de la intrare -> flux video + identificare 20 s, ca la sonerie
                # (o dată la SONERIE_ACTIVA_S, cât timp PIR-ul tot vede mișcare)
                if time.time() >= self.sonerie_pana and not self._repetat("pir_usa", config.SONERIE_ACTIVA_S):
                    self.la_sonerie("prezenta_usa")
                elif self.intuneric:
                    self.cere_lumina("mișcare la intrare, e întuneric")

    def la_prezenta(self) -> None:
        """Senzorul de prezență de afară (Arduino S_PREZENTA): cineva stă în fața ușii.
        Pornește singur camera și recunoașterea, ca la sonerie, fără să sune."""
        if time.time() < self.sonerie_pana or self._repetat("prezenta", 10):
            return
        self.la_sonerie("prezenta_usa")

    def la_sonerie(self, tip: str = "sonerie") -> None:
        """Pas 4.10: soneria (sau mișcarea la intrare) pornește fluxul video și identificarea automată."""
        if not self.la_intrare:
            # camera e in alta incapere: soneria se anunta, dar nu are imagine de la usa
            self.publica({"tip": tip, "camera": config.CAMERA_INTRARE, "identificat": None})
            return
        self.sonerie_pana = time.time() + config.SONERIE_ACTIVA_S
        self.sonerie_identificat = False
        self.sonerie_tip = tip
        self.viv.reset()
        self.publica({"tip": tip, "camera": self.locatie, "stream": "/video/usa", "identificat": None})
        if self.intuneric:
            self.cere_lumina(tip)

    # ----------------------------- bucla -----------------------------
    def _bucla(self) -> None:
        ultim_nr, contor = -1, 0
        while True:
            ok = self.camera.functioneaza()
            if ok != self.camera_ok:
                self.camera_ok = ok
                # camera căzută => tracking doar pe PIR, login doar cu PIN (tabelul 9.7)
                self.publica({"tip": "camera_stare", "camera": self.locatie, "functioneaza": ok, "mod": self.mod})
            cadru, nr = self.camera.cadru()
            if cadru is None or nr == ultim_nr:
                time.sleep(0.02)
                continue
            ultim_nr = nr
            self.clipuri.adauga(cadru)          # ultimele 10 s, doar în RAM
            contor += 1
            if contor % config.ANALIZEAZA_DIN:  # 1 cadru din 3
                continue
            try:
                self._analizeaza(cadru)
            except Exception as e:
                print(f"[viziune] eroare: {e!r}")
                time.sleep(0.5)

    def _analizeaza(self, cadru) -> None:
        intuneric = luminozitate(cadru) < config.PRAG_INTUNERIC
        if intuneric != self.intuneric:
            self.intuneric = intuneric
            self.publica({"tip": "camera_stare", "camera": self.locatie, "functioneaza": True, "mod": self.mod, "intuneric": intuneric})
        sonerie = time.time() < self.sonerie_pana
        if self.poza is not None and not self.inrolare_activa.is_set():
            self._analizeaza_poza(cadru)      # si in modul „supraveghere” si pe intuneric (camera NoIR)

        # Supraveghere sau întuneric: doar prezență/mișcare, fără recunoaștere (4.11, 4.13)
        if (self.mod == "supraveghere" and not sonerie) or intuneric:
            if self.miscare.actualizeaza(cadru) and not self._repetat("miscare", 5):
                self.publica({"tip": "miscare_camera", "camera": self.locatie})
                self.urmarire.prezenta(self.locatie)
                if intuneric and self.mod == "intrare" and self.la_intrare:
                    self.cere_lumina("mișcare la intrare, e întuneric")
            return
        if self.inrolare_activa.is_set():
            return

        fata = cea_mai_mare(self.rec.detecteaza(cadru))
        if fata is None:
            self.viv.reset()
            self.necunoscut_la_rand = 0
            self.ultima_fata = None
            return
        self.viv.adauga(fata)
        pid, nume, scor = potriveste(self.rec.embedding(cadru, fata), self.baza.copie(), self.rec.prag)
        self.ultima_fata = {"t": time.time(), "box": [int(v) for v in fata[:4]], "nume": nume,
                            "scor": round(scor, 2), "viu": self.viv.viu()}

        if pid is None:   # pas 4.7: față necunoscută
            self.necunoscut_la_rand += 1
            if self.necunoscut_la_rand >= config.CADRE_NECUNOSCUT and not self._repetat("necunoscut"):
                self.publica({"tip": "necunoscut", "camera": self.locatie,
                              "incredere": round(scor, 2), "la_sonerie": sonerie})
            return
        self.necunoscut_la_rand = 0
        self.avatare[pid] = avatar(cadru, fata)

        if not self.viv.viu():   # pas 4.12: o poză nu trece
            if not self._repetat("cere_miscare", 10):
                self.publica({"tip": "cere_miscare_cap", "camera": self.locatie,
                              "mesaj": "Întoarceți ușor capul spre stânga și spre dreapta"})
            return

        prima_la_sonerie = sonerie and not self.sonerie_identificat
        if self._repetat(f"id{pid}") and not prima_la_sonerie:
            return
        self.publica({"tip": "identificare", "id": pid, "nume": nume, "incredere": round(scor, 2),
                      "viu": True, "camera": self.locatie, "avatar": f"/avatar/{pid}"})
        self.urmarire.identificat(pid, nume, self.locatie)
        if prima_la_sonerie:
            self.sonerie_identificat = True
            self.publica({"tip": self.sonerie_tip, "camera": self.locatie, "stream": "/video/usa",
                          "identificat": nume, "id": pid})
        # Final: backend-ul decide deschiderea ușii (roluri + jurnal de acces).
        # În dezvoltare (serial/simulator) o deschidem noi, ca să testăm tot lanțul.
        if config.SURSA_ARDUINO != "backend" and config.USA_AUTOMAT_DEV and self.la_intrare:
            self.arduino.comanda("USA:DESCHIDE", f"{nume} recunoscut, cap în mișcare")

    # -------------------------- înrolare / verificare --------------------------
    def _cadre_noi(self, durata: float):
        ultim, sfarsit = -1, time.time() + durata
        while time.time() < sfarsit:
            cadru, nr = self.camera.cadru()
            if cadru is None or nr == ultim:
                time.sleep(0.03)
                continue
            ultim = nr
            yield cadru

    def inroleaza(self):
        """Pas 4.5-4.6: 8 cadre cu exact o față, media embedding-urilor. Pozele
        există doar ca variabile în memorie și dispar imediat."""
        self.inrolare_activa.set()
        try:
            colectate, ultim_t = [], 0.0
            for cadru in self._cadre_noi(25):
                if time.time() - ultim_t < 0.4 or luminozitate(cadru) < config.PRAG_INTUNERIC:
                    continue
                fete = self.rec.detecteaza(cadru)
                if len(fete) != 1:
                    continue
                colectate.append(self.rec.embedding(cadru, fete[0]))
                ultim_t = time.time()
                if len(colectate) >= config.POZE_INROLARE:
                    break
            if len(colectate) < 5:
                raise RuntimeError("Prea puține cadre bune: o singură persoană în fața camerei, cu lumină")
            return media_embedding(colectate), len(colectate)
        finally:
            self.inrolare_activa.clear()

    def verifica(self) -> dict:
        """„Deblocare cu fața” (pas 5.8, /auth/fata): față cunoscută + cap în mișcare."""
        viv = Vivacitate(config.PRAG_VIVACITATE, config.FEREASTRA_VIVACITATE_S)
        cel_mai_bun = 0.0
        for cadru in self._cadre_noi(6):
            fata = cea_mai_mare(self.rec.detecteaza(cadru))
            if fata is None:
                continue
            viv.adauga(fata)
            pid, nume, scor = potriveste(self.rec.embedding(cadru, fata), self.baza.copie(), self.rec.prag)
            cel_mai_bun = max(cel_mai_bun, scor)
            if pid is not None and viv.viu():
                return {"id": pid, "nume": nume, "incredere": round(scor, 2), "viu": True}
        return {"id": None, "incredere": round(cel_mai_bun, 2), "viu": False}

    def _curatenie(self) -> None:
        while True:
            n = self.clipuri.curata()
            if n:
                print(f"[clipuri] șterse {n} clipuri mai vechi de {config.RETENTIE_CLIP_ORE} h")
            time.sleep(3600)


# ============================== API ==============================
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
viz: Viziune = None


def _intern(cheie: str) -> None:
    if not cheie_interna_ok(cheie):
        raise HTTPException(403, "Acces interzis")


def _token(token: str, roluri: tuple) -> dict:
    date = verifica_token(token, roluri)
    if date is None:
        raise HTTPException(401, "Neautorizat")
    return date


def _mjpeg(cadre_jpeg):
    for jpg in cadre_jpeg:
        yield (b"--" + LIMITA_FLUX + b"\r\nContent-Type: image/jpeg\r\nContent-Length: "
               + str(len(jpg)).encode() + b"\r\n\r\n" + jpg + b"\r\n")


def _deseneaza(cadru) -> None:
    """Chenarul și numele peste fața recunoscută (doar în flux, nu se salvează nimic)."""
    f = viz.ultima_fata
    if not f or time.time() - f["t"] > 1.0:
        return
    x, y, w, h = f["box"]
    if f["nume"] and f["viu"]:
        culoare, text = (143, 157, 42), f"{f['nume']} ({f['scor']:.2f})"            # 2a9d8f: recunoscut
    elif f["nume"]:
        culoare, text = (106, 196, 233), f"{f['nume']}? intoarceti capul"            # e9c46a: verific viata
    else:
        culoare, text = (81, 111, 231), f"necunoscut ({f['scor']:.2f})"               # e76f51: necunoscut
    cv2.rectangle(cadru, (x, y), (x + w, y + h), culoare, 2)
    cv2.rectangle(cadru, (x, max(0, y - 26)), (x + max(w, 12 * len(text)), y), culoare, -1)
    cv2.putText(cadru, text, (x + 4, max(16, y - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (83, 70, 38), 2, cv2.LINE_AA)   # 264653


def _flux_live(sfarsit: float, cutii: bool = False):
    ultim = -1
    while time.time() < sfarsit:
        cadru, nr = viz.camera.cadru()
        if cadru is None or nr == ultim:
            time.sleep(0.05)
            continue
        ultim = nr
        if cutii:
            _deseneaza(cadru)
        ok, jpg = cv2.imencode(".jpg", cadru, [cv2.IMWRITE_JPEG_QUALITY, 70])
        if ok:
            yield jpg.tobytes()
        time.sleep(0.1)   # ~10 cadre/s: suficient și ușor pentru Pi


ANTET_PRIVAT = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
TIP_MJPEG = "multipart/x-mixed-replace; boundary=" + LIMITA_FLUX.decode()


@app.get("/stare")
def stare():
    # fără date personale: doar dacă merge
    return {"camera": viz.camera.tip, "functioneaza": viz.camera.functioneaza(), "mod": viz.mod, "locatie": viz.locatie,
            "model": viz.rec.model, "prag": viz.rec.prag,
            "intuneric": viz.intuneric, "fete_inrolate": len(viz.baza), "sursa_arduino": config.SURSA_ARDUINO}


@app.get("/video/usa")
def video_usa(token: str = Query(""), cutii: int = Query(0)):
    """cutii=1: chenarul și numele persoanei recunoscute desenate peste imagine."""
    date = _token(token, ROLURI_CAMERA)
    sfarsit = min(float(date.get("exp", 0)) or time.time() + 600, time.time() + 600)  # se oprește la expirarea token-ului
    return StreamingResponse(_mjpeg(_flux_live(sfarsit, bool(cutii))), media_type=TIP_MJPEG, headers=ANTET_PRIVAT)


@app.get("/avatar/{pid}")
def avatar_persoana(pid: int, token: str = Query("")):
    _token(token, ROLURI_AVATAR)
    jpg = viz.avatare.get(pid)
    if not jpg:
        raise HTTPException(404, "Fără avatar")
    return Response(jpg, media_type="image/jpeg", headers=ANTET_PRIVAT)


@app.get("/clip/{cid}")
def clip(cid: str, token: str = Query("")):
    _token(token, ROLURI_CAMERA)
    cadre = viz.clipuri.citeste(cid)
    if not cadre:
        raise HTTPException(404, "Clip inexistent sau expirat")

    def redare():
        for c in cadre:
            yield c
            time.sleep(1.0 / config.CLIP_FPS)

    return StreamingResponse(_mjpeg(redare()), media_type=TIP_MJPEG, headers=ANTET_PRIVAT)


# ------------------- doar pentru backend (X-Cheie-Interna) -------------------
class Fata(BaseModel):
    id: int
    nume: str = Field(max_length=60)
    embedding: str = Field(max_length=4000)   # ArcFace: 512 float32 = 2732 caractere base64


class CerereInrolare(BaseModel):
    id: int
    nume: str = Field(max_length=60)
    consimtamant: bool          # GDPR (pas 5.11): fără bifă, nu înrolăm


class CerereAlerta(BaseModel):
    camera: str = Field(max_length=20)
    motiv: str = Field("", max_length=100)


class CerereMod(BaseModel):
    mod: str


class CerereLocatie(BaseModel):
    camera: str


@app.post("/intern/arduino")
def intern_arduino(mesaj: dict, x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    if config.SURSA_ARDUINO != "backend":
        raise HTTPException(409, "SURSA_ARDUINO nu este 'backend'")
    viz.la_mesaj_arduino(mesaj)
    return {"ok": True}


@app.post("/intern/fete")
def intern_fete(fete: list[Fata], x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    if config.FETE_LOCAL:
        # Fețele stau în fișierul criptat de pe Pi (date/fete.enc): el e sursa adevărului.
        # Altfel lista backend-ului (goală până la integrare) le-ar șterge la fiecare pornire.
        return {"ok": True, "ignorat": "FETE_LOCAL=1", "fete": len(viz.baza)}
    try:
        viz.baza.inlocuieste_tot([f.model_dump() for f in fete])
    except ValueError as e:
        raise HTTPException(422, str(e))
    return {"ok": True, "fete": len(viz.baza)}


@app.get("/intern/fete")
def intern_lista_fete(x_cheie_interna: str = Header("")):
    """Doar ID-urile persoanelor cu fața înrolată (fără nume, fără embedding-uri)."""
    _intern(x_cheie_interna)
    return {"ids": sorted(viz.baza.copie().keys()), "model": viz.rec.model}


@app.delete("/intern/fete/{pid}")
def intern_sterge_fata(pid: int, x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    viz.avatare.pop(pid, None)
    return {"ok": viz.baza.sterge(pid)}


@app.post("/intern/inrolare")
def intern_inrolare(c: CerereInrolare, x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    if not c.consimtamant:
        raise HTTPException(400, "Lipsește consimțământul")
    try:
        emb, n = viz.inroleaza()
    except RuntimeError as e:
        raise HTTPException(422, str(e))
    viz.baza.adauga(c.id, c.nume, emb)   # în RAM (+ fișier criptat doar dacă FETE_LOCAL=1)
    # backend-ul CRIPTEAZĂ embedding-ul și îl salvează în tabelul fete
    return {"id": c.id, "embedding": emb_in_text(emb), "poze_folosite": n}


@app.post("/intern/verifica")
def intern_verifica(x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    return viz.verifica()


@app.post("/intern/alerta")
def intern_alerta(c: CerereAlerta, x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    cid = viz.clipuri.salveaza()
    if cid:
        viz.publica({"tip": "clip_salvat", "id": cid, "camera_video": viz.locatie,
                     "alerta_camera": c.camera, "expira_ore": config.RETENTIE_CLIP_ORE})
    return {"clip": cid}


@app.get("/intern/clipuri")
def intern_clipuri(x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    return {"clipuri": viz.clipuri.lista()}


@app.post("/intern/mod")
def intern_mod(c: CerereMod, x_cheie_interna: str = Header("")):
    _intern(x_cheie_interna)
    if c.mod not in ("intrare", "supraveghere"):
        raise HTTPException(422, "mod = intrare | supraveghere")
    viz.mod = c.mod
    viz.publica({"tip": "camera_stare", "camera": viz.locatie, "functioneaza": viz.camera.functioneaza(), "mod": viz.mod})
    return {"mod": viz.mod}


@app.post("/intern/locatie")
def intern_locatie(c: CerereLocatie, x_cheie_interna: str = Header("")):
    """Camera e mutata intr-o alta incapere (sau inapoi la intrare). Doar backend-ul o cere."""
    _intern(x_cheie_interna)
    if c.camera not in CAMERE:
        raise HTTPException(422, "camera = " + " | ".join(CAMERE))
    viz.muta_camera(c.camera)
    return {"camera": viz.locatie, "la_intrare": viz.la_intrare}


def main() -> None:
    global viz
    if not config.JWT_SECRET:
        print("[securitate] JWT_SECRET lipsește: video/avatar/clipuri sunt REFUZATE (fail closed)")
    if not config.CHEIE_INTERNA:
        print("[securitate] CHEIE_INTERNA lipsește: rutele /intern/* sunt REFUZATE")
    viz = Viziune()
    viz.porneste()
    print(f"[viziune] pornit pe http://{config.HOST}:{config.PORT} | Arduino: {config.SURSA_ARDUINO} | "
          f"camera: {viz.camera.tip} | fețe înrolate: {len(viz.baza)}")
    uvicorn.run(app, host=config.HOST, port=config.PORT, log_level="warning")


if __name__ == "__main__":
    main()
