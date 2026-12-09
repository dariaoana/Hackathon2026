# Interfața – Casa Sigură (Persoana 5)

Display-ul de 7" din casă (800×480, kiosk) și telefonul locatarilor. Next.js 15 + Tailwind 4,
stilul din template-ul „Casa” (paleta închisă `#222831` / `#393E46` / `#FFD369`).

```bash
cd interfata
npm install
npm run dev            # http://localhost:3000, pornește cu SIMULATORUL încorporat
npm run build && npm start   # pe Pi (ascultă pe 0.0.0.0:3000)
```

Fără `.env.local`, interfața merge singură cu simulatorul (fără Arduino, fără Pi).
Butonul **Test** (dreapta jos) rulează scenariile: sonerie, cădere în baie, gaz,
senzor defect, pană de curent, scenariul complet. PIN-uri în simulator:
`123456` Ion (locatar), `000000` administrator, `111111` vizitator.

**Planul B:** apăsare lungă (3 s) pe logo → trece pe simulator și pornește scenariul complet,
chiar dacă sistemul real nu merge.

## Legătura cu backend-ul (Persoana 2)

`.env.local` (vezi `.env.example`):

| Variabilă | Ce e |
|---|---|
| `NEXT_PUBLIC_WS_URL` | WebSocket-ul backend-ului, ex. `wss://casa.local:8443/ws` |
| `PI_API_URL` | API-ul backend-ului; folosit doar de serverul Next (proxy în `app/api/[...cale]`) |

### Ce trebuie să trimită backend-ul pe WebSocket

Un obiect JSON (sau o listă) pe mesaj, **exact** formatele existente:

| Mesaj | Sursa | Efect |
|---|---|---|
| `{"camera":"baie","t":23.4,"pir":1,...}` (fără `tip`) | Arduino, după CRC | valorile camerei; fără date 10 s → gri |
| `{"tip":"sistem","curent":0,"baterie":78,"relee":"0-1-",...}` | Arduino | bannerul de baterie, starea releelor |
| `alerta`, `alerta_rezolvata`, `alerta_confirmata`, `stare_camera` | motorul (algoritm/) | culori, ecranul de urgență, lista de alerte |
| `{"tip":"persoana","id":3,"nume":"Ion","camera":"baie"}` | viziune | eticheta persoanei se mută pe plan |
| `{"tip":"sonerie","identificat":"Ion"\|null}`, `necunoscut`, `cere_miscare_cap` | viziune | ecranul de sonerie |
| `{"tip":"raport_curent","mesaj":"Curentul a lipsit 7 minute..."}` | backend, după `LOG:CITESTE` | raportul de după pana de curent |

La conectare, backend-ul trimite starea completă (`motor.stare_camere()` + alertele active).

### Ce cere interfața (POST, prin proxy-ul `/api/...`)

| Rută backend | Corp | Când |
|---|---|---|
| `/auth/pin` | `{"pin":"123456"}` → `{"token","rol","nume"}` | deblocare |
| `/comenzi` | `{"comanda":"RELEU:2:ON"}` | comutatoare (backend-ul verifică rolul și trimite la Arduino) |
| `/alerte/{id}/confirma` | – | „Sunt bine” → `motor.confirma(id)` |
| `/ajutor` | – | SOS / „Cheamă ajutor” → `motor.cere_ajutor()`; **fără PIN** |

Token-ul stă doar în memoria paginii (nu în `localStorage`) și se pierde la blocare.

## Ce e implementat

- planul cu cele 5 camere, culori verde / ocru / roșu / gri, persoanele care „alunecă”;
- detaliile camerei: valori, grafic pe ultima oră, ultima mișcare, lumini, ventilator, ușă;
- alerte: ecran roșu cu instrucțiuni și „Sunt bine” / „Cheamă ajutor”, citire cu voce
  repetată la 20 s, clipire pentru deficiențe de auz, mesaj scurt pentru „atenție”, pe rând;
- SOS cu numărătoare de 5 s; sonerie cu identificare și „Deschide ușa”;
- PIN de 6 cifre cu tastatură amestecată, roluri, blocare automată la 2 minute;
- banner de pană de curent + raport la revenire; banner „Conexiunea s-a pierdut” cu reconectare.

## Încă de făcut

Remindere, profiluri/persoane, jurnalul de acces, modul simplu, ecranul de veghe, tema
luminoasă, camera live în detaliile camerei și deblocarea cu fața. Au nevoie de rutele
backend-ului, care nu există încă.
