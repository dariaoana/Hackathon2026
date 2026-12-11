# Contractul API: backend ↔ interfata

> **Pentru:** Ana (display si telefon). **Scris de:** Daria.
> Descrie ce face backend-ul de pe `develop`. Orice schimbare se face prin Pull Request si se anunta pe grupul echipei.

## Pe scurt

| | Dezvoltare (laptop) | Pe Pi |
|---|---|---|
| Simulator (doar WebSocket) | `ws://localhost:8001/ws` | - |
| Backend REST | `http://localhost:8000` | `https://<pi>:8000` (dupa pasul 8) |
| Backend WebSocket | `ws://localhost:8000/ws?token=...` | `wss://<pi>:8000/ws?token=...` |

Atentie: pe Pi, portul 8001 e al viziunii (doar 127.0.0.1). Simulatorul WebSocket se foloseste doar pe laptop.

Pune adresa serverului intr-un singur loc (de ex. `interfata/config.js`), ca trecerea simulator → backend → Pi sa insemne schimbarea unei singure linii. Interfata va fi servita de backend, deci nu exista CORS (backend-ul nu trimite antete CORS, intentionat).

**Interfata servita de backend:** `npm run build` cu `NEXT_PUBLIC_WS_URL=auto` (in `interfata/`) → `out/`. Backend-ul serveste `out/` la `http://<pi>:8000/` (setarea `INTERFATA_DIR`, implicit `../interfata/out`); rutele API si `/ws` au prioritate. Paginile HTML au un CSP care permite scripturile inline ale Next.js; API-ul ramane cu CSP-ul strict.

**Prefixul `/api`:** orice ruta de mai jos merge si cu `/api` in fata (`/api/auth/pin` = `/auth/pin`). Interfata foloseste `/api/...`.

**Display-ul de pe Pi fara token:** de pe 127.0.0.1, fara `X-Forwarded-For`, `/ws` si `POST /ajutor` merg fara token (rol `afisaj`, ca `POST /auth/dispozitiv`). Restul rutelor cer token si pe display. De pe telefon, tot cu token.

- Toate raspunsurile sunt JSON, cu exceptia video, avatar si clipuri.
- Toti timpii sunt secunde Unix (`1765289528.4`). In JavaScript: `new Date(timp * 1000)`.
- Erorile au forma `{"detail": "mesaj pentru om"}`, uneori cu campuri in plus. Erorile 500 nu dau niciodata detalii.

---

## 1. Roluri

| Rol | Cine e | Cum obtine token-ul | Valabil |
|---|---|---|---|
| *(fara token)* | oricine | - | - |
| `afisaj` | display-ul de 7" din casa | `POST /auth/dispozitiv`, merge **doar de pe Pi** | 24 h |
| `vizitator` | ingrijitor, medic in vizita | PIN | 15 min |
| `locatar` | cei care locuiesc in casa | PIN sau fata | 15 min |
| `admin` | familia sau ingrijitorul principal | PIN sau fata | 15 min |

| Ce | fara token | afisaj | vizitator | locatar | admin |
|---|:-:|:-:|:-:|:-:|:-:|
| `GET /health`, `GET /camere` | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebSocket, istoric, alerte, avatar, butonul „Cheama ajutor” | | ✅ | ✅ | ✅ | ✅ |
| Video de la usa | | ✅ | | ✅ | ✅ |
| Confirma alerta („Sunt bine”) | ecranul casei | ecranul casei | ✅ | ✅ | ✅ |
| Lista locatarilor (fara date medicale), comenzi, clipuri | | | | ✅ | ✅ |
| Datele medicale ale unui locatar | | | | doar ale lui | ✅ |
| Jurnalul pentru interfata (`GET /jurnal`) | | | | fara dizabilitati | ✅ |
| Adaugare/stergere locatari, inrolare fata si cartela, `/jurnal-acces`, diagnostic, modul camerei, watchdog, Administratie | | | | | ✅ |

**Acces redus (locatar cu dizabilitati).** Un locatar cu cel putin o categorie din `imobilizat`, `mobilitate_redusa`, `deficiente_auz`, `dementa`, `orb`, `scaun_rotile`, `amputat` nu are paginile Jurnal si Persoane: `GET /jurnal` → 403, iar `GET /locatari` ii da ceilalti doar cu `id`, `nume`, `rol`, `camera` (planul casei; el insusi apare complet). Varstnic, copil si bolile cronice nu reduc accesul. Categoriile sunt criptate: cu datele blocate accesul locatarului ramane redus. Raspunsul la conectare are `acces_redus: true|false`, ca interfata sa ascunda taburile.

Datele medicale cer PIN chiar si pe display. E pasul 5 din demo: necunoscutul e refuzat, iar incercarea apare in jurnal.

### Telefonul (prin Tailscale): vede starea, apasa butoanele

„Telefon” = orice cerere care NU e ecranul de pe Pi: alta adresa decat 127.0.0.1, sau 127.0.0.1 cu
antet de proxy (`X-Forwarded-For`, `X-Forwarded-Host`, `Tailscale-User-Login`, puse de `tailscale serve`).
Regula se aplica la fiecare cerere, indiferent de token: un token furat de pe ecran nu scoate date pe telefon.

| Pe telefon | |
|---|---|
| `GET /health`, `GET /camere`, `GET /alerte`, `POST /alerte/{id}/confirma`, `POST /ajutor` | ✅ ca mai sus |
| `POST /comenzi`, `/comenzi/releu`, `/comenzi/usa` (lumini, usa, ventilator), `POST /demo/scenariu` | ✅ ca mai sus |
| `GET /locatari` | ✅ doar `id`, `nume`, `rol`, `camera` (cine e acasa si unde) |
| `GET /locatari/{id}`, `POST/DELETE /locatari...`, fata, cartela, istoric, `/jurnal`, `/jurnal-acces`, video, avatar, clipuri, `/auth/fata`, diagnostic, watchdog, modul camerei | ❌ **403** `{"detail": "Pe telefon se vede doar starea casei ..."}` |
| `POST /auth/dispozitiv` | ❌ 403 (inainte, prin `tailscale serve`, telefonul primea token de display fara PIN) |
| WebSocket | doar `sistem`, `config`, `senzori`, `stare_camera`, `securitate`, `alerta*`, `raport_curent`, `restart_pi`; `persoana` fara `avatar`; `cartela` doar cu `rezultat`; `sonerie`/`prezenta_usa` fara imagine. Fara `identificare`, `necunoscut`, `camera_stare`, clipuri, inrolari. |

