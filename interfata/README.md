# Interfata – Casa Sigura (Persoana 5)

Display-ul de 7" din casa (800x480, kiosk) si telefonul locatarilor.
Next.js 15 + Tailwind 4, exportat **static**: pe Raspberry Pi ajunge doar folderul `out/`
(~1,3 MB de HTML/JS/CSS). Pe Pi **nu** ruleaza Node.js si nu exista `node_modules`.

```
laptop:  npm install (o data, ~400 MB de unelte)  ->  npm run build  ->  out/ (1,3 MB)
Pi:      backend-ul (FastAPI) serveste out/ + /api + /ws pe aceeasi adresa
```

## Pe laptop (dezvoltare)

```bash
cd interfata
npm install
npm run dev        # http://localhost:3000, cu SIMULATORUL incorporat (fara Arduino, fara Pi)
npm run build      # -> out/ (varianta pentru Pi). Implicit tot cu simulatorul, pana la
                   #    legarea de backend; apoi: NEXT_PUBLIC_WS_URL=auto in .env.local
npm run preview    # verifica out/ local: http://localhost:3000 (fara backend apare
                   #   "Conexiunea s-a pierdut"; adauga ?simulator in adresa pentru demo)
```

Simulator: Setari (rotita din bara de sus) -> Test ruleaza scenariile (sonerie, cadere, gaz, senzor
defect, pana de curent, reminder, scenariul complet). PIN-uri: `123456` Ion (locatar),
`000000` Maria (admin), `111111` vizitator. PIN-ul are exact 6 cifre si se verifica singur la a 6-a
cifra (demo din backend: 111111 Ion, 222222 Maria).

**Planul B:** apasare lunga (3 s) pe logo, sau `?simulator` in adresa -> simulatorul si
scenariul complet, chiar daca sistemul real nu merge.

## Pe Raspberry Pi (varianta finala)

1. Pe laptop: `npm run build`. Copiaza folderul `out/` pe Pi, in `~/casa/interfata/out/`
   (stick, `scp -r out casa@casa.local:~/casa/interfata/`). Sau ruleaza o data pe Pi
   `npm ci && npm run build`, apoi poti sterge `node_modules`.
2. Backend-ul (Persoana 2) serveste interfata. Ordinea conteaza: rutele `/api` si `/ws`
   inainte, `mount` ULTIMUL:

   ```python
   from fastapi import FastAPI, WebSocket
   from fastapi.staticfiles import StaticFiles

   app = FastAPI()
   # ... rutele API, toate sub /api (ex. @app.post("/api/comenzi")) ...
   # ... @app.websocket("/ws") ...
   app.mount("/", StaticFiles(directory="/home/casa/casa/interfata/out", html=True), name="interfata")
   ```

   Am verificat exact acest montaj: pagina, link-urile directe (`/remindere/`), WebSocket-ul,
   deblocarea cu PIN si comenzile merg pe aceeasi adresa, fara CORS si fara proxy.
3. Display-ul: Chromium in kiosk, pornit automat la login. Pe Raspberry Pi OS cu labwc
   (Bookworm/Trixie), in `~/.config/labwc/autostart` (de verificat pe placa voastra):

   ```bash
   chromium --kiosk --noerrdialogs --disable-infobars --check-for-update-interval=31536000 http://localhost:8000/ &
   ```

## Contractul cu backend-ul (Persoana 2)

### WebSocket `/ws`: ce trimite backend-ul

Un obiect JSON (sau o lista) pe mesaj, **exact** formatele existente:

| Mesaj | Sursa | Efect |
|---|---|---|
| `{"camera":"baie","t":23.4,"pir":1,...}` (fara `tip`) | Arduino, dupa CRC | valorile camerei; fara date 10 s -> gri |
| `{"tip":"sistem","curent":0,"baterie":78,"relee":"0-1-",...}` | Arduino | bannerul de baterie, starea releelor |
| `alerta`, `alerta_rezolvata`, `alerta_confirmata`, `stare_camera` | motorul (algoritm/) | culori, ecranul de urgenta, lista de alerte |
| `{"tip":"persoana","id":3,"nume":"Ion","camera":"baie"}` | viziune | eticheta persoanei se muta pe plan |
| `{"tip":"sonerie","identificat":"Ion"\|null}`, `necunoscut`, `cere_miscare_cap` | viziune | ecranul de sonerie |
| `{"tip":"raport_curent","mesaj":"Curentul a lipsit 7 minute..."}` | backend, dupa `LOG:CITESTE` | raportul de dupa pana de curent |

La conectare, backend-ul trimite starea completa (`motor.stare_camere()` + alertele active).

### API `/api/...`: ce cere interfata

| Ruta | Corp / raspuns | Cand |
|---|---|---|
| `POST /api/auth/pin` | `{"pin":"123456"}` -> `{"token","rol","nume","id"}` | deblocare |
| `POST /api/comenzi` | `{"comanda":"RELEU:2:ON"}` | comutatoare (backend-ul verifica rolul, trimite la Arduino) |
| `POST /api/alerte/{id}/confirma` | – | "Sunt bine" -> `motor.confirma(id)` |
| `POST /api/ajutor` | – | SOS / "Cheama ajutor" -> `motor.cere_ajutor()`; **fara PIN** |
| `GET/POST /api/remindere` | lista de remindere | pagina Remindere |
| `GET/POST /api/locatari`, `POST /api/locatari/{id}/sterge` | profiluri | pagina Persoane |
| `GET /api/jurnal` | `[{id,timp,cine,ce,rezultat,prev,hash}]` | pagina Jurnal (admin) |

Token-ul (antet `Authorization: Bearer ...`) sta doar in memoria paginii si se pierde la blocare.

