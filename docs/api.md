# Contractul API: backend ↔ interfață

> **Pentru:** Ana (display și telefon). **Scris de:** Daria.
> Descrie ce face backend-ul de pe `develop`. Orice schimbare se face prin Pull Request și se anunță pe grupul echipei.

## Pe scurt

| | Dezvoltare (laptop) | Pe Pi |
|---|---|---|
| Simulator (doar WebSocket) | `ws://localhost:8001/ws` | - |
| Backend REST | `http://localhost:8000` | `https://<pi>:8000` (după pasul 8) |
| Backend WebSocket | `ws://localhost:8000/ws?token=...` | `wss://<pi>:8000/ws?token=...` |

Atenție: pe Pi, portul 8001 e al viziunii (doar 127.0.0.1). Simulatorul WebSocket se folosește doar pe laptop.

Pune adresa serverului într-un singur loc (de ex. `interfata/config.js`), ca trecerea simulator → backend → Pi să însemne schimbarea unei singure linii. Interfața va fi servită de backend, deci nu există CORS (backend-ul nu trimite antete CORS, intenționat).

**Interfața servită de backend:** `npm run build` cu `NEXT_PUBLIC_WS_URL=auto` (în `interfata/`) → `out/`. Backend-ul servește `out/` la `http://<pi>:8000/` (setarea `INTERFATA_DIR`, implicit `../interfata/out`); rutele API și `/ws` au prioritate. Paginile HTML au un CSP care permite scripturile inline ale Next.js; API-ul rămâne cu CSP-ul strict.

**Prefixul `/api`:** orice rută de mai jos merge și cu `/api` în față (`/api/auth/pin` = `/auth/pin`). Interfața folosește `/api/...`.

**Display-ul de pe Pi fără token:** de pe 127.0.0.1, fără `X-Forwarded-For`, `/ws` și `POST /ajutor` merg fără token (rol `afisaj`, ca `POST /auth/dispozitiv`). Restul rutelor cer token și pe display. De pe telefon, tot cu token.

- Toate răspunsurile sunt JSON, cu excepția video, avatar și clipuri.
- Toți timpii sunt secunde Unix (`1765289528.4`). În JavaScript: `new Date(timp * 1000)`.
- Erorile au forma `{"detail": "mesaj pentru om"}`, uneori cu câmpuri în plus. Erorile 500 nu dau niciodată detalii.

---

## 1. Roluri

| Rol | Cine e | Cum obține token-ul | Valabil |
|---|---|---|---|
| *(fără token)* | oricine | - | - |
| `afisaj` | display-ul de 7" din casă | `POST /auth/dispozitiv`, merge **doar de pe Pi** | 24 h |
| `vizitator` | îngrijitor, medic în vizită | PIN | 15 min |
| `locatar` | cei care locuiesc în casă | PIN sau față | 15 min |
| `admin` | familia sau îngrijitorul principal | PIN sau față | 15 min |

| Ce | fără token | afisaj | vizitator | locatar | admin |
|---|:-:|:-:|:-:|:-:|:-:|
| `GET /health`, `GET /camere` | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebSocket, istoric, alerte, avatar, butonul „Cheamă ajutor” | | ✅ | ✅ | ✅ | ✅ |
| Video de la ușă | | ✅ | | ✅ | ✅ |
| Confirmă alertă („Sunt bine”) | ecranul casei | ecranul casei | ✅ | ✅ | ✅ |
| Lista locatarilor (fără date medicale), comenzi, clipuri | | | | ✅ | ✅ |
| Datele medicale ale unui locatar | | | | doar ale lui | ✅ |
| Jurnalul pentru interfață (`GET /jurnal`) | | | | fără dizabilități | ✅ |
| Adăugare/ștergere locatari, înrolare față și cartelă, `/jurnal-acces`, diagnostic, modul camerei, watchdog, Administrație | | | | | ✅ |

**Acces redus (locatar cu dizabilități).** Un locatar cu cel puțin o categorie din `imobilizat`, `mobilitate_redusa`, `deficiente_auz`, `dementa`, `orb`, `scaun_rotile`, `amputat` nu are paginile Jurnal și Persoane: `GET /jurnal` → 403, iar `GET /locatari` îi dă ceilalți doar cu `id`, `nume`, `rol`, `camera` (planul casei; el însuși apare complet). Vârstnic, copil și bolile cronice nu reduc accesul. Categoriile sunt criptate: cu datele blocate accesul locatarului rămâne redus. Răspunsul la conectare are `acces_redus: true|false`, ca interfața să ascundă taburile.

Datele medicale cer PIN chiar și pe display. E pasul 5 din demo: necunoscutul e refuzat, iar încercarea apare în jurnal.

### Telefonul (prin Tailscale): vede starea, apasă butoanele

„Telefon” = orice cerere care NU e ecranul de pe Pi: altă adresă decât 127.0.0.1, sau 127.0.0.1 cu
antet de proxy (`X-Forwarded-For`, `X-Forwarded-Host`, `Tailscale-User-Login`, puse de `tailscale serve`).
Regula se aplică la fiecare cerere, indiferent de token: un token furat de pe ecran nu scoate date pe telefon.