Toate raspunsurile au `Cache-Control: no-store`: nimic nu ramane salvat pe telefon.

### Cheia fizica (stick-ul USB): fara ea, datele sunt blocate

Toate datele personale sunt criptate pe Pi; se citesc doar cu stick-ul introdus (`docs/securitate.md`).
Fara stick **siguranta merge**: alarmele, alertele noi, butoanele, PIN-ul, SOS-ul. Dar:

- citirile de date personale (`GET /locatari/{id}`, `/remindere`, istoric, `/jurnal`, `/jurnal-acces`) si
  modificarile lor (`POST /locatari`, `POST /remindere`, stergere, inrolare fata) dau
  **423** `{"detail": "Datele sunt criptate: introdu stick-ul cu cheia in Raspberry Pi", "cod": "date_blocate"}`
  (423 cu `cod`, ca sa nu fie confundat cu blocarea PIN-ului, care are `deblocare_in`);
- `GET /locatari` merge, cu `"nume": "Locatar #3"`, `"categorii": []`, `"date_blocate": true`;
- `GET /alerte` merge; alertele salvate au `"mesaj"` = textul de mai sus si `"date_blocate": true`
  (alertele active vin oricum pe WebSocket, in clar, din memoria motorului);
- `GET /health` are `"date_deblocate": true|false`.

---

## 2. Autentificare

Token-ul se trimite pe fiecare cerere: `Authorization: Bearer eyJ...`. Pentru `<img>` si `<video>` (unde nu poti pune antete) merge si `?token=...`; nu apare in loguri.

### `POST /auth/dispozitiv` (doar de pe Pi)
```json
// 200
{"token": "eyJ...", "expira_in": 86400, "utilizator": {"id": null, "nume": "Display", "rol": "afisaj"}}
// 403 daca cererea nu vine de pe Pi
```

### `POST /auth/reinnoieste` doar ecranul casei
Cu un token de PIN valid → token nou (aceeasi forma ca `/auth/pin`). Ecranul din casa ramane conectat cat e cineva acasa: interfata cere token nou la 10 minute si se deconecteaza doar dupa 15 minute fara nicio persoana vazuta, fara miscare si fara atingere. Telefonul → 403 (se blocheaza dupa 2 minute). Tokenul display-ului (`afisaj`) → 403.

### `POST /auth/pin`
Doar PIN-ul (**exact 6 cifre**), fara nume. PIN-urile sunt unice in casa. Un PIN de alt format da 401, ca unul gresit.
```json
{"pin": "1234"}
// 200
{"token": "eyJ...", "expira_in": 900, "utilizator": {"id": 1, "nume": "Ion", "rol": "locatar"},
 "id": 1, "nume": "Ion", "rol": "locatar", "acces_redus": false}   // id/nume/rol si la primul nivel (forma interfetei)
// 401
{"detail": "PIN gresit", "incercari_ramase": 3}
// 423: blocat dupa 5 greseli (chiar si cu PIN-ul corect)
{"detail": "Prea multe incercari. Incearca din nou peste 5 minute.", "deblocare_in": 300}
// 429: mai mult de 5 cereri pe minut de la acelasi dispozitiv
{"detail": "Prea multe cereri"}
```

### Conectare cu amprenta (telefon)
Pe telefon, in locul PIN-ului. Amprenta ramane in telefon (WebAuthn); casa are doar cheia publica, inregistrata
o data din QR-ul de pe ecranul casei (Persoane → Amprenta pe telefon). Rutele sunt ale puntii (`deploy/acces.py`),
pe aceeasi adresa https Tailscale ca interfata:
```json
// POST /acces/login/start  {}            -> {"publicKey": {...}}  (pentru navigator.credentials.get)
// POST /acces/login/final  {"raspuns": {...}} -> acelasi raspuns ca POST /auth/pin (token 15 min)
// 401: amprenta nu e a casei / neverificata; 429: 5 esecuri -> 2 minute blocat
```
Puntea verifica semnatura, apoi cere token-ul backend-ului (`POST /intern/auth/amprenta {"id"}`, doar de pe Pi,
cu cheia interna). In jurnal: `LOGIN AMPRENTA (telefon)`. O provocare de conectare nu deschide usa si invers.
In interfata: `conecteazaCuAmprenta()` din `lib/amprenta.ts`, butonul „Intra cu amprenta” pe ecranul de PIN.

### `POST /auth/fata`
Fara corp. Backend-ul cere camerei de la usa sa recunoasca persoana. Cere si **vivacitate** (o poza tinuta in fata camerei e refuzata).
Daca primesti pe WebSocket `cere_miscare_cap`, arata pe ecran „Intoarceti usor capul”.
```json
// 200: ca la /auth/pin
// 401 {"detail": "Fata nerecunoscuta"}
// 503 {"detail": "Camera nu este disponibila"}
```

**Token expirat** → orice ruta da **401** → interfata revine la ecranul de PIN. Token-ul de `afisaj` se cere din nou automat.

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
- `culoare`: `verde` | `galben` | `rosu` | `gri` (gri = senzor defect sau fara date). Asta colorezi pe plan.
- `senzori` contine **doar senzorii montati** in camera (vezi `config` mai jos) sau `null` daca nu a venit nimic.
- Ordinea e fixa: `hol, living, bucatarie, baie, dormitor`. Fara nume de persoane: e ruta publica.

### `GET /camere/{id}/istoric?ore=1` afisaj+
`ore` intre 1 si 24. Cel mult 500 de puncte.
```json
{"camera": "bucatarie", "puncte": [{"timp": 1765288800.0, "t": 24.0, "h": 52, "gaz": 181, "co": 40}]}
```

### `GET /alerte?neconfirmate=true&limita=50` afisaj+
```json
[{"id": 17, "timp": 1765289528.4, "nivel": "urgenta", "regula": "cadere",
  "camera": "baie", "locatar_id": 1, "mesaj": "Ion nu s-a mai miscat de 30 s in baie. Posibila cadere!",
  "confirmata": false, "confirmata_de": null, "confirmata_la": null, "rezolvata_la": null}]
```
`nivel`: `info` | `atentie` | `urgenta`.

