# Protocolul serviciului de viziune (Persoana 4) ↔ backend (Persoana 2)

Serviciul `viziune/serviciu.py` ruleaza pe Pi, **doar pe `127.0.0.1:8001`**, ca serviciu
systemd separat (`casa-viziune`). Firewall-ul nu trebuie modificat: nimic din afara nu
ajunge direct la el.

```
Arduino ──serial──> BACKEND ──POST /intern/arduino──> VIZIUNE
                       ^                                 │
                       └──── POST /intern/viziune ───────┘  (evenimente)
Telefon / display ──HTTPS──> BACKEND ──proxy──> /video/usa, /avatar/{id}, /clip/{id}
```

**Regula:** portul serial al Arduino-ului il deschide DOAR backend-ul. Viziunea primeste
de la backend mesajele Arduino si ii cere backend-ului sa trimita comenzile (usa,
lumina). Backend-ul aplica regulile de acces si scrie in jurnalul de acces.

## Secrete comune (in `.env`-ul ambelor servicii)

| Variabila | Folosire |
|---|---|
| `JWT_SECRET` | acelasi secret cu care backend-ul semneaza token-urile (HS256). Viziunea verifica `rol` si `exp` |
| `CHEIE_INTERNA` | antetul `X-Cheie-Interna` pentru toate rutele `/intern/*`, in ambele sensuri |
| `/etc/casa/cheie.key` | cheia Fernet comuna (pas 10.6): clipurile video sunt criptate cu ea |

Token-ul JWT trebuie sa contina `{"sub": "...", "rol": "admin|locatar|vizitator", "exp": ...}`.

## Backend → viziune

Toate cererile au antetul `X-Cheie-Interna`.

| Ruta | Corp | Cand |
|---|---|---|
| `POST /intern/arduino` | mesajul Arduino exact cum iese din `parseaza_linie` | **la fiecare mesaj de camera** (fara `tip`) si la `config`. Viziunea foloseste `sonerie`, `pir` si `camera` |
| `POST /intern/fete` | `[{"id":3,"nume":"Ion","embedding":"<base64>"}]` | la pornirea backend-ului si dupa orice schimbare. Embedding-urile se decripteaza **doar pentru transfer**; viziunea le tine numai in RAM |
| `DELETE /intern/fete/{id}` | – | „Sterge toate datele mele” (pas 5.12) |
| `POST /intern/inrolare` | `{"id":3,"nume":"Ion","consimtamant":true}` | butonul „Inregistreaza fata” (pas 5.11). Dureaza ~5–25 s. Raspuns: `{"embedding":"<base64>","poze_folosite":8}` → **backend-ul il cripteaza** si il salveaza in tabelul `fete` |
| `POST /intern/verifica` | – | pentru `POST /auth/fata`. Raspuns: `{"id":3,"nume":"Ion","incredere":0.71,"viu":true}` sau `{"id":null,...}`. Token-ul il emite **doar daca `viu` e true** |
| `POST /intern/alerta` | `{"camera":"baie","motiv":"inactivitate"}` | la orice alerta de nivel urgenta: se salveaza criptat ultimele 10 s (pas 4.14) |
| `GET /intern/clipuri` | – | lista clipurilor (se sterg singure dupa 24 h) |
| `GET /intern/fete` | – | doar ID-urile persoanelor cu fata inrolata: `{"ids":[3],"model":"arcface"}` |
| `POST /intern/locatie` | `{"camera":"baie"}` | unde e camera in casa (hol = la intrare: usa si sonerie; alta camera: doar urmarire, gest de ajutor, cadere; usa nu se deschide si soneria nu mai are imagine). Backend-ul o trimite la pornire si la fiecare mutare; `camera_stare` si `GET /stare` contin `camera`/`locatie`. `LOCATIE_CAMERA` din `.env` e doar locul de la pornire |
| `POST /intern/mod` | `{"mod":"intrare"}` sau `{"mod":"supraveghere"}` | comutatorul de rol al camerei (pas 4.11) |

`embedding` = 128 de valori `float32`, codificate base64 (512 bytes).

## Viziune → backend: `POST {BACKEND_URL}/intern/viziune`

Antet `X-Cheie-Interna`. Fiecare eveniment are si campul `"timp"`.

