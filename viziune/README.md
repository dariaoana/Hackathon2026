# Viziune - Persoana 4

Camera, recunoașterea facială, soneria, tracking-ul, vederea pe întuneric și protecția
datelor biometrice. Este conectată la Arduino-ul Persoanei 1 (`arduino/`) și la
backend-ul Persoanei 2 (`docs/protocol_viziune.md`).

```
serviciu.py        serviciul principal (camera + API local pe 127.0.0.1:8001)
camera.py          captura: picamera2 (camera NoIR) sau OpenCV (webcam pe laptop)
fete.py            YuNet + ArcFace (sau SFace), anti-spoofing, avatar 96x96, întuneric, mișcare
baza_fete.py       embedding-urile, DOAR în memorie (sau criptate local, la dezvoltare)
clipuri.py         ultimele 10 s în RAM; la alertă salvat criptat; șterse după 24 h
urmarire.py        tracking: persoana identificată + PIR -> camera în care e
arduino.py         legătura cu Arduino-ul Persoanei 1 (backend / serial / simulator)
evenimente.py      trimite evenimentele la backend fără să blocheze camera
securitate.py      token JWT, cheia internă, cheia Fernet
unelte_dev.py      înrolare, token de test, secrete - cât backend-ul nu e gata
descarca_modele.py modelele ONNX (rulați ÎNAINTE de hackathon)
test_logica.py     teste fără cameră
```

## Recunoașterea facială: ArcFace

- **Detecție:** YuNet (OpenCV). **Recunoaștere:** ArcFace de la InsightFace (MobileFaceNet
  antrenat pe WebFace600K, 512 numere pe față, `w600k_mbf.onnx` din `buffalo_sc`), prin
  ONNX Runtime. E cel mai precis model care rulează în timp real pe Raspberry Pi 4:
  măsurat pe placă ~90 ms pe față (+ ~115 ms detecția). Modelele ArcFace mari (ResNet-50)
  sunt puțin mai precise, dar de ~10 ori mai lente pe Pi.
- Rezervă automată: SFace (OpenCV, 128 numere) dacă lipsesc onnxruntime sau modelul.
  `MODEL_RECUNOASTERE=auto|arcface|sface` în `.env`. Fețele înrolate cu un model nu se
  compară cu celălalt: după schimbarea modelului, fețele se rescanează.
- Pragul: `PRAG_ARCFACE=0.35` (similaritate cosinus; mai mare = mai strict). Ajustați după
  teste cu fețele echipei.
- Licența modelelor InsightFace: cercetare / necomercial (ok pentru hackathon).
- Pe Raspberry Pi OS Trixie: venv cu `--system-site-packages` (picamera2 din apt) și
  **fără** `numpy<2` (picamera2 de acolo folosește numpy 2).

## Legătura cu Arduino-ul (Persoana 1)

| Ce face camera | De ce are nevoie de la Arduino | În `arduino/casa_arduino/config.h` |
|---|---|---|
| Soneria → flux video + identificare | butonul de sonerie | `SONERIE_MONTATA = true` (buton pe D2, la GND) |
| Tracking (avatarul pe plan) | PIR-urile din camere | rândurile `S_PIR` (acum doar baia, pe D43) |
| Lumina pentru recunoaștere la întuneric | LED alb la intrare | `LUMINA_INTRARE_MONTATA = true` (D27, prin tranzistor) |
| Ușa se deschide pentru Ion | servo-ul ușii | `USA_MONTATA = true` (SG90 pe D3) |

Acum Arduino-ul are doar DHT, MQ-2, PIR (baie) și releu. Lipsurile **nu blochează**
lucrul:

- **Fără buton de sonerie:** camera recunoaște singură fața la ușă (o „sonerie
  virtuală”). Butonul doar pornește fluxul video mai repede.
- **Fără PIR în hol:** tracking-ul pornește de la identificarea de la ușă (hol), apoi
  PIR-ul din baie mută avatarul în baie. Asta acoperă pașii 1–3 ai demo-ului.
- **Fără LED alb:** recunoașterea merge doar cu lumina din sală. Pe întuneric camera
  trece singură pe detectarea mișcării.
- **Fără servo:** Arduino răspunde `fara_usa`, iar restul lanțului merge.

**LED-urile IR** (vederea pe întuneric) se leagă direct la 5V, permanent. Sunt invizibile
și nu au nevoie de pin.

## Instalare pe Raspberry Pi

```bash
sudo apt install -y python3-picamera2 python3-venv
cd ~/casa/viziune
python3 -m venv --system-site-packages .venv && source .venv/bin/activate
pip install -r requirements.txt
python descarca_modele.py               # ~38 MB; faceți-o ÎNAINTE de hackathon
cp .env.example .env
python unelte_dev.py secrete            # copiază cele două valori în .env
python -m unittest test_logica -v       # logica, fără cameră
```

Pe laptop (Windows) merge la fel, cu o cameră web. Comenzile sunt `python -m venv .venv`
și `.venv\Scripts\activate`. Pentru cheie pune în `.env`:
`CALE_CHEIE_FERNET=./date/cheie_dev.key`.

## Pașii, în ordinea din plan

Fiecare etapă se testează cu `python serviciu.py` într-un terminal și `unelte_dev.py`
în altul.

### Ora 2–8: recunoașterea (pașii 4.1–4.4) — fără Arduino

`.env`: `SURSA_ARDUINO=simulator`.

1. `python serviciu.py` → trebuie să scrie `camera: picamera2` (sau `opencv` pe laptop).
2. `python unelte_dev.py token` → deschide în browser linkul **Video live**: trebuie să
   vezi camera.
