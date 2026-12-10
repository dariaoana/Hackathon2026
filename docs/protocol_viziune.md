# Protocolul serviciului de viziune (Persoana 4) ↔ backend (Persoana 2)

Serviciul `viziune/serviciu.py` rulează pe Pi, **doar pe `127.0.0.1:8001`**, ca serviciu
systemd separat (`casa-viziune`). Firewall-ul nu trebuie modificat: nimic din afară nu
ajunge direct la el.

```
Arduino ──serial──> BACKEND ──POST /intern/arduino──> VIZIUNE
                       ^                                 │
                       └──── POST /intern/viziune ───────┘  (evenimente)
Telefon / display ──HTTPS──> BACKEND ──proxy──> /video/usa, /avatar/{id}, /clip/{id}
```

**Regulă:** portul serial al Arduino-ului îl deschide DOAR backend-ul. Viziunea primește
de la backend mesajele Arduino și îi cere backend-ului să trimită comenzile (ușa,
lumina). Backend-ul aplică regulile de acces și scrie în jurnalul de acces.

## Secrete comune (în `.env`-ul ambelor servicii)

| Variabilă | Folosire |
|---|---|
| `JWT_SECRET` | același secret cu care backend-ul semnează token-urile (HS256). Viziunea verifică `rol` și `exp` |
| `CHEIE_INTERNA` | antetul `X-Cheie-Interna` pentru toate rutele `/intern/*`, în ambele sensuri |
| `/etc/casa/cheie.key` | cheia Fernet comună (pas 10.6): clipurile video sunt criptate cu ea |

Token-ul JWT trebuie să conțină `{"sub": "...", "rol": "admin|locatar|vizitator", "exp": ...}`.

## Backend → viziune

Toate cererile au antetul `X-Cheie-Interna`.

| Rută | Corp | Când |
|---|---|---|
| `POST /intern/arduino` | mesajul Arduino exact cum iese din `parseaza_linie` | **la fiecare mesaj de cameră** (fără `tip`) și la `config`. Viziunea folosește `sonerie`, `pir` și `camera` |
| `POST /intern/fete` | `[{"id":3,"nume":"Ion","embedding":"<base64>"}]` | la pornirea backend-ului și după orice schimbare. Embedding-urile se decriptează **doar pentru transfer**; viziunea le ține numai în RAM |
| `DELETE /intern/fete/{id}` | – | „Șterge toate datele mele” (pas 5.12) |
| `POST /intern/inrolare` | `{"id":3,"nume":"Ion","consimtamant":true}` | butonul „Înregistrează fața” (pas 5.11). Durează ~5–25 s. Răspuns: `{"embedding":"<base64>","poze_folosite":8}` → **backend-ul îl criptează** și îl salvează în tabelul `fete` |
| `POST /intern/verifica` | – | pentru `POST /auth/fata`. Răspuns: `{"id":3,"nume":"Ion","incredere":0.71,"viu":true}` sau `{"id":null,...}`. Token-ul îl emite **doar dacă `viu` e true** |
| `POST /intern/alerta` | `{"camera":"baie","motiv":"inactivitate"}` | la orice alertă de nivel urgență: se salvează criptat ultimele 10 s (pas 4.14) |
| `GET /intern/clipuri` | – | lista clipurilor (se șterg singure după 24 h) |
| `GET /intern/fete` | – | doar ID-urile persoanelor cu fața înrolată: `{"ids":[3],"model":"arcface"}` |
| `POST /intern/mod` | `{"mod":"intrare"}` sau `{"mod":"supraveghere"}` | comutatorul de rol al camerei (pas 4.11) |

`embedding` = 128 de valori `float32`, codificate base64 (512 bytes).

## Viziune → backend: `POST {BACKEND_URL}/intern/viziune`

Antet `X-Cheie-Interna`. Fiecare eveniment are și câmpul `"timp"`.