### `POST /alerte/{id}/confirma` vizitator+
→ 200 cu alerta actualizata; toate ecranele primesc `alerta_confirmata`. 404 daca nu exista.

**Cererea de ajutor** (`regula: "ajutor"`, neconfirmata) o confirma doar **alt locatar**, cu contul lui: adminul sau un locatar fara acces redus, altul decat `locatar_id` al alertei. Ecranul fara PIN, vizitatorul, locatarul cu acces redus si chiar persoana care a cerut ajutorul primesc 403. Pana atunci ecranul de urgenta ramane blocat.

### `POST /ajutor` afisaj+
Butonul mare „Cheama ajutor”. Merge **fara PIN**, intentionat (pe display-ul de pe Pi si fara token). Corp optional: `{"locatar_id": 1, "camera": "baie"}`. → `{"ok": true}`, apoi o `alerta` de urgenta pe WebSocket. Daca o cerere de ajutor asteapta deja confirmarea, nu se deschide alta: → `{"ok": true, "deja_cerut": true}`.

### `GET /locatari` locatar+
```json
[{"id": 1, "nume": "Ion", "rol": "locatar", "categorii": ["varstnic", "cardiac"], "varsta": 78,
  "are_fata": true, "are_cartela": true, "usa_fata": true, "fata": true, "camera": "living",
  "asistenta": true, "asistenta_aleasa": null,
  "afectiuni": "diabet", "contact": "Maria – 0722 000 000"}]
```
`fata` = `are_fata` (forma interfetei). `usa_fata` = comutatorul „usa se deschide cu fata” (implicit `true`; are efect doar pentru persoanele cu dizabilitati). `afectiuni` si `contact` (text, decriptate) apar **doar** pe randul celui logat; adminul le vede la toti. Accesul se scrie in jurnal.
`asistenta` = persoana are nevoie de **modul de asistenta** (interfata simpla pe ecranul casei) cand ramane singura acasa; `asistenta_aleasa` = alegerea adminului la adaugare (`true` / `false` / `null` = automat). Regula, in aceasta ordine: datele blocate → `true`; **varsta de cel putin 65 de ani → `true`, indiferent de afectiuni sau de alegere**; alegerea adminului; automat: o dizabilitate (aceleasi categorii ca la accesul redus) sau `varstnic`. Nu schimba `acces_redus`: acela ramane doar pentru dizabilitati.
Categorii (din `algoritm/`): `varstnic`, `imobilizat`, `copil`, `mobilitate_redusa`, `astm`, `cardiac`, `deficiente_auz`, `dementa` (si Alzheimer), `orb`, `scaun_rotile`, `amputat`, `hipertensiune`, `autism`, `mut`. `autism` si `mut` nu schimba pragurile senzorilor si nu reduc accesul: schimba doar pagina „Ghid” din interfata (autism / mut → „Spune”, dementa → „Ghid”, combinatii → sectiunile ambelor).

### `GET /locatari/{id}` locatarul insusi sau admin
Ca mai sus, plus `date_medicale` si `contact_urgenta`, decriptate doar pentru acest raspuns. 403 pentru oricine altcineva (se scrie in jurnal).

### `GET /locatari/{id}/pin` admin, ecranul casei, date deblocate
`{"pin": "123456"}` sau `{"pin": null}` (PIN pus inainte ca sistemul sa-l pastreze criptat: se vede dupa ce i se pune unul nou). PIN-ul e pastrat criptat cu cheia casei, langa hash-ul Argon2 folosit la conectare; in jurnal apare doar `VEZI PIN`, fara valoare. 403 pe telefon / pentru non-admin, 423 cu datele blocate.

### `POST /locatari/{id}/pin` admin, ecranul casei, date deblocate
`{"pin": "654321"}` → `{"ok": true}`. 422 PIN invalid (exact 6 cifre), 409 PIN folosit de altcineva, 404 persoana inexistenta. Vechiul PIN nu mai merge imediat.

### `POST /locatari` admin
```json
{"nume": "Ion", "rol": "locatar", "pin": "123456", "categorii": ["varstnic"], "varsta": 78,
 "date_medicale": {"afectiuni": ["diabet"]}, "contact_urgenta": {"nume": "Maria", "telefon": "+40..."},
 "asistenta": null}   // optional: true / false / null (automat, implicit); de la 65 de ani modul porneste oricum
// 201 {"id": 3, ...}   409 PIN deja folosit   422 date invalide
```

### `POST /locatari/{id}/fata` admin
Butonul „Inregistreaza fata”. Persoana sta ~10 s in fata camerei de la usa. **Fara bifa de consimtamant nu se face nimic.**
```json
{"consimtamant": true}
// 201 {"ok": true, "poze_folosite": 8}
// 400 fara consimtamant   404 locatar inexistent   422 nicio fata gasita   503 camera nu ruleaza
```
Pozele nu se salveaza nicaieri. Backend-ul pastreaza doar embedding-ul, criptat.

### `POST /locatari/{id}/usa-fata` admin, ecranul casei, date deblocate
`{"pornit": false}` → `{"ok": true, "usa_fata": false, "eligibil": true}`. 404 persoana inexistenta, 403 pe telefon / non-admin.
Camera de la intrare deschide usa **doar persoanelor cu dizabilitati** (aceleasi categorii ca la accesul redus), recunoscute cu vivacitate, si doar daca `usa_fata` e pornit; ceilalti intra cu cartela sau PIN-ul. `eligibil: false` = persoana nu are o dizabilitate, deci comutatorul nu are efect. Refuzurile apar in `/jurnal-acces` cu motivul.

### Blocarea automata a adreselor (santinela)
- `GET /admin/paza` intoarce in plus `blocare_automata: bool` si `blocate: [{"ip", "clasa_ip", "motiv", "blocat_la", "ramas_s", "nr"}]`.
- `POST /admin/paza/deblocheaza` admin: `{"ip": "203.0.113.9"}` → `{"ok": true}`; 404 daca adresa nu e blocata. Scris in jurnal.
- O adresa blocata primeste `403` cu `Retry-After` (secunde) pe orice cerere, iar WebSocket-ul se inchide cu codul `4403`. Ecranul casei (Pi-ul) nu se blocheaza niciodata. Cerere cu corp peste 1 MB de la telefon: `413`.