3. Pragul de recunoaștere: 0.35 cu ArcFace (0.363 cu SFace). Rezoluția e 640×480 și se
   analizează un cadru din trei.

### Ora 8–14: înrolare și identificare (pașii 4.5–4.8)

1. `python unelte_dev.py inroleaza 1 Ion` → stai în fața camerei și întoarce ușor capul.
   Se iau 8 cadre, se face media embedding-urilor și se salvează criptat în
   `date/fete.enc`. **Nicio poză nu se salvează.**
2. Pune-te în fața camerei. În terminal apare întâi `cere_miscare_cap`, apoi, după ce
   întorci capul, `identificare ... "viu": true`.
3. Un coleg neînrolat → după ~5 analize apare `necunoscut`.
4. Avatarul de 96×96 îl găsești la `/avatar/1?token=...`. Stă doar în memorie.
5. Scrie `s` + Enter în terminalul serviciului → apar evenimentul `sonerie` și apoi
   `sonerie ... "identificat": "Ion"`.

### Ora 12–16: legătura cu Arduino-ul Persoanei 1

`.env`: `SURSA_ARDUINO=serial`, `PORT_SERIAL=/dev/ttyUSB0`. Backend-ul trebuie să fie
oprit: un port serial poate fi deschis de un singur program.

1. `python serviciu.py` → `[arduino] conectat` și lista senzorilor montați.
2. Viziunea trimite HEARTBEAT, deci LED-ul 13 de pe Arduino nu mai clipește pentru
   „Pi offline”.
3. Fă-te recunoscut la cameră, apoi mișcă-te prin fața PIR-ului din baie →
   `{"tip":"persoana","nume":"Ion","camera":"baie"}`. **Acesta e pasul 2 din demo.**
4. După ce montați butonul de sonerie și puneți `SONERIE_MONTATA = true`, apăsarea
   butonului produce fluxul video și identificarea.

### Ora 22–30: funcțiile avansate (pașii 4.9–4.14)

- **Tracking (4.9):** `urmarire.py`. Surse: identificarea la ușă, PIR-urile și mișcarea
  văzută de cameră.
- **Sonerie (4.10):** fluxul MJPEG `/video/usa`, doar cu token de admin sau locatar.
- **Comutatorul de rol (4.11):** `python unelte_dev.py mod supraveghere`. Camera face
  doar detectare de mișcare și nu înregistrează.
- **Anti-spoofing (4.12):** test cu poza lui Ion pe telefon. Poza trebuie să rămână
  blocată la `cere_miscare_cap`. Pentru datele sensibile: față + PIN (backend-ul cere
  ambele).
- **Întuneric (4.13):** acoperă camera → `camera_stare ... "intuneric": true`.
  Recunoașterea se oprește, rămâne doar mișcarea, iar viziunea cere `LUMINA:INTRARE:ON`.
- **Retenție (4.14):** `python unelte_dev.py alerta baie` → `date/clipuri/*.clip`,
  criptat, cu ultimele 10 s. Se șterge singur după 24 h.

### Ora 30–38: integrarea cu backend-ul și finisarea (4.15–4.16)

1. Persoana 2 implementează ce scrie în `docs/protocol_viziune.md`.
2. `.env`: `SURSA_ARDUINO=backend`, `FETE_LOCAL=0`, `BACKEND_URL=https://localhost:8443`,
   aceleași `JWT_SECRET` și `CHEIE_INTERNA` ca backend-ul.
3. Serviciul systemd: `sudo cp casa-viziune.service /etc/systemd/system/ && sudo
   systemctl enable --now casa-viziune`.
4. Test cu fețele tuturor colegilor și la luminile din sală. Ajustați `PRAG_RECUNOASTERE`
   dacă e nevoie: mai mare = mai strict.
5. Montați camera la înălțimea feței (la scara machetei).

## Testele de acceptare

- [ ] Ion înrolat → recunoscut în < 3 s după ce întoarce capul.
- [ ] Poza lui Ion pe telefon → NU e recunoscut (`cere_miscare_cap`).
- [ ] Coleg neînrolat → `necunoscut`.
- [ ] Ion recunoscut + PIR baie → avatarul în baie.
- [ ] `/video/usa` fără token → 401; cu token de `vizitator` → 401.
- [ ] `date/` nu conține nicio imagine; `fete.enc` și `*.clip` sunt ilizibile fără cheie.
- [ ] Camera deconectată → `camera_stare ... "functioneaza": false`; restul sistemului
  merge.
- [ ] `python unelte_dev.py sterge 1` → Ion nu mai e recunoscut.

## Pentru juriu

- **„Se poate păcăli cu o poză?”** Recunoașterea cere o întoarcere a capului: o poză
  mișcată sau rotită în fața camerei păstrează poziția nasului față de ochi, un cap real
  nu. Pentru datele medicale se cer față + PIN. Limita, spusă onest: un clip video
  redat pe o tabletă poate trece. Soluția reală e o cameră de adâncime sau IR activ.
- **Confidențialitate:**
  - păstrăm doar embedding-uri (128 de numere, din care fața nu se poate reconstrui);
  - avatarul stă doar în memorie;
  - nu există înregistrare continuă;
  - clipurile de la alerte sunt criptate și se șterg după 24 h;
  - consimțământul e obligatoriu la înrolare.
- **Fără punct unic de eșec:** dacă pică camera, tracking-ul merge pe PIR și login-ul cu
  PIN. Serviciul e separat de backend și systemd îl repornește singur.
- **Limită:** tracking-ul e precis cu o singură persoană în casă.
