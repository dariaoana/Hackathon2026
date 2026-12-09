# Contractul API: backend ↔ interfață

> **Pentru:** Ana (display și telefon). **Scris de:** Daria.
> ✅ = fixat (Pasul 0 sau plan), 📝 = propunere, se poate discuta, ❓ = întrebare deschisă.
> Orice schimbare a acestui fișier se face prin Pull Request și se anunță pe grupul echipei.

## Pe scurt

| | Dezvoltare (laptop) | Pe Pi |
|---|---|---|
| Simulator (doar WebSocket) | `ws://localhost:8001/ws` | - |
| Backend REST | `http://localhost:8000` | `https://<pi>:8000` (după 2.13) |
| Backend WebSocket | `ws://localhost:8000/ws?token=...` | `wss://<pi>:8000/ws?token=...` |

📝 **Pune adresa serverului într-un singur loc** (de ex. `interfata/config.js`), ca trecerea simulator → backend → Pi să însemne schimbarea unei singure linii.

📝 Interfața va fi servită chiar de backend (folderul `interfata/` la adresa `/`). Așa nu există probleme CORS pe Pi.

- Toate răspunsurile sunt JSON.
- Timpii sunt ISO 8601 cu fus orar: `"2026-12-09T16:12:08+02:00"`.
- Erorile au mereu forma `{"detail": "mesaj pentru om"}`, uneori cu câmpuri în plus (vezi mai jos).

---

## 1. Cine poate vedea ce (roluri) 📝

| Rol | Cine e | Cum obține token-ul | Valabil |
|---|---|---|---|
| *(fără token)* | oricine | - | - |
| `afisaj` | display-ul de 7" din casă | `POST /auth/dispozitiv`, merge **doar de pe Pi-ul însuși** | 24 h |
| `vizitator` | îngrijitor, medic în vizită | PIN | 15 min |
| `locatar` | cei care locuiesc în casă | PIN sau față | 15 min |
| `admin` | familia sau îngrijitorul principal | PIN | 15 min |

| Ce | fără token | afisaj | vizitator | locatar | admin |
|---|:-:|:-:|:-:|:-:|:-:|
| `GET /health`, `GET /camere` | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebSocket `/ws`, istoric, alerte, video ușă | | ✅ | ✅ | ✅ | ✅ |
| Confirmă alertă | | | ✅ | ✅ | ✅ |
| Lista locatarilor (fără date medicale) | | | | ✅ | ✅ |
| Datele medicale ale unui locatar | | | | doar ale lui | ✅ |
| Comenzi (releu, ușă) | | | | ✅ | ✅ |
| Adăugare și ștergere locatari, jurnal de acces | | | | | ✅ |

**De ce așa:** display-ul arată planul casei, unde e fiecare și alertele, fără login, ca în demo.
**Datele medicale și profilurile cer PIN**, chiar și pe display. E pasul 5 din demo: necunoscutul este refuzat, iar încercarea apare în jurnal.

---

## 2. Autentificare

Token-ul se trimite pe fiecare cerere în header:
```
Authorization: Bearer eyJhbGciOi...
```

### `POST /auth/dispozitiv` (doar de pe Pi)
Display-ul cere un token la pornire. Nu primește corp.
```json
// 200
{"token": "eyJ...", "expira_in": 86400, "utilizator": {"id": null, "nume": "Display", "rol": "afisaj"}}
// 403 dacă cererea nu vine de pe Pi
```

### `POST /auth/pin` ✅
📝 Doar PIN-ul, fără nume de utilizator: e mai simplu pentru un vârstnic. PIN-urile sunt unice în casă.
```json
// cerere
{"pin": "1234"}

// 200
{"token": "eyJ...", "expira_in": 900, "utilizator": {"id": 1, "nume": "Ion", "rol": "locatar"}}

// 401: PIN greșit
{"detail": "PIN greșit", "incercari_ramase": 3}

// 423: blocat după 5 încercări greșite ✅
{"detail": "Prea multe încercări. Încearcă din nou peste 5 minute.", "deblocare_in": 300}

// 429: mai mult de 5 cereri pe minut de la același dispozitiv ✅
{"detail": "Prea multe cereri"}
```

### `POST /auth/fata` ✅
Nu primește corp. Backend-ul cere camerei de la ușă să recunoască persoana din fața ei.
```json
// 200: același răspuns ca la /auth/pin
// 401
{"detail": "Față nerecunoscută"}
// 503
{"detail": "Camera nu este disponibilă"}
```

### Token expirat
Orice rută răspunde **401** → interfața revine la ecranul de PIN.
Token-ul de `afisaj` se cere din nou automat, fără niciun ecran.

---

## 3. Rute REST

### `GET /camere` ✅ public
```json
[
  {
    "id": "baie",
    "senzori": {"t": 25.1, "h": 65, "gaz": 180, "co": 40, "aer": 210,
                "flacara": 0, "pir": 1, "apa": 0, "pat": 0},
    "stare": "normal",
    "ocupata": true,
    "actualizat_la": "2026-12-09T16:12:08+02:00"
  }
]
```
- `stare`: `normal` | `avertizare` | `pericol`, adică verde / galben / roșu pe plan.
- Ordinea camerelor e fixă: `hol, living, bucatarie, baie, dormitor`.
- **Fără nume de persoane**: e rută publică. Cine e unde vine pe WebSocket.

### `GET /camere/{id}/istoric?ore=1` ✅ afisaj+
Pentru graficele Chart.js. `ore` între 1 și 24, implicit 1. Cel mult 500 de puncte, mediate dacă sunt mai multe.
```json
{"camera": "bucatarie",
 "puncte": [{"timp": "2026-12-09T16:00:00+02:00", "t": 24.0, "h": 52, "gaz": 181, "co": 40, "aer": 211}]}
```