| Pe telefon | |
|---|---|
| `GET /health`, `GET /camere`, `GET /alerte`, `POST /alerte/{id}/confirma`, `POST /ajutor` | ✅ ca mai sus |
| `POST /comenzi`, `/comenzi/releu`, `/comenzi/usa` (lumini, ușă, ventilator), `POST /demo/scenariu` | ✅ ca mai sus |
| `GET /locatari` | ✅ doar `id`, `nume`, `rol`, `camera` (cine e acasă și unde) |
| `GET /locatari/{id}`, `POST/DELETE /locatari...`, față, cartelă, istoric, `/jurnal`, `/jurnal-acces`, video, avatar, clipuri, `/auth/fata`, diagnostic, watchdog, modul camerei | ❌ **403** `{"detail": "Pe telefon se vede doar starea casei ..."}` |
| `POST /auth/dispozitiv` | ❌ 403 (înainte, prin `tailscale serve`, telefonul primea token de display fără PIN) |
| WebSocket | doar `sistem`, `config`, `senzori`, `stare_camera`, `securitate`, `alerta*`, `raport_curent`, `restart_pi`; `persoana` fără `avatar`; `cartela` doar cu `rezultat`; `sonerie`/`prezenta_usa` fără imagine. Fără `identificare`, `necunoscut`, `camera_stare`, clipuri, înrolări. |

Toate răspunsurile au `Cache-Control: no-store`: nimic nu rămâne salvat pe telefon.

### Cheia fizică (stick-ul USB): fără ea, datele sunt blocate

Toate datele personale sunt criptate pe Pi; se citesc doar cu stick-ul introdus (`docs/securitate.md`).
Fără stick **siguranța merge**: alarmele, alertele noi, butoanele, PIN-ul, SOS-ul. Dar:

- citirile de date personale (`GET /locatari/{id}`, `/remindere`, istoric, `/jurnal`, `/jurnal-acces`) și
  modificările lor (`POST /locatari`, `POST /remindere`, ștergere, înrolare față) dau
  **423** `{"detail": "Datele sunt criptate: introdu stick-ul cu cheia în Raspberry Pi", "cod": "date_blocate"}`
  (423 cu `cod`, ca să nu fie confundat cu blocarea PIN-ului, care are `deblocare_in`);
- `GET /locatari` merge, cu `"nume": "Locatar #3"`, `"categorii": []`, `"date_blocate": true`;
- `GET /alerte` merge; alertele salvate au `"mesaj"` = textul de mai sus și `"date_blocate": true`
  (alertele active vin oricum pe WebSocket, în clar, din memoria motorului);
- `GET /health` are `"date_deblocate": true|false`.

---

## 2. Autentificare

Token-ul se trimite pe fiecare cerere: `Authorization: Bearer eyJ...`. Pentru `<img>` și `<video>` (unde nu poți pune antete) merge și `?token=...`; nu apare în loguri.

### `POST /auth/dispozitiv` (doar de pe Pi)
```json
// 200
{"token": "eyJ...", "expira_in": 86400, "utilizator": {"id": null, "nume": "Display", "rol": "afisaj"}}
// 403 dacă cererea nu vine de pe Pi
```

### `POST /auth/reinnoieste` doar ecranul casei
Cu un token de PIN valid → token nou (aceeași formă ca `/auth/pin`). Ecranul din casă rămâne conectat cât e cineva acasă: interfața cere token nou la 10 minute și se deconectează doar după 15 minute fără nicio persoană văzută, fără mișcare și fără atingere. Telefonul → 403 (se blochează după 2 minute). Tokenul display-ului (`afisaj`) → 403.

### `POST /auth/pin`
Doar PIN-ul (**exact 6 cifre**), fără nume. PIN-urile sunt unice în casă. Un PIN de alt format dă 401, ca unul greșit.
```json
{"pin": "1234"}
// 200
{"token": "eyJ...", "expira_in": 900, "utilizator": {"id": 1, "nume": "Ion", "rol": "locatar"},
 "id": 1, "nume": "Ion", "rol": "locatar", "acces_redus": false}   // id/nume/rol și la primul nivel (forma interfeței)
// 401
{"detail": "PIN greșit", "incercari_ramase": 3}
// 423: blocat după 5 greșeli (chiar și cu PIN-ul corect)
{"detail": "Prea multe încercări. Încearcă din nou peste 5 minute.", "deblocare_in": 300}
// 429: mai mult de 5 cereri pe minut de la același dispozitiv
{"detail": "Prea multe cereri"}
```

### Conectare cu amprenta (telefon)
Pe telefon, în locul PIN-ului. Amprenta rămâne în telefon (WebAuthn); casa are doar cheia publică, înregistrată
o dată din QR-ul de pe ecranul casei (Persoane → Amprenta pe telefon). Rutele sunt ale punții (`deploy/acces.py`),
pe aceeași adresă https Tailscale ca interfața:
```json
// POST /acces/login/start  {}            -> {"publicKey": {...}}  (pentru navigator.credentials.get)
// POST /acces/login/final  {"raspuns": {...}} -> același răspuns ca POST /auth/pin (token 15 min)
// 401: amprenta nu e a casei / neverificată; 429: 5 eșecuri -> 2 minute blocat
```
Puntea verifică semnătura, apoi cere token-ul backend-ului (`POST /intern/auth/amprenta {"id"}`, doar de pe Pi,
cu cheia internă). În jurnal: `LOGIN AMPRENTĂ (telefon)`. O provocare de conectare nu deschide ușa și invers.
În interfață: `conecteazaCuAmprenta()` din `lib/amprenta.ts`, butonul „Intra cu amprenta” pe ecranul de PIN.

