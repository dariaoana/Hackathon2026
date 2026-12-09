# viziune/: Sebi

Camera NoIR, recunoaștere facială (OpenCV YuNet + SFace), soneria cu imagine live.

## Contractul tău: `docs/integrare.md`, partea 2

Pe scurt: viziunea e un **proces separat** (serviciul systemd `viziune`), server HTTP pe **127.0.0.1:8100**. Vorbește cu backend-ul (127.0.0.1:8000) doar în interiorul Pi-ului, cu header-ul `X-Intern-Token` (valoarea `INTERN_TOKEN` din `.env`).

Rutele pe care le oferi: `GET /recunoaste`, `POST /inregistreaza`, `POST /camera/opreste`, `POST /camera/porneste`, `GET /video/usa` (MJPEG), `GET /health`.
Rutele backend-ului pe care le apelezi: `GET /intern/fete`, `POST /intern/fete`.

## Reguli stricte (confidențialitate, punctate de juriu)

- **Nicio poză pe disc, niciodată.** Doar embedding-uri, trimise backend-ului, care le criptează.
- Embedding-urile se țin **doar în RAM**. Le iei de la backend la pornire.
- **Nu deschizi tu ușa.** Răspunzi doar „cine e”, iar backend-ul decide și scrie în jurnalul de acces.
- Serverul ascultă **doar pe 127.0.0.1**, niciodată pe 0.0.0.0.
- Folderele `fete/` și `poze/` sunt în `.gitignore`. Datele de test stau acolo și nu ajung pe GitHub.

## Tehnic

- Pachetele tale în `viziune/requirements.txt` (separat, pentru că OpenCV e mare), cu versiuni fixate, Python 3.13.
- Pe laptop nu există `picamera2`: fă o clasă de cameră cu două implementări (webcam cu `cv2.VideoCapture(0)` pe laptop, `picamera2` pe Pi), aleasă din `.env`.
- Modelele ONNX (YuNet, SFace) se descarcă de un script, nu se pun pe GitHub dacă sunt mari.

## ❓ De lămurit cu utilizatorul ÎNAINTE de cod
Daria așteaptă răspuns. Decizia se trece apoi în `docs/integrare.md`:
1. **Butonul soneriei** e legat la Arduino (Paul) sau la GPIO-ul Pi-ului (Sebi)?
2. **FastAPI** și pentru serverul de viziune? Recomandat, cu aceleași versiuni ca în `backend/requirements.txt`.
3. **Cât durează `/recunoaste` pe Pi?** Peste 2 s, interfața trebuie să arate „se verifică...”.