### `GET /locatari` ✅ locatar+
```json
[{"id": 1, "nume": "Ion", "rol": "locatar", "categorie": "varstnic",
  "vulnerabil": true, "are_fata": true, "camera": "living"}]
```
`categorie`: ❓ lista o fixează Ștefan, propunere: `varstnic`, `imobilizat`, `copil`, `dizabilitate`, `adult`.

### `GET /locatari/{id}` 📝 locatarul însuși sau admin
Ca mai sus, plus datele sensibile, decriptate doar pentru acest răspuns:
```json
{"id": 1, "nume": "Ion", "...": "...",
 "date_medicale": {"afectiuni": ["diabet"], "medicatie": ["metformin"], "alergii": []},
 "contact_urgenta": {"nume": "Maria", "telefon": "+40..."}}
// 403 pentru oricine altcineva (încercarea se scrie în jurnal)
```

### `POST /locatari` ✅ admin
```json
// cerere
{"nume": "Ion", "rol": "locatar", "categorie": "varstnic", "pin": "1234",
 "date_medicale": {...}, "contact_urgenta": {...}}
// 201: locatarul creat (ca la GET /locatari/{id})
// 409: {"detail": "PIN-ul este deja folosit"}
```
Fața se înregistrează separat, prin camera lui Sebi (vezi `docs/integrare.md`).

### `DELETE /locatari/{id}` ✅ admin
**Șterge tot**: profil, date medicale, fețe. Alertele vechi rămân, dar fără nume (anonimizate). → **204**

### `GET /alerte?neconfirmate=true&limita=50` ✅ afisaj+
```json
[{"id": 17, "timp": "2026-12-09T16:12:08+02:00", "nivel": "urgenta", "camera": "baie",
  "locatar_id": 1, "mesaj": "Ion nu s-a mai mișcat de 30 s în baie. Posibilă cădere!",
  "confirmata": false, "confirmata_de": null}]
```
`nivel`: `info` | `avertizare` | `urgenta`

### `POST /alerte/{id}/confirma` ✅ vizitator+
→ **200**, cu alerta actualizată (`confirmata: true`, `confirmata_de: "Maria"`). Toate ecranele primesc `alerta_confirmata` pe WebSocket.

### `POST /comenzi/releu` ✅ locatar+
```json
{"releu": 2, "stare": "ON"}
// 200 {"ok": true}
// 409 {"detail": "Pe baterie: releu neesențial blocat"}
// 503 {"detail": "Arduino neconectat"}
```

### `POST /comenzi/usa` ✅ locatar+
Fără corp. Deschide ușa 5 secunde. → **200** / **503**

### `GET /jurnal-acces?limita=100` ✅ admin
```json
{"lant_valid": true,
 "intrari": [{"id": 42, "timp": "...", "utilizator": "necunoscut", "actiune": "GET /locatari/1", "rezultat": "refuzat"}]}
```
`lant_valid: false` → cineva a modificat jurnalul. Afișează-l mare și roșu: e punctul de demo pentru juriu.

### `GET /video/usa` 📝 afisaj+
Imaginea live de la ușă, stream MJPEG. Se pune direct într-un `<img src="/video/usa?token=...">`.

---

## 4. WebSocket `/ws?token=...` ✅

Fără token valid → conexiunea se închide cu codul **4401**. Când token-ul expiră, la fel: ceri altul și te reconectezi.

**La conectare** primești imediat starea completă (un `sistem`, câte un `persoana` pentru fiecare locatar, câte un `senzori` pentru fiecare cameră). Apoi primești doar schimbări.

```json
{"tip": "senzori", "camera": "baie", "date": {"t": 25.1, "h": 65, "gaz": 180, "co": 40, "aer": 210, "flacara": 0, "pir": 1, "apa": 0, "pat": 0, "curent": 1}}
{"tip": "persoana", "id": 1, "nume": "Ion", "camera": "living"}
{"tip": "alerta", "id": 17, "timp": "2026-12-09T16:12:08+02:00", "nivel": "urgenta", "camera": "baie", "mesaj": "..."}
{"tip": "alerta_confirmata", "id": 17, "confirmata_de": "Maria"}
{"tip": "sistem", "curent": 0, "baterie": 78, "mod": "standby"}
{"tip": "sonerie", "stream": "/video/usa", "identificat": "Ion"}
```

| Mesaj | Note |
|---|---|
| `persoana` | `camera: null` = persoana e afară sau nu se știe unde e |
| `alerta` | 📝 `id` și `timp` adăugate față de Pasul 0, ca alerta să poată fi confirmată. `camera` poate fi `null` (alertă generală). |
| `alerta_confirmata` | 📝 nou: scoate alerta de pe toate ecranele |
| `sistem` | `mod`: `normal` \| `standby` (pe baterie) |
| `sonerie` | `identificat: null` = persoană necunoscută |

Ce trimite clientul pe WebSocket e ignorat. Pentru acțiuni folosește REST.

📝 **Reconectare:** dacă se închide conexiunea, reîncearcă după 1 s, 2 s, 4 s... (cel mult 10 s). Pe display, arată un mic „reconectare...” în loc de date vechi.

---

## Ce poți folosi deja

`python -m simulator.ws_simulator --scenariu demo` trimite toate mesajele WebSocket de mai sus, mai puțin `alerta_confirmata`. Rutele REST vin la pașii 5–6 ai Dariei.