### `POST /auth/fata`
Fără corp. Backend-ul cere camerei de la ușă să recunoască persoana. Cere și **vivacitate** (o poză ținută în fața camerei e refuzată).
Dacă primești pe WebSocket `cere_miscare_cap`, arată pe ecran „Întoarceți ușor capul”.
```json
// 200: ca la /auth/pin
// 401 {"detail": "Față nerecunoscută"}
// 503 {"detail": "Camera nu este disponibilă"}
```

**Token expirat** → orice rută dă **401** → interfața revine la ecranul de PIN. Token-ul de `afisaj` se cere din nou automat.

---

## 3. Rute REST

### `GET /health` public
```json
{"status": "ok", "arduino_conectat": true, "curent": 1, "viziune": true, "date_deblocate": true}
```

### `GET /camere` public
```json
[{"id": "baie",
  "senzori": {"t": 25.1, "h": 65, "gaz": 180, "co": 40, "flacara": 0, "pir": 1, "curent": 1},
  "nivel": "ok", "culoare": "verde", "scor": 0,
  "ocupata": true, "actualizat_la": 1765289528.4}]
```
- `culoare`: `verde` | `galben` | `rosu` | `gri` (gri = senzor defect sau fără date). Asta colorezi pe plan.
- `senzori` conține **doar senzorii montați** în cameră (vezi `config` mai jos) sau `null` dacă nu a venit nimic.
- Ordinea e fixă: `hol, living, bucatarie, baie, dormitor`. Fără nume de persoane: e rută publică.

### `GET /camere/{id}/istoric?ore=1` afisaj+
`ore` între 1 și 24. Cel mult 500 de puncte.
```json
{"camera": "bucatarie", "puncte": [{"timp": 1765288800.0, "t": 24.0, "h": 52, "gaz": 181, "co": 40}]}
```

### `GET /alerte?neconfirmate=true&limita=50` afisaj+
```json
[{"id": 17, "timp": 1765289528.4, "nivel": "urgenta", "regula": "cadere",
  "camera": "baie", "locatar_id": 1, "mesaj": "Ion nu s-a mai mișcat de 30 s în baie. Posibilă cădere!",
  "confirmata": false, "confirmata_de": null, "confirmata_la": null, "rezolvata_la": null}]
```
`nivel`: `info` | `atentie` | `urgenta`.

### `POST /alerte/{id}/confirma` vizitator+
→ 200 cu alerta actualizată; toate ecranele primesc `alerta_confirmata`. 404 dacă nu există.

### `POST /ajutor` afisaj+
Butonul mare „Cheamă ajutor”. Merge **fără PIN**, intenționat (pe display-ul de pe Pi și fără token). Corp opțional: `{"locatar_id": 1, "camera": "baie"}`. → `{"ok": true}`, apoi o `alerta` de urgență pe WebSocket.

### `GET /locatari` locatar+
```json
[{"id": 1, "nume": "Ion", "rol": "locatar", "categorii": ["varstnic", "cardiac"], "varsta": 78,
  "are_fata": true, "are_cartela": true, "usa_fata": true, "fata": true, "camera": "living",
  "afectiuni": "diabet", "contact": "Maria – 0722 000 000"}]
```
`fata` = `are_fata` (forma interfeței). `usa_fata` = comutatorul „ușa se deschide cu fața” (implicit `true`; are efect doar pentru persoanele cu dizabilități). `afectiuni` și `contact` (text, decriptate) apar **doar** pe rândul celui logat; adminul le vede la toți. Accesul se scrie în jurnal.
Categorii (din `algoritm/`): `varstnic`, `imobilizat`, `copil`, `mobilitate_redusa`, `astm`, `cardiac`, `deficiente_auz`, `dementa`, `orb`, `scaun_rotile`, `amputat`, `hipertensiune`.

### `GET /locatari/{id}` locatarul însuși sau admin
Ca mai sus, plus `date_medicale` și `contact_urgenta`, decriptate doar pentru acest răspuns. 403 pentru oricine altcineva (se scrie în jurnal).

### `GET /locatari/{id}/pin` admin, ecranul casei, date deblocate
`{"pin": "123456"}` sau `{"pin": null}` (PIN pus înainte ca sistemul să-l păstreze criptat: se vede după ce i se pune unul nou). PIN-ul e păstrat criptat cu cheia casei, lângă hash-ul Argon2 folosit la conectare; în jurnal apare doar `VEZI PIN`, fără valoare. 403 pe telefon / pentru non-admin, 423 cu datele blocate.

### `POST /locatari/{id}/pin` admin, ecranul casei, date deblocate
`{"pin": "654321"}` → `{"ok": true}`. 422 PIN invalid (exact 6 cifre), 409 PIN folosit de altcineva, 404 persoană inexistentă. Vechiul PIN nu mai merge imediat.

### `POST /locatari` admin
```json
{"nume": "Ion", "rol": "locatar", "pin": "123456", "categorii": ["varstnic"], "varsta": 78,
 "date_medicale": {"afectiuni": ["diabet"]}, "contact_urgenta": {"nume": "Maria", "telefon": "+40..."}}
// 201 {"id": 3, ...}   409 PIN deja folosit   422 date invalide
```

### `POST /locatari/{id}/fata` admin
Butonul „Înregistrează fața”. Persoana stă ~10 s în fața camerei de la ușă. **Fără bifa de consimțământ nu se face nimic.**
```json
{"consimtamant": true}
// 201 {"ok": true, "poze_folosite": 8}
// 400 fără consimțământ   404 locatar inexistent   422 nicio față găsită   503 camera nu rulează
```
Pozele nu se salvează nicăieri. Backend-ul păstrează doar embedding-ul, criptat.