### „Sunt bine” zilnic
- `POST /locatari/{id}/checkin` admin, ecranul casei: `{"ora": "10:30"}` (sau `null` = oprit) → `{"ok": true, "ora": "10:30"}`. 422 ora gresita, 404 persoana inexistenta, 403 non-admin.
- `GET /checkin` afisaj (ecranul casei, fara PIN) sau cont: `[{"locatar_id": 1, "ora": "10:30", "confirmat_azi": false}]`. Doar id si ora, fara nimic medical.
- `POST /checkin/{id}` afisaj sau cont (ca „Cheama ajutor”, fara PIN pe ecranul casei): persoana a apasat „Sunt bine”. 404 daca persoana nu are „Sunt bine” zilnic. Difuzeaza `{"tip": "checkin", "id", "confirmat_la"}`.
- Daca persoana e acasa si nu a confirmat pana la ora aleasa (in urmatoarele 6 ore, o singura data pe zi), backend-ul ridica o alerta `ajutor` (familia e anuntata, ca la „Cheama ajutor”) cu mesajul „X nu a confirmat "Sunt bine" pana la HH:MM.”.

### Comenzi vocale (Vosk, offline, microfonul telefonului)
Functie optionala. `WS /voce?token=<JWT>` (doar locatar sau admin, o sesiune pe persoana, cel mult 5 minute): telefonul trimite **sunet PCM brut, 16 kHz, 16 biti, mono** (cadre binare, cel mult 32 000 de octeti). Prima replica a serverului: `{"gata": true}`, sau `{"eroare": "indisponibil"}` (fara `VOSK_MODEL` / `vosk`) ori `{"eroare": "deja_pornit"}`, urmata de inchidere cu 4404. Fara token valid: inchis cu 4401; adresa blocata de santinela: 4403.
Vosk ruleaza pe Pi, offline: sunetul nu se salveaza si nu paraseste reteaua privata. Gramatica e inchisa: „ajutor” (de doua ori in 6 s, ca sa nu pornesca de la televizor), „sunt bine” (confirma „Sunt bine” zilnic pentru persoana conectata), „aprinde / stinge lumina(ile)”, „porneste / opreste ventilatorul”. Niciodata usa, electrovalva sau date. La fiecare comanda recunoscuta serverul raspunde `{"actiune": "lumina_on", "text": "Am aprins luminile."}`, iar telefonul rosteste `text`. Pi-ul nu are microfon; microfonul se cere doar pe telefon, pe https (Tailscale).

### `POST /locatari/{id}/asistenta` admin, ecranul casei
`{"valoare": true}` (sau `false` / `null` = automat) → `{"ok": true, "asistenta_aleasa": true, "asistenta": true}`. `asistenta` e valoarea efectiva (la 65+ ani ramane `true`). Ecranul casei primeste din nou mesajele `persoana` si isi recalculeaza modul. 404 persoana inexistenta, 403 non-admin. Scris in jurnal (`MOD ASISTENTA`).

### `POST /locatari/{id}/cartela` admin
Butonul „Inregistreaza cartela”. Afiseaza „Apropiati cartela de cititor”: urmatoarea cartela citita in **20 s** e a acestui locatar (la inregistrare, usa nu se deschide). Raspunsul vine dupa ce cartela a fost citita.
```json
// 201 {"ok": true}
// 404 locatar inexistent   408 nicio cartela in 20 s   409 cartela e deja a altcuiva / inregistrare in curs   503 Arduino neconectat
```
Pe WebSocket vin `{"tip": "cartela_inrolare", "stare": "asteapta"}` si apoi `"stare": "gata"`.

### `DELETE /locatari/{id}/cartele` admin
Cartela pierduta: toate cartelele locatarului nu mai deschid usa. → **204**

Cartela deschide usa doar pentru `locatar` si `admin`. Dupa 5 cartele necunoscute intr-un minut, cititorul refuza orice cartela 2 minute. UID-ul cartelei nu se salveaza (doar o amprenta HMAC) si nu apare in jurnal.

### `DELETE /locatari/{id}` sau `POST /locatari/{id}/sterge` admin
Sterge tot: profil, date medicale, fata (si din viziune), cartelele. Alertele vechi raman, dar fara nume. → **204**

### `POST /comenzi/releu` locatar+
```json
{"releu": 2, "stare": "CLIPESTE"}
```
Relee: **1** ventilator, **2** lumini (singurul care poate `CLIPESTE`), **4** electrovalva. **3** alimenteaza Pi-ul → 409.

Releele si luminile pe camere (`LUMINA:<CAMERA>:ON|OFF` prin `POST /comenzi`) pe care placa **nu le are** (`-` in `relee` / `lumini` de la Arduino, sau Arduino neconectat) nu ajung la Arduino: starea lor o tine backend-ul, raspunde imediat 200 si trimite un mesaj `sistem` nou **tuturor** ecranelor (display-ul casei si telefoanele prin Tailscale). Pe baterie luminile acestea se sting, raman stinse la revenirea curentului si nu se pot aprinde (409 `standby`), ca pe Arduino.
**Pauza la lumini (protectia becurilor):** aceeasi lumina (`LUMINA:<CAMERA>` sau releul 2) nu se poate comuta din nou mai devreme de **3 s** dupa ultima comutare reusita → **429** `{"detail": "Asteptati N s inainte de a comuta din nou lumina."}` cu antetul `Retry-After`. Interfata arata aceeasi pauza pe comutator, cu secundele ramase.

Raspunsul vine dupa ce Arduino confirma (cel mult ~2 s):

| Cod | Cand |
|---|---|
| 200 `{"ok": true}` | Arduino a executat |
| 409 `{"detail": "Arduino a refuzat: alarma_locala_activa"}` | refuz; motive: `alarma_locala_activa`, `standby`, `autonom`, `apa_detectata`, `fara_lumina`... |
| 422 | releu sau stare invalida |
| 503 | Arduino neconectat |
| 504 | Arduino n-a raspuns (s-a retrimis o data) |