| Eveniment | Ce face backend-ul |
|---|---|
| `{"tip":"sonerie","stream":"/video/usa","identificat":null}` | trimite pe WebSocket (formatul din plan, pasul 0.4) → display-ul afișează fluxul video |
| `{"tip":"sonerie","stream":"/video/usa","identificat":"Ion","id":3}` | actualizează ecranul de sonerie cu numele |
| `{"tip":"prezenta_usa","camera":"hol","stream":"/video/usa","identificat":null}` (apoi cu `"identificat":"Ion","id":3`) | ca `sonerie`, dar pornit de PIR-ul de la intrare: display-ul arată „Cineva la ușă” |
| `{"tip":"identificare","id":3,"nume":"Ion","incredere":0.71,"viu":true,"camera":"hol","avatar":"/avatar/3"}` | **decide ușa:** `viu` + rol `locatar`/`admin` + **o dizabilitate** (`imobilizat`, `mobilitate_redusa`, `deficiente_auz`, `dementa`, `orb`, `scaun_rotile`, `amputat`) + comutatorul `usa_fata` pornit → trimite `USA:DESCHIDE` la Arduino. Ceilalți intră cu cartela sau PIN-ul. Fără stick (categorii criptate) ușa rămâne închisă. Orice decizie se scrie în jurnalul de acces, cu motivul refuzului |
| `{"tip":"necunoscut","camera":"hol","incredere":0.21,"la_sonerie":true}` | jurnalul de acces (pas 10.8) + notificare |
| `{"tip":"persoana","id":3,"nume":"Ion","camera":"baie"}` | WebSocket → avatarul se mută pe plan; Persoana 3 îl folosește pentru regulile de inactivitate |
| `{"tip":"cere_miscare_cap","mesaj":"Întoarceți ușor capul..."}` | afișează mesajul pe ecranul de sonerie |
| `{"tip":"cerere_comanda","cmd":"LUMINA:INTRARE:ON","motiv":"..."}` | trimite comanda la Arduino (e întuneric la intrare) |
| `{"tip":"prezenta_usa","camera":"hol","identificat":null}` | senzorul de prezență de la ușă (`prezenta` de la Arduino) a pornit camera; al doilea mesaj vine cu `"identificat":"Ion"`. Interfața deschide singură fereastra camerei |
| `{"tip":"miscare_camera","camera":"hol"}` | a treia sursă de prezență, după PIR și FSR (pas 9.4) |
| `{"tip":"camera_stare","functioneaza":false,"mod":"intrare","intuneric":true}` | camera căzută → login doar cu PIN, tracking doar pe PIR (tabelul 9.7) |
| `{"tip":"clip_salvat","id":"1765300000_ab12cd34","alerta_camera":"baie","expira_ore":24}` | atașează clipul la alertă |

## Rutele pentru utilizator (prin proxy-ul backend-ului)

Toate cer `?token=<JWT>`. Un `<img>` nu poate trimite antete, de aceea token-ul vine în
URL. Token-ul e valabil 15 minute, iar fluxul se oprește când expiră.

| Rută | Roluri |
|---|---|
| `GET /video/usa` | admin, locatar (MJPEG, ~10 cadre/s). `&cutii=1`: chenarul și numele recunoscut desenate peste imagine |
| `GET /clip/{id}` | admin, locatar |
| `GET /avatar/{id}` | admin, locatar, vizitator (JPEG 96×96, doar din memorie) |
| `GET /stare` | fără token: doar dacă merge camera, fără date personale |

Proxy minimal în backend (FastAPI + httpx):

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

Dacă jurnalul de cereri al serverului salvează query string-ul, nu salvați parametrul
`token`.

## Legătura cu Arduino-ul (Persoana 1)

| Arduino | Viziune |
|---|---|
| `{"camera":"hol","sonerie":1}` (butonul pe D2, `SONERIE_MONTATA`) | pornește soneria: flux video + identificare 20 s |
| `{"camera":"X","pir":1}` | tracking: ultima persoană identificată e în X |
| `{"camera":"hol","pir":1}` (PIR-ul de la intrare, A2) | pornește camera: `prezenta_usa`, flux video + identificare 20 s (cel mult o dată la 20 s) |
| PIR-ul din hol (D40) | Arduino aprinde singur lumina de la intrare 30 s |
| `LUMINA:INTRARE:ON` (LED alb pe D27, `LUMINA_INTRARE_MONTATA`) | viziunea o cere când e întuneric |
| `USA:DESCHIDE` (servo pe D3, `USA_MONTATA`) | backend-ul o trimite după `identificare` cu `viu: true` |