### `POST /locatari/{id}/usa-fata` admin, ecranul casei, date deblocate
`{"pornit": false}` → `{"ok": true, "usa_fata": false, "eligibil": true}`. 404 persoană inexistentă, 403 pe telefon / non-admin.
Camera de la intrare deschide ușa **doar persoanelor cu dizabilități** (aceleași categorii ca la accesul redus), recunoscute cu vivacitate, și doar dacă `usa_fata` e pornit; ceilalți intră cu cartela sau PIN-ul. `eligibil: false` = persoana nu are o dizabilitate, deci comutatorul nu are efect. Refuzurile apar în `/jurnal-acces` cu motivul.

### `POST /locatari/{id}/cartela` admin
Butonul „Înregistrează cartela”. Afișează „Apropiați cartela de cititor”: următoarea cartelă citită în **20 s** e a acestui locatar (la înregistrare, ușa nu se deschide). Răspunsul vine după ce cartela a fost citită.
```json
// 201 {"ok": true}
// 404 locatar inexistent   408 nicio cartelă în 20 s   409 cartela e deja a altcuiva / înregistrare în curs   503 Arduino neconectat
```
Pe WebSocket vin `{"tip": "cartela_inrolare", "stare": "asteapta"}` și apoi `"stare": "gata"`.

### `DELETE /locatari/{id}/cartele` admin
Cartelă pierdută: toate cartelele locatarului nu mai deschid ușa. → **204**

Cartela deschide ușa doar pentru `locatar` și `admin`. După 5 cartele necunoscute într-un minut, cititorul refuză orice cartelă 2 minute. UID-ul cartelei nu se salvează (doar o amprentă HMAC) și nu apare în jurnal.

### `DELETE /locatari/{id}` sau `POST /locatari/{id}/sterge` admin
Șterge tot: profil, date medicale, fața (și din viziune), cartelele. Alertele vechi rămân, dar fără nume. → **204**

### `POST /comenzi/releu` locatar+
```json
{"releu": 2, "stare": "CLIPESTE"}
```
Relee: **1** ventilator, **2** lumini (singurul care poate `CLIPESTE`), **4** electrovalvă. **3** alimentează Pi-ul → 409.

Releele și luminile pe camere (`LUMINA:<CAMERA>:ON|OFF` prin `POST /comenzi`) pe care placa **nu le are** (`-` în `relee` / `lumini` de la Arduino, sau Arduino neconectat) nu ajung la Arduino: starea lor o ține backend-ul, răspunde imediat 200 și trimite un mesaj `sistem` nou **tuturor** ecranelor (display-ul casei și telefoanele prin Tailscale). Pe baterie luminile acestea se sting, rămân stinse la revenirea curentului și nu se pot aprinde (409 `standby`), ca pe Arduino.
**Pauză la lumini (protecția becurilor):** aceeași lumină (`LUMINA:<CAMERA>` sau releul 2) nu se poate comuta din nou mai devreme de **3 s** după ultima comutare reușită → **429** `{"detail": "Așteptați N s înainte de a comuta din nou lumina."}` cu antetul `Retry-After`. Interfața arată aceeași pauză pe comutator, cu secundele rămase.

Răspunsul vine după ce Arduino confirmă (cel mult ~2 s):

| Cod | Când |
|---|---|
| 200 `{"ok": true}` | Arduino a executat |
| 409 `{"detail": "Arduino a refuzat: alarma_locala_activa"}` | refuz; motive: `alarma_locala_activa`, `standby`, `autonom`, `apa_detectata`, `fara_lumina`... |
| 422 | releu sau stare invalidă |
| 503 | Arduino neconectat |
| 504 | Arduino n-a răspuns (s-a retrimis o dată) |

### `POST /comenzi/usa` locatar+
Fără corp. Deschide ușa 5 s. Aceleași coduri ca mai sus (`fara_usa` dacă nu e montată).

### `GET /jurnal-acces?limita=100` admin
```json
{"lant_valid": true, "prima_intrare_compromisa": null,
 "intrari": [{"id": 42, "timp": 1765289528.4, "utilizator": "necunoscut (100.64.0.7)", "actiune": "GET /locatari/1", "rezultat": "refuzat (401)"}]}
```
`lant_valid: false` → cineva a modificat jurnalul. Afișează-l mare și roșu: e punctul de demo pentru juriu.

### `GET /jurnal?limita=200` admin, locatar fără acces redus
Forma interfeței, în ordine cronologică: `[{"id", "timp" (ms), "cine", "ce", "rezultat": "permis"|"refuzat", "detaliu", "prev", "hash"}]`. `prev`/`hash` sunt ale lanțului real. Integritatea se verifică **cu backend-ul** (`GET /jurnal-acces` → `lant_valid`), nu în pagină: hash-urile nu se recalculează pentru afișare.

### `POST /comenzi` locatar+
Forma interfeței: `{"comanda": "RELEU:2:ON"}`. Doar `RELEU:1|2|4:ON|OFF|CLIPESTE`, `USA:DESCHIDE`, `LUMINA:<CAMERA>:ON|OFF`, cu aceleași reguli ca `/comenzi/releu` și `/comenzi/usa`. Orice altă comandă (WATCHDOG, SURSA, LOG...) → 422.