### `POST /comenzi/usa` locatar+
Fara corp. Deschide usa 5 s. Aceleasi coduri ca mai sus (`fara_usa` daca nu e montata).

### `GET /jurnal-acces?limita=100` admin
```json
{"lant_valid": true, "prima_intrare_compromisa": null,
 "intrari": [{"id": 42, "timp": 1765289528.4, "utilizator": "necunoscut (100.64.0.7)", "actiune": "GET /locatari/1", "rezultat": "refuzat (401)"}]}
```
`lant_valid: false` → cineva a modificat jurnalul. Afiseaza-l mare si rosu: e punctul de demo pentru juriu.

### `GET /jurnal?limita=200` admin, locatar fara acces redus
Forma interfetei, in ordine cronologica: `[{"id", "timp" (ms), "cine", "ce", "rezultat": "permis"|"refuzat", "detaliu", "prev", "hash"}]`. `prev`/`hash` sunt ale lantului real. Integritatea se verifica **cu backend-ul** (`GET /jurnal-acces` → `lant_valid`), nu in pagina: hash-urile nu se recalculeaza pentru afisare.

### `POST /comenzi` locatar+
Forma interfetei: `{"comanda": "RELEU:2:ON"}`. Doar `RELEU:1|2|4:ON|OFF|CLIPESTE`, `USA:DESCHIDE`, `LUMINA:<CAMERA>:ON|OFF`, cu aceleasi reguli ca `/comenzi/releu` si `/comenzi/usa`. Orice alta comanda (WATCHDOG, SURSA, LOG...) → 422.

### `GET /remindere`, `POST /remindere` locatar+
Lista de remindere a interfetei (`[{id, text, ora, data, repetare, pentru, discret, facutLa, amanatPana, durata?, alarma?}]`; `durata` in minute, `alarma: false` = apare doar in calendar, fara ecranul mare), salvata **criptat** (pot fi medicamente). `POST` primeste lista intreaga si o inlocuieste (cel mult 500, 200 KB).
- **Reminderele se creeaza, se modifica si se sterg doar de pe telefon** (cu PIN). `GET` merge si de pe telefon.
- **Ecranul casei doar le citeste** (calendar pe ore) si le bifeaza: un `POST` de pe ecran care schimba altceva decat `facutLa` / `amanatPana` → **403** `{"detail": "Reminderele se adauga si se sterg de pe telefon…"}`.
- Dupa fiecare salvare, toate ecranele primesc pe WebSocket `{"tip": "remindere"}` si recitesc lista.

### Modul simplu (persoane cu dizabilitati)
- `GET /setari/mod` afisaj+ (display-ul de pe Pi si fara token) → `{"mod_simplu": false}`. Nimic personal; interfata il citeste la cateva secunde.
- `GET /camera/locatie` afisaj+ → `{"camera": "hol"}`: incaperea in care e camera video (implicit `hol`, la intrare). Nimic personal.
- `POST /camera/locatie` admin, pe ecranul casei sau cu sesiunea de la distanta, cu `{"camera": "baie"}` → `{"camera": "baie"}` (422 pentru o camera necunoscuta). Se pastreaza in baza de date, se trimite viziunii (`POST /intern/locatie`) si se difuzeaza pe WebSocket ca `{"tip":"camera_locatie","camera":"baie"}` (vine si la conectare). **La intrare (`hol`)**: recunoastere faciala la usa si sonerie cu imagine. **In alta incapere**: recunoasterea serveste doar urmarii (persoana apare in acea camera), plus gestul de ajutor (mana ridicata) si caderea cu `camera` = incaperea camerei; usa **nu** se deschide din recunoasterea facuta acolo. Interfata o muta tragand patratul camerei pe plan.
- `POST /setari/mod` admin, pe ecranul casei **sau de la distanta cu sesiunea deschisa prin cheia de acces** (mai jos), cu `{"mod_simplu": true}` → `{"mod_simplu": true}`. Setarea se pastreaza in baza de date si ramane dupa repornire. Se scrie in jurnalul de acces.
- Cat e pornit, **doar display-ul de pe Pi, fara token** (aceleasi conditii ca la `POST /ajutor`), poate: `GET/POST /remindere`, `POST /alerte/{id}/confirma` si `POST /comenzi` cu `RELEU:1|2:ON|OFF` sau `LUMINA:<CAMERA>:ON|OFF`. Usa (`USA:DESCHIDE`), electrovalva, `CLIPESTE` si orice altceva cer in continuare PIN (403 fara). Telefonul nu primeste nimic in plus.
- Interfata: meniu cu 4 rubrici (Acasa, Remindere, Alerte, Dispozitive), text si butoane mari. Un admin conectat vede mereu interfata completa (asa se iese din mod).

### `POST /sistem/watchdog` admin
`{"activ": false}` inainte de a opri Pi-ul pentru mentenanta; altfel Arduino il reporneste dupa cateva minute (vezi `restart_pi`). La urmatoarea pornire, backend-ul il porneste din nou (`WATCHDOG_PI=1` in `.env`). Aceleasi coduri ca la comenzi.

### `GET /diagnostic/serial` admin
Statistici CRC, mesaje pierdute, ultima `sistem` si `config`, raportul ultimei pene.

### Divertisment: Spotify
Sectiunea de sub planul casei (Acasa). Configurare in `.env`: `SPOTIFY_CLIENT_ID` (aplicatie Spotify, fara secret: login PKCE) si `SPOTIFY_REDIRECT_URI` (adresa HTTPS a casei prin Tailscale, ex. `https://casa-sigura.<tailnet>.ts.net/api/spotify/callback`, aceeasi si in aplicatia Spotify). Tokenul de reimprospatare se pastreaza criptat (tabelul `spotify`): cu datele blocate sectiunea nu merge. Controlul redarii cere cont Spotify Premium.

