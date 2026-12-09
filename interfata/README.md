# Interfata – Casa Sigura (Persoana 5)

Display-ul de 7" din casa (800×480, kiosk) si telefonul locatarilor. Next.js 15 + Tailwind 4,
stilul din template-ul "Casa" (paleta inchisa `#222831` / `#393E46` / `#FFD369`).

```bash
cd interfata
npm install
npm run dev            # http://localhost:3000, porneste cu SIMULATORUL incorporat
npm run build && npm start   # pe Pi (asculta pe 0.0.0.0:3000)
```

Fara `.env.local`, interfata merge singura cu simulatorul (fara Arduino, fara Pi).
Butonul **Test** (dreapta jos) ruleaza scenariile: sonerie, cadere in baie, gaz,
senzor defect, pana de curent, scenariul complet. PIN-uri in simulator:
`123456` Ion (locatar), `000000` administrator, `111111` vizitator.

**Planul B:** apasare lunga (3 s) pe logo → trece pe simulator si porneste scenariul complet,
chiar daca sistemul real nu merge.

## Legatura cu backend-ul (Persoana 2)

`.env.local` (vezi `.env.example`):

| Variabila | Ce e |
|---|---|
| `NEXT_PUBLIC_WS_URL` | WebSocket-ul backend-ului, ex. `wss://casa.local:8443/ws` |
| `PI_API_URL` | API-ul backend-ului; folosit doar de serverul Next (proxy in `app/api/[...cale]`) |

### Ce trebuie sa trimita backend-ul pe WebSocket

Un obiect JSON (sau o lista) pe mesaj, **exact** formatele existente:

| Mesaj | Sursa | Efect |
|---|---|---|
| `{"camera":"baie","t":23.4,"pir":1,...}` (fara `tip`) | Arduino, dupa CRC | valorile camerei; fara date 10 s → gri |
| `{"tip":"sistem","curent":0,"baterie":78,"relee":"0-1-",...}` | Arduino | bannerul de baterie, starea releelor |
| `alerta`, `alerta_rezolvata`, `alerta_confirmata`, `stare_camera` | motorul (algoritm/) | culori, ecranul de urgenta, lista de alerte |
| `{"tip":"persoana","id":3,"nume":"Ion","camera":"baie"}` | viziune | eticheta persoanei se muta pe plan |
| `{"tip":"sonerie","identificat":"Ion"\|null}`, `necunoscut`, `cere_miscare_cap` | viziune | ecranul de sonerie |
| `{"tip":"raport_curent","mesaj":"Curentul a lipsit 7 minute..."}` | backend, dupa `LOG:CITESTE` | raportul de dupa pana de curent |

La conectare, backend-ul trimite starea completa (`motor.stare_camere()` + alertele active).

### Ce cere interfata (POST, prin proxy-ul `/api/...`)

| Ruta backend | Corp | Cand |
|---|---|---|
| `/auth/pin` | `{"pin":"123456"}` → `{"token","rol","nume"}` | deblocare |
| `/comenzi` | `{"comanda":"RELEU:2:ON"}` | comutatoare (backend-ul verifica rolul si trimite la Arduino) |
| `/alerte/{id}/confirma` | – | "Sunt bine" → `motor.confirma(id)` |
| `/ajutor` | – | SOS / "Cheama ajutor" → `motor.cere_ajutor()`; **fara PIN** |

Token-ul sta doar in memoria paginii (nu in `localStorage`) si se pierde la blocare.

## Paginile (taskbar-ul de sus)

| Pagina | Ce are | Cine o vede |
|---|---|---|
| **Acasa** | planul casei, cartonase, panoul lateral (stare, urmatorul reminder, cine e acasa, alerte) | toti; valorile doar dupa deblocare |
| **Remindere** | to-do + remindere cu ora (azi / maine / zilnic), "discret", dictare vocala | deblocat |
| **Alerte** | alertele active cu "Sunt bine" + istoricul sesiunii | toti; istoricul doar deblocat |
| **Dispozitive** | lumini, ventilator, apa (electrovalva), usa | deblocat (usa: locatar / admin) |
| **Persoane** | profiluri, categorii, date medicale (doar persoana insasi + admin), adaugare cu acord GDPR, "Sterge datele mele" | locatar / admin |
| **Jurnal** | jurnalul de acces ca lant de hash-uri SHA-256 + "Verifica integritatea" | admin |

Filele arata numarul de alerte neconfirmate si de remindere scadente. Pe display-ul de 7"
apar doar iconitele.

**Usor pe Raspberry Pi:** animatiile folosesc doar `opacity` si `transform` (fara blur,
fara umbre animate), iar `prefers-reduced-motion` le opreste complet.

**Paleta:** `#252422` fond, `#403d39` panouri, `#fffcf2` text, `#ccc5b9` secundar,
`#eb5e28` alerta / SOS; salvie `#a4ac86` = in regula, tan `#a68a64` = atentie
(vezi `app/globals.css`). Textele sunt fara diacritice.

## Ce e implementat

- planul cu cele 5 camere, culori verde / ocru / rosu / gri, persoanele care "aluneca";
- detaliile camerei: valori, grafic pe ultima ora, ultima miscare, lumini, ventilator, usa;
- alerte: ecran rosu cu instructiuni si "Sunt bine" / "Cheama ajutor", citire cu voce
  repetata la 20 s, clipire pentru deficiente de auz, mesaj scurt pentru "atentie", pe rand;
- SOS cu numaratoare de 5 s; sonerie cu identificare si "Deschide usa";
- PIN de 6 cifre cu tastatura amestecata, roluri, blocare automata la 2 minute;
- banner de pana de curent + raport la revenire; banner "Conexiunea s-a pierdut" cu reconectare.

## Inca de facut

Modul simplu, ecranul de veghe, tema luminoasa, camera live si deblocarea cu fata.
Remindere, persoane si jurnal merg in simulator; live au nevoie de rutele backend-ului
`GET/POST /remindere`, `GET/POST /locatari`, `POST /locatari/{id}/sterge`, `GET /jurnal`.