### `GET /remindere`, `POST /remindere` locatar+
Lista de remindere a interfeței (`[{id, text, ora, data, repetare, pentru, discret, facutLa, amanatPana, durata?, alarma?}]`; `durata` în minute, `alarma: false` = apare doar în calendar, fără ecranul mare), salvată **criptat** (pot fi medicamente). `POST` primește lista întreagă și o înlocuiește (cel mult 500, 200 KB).
- **Reminderele se creează, se modifică și se șterg doar de pe telefon** (cu PIN). `GET` merge și de pe telefon.
- **Ecranul casei doar le citește** (calendar pe ore) și le bifează: un `POST` de pe ecran care schimbă altceva decât `facutLa` / `amanatPana` → **403** `{"detail": "Reminderele se adaugă și se șterg de pe telefon…"}`.
- După fiecare salvare, toate ecranele primesc pe WebSocket `{"tip": "remindere"}` și recitesc lista.

### Modul simplu (persoane cu dizabilități)
- `GET /setari/mod` afisaj+ (display-ul de pe Pi și fără token) → `{"mod_simplu": false}`. Nimic personal; interfața îl citește la câteva secunde.
- `POST /setari/mod` admin, pe ecranul casei **sau de la distanță cu sesiunea deschisă prin cheia de acces** (mai jos), cu `{"mod_simplu": true}` → `{"mod_simplu": true}`. Setarea se păstrează în baza de date și rămâne după repornire. Se scrie în jurnalul de acces.
- Cât e pornit, **doar display-ul de pe Pi, fără token** (aceleași condiții ca la `POST /ajutor`), poate: `GET/POST /remindere`, `POST /alerte/{id}/confirma` și `POST /comenzi` cu `RELEU:1|2:ON|OFF` sau `LUMINA:<CAMERA>:ON|OFF`. Ușa (`USA:DESCHIDE`), electrovalva, `CLIPESTE` și orice altceva cer în continuare PIN (403 fără). Telefonul nu primește nimic în plus.
- Interfața: meniu cu 4 rubrici (Acasă, Remindere, Alerte, Dispozitive), text și butoane mari. Un admin conectat vede mereu interfața completă (așa se iese din mod).

### `POST /sistem/watchdog` admin
`{"activ": false}` înainte de a opri Pi-ul pentru mentenanță; altfel Arduino îl repornește după câteva minute (vezi `restart_pi`). La următoarea pornire, backend-ul îl pornește din nou (`WATCHDOG_PI=1` în `.env`). Aceleași coduri ca la comenzi.

### `GET /diagnostic/serial` admin
Statistici CRC, mesaje pierdute, ultima `sistem` și `config`, raportul ultimei pene.

### Divertisment: Spotify
Secțiunea de sub planul casei (Acasă). Configurare în `.env`: `SPOTIFY_CLIENT_ID` (aplicație Spotify, fără secret: login PKCE) și `SPOTIFY_REDIRECT_URI` (adresa HTTPS a casei prin Tailscale, ex. `https://casa-sigura.<tailnet>.ts.net/api/spotify/callback`, aceeași și în aplicația Spotify). Tokenul de reîmprospătare se păstrează criptat (tabelul `spotify`): cu datele blocate secțiunea nu merge. Controlul redării cere cont Spotify Premium.

| Rută | Cine | Corp / răspuns |
|---|---|---|
| `GET /spotify/stare` | ecranul casei (și fără PIN); telefon: locatar+ | `{"configurat", "conectat", "date_deblocate", "eroare", "redare": {"activ", "ruleaza", "titlu", "artist", "album", "coperta", "progres_ms", "durata_ms", "dispozitiv", "volum", "volum_reglabil"} \| null}` |
| `POST /spotify/comanda` | ca mai sus | `{"actiune": "play"\|"pauza"\|"urmatoarea"\|"anterioara"\|"volum", "valoare": 0-100}` → `{"ok"}`; 403 fără Premium; 409 niciun dispozitiv activ |
| `POST /spotify/conectare` | locatar+, ecranul casei, date deblocate | `{"url", "expira_in": 300}`: codul QR (de unică folosință); 503 neconfigurat |
| `GET /spotify/start?cod=` | public (codul QR) | 302 spre Spotify; 400 cod expirat |
| `GET /spotify/callback` | public (Spotify) | pagină „Gata!”; tokenul se salvează criptat |
| `POST /spotify/deconectare` | locatar+, ecranul casei | `{"ok"}`; tokenul se șterge |

### Divertisment: radio și jocuri
Radioul cântă în browser (pe ecranul casei din boxa Pi-ului, pe telefon din telefon); lista posturilor e în `interfata/lib/radio.tsx`. Posturile care emit doar pe http (Radio România) trec prin backend, altfel pagina de pe telefon (https) nu le-ar putea reda. Jocurile (Perechi, Culori) rulează doar în interfață.

| Rută | Cine | Răspuns |
|---|---|---|
| `GET /radio/{post}` | ecranul casei (fără token); telefon: orice token valid, în adresă (`?token=`, ca la `/ws`) | fluxul audio (`audio/mpeg`); doar `actualitati`, `cultural`, `muzical` (altfel 404); 401 fără token; 503/502 postul nu răspunde |
| `POST /radio/stare` `{"post":"kiss","ruleaza":true,"de":"a1b2c3"}` | ecranul casei (fără token); telefon: locatar sau admin | `{"ok":true}`; 422 post necunoscut. Toți clienții WebSocket primesc `{"tip":"radio","post":…,"ruleaza":…,"de":…}` (și la conectare, ultimul), ca postul ales pe telefon să cânte și pe ecranul casei. `de` = id aleatoriu al paginii care a cerut |