| Ruta | Cine | Corp / raspuns |
|---|---|---|
| `GET /spotify/stare` | ecranul casei (si fara PIN); telefon: locatar+ | `{"configurat", "conectat", "date_deblocate", "eroare", "redare": {"activ", "ruleaza", "titlu", "artist", "album", "coperta", "progres_ms", "durata_ms", "dispozitiv", "volum", "volum_reglabil"} \| null}` |
| `POST /spotify/comanda` | ca mai sus | `{"actiune": "play"\|"pauza"\|"urmatoarea"\|"anterioara"\|"volum", "valoare": 0-100}` → `{"ok"}`; 403 fara Premium; 409 niciun dispozitiv activ |
| `POST /spotify/conectare` | locatar+, ecranul casei, date deblocate | `{"url", "expira_in": 300}`: codul QR (de unica folosinta); 503 neconfigurat |
| `GET /spotify/start?cod=` | public (codul QR) | 302 spre Spotify; 400 cod expirat |
| `GET /spotify/callback` | public (Spotify) | pagina „Gata!”; tokenul se salveaza criptat |
| `POST /spotify/deconectare` | locatar+, ecranul casei | `{"ok"}`; tokenul se sterge |

### Divertisment: radio si jocuri
Radioul canta in browser (pe ecranul casei din boxa Pi-ului, pe telefon din telefon); lista posturilor e in `interfata/lib/radio.tsx`. Posturile care emit doar pe http (Radio Romania) trec prin backend, altfel pagina de pe telefon (https) nu le-ar putea reda. Jocurile (Perechi, Culori) ruleaza doar in interfata.

| Ruta | Cine | Raspuns |
|---|---|---|
| `GET /radio/{post}` | ecranul casei (fara token); telefon: orice token valid, in adresa (`?token=`, ca la `/ws`) | fluxul audio (`audio/mpeg`); doar `actualitati`, `cultural`, `muzical` (altfel 404); 401 fara token; 503/502 postul nu raspunde |
| `POST /radio/stare` `{"post":"kiss","ruleaza":true,"de":"a1b2c3"}` | ecranul casei (fara token); telefon: locatar sau admin | `{"ok":true}`; 422 post necunoscut. Toti clientii WebSocket primesc `{"tip":"radio","post":…,"ruleaza":…,"de":…}` (si la conectare, ultimul), ca postul ales pe telefon sa cante si pe ecranul casei. `de` = id aleatoriu al paginii care a cerut |

### Chat: persoana de acasa ↔ apartinatori (`backend/app/mesaje.py`)
Doar in memorie (ultimele 60), continutul nu intra in jurnal. Cine scrie:
- `"persoana"`: ecranul casei fara PIN, cont cu acces redus (dizabilitati), ecranul in modul simplu (nu adminul). **Doar raspunsuri rapide** (`id`).
- `"apartinator"`: locatar fara acces redus sau admin, pe telefon sau pe ecran. Raspunsurile lui rapide **si** text propriu (cel mult 300 de semne; spatiile stranse, caracterele de control scoase).
- Vizitator → 403; telefon fara token → 401.

| Ruta | Corp | Raspuns |
|---|---|---|
| `GET /mesaje` | - | `{"eu": "persoana"\|"apartinator", "poate_scrie", "max_text": 300, "catalog": {"persoana": [{"id","text"}], "apartinator": [{"id","text"}]}, "mesaje": [mesaj_chat]}` |
| `POST /mesaje` | `{"id": "ajutor"}` sau `{"text": "Ajung in 10 minute"}` (exact unul) | `{"ok", "mesaj"}`; 422 id necunoscut pentru cel care trimite / gol / ambele; 403 text de la „persoana”; 429 peste 30/min. `ajutor` si `doare` cheama ajutorul (ca `POST /ajutor`, o singura cerere deschisa), `bine` confirma alertele active, in afara de cererea de ajutor |

Catalog: persoana `ajutor` Am nevoie de ajutor · `doare` Ma doare · `bine` Sunt bine · `vino` Vino la mine · `suna` Suna-ma · `mancare` Mi-e foame sau sete · `baie` Trebuie sa merg la baie · `da` · `nu` · `multumesc`; apartinator `vin` Vin acum · `te_sun` Te sun acum · `stai` Ramai pe loc, vin imediat · `112` Am sunat la 112 · `esti_bine` Esti bine? · `medicamente` Ai luat medicamentele? · `apa` Bea un pahar cu apa · `respira` Respira adanc, esti in siguranta · `ok` Am vazut, multumesc.

WebSocket (si pe telefon): `{"tip":"mesaj_chat","nr":7,"de":"apartinator","id":"liber"|<id catalog>,"text":"…","nume":"Ion"|null,"timp":…}` la fiecare mesaj; la conectare `{"tip":"chat_istoric","mesaje":[…]}`. `nume` e null pentru ecranul casei fara PIN.

### Notificari pe telefon (Web Push, `backend/app/notificari.py`) locatar+

Fara Telegram / SMS: Pi-ul trimite direct la serviciul de notificari al browserului (Google, Apple, Mozilla, Microsoft), criptat (RFC 8291) si semnat (VAPID, RFC 8292). Cheia: `VAPID_PRIVAT` in `.env` (`scripts/genereaza_vapid.py`); lipsa = notificari oprite (503). Doar pe https (adresa Tailscale). Vizitatorul si ecranul fara PIN nu se pot abona (403 / 401).

| Ruta | Corp | Raspuns |
|---|---|---|
| `GET /notificari` | – | `{"activ", "cheie_publica", "abonate"}` (cheia o primeste browserul la abonare) |
| `POST /notificari/abonare` | `PushSubscription.toJSON()`: `{"endpoint", "keys": {"p256dh", "auth"}}` | `{"ok", "abonate"}`; 422 adresa care nu e a unui serviciu de notificari cunoscut / chei invalide; cel mult 10 telefoane pe cont |
| `POST /notificari/dezabonare` | `{"endpoint"}` | `{"ok", "sters"}` |
| `POST /notificari/test` | – | `{"ok", "trimise", "abonate"}` doar pe telefoanele contului; 429 peste 5/min |

Ce pleaca (corpul notificarii, decriptat de telefon: `{"titlu", "text", "url", "tag", "urgent"}`), **fara date medicale si fara textul mesajelor / reminderelor**:
- `alerta` noua de `urgenta` (Urgency `high`, ramane pe ecran) sau `atentie`: „URGENTA: cerere de ajutor” / „In baie. Deschideti Dome.”
- `mesaj_chat`: „Mesaj nou de la Ion”, tuturor in afara de telefoanele celui care a scris.
- reminder cu ora si cu alarma, la ora lui (aceeasi regula ca interfata, o data pe zi): „Reminder la 08:00” / „Pentru Ion.”