Alte adrese (doar pentru dezvoltare): `.env.local` cu `NEXT_PUBLIC_WS_URL` /
`NEXT_PUBLIC_API_URL` (vezi `.env.example`).

## Paginile (taskbar-ul de sus)

| Pagina | Ce are | Cine o vede |
|---|---|---|
| **Acasa** | planul casei, cartonase, panoul lateral (stare, urmatorul reminder, cine e acasa, alerte) | toti; valorile doar dupa deblocare |
| **Remindere** | telefon: lista + adaugare (titlu, zi, ora, durata, cu sau fara alarma, "discret", dictare vocala). Pe localhost, `?telefon` in adresa arata varianta de telefon. Ecranul casei: doar citire, un calendar pe luna in centru; atingerea unei zile il muta la stanga, iar in dreapta apar activitatile zilei pe ore (0:00-23:59) | deblocat (ecranul: si in modul simplu) |
| **Alerte** | alertele active cu "Sunt bine" + istoricul sesiunii | toti; istoricul doar deblocat |
| **Dispozitive** | lumini, ventilator, apa (electrovalva), usa | deblocat (usa: locatar / admin) |
| **Persoane** | profiluri, categorii, date medicale (doar persoana insasi + admin), adaugare cu acord GDPR, "Sterge datele mele", "Usile casei" (cine a trecut prin ce usa) | locatar / admin |
| **Jurnal** | jurnalul de acces ca lant de hash-uri SHA-256 + "Verifica integritatea" | admin |

Filele arata numarul de alerte neconfirmate si de remindere scadente. Pe display-ul de 7"
apar doar iconitele.

**Butonul „Despre” (i) din bara de sus:** duce la `/prezentare/`, pagina de prezentare a proiectului, pe
telefon si pe ecranul casei. Fara bara de sus si dock, cu butonul INAPOI; casa ramane conectata, iar
urgentele, soneria si reminderele apar si peste ea. Pe ecranul casei, langa el e si codul QR spre aceeasi
pagina (adresa Tailscale, `/acces/adresa`; atingere = se mareste), ca vizitatorii sa o deschida pe telefon.
Pe telefon codul QR nu apare; in modul simplu nici pe ecran.

**Notificari pe telefon:** Setari -> „Notificari pe telefon” (doar pe telefon, cu PIN de locatar /
admin). Live: Web Push de la Pi (`public/sw.js`, `lib/notificari.ts`; vezi `docs/api.md`). In simulator le
face chiar pagina, cand Dome nu e in fata (alta fila / alta aplicatie): alerte de urgenta si atentie,
mesaje pe chat, remindere la ora lor. Merg doar pe https sau localhost; pe iPhone doar din aplicatia
adaugata pe ecranul principal (`public/manifest.json`).

**SOS:** butonul rosu de deasupra dock-ului, in dreapta jos, pe orice pagina, pe telefon si pe ecranul casei.

**Luminile** au o pauza de 3 s intre doua comutari (`lib/lumini.ts`, si pe backend: 429), ca sa nu
se arda becurile; comutatorul arata secundele ramase.

**Modul de asistenta automat** (doar pe ecranul casei): camerele si senzorii de la usi (si cele dintre
camere) spun cine e in ce camera. Daca toti cei ramasi acasa au dizabilitati (`acces_redus` sau
categoriile din `DIZABILITATI`), interfata trece singura pe modul simplu (dock limitat, text mare) si
arata banda "MOD ASISTENTA". Ecranul Acasa simplu arata si valorile de baza: temperatura din camera
persoanei, gaz, CO si aer, cu "Normal" / "Ridicat". In simulator: Setari > "Maria pleaca (Ion ramane singur)" / "Maria se
intoarce acasa".

**Administratia de pe telefon / laptop** cere cheia de acces generata pe ecranul casei (nu stick-ul);
sesiunea expira dupa 15 minute, iar adminul e deconectat singur la expirare sau cand iese din pagina.

**Usor pe Raspberry Pi:** animatiile folosesc doar `opacity` si `transform` (fara blur,
fara umbre animate), iar `prefers-reduced-motion` le opreste complet.

**Tema pixel:** colturi drepte peste tot, suprafete plate cu margine fina, un patrat mov in
coltul cartonaselor, fundal cu grila fina si dungi diagonale, etichete mici in Silkscreen (font pe
grila de pixeli), titluri si cifre in Space Grotesk, textul in Figtree. Logo-ul e o casa din pixeli.

**Teme (Setari):** luminoasa (fundal turcoaz deschis `e3f6f4`, cartonase albe, mov `6d28d9`),
intunecata (fundal mov inchis `140d26`, cartonase `21173d`, mov `8b5cf6`) sau automata
(intunecata intre 20:00 si 07:00), plus luminozitate 60-130%. Culorile de stare au acelasi
sens in ambele teme: turcoaz in regula, galben atentie, corai-rosu alerta / SOS.
Componentele folosesc doar numele din `app/globals.css` (bg-panou, text-scris, bg-ok...).
Textele sunt fara diacritice.

**Navigare:** dock-ul de jos (indicatorul aluneca sub pagina activa); paginile intra cu
slide in directia in care mergi; glisare stanga/dreapta pe ecran = pagina urmatoare/anterioara.

**Ecranul de pornire:** logo animat + numele aplicatiei; apare la `?pornire` (kiosk.sh, la
pornirea Pi-ului) si o data pe fereastra, nu la fiecare reincarcare.

## Inca de facut

Modul simplu, ecranul de veghe, tema luminoasa, camera live si deblocarea cu fata.
Remindere, persoane si jurnal merg in simulator; live au nevoie de rutele `/api` de mai sus.