### Chat: persoana de acasă ↔ aparținători (`backend/app/mesaje.py`)
Doar în memorie (ultimele 60), conținutul nu intră în jurnal. Cine scrie:
- `"persoana"`: ecranul casei fără PIN, cont cu acces redus (dizabilități), ecranul în modul simplu (nu adminul). **Doar răspunsuri rapide** (`id`).
- `"apartinator"`: locatar fără acces redus sau admin, pe telefon sau pe ecran. Răspunsurile lui rapide **și** text propriu (cel mult 300 de semne; spațiile strânse, caracterele de control scoase).
- Vizitator → 403; telefon fără token → 401.

| Rută | Corp | Răspuns |
|---|---|---|
| `GET /mesaje` | - | `{"eu": "persoana"\|"apartinator", "poate_scrie", "max_text": 300, "catalog": {"persoana": [{"id","text"}], "apartinator": [{"id","text"}]}, "mesaje": [mesaj_chat]}` |
| `POST /mesaje` | `{"id": "ajutor"}` sau `{"text": "Ajung în 10 minute"}` (exact unul) | `{"ok", "mesaj"}`; 422 id necunoscut pentru cel care trimite / gol / ambele; 403 text de la „persoana”; 429 peste 30/min. `ajutor` și `doare` cheamă ajutorul (ca `POST /ajutor`), `bine` confirmă alertele active |

Catalog: persoana `ajutor` Am nevoie de ajutor · `doare` Mă doare · `bine` Sunt bine · `vino` Vino la mine · `suna` Sună-mă · `mancare` Mi-e foame sau sete · `baie` Trebuie să merg la baie · `da` · `nu` · `multumesc`; aparținător `vin` Vin acum · `te_sun` Te sun acum · `stai` Rămâi pe loc, vin imediat · `112` Am sunat la 112 · `esti_bine` Ești bine? · `medicamente` Ai luat medicamentele? · `apa` Bea un pahar cu apă · `respira` Respiră adânc, ești în siguranță · `ok` Am văzut, mulțumesc.

WebSocket (și pe telefon): `{"tip":"mesaj_chat","nr":7,"de":"apartinator","id":"liber"|<id catalog>,"text":"…","nume":"Ion"|null,"timp":…}` la fiecare mesaj; la conectare `{"tip":"chat_istoric","mesaje":[…]}`. `nume` e null pentru ecranul casei fără PIN.

### Administrație: cheia casei (admin, **doar pe ecranul casei**; telefon → 403, cu excepțiile de la „distanță”)
Pentru stick-ul pierdut (detalii în `docs/securitate.md`). Merg și fără stick, cu PIN-ul de admin.

| Rută | Corp | Răspuns |
|---|---|---|
| `GET /admin/securitate` | - | `{"date_deblocate", "deblocat_prin": "stick"\|"recuperare"\|null, "recuperare_expira_in": sec\|null, "are_recuperare", "recuperare_blocata_in": sec, "blocat_manual", "stickuri": [{"folder", "are_cheie"}]}` |
| `POST /admin/recuperare/deblocheaza` | `{"parola": "K7QM2-XRT9P-LDW4H-Z6NVB"}` (litere mici și fără cratime merg) | 200 `{"ok", "date_deblocate", "deblocat_prin": "recuperare", "expira_in": 1800}`; 401 `{"detail", "incercari_ramase"}`; 429 `{"detail", "deblocare_in"}` după 5 greșeli (15 min); 409 fără parolă de recuperare |
| `POST /admin/blocheaza` | - | `{"ok", "date_deblocate"}`; datele rămân blocate chiar dacă cheia stă mereu în Pi (card SD / stick lăsat acolo): se redeschid cu `/admin/redeschide`, cu stick-ul scos și pus la loc sau cu parola de recuperare (`blocat_manual: true` până atunci) |
| `POST /admin/redeschide` | - | `{"ok", "date_deblocate": true}`; 409 dacă nu e nicio cheie bună în Pi |
| `POST /admin/recuperare/noua` | - | `{"parola"}` (se afișează o singură dată); 423 fără date deschise |
| `POST /admin/cheie/noua` | `{"confirmare": "CHEIE NOUA"}` | `{"parola", "date_deblocate", "deblocat_prin"}`; 400 fără confirmare; 423 fără date deschise |
| `POST /admin/stick/scrie` | `{"folder": "<unul din stickuri[].folder>"}` | `{"ok", "folder", "legat_de_serie"}`; 404 stick nemontat; 409 fără serie USB; 423 fără date deschise |

### Administrație de la distanță: cheia de acces (telefon / laptop)
De pe telefon sau laptop (prin Tailscale), Administrația se deschide **doar cu cheia de acces generată pe ecranul casei**, nu cu stick-ul. Cheia se păstrează doar ca amprentă Argon2 (ca parola de recuperare). Sesiunea de la distanță expiră singură după **15 minute**, iar interfața deconectează adminul când expiră sau când iese din pagină.

| Rută | Cine | Corp | Răspuns |
|---|---|---|---|
| `POST /admin/distanta/cheie` | admin, ecranul casei | - | `{"cheie"}` (se afișează o singură dată); închide sesiunile de la distanță deschise |
| `POST /admin/distanta/sterge` | admin, ecranul casei | - | `{"ok"}`; cheia nu mai merge, sesiunile se închid |
| `POST /admin/distanta/intra` | admin, telefon | `{"cheie": "..."}` | 200 `{"ok", "expira_in": 900}`; 401 `{"detail", "incercari_ramase"}`; 429 după 5 greșeli; 409 nu există cheie |
| `POST /admin/distanta/iesi` | admin | - | `{"ok"}`; închide sesiunea tokenului |