Abonamentele (adresa + cheile telefonului) stau criptate in `abonamente_push`; cele respinse de serviciu (404 / 410) se sterg singure.

### Administratie: cheia casei (admin, **doar pe ecranul casei**; telefon → 403, cu exceptiile de la „distanta”)
Pentru stick-ul pierdut (detalii in `docs/securitate.md`). Merg si fara stick, cu PIN-ul de admin.

| Ruta | Corp | Raspuns |
|---|---|---|
| `GET /admin/securitate` | - | `{"date_deblocate", "deblocat_prin": "stick"\|"recuperare"\|null, "recuperare_expira_in": sec\|null, "are_recuperare", "recuperare_blocata_in": sec, "blocat_manual", "stickuri": [{"folder", "are_cheie"}]}` |
| `POST /admin/recuperare/deblocheaza` | `{"parola": "K7QM2-XRT9P-LDW4H-Z6NVB"}` (litere mici si fara cratime merg) | 200 `{"ok", "date_deblocate", "deblocat_prin": "recuperare", "expira_in": 1800}`; 401 `{"detail", "incercari_ramase"}`; 429 `{"detail", "deblocare_in"}` dupa 5 greseli (15 min); 409 fara parola de recuperare |
| `POST /admin/blocheaza` | - | `{"ok", "date_deblocate"}`; datele raman blocate chiar daca cheia sta mereu in Pi (card SD / stick lasat acolo): se redeschid cu `/admin/redeschide`, cu stick-ul scos si pus la loc sau cu parola de recuperare (`blocat_manual: true` pana atunci) |
| `POST /admin/redeschide` | - | `{"ok", "date_deblocate": true}`; 409 daca nu e nicio cheie buna in Pi |
| `POST /admin/recuperare/noua` | - | `{"parola"}` (se afiseaza o singura data); 423 fara date deschise |
| `POST /admin/cheie/noua` | `{"confirmare": "CHEIE NOUA"}` | `{"parola", "date_deblocate", "deblocat_prin"}`; 400 fara confirmare; 423 fara date deschise |
| `POST /admin/stick/scrie` | `{"folder": "<unul din stickuri[].folder>"}` | `{"ok", "folder", "legat_de_serie"}`; 404 stick nemontat; 409 fara serie USB; 423 fara date deschise |

### Administratie de la distanta: cheia de acces (telefon / laptop)
De pe telefon sau laptop (prin Tailscale), Administratia se deschide **doar cu cheia de acces generata pe ecranul casei**, nu cu stick-ul. Cheia se pastreaza doar ca amprenta Argon2 (ca parola de recuperare). Sesiunea de la distanta expira singura dupa **15 minute**, iar interfata deconecteaza adminul cand expira sau cand iese din pagina.

| Ruta | Cine | Corp | Raspuns |
|---|---|---|---|
| `POST /admin/distanta/cheie` | admin, ecranul casei | - | `{"cheie"}` (se afiseaza o singura data); inchide sesiunile de la distanta deschise |
| `POST /admin/distanta/sterge` | admin, ecranul casei | - | `{"ok"}`; cheia nu mai merge, sesiunile se inchid |
| `POST /admin/distanta/intra` | admin, telefon | `{"cheie": "..."}` | 200 `{"ok", "expira_in": 900}`; 401 `{"detail", "incercari_ramase"}`; 429 dupa 5 greseli; 409 nu exista cheie |
| `POST /admin/distanta/iesi` | admin | - | `{"ok"}`; inchide sesiunea tokenului |

Cu sesiunea deschisa, telefonul poate folosi `GET /admin/securitate` (contine si `distanta: {"are_cheie", "expira_in"}`), santinela (`/admin/paza*`), `POST /admin/blocheaza` si `POST /setari/mod`. Recuperarea, redeschiderea, cheia noua a casei si scrierea pe stick raman **doar pe ecranul casei**.

### Administratie: santinela (admin, pe ecranul casei sau cu cheia de acces; altfel telefon → 403)
Tentativele de atac (`backend/app/santinela.py`): fiecare cerere HTTP/WebSocket (cai de scanare, `../`, injectii, refuzuri in serie, date personale sau stergeri cerute fara drept, adrese publice) si, pe Pi, conexiunile TCP (`/proc/net/tcp`), SSH-ul esuat si ufw (`journalctl`). Doar in memorie, fara query-ul cererilor. Prin `tailscale serve` adresa e cea din `X-Forwarded-For`.

| Ruta | Corp | Raspuns |
|---|---|---|
| `GET /admin/paza` | - | `{"nivel": "liniste"\|"atentie"\|"atac", "pornit", "surse": {"http","tcp","ssh","firewall"}, "rezumat": {"ultimele_24h", "pe_scop": {"spargere","furt_date","distrugere","recunoastere"}, "pe_gravitate": {"info","atentie","critic"}, "adrese_vazute"}, "adrese": [{"ip","clasa","cereri","refuzuri","evenimente","gravitate","prima","ultima"}], "evenimente": [{"id","tip","scop","gravitate","text","ip","clasa_ip","detalii","prima","ultima","numar"}]}`. `clasa`: `local`\|`tailscale`\|`lan`\|`public`\|`necunoscut`; timpii in secunde Unix; cel mai nou eveniment primul |
| `GET /admin/paza/trafic?dupa=<nr>` | - | Captura live (ca in Wireshark): `{"pachete": [{"nr","timp","sursa","clasa","destinatie","protocol": "HTTP"\|"WS"\|"SSH"\|"TCP"\|…,"lungime","info","culoare": "normal"\|"ok"\|"refuz"\|"suspect"\|"eroare","motiv": [tip eveniment]}], "ultimul": nr, "interfete": [{"nume","rx","tx","rx_pachete","tx_pachete","rx_s","tx_s"}]}`. Doar pachetele cu `nr > dupa` (cel mult 300); ultimele 800 in memorie. Cererile paginii care priveste captura nu intra in ea |
| `POST /admin/paza/sterge` | - | `{"ok": true}`; goleste lista (ramane in jurnalul de acces) |
| `POST /admin/paza/demo` | - | `{"ok": true}`; prezentare: un atac simulat, de la adrese de documentatie (RFC 5737), cu `[demo]` in `detalii` |