| Eveniment | Ce face backend-ul |
|---|---|
| `{"tip":"sonerie","stream":"/video/usa","identificat":null}` | trimite pe WebSocket (formatul din plan, pasul 0.4) → display-ul afiseaza fluxul video |
| `{"tip":"sonerie","stream":"/video/usa","identificat":"Ion","id":3}` | actualizeaza ecranul de sonerie cu numele |
| `{"tip":"prezenta_usa","camera":"hol","stream":"/video/usa","identificat":null}` (apoi cu `"identificat":"Ion","id":3`) | ca `sonerie`, dar pornit de PIR-ul de la intrare: display-ul arata „Cineva la usa” |
| `{"tip":"identificare","id":3,"nume":"Ion","incredere":0.71,"viu":true,"camera":"hol","avatar":"/avatar/3"}` | **decide usa:** `viu` + rol `locatar`/`admin` + **o dizabilitate** (`imobilizat`, `mobilitate_redusa`, `deficiente_auz`, `dementa`, `orb`, `scaun_rotile`, `amputat`) + comutatorul `usa_fata` pornit → trimite `USA:DESCHIDE` la Arduino. Ceilalti intra cu cartela sau PIN-ul. Fara stick (categorii criptate) usa ramane inchisa. Orice decizie se scrie in jurnalul de acces, cu motivul refuzului |
| `{"tip":"necunoscut","camera":"hol","incredere":0.21,"la_sonerie":true}` | jurnalul de acces (pas 10.8) + notificare |
| `{"tip":"persoana","id":3,"nume":"Ion","camera":"baie"}` | WebSocket → avatarul se muta pe plan; Persoana 3 il foloseste pentru regulile de inactivitate |
| `{"tip":"cere_miscare_cap","mesaj":"Intoarceti usor capul..."}` | afiseaza mesajul pe ecranul de sonerie |
| `{"tip":"cerere_comanda","cmd":"LUMINA:INTRARE:ON","motiv":"..."}` | trimite comanda la Arduino (e intuneric la intrare) |
| `{"tip":"prezenta_usa","camera":"hol","identificat":null}` | senzorul de prezenta de la usa (`prezenta` de la Arduino) a pornit camera; al doilea mesaj vine cu `"identificat":"Ion"`. Interfata deschide singura fereastra camerei |
| `{"tip":"miscare_camera","camera":"hol"}` | a treia sursa de prezenta, dupa PIR si FSR (pas 9.4) |
| `{"tip":"camera_stare","functioneaza":false,"mod":"intrare","intuneric":true}` | camera cazuta → login doar cu PIN, tracking doar pe PIR (tabelul 9.7) |
| `{"tip":"gest_sos","camera":"hol","id":3}` | **mana ridicata** (mai sus de umar, antebratul in sus) tinuta cel putin 2 s. Backend-ul ridica aceeasi urgenta ca butonul „Cheama ajutor” (`regula: "ajutor"`, ecranul ramane blocat pana confirma alt locatar), cu textul „… a cerut ajutor cu mana ridicata”. `id` = ultima persoana recunoscuta in ultimele 2 minute, altfel `null` (textul spune „Cineva”). Nu verifica palma deschisa |
| `{"tip":"cazut","camera":"hol","id":null,"miscare":false}` | **persoana intinsa pe jos** (trunchiul orizontal) si **fara miscare** cel putin 8 s (`miscare:false`), sau intinsa cel putin 45 s chiar daca se misca (`miscare:true`: nu s-a putut ridica). Aceeasi urgenta ca mai sus: „… a cazut si nu misca” / „… e jos si nu se ridica”. Textul nu spune nimic medical |
| `{"tip":"clip_salvat","id":"1765300000_ab12cd34","alerta_camera":"baie","expira_ore":24}` | ataseaza clipul la alerta |

Gestul si caderea vin din `viziune/pozitie.py` (MoveNet Lightning ONNX, ~9 MB, `descarca_modele.py`). Modelul e optional: fara el viziunea porneste fara aceste doua evenimente. Nu se salveaza nici imaginea, nici punctele corpului. Backend-ul trimite oricum clipul de 10 s al urgentei (`POST /intern/alerta`). Aceeasi alarma nu se retrimite mai des de 60 s, iar daca un ajutor e deja chemat si neconfirmat, backend-ul nu mai ridica altul. Limite: o singura persoana in cadru, doar zona camerei de la intrare (`CADERE_ACTIV=0` pentru o camera din dormitor).

## Rutele pentru utilizator (prin proxy-ul backend-ului)

Toate cer `?token=<JWT>`. Un `<img>` nu poate trimite antete, de aceea token-ul vine in
URL. Token-ul e valabil 15 minute, iar fluxul se opreste cand expira.

| Ruta | Roluri |
|---|---|
| `GET /video/usa` | admin, locatar (MJPEG, ~10 cadre/s). `&cutii=1`: chenarul si numele recunoscut desenate peste imagine |
| `GET /clip/{id}` | admin, locatar |
| `GET /avatar/{id}` | admin, locatar, vizitator (JPEG 96×96, doar din memorie) |
| `GET /stare` | fara token: doar daca merge camera, fara date personale |

Proxy minimal in backend (FastAPI + httpx):

```python
import httpx
from fastapi import Request
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

VIZIUNE = "http://127.0.0.1:8001"
_client = httpx.AsyncClient(timeout=None)

async def _proxy(request: Request):
    r = await _client.send(_client.build_request("GET", VIZIUNE + request.url.path,
                                                 params=request.query_params), stream=True)
    return StreamingResponse(r.aiter_raw(), status_code=r.status_code,
                             media_type=r.headers.get("content-type"),
                             headers={"Cache-Control": "no-store"},
                             background=BackgroundTask(r.aclose))

app.add_api_route("/video/usa", _proxy, methods=["GET"])
app.add_api_route("/avatar/{pid}", _proxy, methods=["GET"])
app.add_api_route("/clip/{cid}", _proxy, methods=["GET"])
```

Daca jurnalul de cereri al serverului salveaza query string-ul, nu salvati parametrul
`token`.

## Legatura cu Arduino-ul (Persoana 1)

| Arduino | Viziune |
|---|---|
| `{"camera":"hol","sonerie":1}` (butonul pe D2, `SONERIE_MONTATA`) | porneste soneria: flux video + identificare 20 s |
| `{"camera":"X","pir":1}` | tracking: ultima persoana identificata e in X |
| `{"camera":"hol","pir":1}` (PIR-ul de la intrare, A2) | porneste camera: `prezenta_usa`, flux video + identificare 20 s (cel mult o data la 20 s) |
| PIR-ul din hol (D40) | Arduino aprinde singur lumina de la intrare 30 s |
| `LUMINA:INTRARE:ON` (LED alb pe D27, `LUMINA_INTRARE_MONTATA`) | viziunea o cere cand e intuneric |
| `USA:DESCHIDE` (servo pe D3, `USA_MONTATA`) | backend-ul o trimite dupa `identificare` cu `viu: true` |