Cu sesiunea deschisă, telefonul poate folosi `GET /admin/securitate` (conține și `distanta: {"are_cheie", "expira_in"}`), santinela (`/admin/paza*`), `POST /admin/blocheaza` și `POST /setari/mod`. Recuperarea, redeschiderea, cheia nouă a casei și scrierea pe stick rămân **doar pe ecranul casei**.

### Administrație: santinela (admin, pe ecranul casei sau cu cheia de acces; altfel telefon → 403)
Tentativele de atac (`backend/app/santinela.py`): fiecare cerere HTTP/WebSocket (căi de scanare, `../`, injecții, refuzuri în serie, date personale sau ștergeri cerute fără drept, adrese publice) și, pe Pi, conexiunile TCP (`/proc/net/tcp`), SSH-ul eșuat și ufw (`journalctl`). Doar în memorie, fără query-ul cererilor. Prin `tailscale serve` adresa e cea din `X-Forwarded-For`.

| Rută | Corp | Răspuns |
|---|---|---|
| `GET /admin/paza` | - | `{"nivel": "liniste"\|"atentie"\|"atac", "pornit", "surse": {"http","tcp","ssh","firewall"}, "rezumat": {"ultimele_24h", "pe_scop": {"spargere","furt_date","distrugere","recunoastere"}, "pe_gravitate": {"info","atentie","critic"}, "adrese_vazute"}, "adrese": [{"ip","clasa","cereri","refuzuri","evenimente","gravitate","prima","ultima"}], "evenimente": [{"id","tip","scop","gravitate","text","ip","clasa_ip","detalii","prima","ultima","numar"}]}`. `clasa`: `local`\|`tailscale`\|`lan`\|`public`\|`necunoscut`; timpii în secunde Unix; cel mai nou eveniment primul |
| `GET /admin/paza/trafic?dupa=<nr>` | - | Captura live (ca în Wireshark): `{"pachete": [{"nr","timp","sursa","clasa","destinatie","protocol": "HTTP"\|"WS"\|"SSH"\|"TCP"\|…,"lungime","info","culoare": "normal"\|"ok"\|"refuz"\|"suspect"\|"eroare","motiv": [tip eveniment]}], "ultimul": nr, "interfete": [{"nume","rx","tx","rx_pachete","tx_pachete","rx_s","tx_s"}]}`. Doar pachetele cu `nr > dupa` (cel mult 300); ultimele 800 în memorie. Cererile paginii care privește captura nu intră în ea |
| `POST /admin/paza/sterge` | - | `{"ok": true}`; golește lista (rămâne în jurnalul de acces) |
| `POST /admin/paza/demo` | - | `{"ok": true}`; prezentare: un atac simulat, de la adrese de documentație (RFC 5737), cu `[demo]` în `detalii` |

### Camera (prin backend; viziunea nu e accesibilă din afara Pi-ului)

| Rută | Rol | Ce |
|---|---|---|
| `GET /video/usa?token=...` | afisaj, locatar, admin | stream MJPEG: `<img src="/video/usa?token=...">` |
| `GET /avatar/{id}?token=...` | afisaj+ | avatarul unei persoane (nu poza ei reală) |
| `GET /clipuri` | locatar, admin | lista clipurilor de 10 s salvate la alerte |
| `GET /clip/{id}?token=...` | locatar, admin | un clip |
| `POST /camera/mod` | admin | `{"mod": "intrare" \| "supraveghere"}` |

Toate dau **503** dacă viziunea nu rulează.

---

## 4. WebSocket `/ws?token=...`

Fără token valid, conexiunea e refuzată (cod **4401**), cu excepția display-ului de pe Pi (vezi „Pe scurt”). Când token-ul expiră: ceri altul și te reconectezi (după 1 s, 2 s, 4 s..., cel mult 10 s). Ce trimite clientul e ignorat.

**La conectare** primești starea completă: `sistem`, `securitate`, `config` (dacă există), câte un `persoana` pentru fiecare locatar, câte un `senzori` și un `stare_camera` pentru fiecare cameră, alertele active, `camera_stare`. Apoi doar schimbări.

### De la Arduino și motor

```json
{"tip": "senzori", "camera": "baie", "date": {"t": 25.1, "h": 65, "gaz": 180, "pir": 1, "curent": 1}}
{"tip": "stare_camera", "camera": "baie", "scor": 75, "nivel": "urgenta", "culoare": "rosu"}
{"tip": "persoana", "id": 1, "nume": "Ion", "camera": "living", "avatar": "/avatar/1"}
{"tip": "alerta", "id": 17, "timp": 1765289528.4, "nivel": "urgenta", "regula": "gaz", "camera": "bucatarie",
 "locatar_id": null, "mesaj": "...", "vizual": true}
{"tip": "alerta_confirmata", "id": 17, "utilizator": "Maria", "timp": 1765289540.1}
{"tip": "alerta_rezolvata", "id": 17, "timp": 1765289600.0}
{"tip": "sistem", "curent": 0, "baterie": 78, "mod": "standby", "autonom": 0, "alarma": "",
 "relee": "00101", "lumini": "00000",
 "sursa_pi": "baterie", "sursa_activa": 1, "watchdog_pi": 1, "rfid": 1, "arduino_conectat": true}
{"tip": "config", "senzori": "dht@living,mq2@bucatarie,pir@baie", "relee": "..."}
{"tip": "raport_curent", "durata_min": 3, "incidente": 0, "incompleta": false,
 "mesaj": "În timpul pauzei de curent: 3 minute, fără incidente.", "intrari": [...]}
{"tip": "restart_pi", "numar": 1, "mesaj": "Sistemul s-a blocat și a fost repornit automat."}
{"tip": "cartela", "rezultat": "permis", "id": 1, "nume": "Ion"}
{"tip": "cartela_inrolare", "stare": "asteapta"}
{"tip": "securitate", "date_deblocate": false, "stick_gresit": false, "deblocat_prin": null}
```