### Camera (prin backend; viziunea nu e accesibila din afara Pi-ului)

| Ruta | Rol | Ce |
|---|---|---|
| `GET /video/usa?token=...` | afisaj, locatar, admin | stream MJPEG: `<img src="/video/usa?token=...">` |
| `GET /avatar/{id}?token=...` | afisaj+ | avatarul unei persoane (nu poza ei reala) |
| `GET /clipuri` | locatar, admin | lista clipurilor de 10 s salvate la alerte |
| `GET /clip/{id}?token=...` | locatar, admin | un clip |
| `POST /camera/mod` | admin | `{"mod": "intrare" \| "supraveghere"}` |

Toate dau **503** daca viziunea nu ruleaza.

---

## 4. WebSocket `/ws?token=...`

Fara token valid, conexiunea e refuzata (cod **4401**), cu exceptia display-ului de pe Pi (vezi „Pe scurt”). Cand token-ul expira: ceri altul si te reconectezi (dupa 1 s, 2 s, 4 s..., cel mult 10 s). Ce trimite clientul e ignorat.

**La conectare** primesti starea completa: `sistem`, `securitate`, `config` (daca exista), cate un `persoana` pentru fiecare locatar, cate un `senzori` si un `stare_camera` pentru fiecare camera, alertele active, `camera_stare`. Apoi doar schimbari.

### De la Arduino si motor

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
 "mesaj": "In timpul pauzei de curent: 3 minute, fara incidente.", "intrari": [...]}
{"tip": "restart_pi", "numar": 1, "mesaj": "Sistemul s-a blocat si a fost repornit automat."}
{"tip": "cartela", "rezultat": "permis", "id": 1, "nume": "Ion"}
{"tip": "cartela_inrolare", "stare": "asteapta"}
{"tip": "securitate", "date_deblocate": false, "stick_gresit": false, "deblocat_prin": null}
```

| Mesaj | Ce faci |
|---|---|
| `senzori` | `date` contine doar senzorii montati. `economie: 1` = senzorii camerei sunt opriti intentionat (baterie sau Pi cazut): **nu** e defect, n-o face gri. `alarma: 1` = alarma locala suna in camera asta |
| `stare_camera` | colorezi camera pe plan dupa `culoare` (`verde`/`galben`/`rosu`/`gri`) |
| `persoana` | `camera: null` = afara sau necunoscut. `asistenta: bool` (backend-ul real il trimite mereu; doar pe ecranul casei, nu pe telefon): ecranul casei trece singur pe modul de asistenta cand toti cei prezenti au `asistenta: true`. Optional `acces_redus: bool` (simulator / forma veche): folosit doar daca lipseste `asistenta` |
| `trecere` | **(simulator; propus pentru backend)** `{"tip":"trecere","id","nume","din","spre","fata":true,"senzor":true,"acces_redus"}`: camera cu recunoastere faciala si senzorul de la o usa (si cele dintre camere) au vazut persoana trecand din `din` in `spre` (camera sau `"afara"`). Interfata o trateaza ca pe un `persoana` cu `camera = spre` si tine ultimele 20 de treceri |
| `remindere` | lista de remindere s-a schimbat: reciteste `GET /remindere` |
| `alerta` | `nivel`: `info`/`atentie`/`urgenta`. `vizual: true` = clipeste ecranul (pentru deficiente de auz) |
| `alerta_confirmata`, `alerta_rezolvata` | scoti alerta de pe ecran |
| `sistem` | `mod`: `normal`, `standby` (pe baterie), `critic`. `baterie: null` = necunoscut. `alarma`: `"gaz"`, `"co"`, `"flacara"` sau `""`. `autonom: 1` = Arduino nu mai primeste semnal de la Pi. `sursa_pi`: `retea` / `baterie` / `null` (releul nu e montat) |
| `config` | ce senzori sunt montati si unde |
| `raport_curent` | dupa o pana: arata `mesaj` pe display |
| `restart_pi` | Pi-ul s-a blocat si Arduino l-a repornit: arata `mesaj` pe display |
| `cartela` | `rezultat`: `permis` („Bun venit, Ion”), `refuzat`, `blocat` (prea multe cartele gresite), `esuat` (usa n-a raspuns). `nume` apare doar pentru o cartela cunoscuta |
| `cartela_inrolare` | `stare`: `asteapta` („Apropiati cartela”) / `gata` |
| `securitate` | la conectare si cand stick-ul e introdus / scos. `date_deblocate: false` = arata un lacat („Datele sunt criptate: introdu stick-ul”) si ascunde paginile cu date personale; butoanele raman. `stick_gresit: true` = s-a bagat un stick care nu e al casei. Dupa introducere vin din nou toate `persoana`, cu numele reale |

### De la camera (viziune)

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
| `sonerie` | deschizi ecranul usii cu `<img src="/video/usa?token=...">` |
| `identificare` | „Ion este la usa”. Usa se deschide singura doar daca `viu: true` si e locatar/admin |
| `necunoscut` | „Persoana necunoscuta la usa”, usa ramane inchisa |
| `cere_miscare_cap` | „Intoarceti usor capul” |

Campurile exacte ale mesajelor de la camera sunt in `docs/protocol_viziune.md`.

---

## Ce poti folosi deja

`python -m simulator.ws_simulator --scenariu demo` (din `backend/`) trimite mesajele de mai sus. Cu backend-ul complet: `python -m simulator.arduino_fals` + `uvicorn app.main:app` (vezi `backend/simulator/README.md`).

## Demo „profile” si optimizari pentru Pi

Chat-ul (mesajele rapide) e descris mai sus, la „Chat: persoana de acasa ↔ apartinatori”.

- Optimizare: `senzori` identic cu precedentul se retrimite cel mult la 5 s; istoricul in baza de date se scrie cel mult la 10 s pe camera.
- `POST /demo/scenariu {"nume":"profile"}`: demo de prezentare cu 3 persoane (normal, dizabilitate medie, grava) care cad in baie; ruleaza ~80 s pe un motor separat, alertele au id ≥ 9000, nu se scrie in baza de date si nu se trimit comenzi placii. `409` daca ruleaza deja.