| Mesaj | Ce faci |
|---|---|
| `senzori` | `date` conține doar senzorii montați. `economie: 1` = senzorii camerei sunt opriți intenționat (baterie sau Pi căzut): **nu** e defect, n-o face gri. `alarma: 1` = alarma locală sună în camera asta |
| `stare_camera` | colorezi camera pe plan după `culoare` (`verde`/`galben`/`rosu`/`gri`) |
| `persoana` | `camera: null` = afară sau necunoscut. Opțional `acces_redus: bool` (persoană cu dizabilități): ecranul casei trece singur pe modul de asistență când toți cei prezenți au `acces_redus` |
| `trecere` | **(simulator; propus pentru backend)** `{"tip":"trecere","id","nume","din","spre","fata":true,"senzor":true,"acces_redus"}`: camera cu recunoaștere facială și senzorul de la o ușă (și cele dintre camere) au văzut persoana trecând din `din` în `spre` (cameră sau `"afara"`). Interfața o tratează ca pe un `persoana` cu `camera = spre` și ține ultimele 20 de treceri |
| `remindere` | lista de remindere s-a schimbat: recitește `GET /remindere` |
| `alerta` | `nivel`: `info`/`atentie`/`urgenta`. `vizual: true` = clipește ecranul (pentru deficiențe de auz) |
| `alerta_confirmata`, `alerta_rezolvata` | scoți alerta de pe ecran |
| `sistem` | `mod`: `normal`, `standby` (pe baterie), `critic`. `baterie: null` = necunoscut. `alarma`: `"gaz"`, `"co"`, `"flacara"` sau `""`. `autonom: 1` = Arduino nu mai primește semnal de la Pi. `sursa_pi`: `retea` / `baterie` / `null` (releul nu e montat) |
| `config` | ce senzori sunt montați și unde |
| `raport_curent` | după o pană: arată `mesaj` pe display |
| `restart_pi` | Pi-ul s-a blocat și Arduino l-a repornit: arată `mesaj` pe display |
| `cartela` | `rezultat`: `permis` („Bun venit, Ion”), `refuzat`, `blocat` (prea multe cartele greșite), `esuat` (ușa n-a răspuns). `nume` apare doar pentru o cartelă cunoscută |
| `cartela_inrolare` | `stare`: `asteapta` („Apropiați cartela”) / `gata` |
| `securitate` | la conectare și când stick-ul e introdus / scos. `date_deblocate: false` = arată un lacăt („Datele sunt criptate: introdu stick-ul”) și ascunde paginile cu date personale; butoanele rămân. `stick_gresit: true` = s-a băgat un stick care nu e al casei. După introducere vin din nou toate `persoana`, cu numele reale |

### De la cameră (viziune)

```json
{"tip": "sonerie", "stream": "/video/usa", "identificat": null}
{"tip": "identificare", "id": 1, "nume": "Ion", "incredere": 0.71, "viu": true, "camera": "hol"}
{"tip": "necunoscut", "camera": "hol", "incredere": 0.21, "la_sonerie": true}
{"tip": "cere_miscare_cap"}
{"tip": "clip_salvat", "id": "...", "camera": "bucatarie", "motiv": "gaz"}
{"tip": "camera_stare", "...": "..."}
```

| Mesaj | Ce faci |
|---|---|
| `sonerie` | deschizi ecranul ușii cu `<img src="/video/usa?token=...">` |
| `identificare` | „Ion este la ușă”. Ușa se deschide singură doar dacă `viu: true` și e locatar/admin |
| `necunoscut` | „Persoană necunoscută la ușă”, ușa rămâne închisă |
| `cere_miscare_cap` | „Întoarceți ușor capul” |

Câmpurile exacte ale mesajelor de la cameră sunt în `docs/protocol_viziune.md`.

---

## Ce poți folosi deja

`python -m simulator.ws_simulator --scenariu demo` (din `backend/`) trimite mesajele de mai sus. Cu backend-ul complet: `python -m simulator.arduino_fals` + `uvicorn app.main:app` (vezi `backend/simulator/README.md`).

## Demo „profile” și optimizări pentru Pi

Chat-ul (mesajele rapide) e descris mai sus, la „Chat: persoana de acasă ↔ aparținători”.

- Optimizare: `senzori` identic cu precedentul se retrimite cel mult la 5 s; istoricul în baza de date se scrie cel mult la 10 s pe cameră.
- `POST /demo/scenariu {"nume":"profile"}`: demo de prezentare cu 3 persoane (normal, dizabilitate medie, gravă) care cad în baie; rulează ~80 s pe un motor separat, alertele au id ≥ 9000, nu se scrie în baza de date și nu se trimit comenzi plăcii. `409` dacă rulează deja.
