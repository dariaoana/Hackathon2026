# Integrarea: algoritm și viziune ↔ backend

> **Pentru:** Ștefan (algoritmul) și Sebi (viziunea). **Scris de:** Daria.
> Descrie cum lucrează backend-ul de pe `develop` cu codul vostru. Schimbările se fac prin Pull Request.

```
                 ┌──────────────── Raspberry Pi ──────────────────────┐
 Arduino ──USB──▶│ BACKEND :8000 (Daria)                              │
  (CH340,        │   ├── importă algoritm/  (Ștefan)  ← cod Python    │
  /dev/ttyUSB0)  │   └── HTTP 127.0.0.1 ◀──────▶ VIZIUNE :8001 (Sebi) │◀── camera
                 └────────────────────────────────────────────────────┘
```

Singurul care deschide portul serial e **backend-ul**. Viziunea primește mesajele Arduino de la backend (`SURSA_ARDUINO=backend`).

---

## Partea 1: Ștefan, motorul de reguli

Contractul e chiar codul tău: `algoritm/README.md`. Backend-ul îl folosește așa:

```python
from algoritm import Config, MotorReguli
motor = MotorReguli(Config(), locatari=db.lista_locatari(), id_start=db.max_id_alerta() + 1)
```

| Când | Ce apelează backend-ul |
|---|---|
| mesaj de cameră de la Arduino (fără `tip`) | `analizeaza(mesaj)` |
| mesaj `tip: "sistem"` (curent, baterie) | `analizeaza(mesaj)` |
| `config`, `ack`, `pornire`, `log`, `log_sfarsit`, `config_gresita` | nu se trimit |
| o dată pe secundă | `tick()` |
| viziunea spune unde e cineva | `actualizeaza_persoana(id, camera)` |
| Arduino confirmă ușa deschisă | `eveniment_usa(True)` |
| cineva confirmă o alertă | `confirma(id, utilizator=nume)` |
| butonul „Cheamă ajutor” | `cere_ajutor(locatar_id=..., camera=...)` |
| adminul adaugă / șterge un locatar | `seteaza_locatari(...)` / `sterge_locatar(id)` |
| starea inițială pentru un display nou | `alerte_active()`, `stare_camere()`, `pozitii()` |

Ce face backend-ul cu lista întoarsă:

| `tip` | Ce face |
|---|---|
| `comanda` | trimite `cmd` la Arduino (cu ack și o retrimitere) |
| `alerta` | salvează în baza de date, trimite pe WebSocket; la `urgenta` cere viziunii un clip de 10 s |
| `alerta_rezolvata`, `alerta_confirmata` | marchează în baza de date, trimite pe WebSocket |
| `stare_camera` | trimite pe WebSocket (culoarea camerei pe plan) |
| `escaladare` | trimite pe WebSocket (Telegram: opțional, mai târziu) |

Niveluri: `info` / `atentie` / `urgenta`. Culori: `verde` / `galben` / `rosu` / `gri`.
Motorul folosește `threading.RLock` și `logging`; nu face I/O de rețea sau fișiere. E acceptat.

---

## Partea 2: Sebi, viziunea

Contractul e `docs/protocol_viziune.md`. Pe scurt, ce face backend-ul:

- Antetul `X-Cheie-Interna` cu valoarea `CHEIE_INTERNA` din `.env`, pe toate rutele `/intern/*`, în ambele sensuri. Backend-ul acceptă `/intern/viziune` doar de la 127.0.0.1.
- `JWT_SECRET` e comun: viziunea verifică token-urile pe care le face backend-ul.
- Adresa viziunii: `VIZIUNE_URL=http://127.0.0.1:8001`.

| Backend → viziune | Când |
|---|---|
| `POST /intern/arduino` | fiecare mesaj de cameră și `config` de la Arduino |
| `POST /intern/fete` | la pornire și după orice înrolare: toate fețele, `[{id, nume, embedding}]`, embedding = base64 din 128 × float32 |
| `DELETE /intern/fete/{id}` | când adminul șterge un locatar |
| `POST /intern/inrolare` | butonul „Înregistrează fața” (cu consimțământ); backend-ul criptează și salvează embedding-ul primit |
| `POST /intern/verifica` | `POST /auth/fata`; backend-ul cere `viu: true` |
| `POST /intern/alerta` | alertă de urgență: clipul de 10 s |
| `GET /intern/clipuri`, `POST /intern/mod` | din interfață, pentru admin |

Evenimentele de la viziune vin la `POST /intern/viziune`:

| `tip` | Ce face backend-ul |
|---|---|
| `identificare` | mută persoana pe plan; dacă `viu`, e locatar/admin, **are o dizabilitate** și `usa_fata` e pornit → `USA:DESCHIDE`; altfel refuz (ceilalți intră cu cartela sau PIN-ul). Totul în jurnalul de acces, cu motivul |
| `necunoscut` | jurnal („ușa rămâne închisă”) + WebSocket |
| `persoana` | `motor.actualizeaza_persoana` |
| `cerere_comanda` | doar `LUMINA:INTRARE:ON/OFF` e permis; orice altceva e refuzat și scris în jurnal |
| `camera_stare` | păstrat pentru display-urile noi + WebSocket |
| `sonerie`, `cere_miscare_cap`, `clip_salvat`, `miscare_camera` | WebSocket |

Video-ul (`/video/usa`, `/avatar/{id}`, `/clip/{id}`) trece prin backend: el verifică rolul utilizatorului și îi dă viziunii un token scurt.

---

## Partea 3: Arduino

Contractul e `docs/protocol_arduino_pi.md`. Ce face backend-ul:

- După deschiderea portului așteaptă 2 s (Arduino se resetează), apoi trimite `HEARTBEAT` la 5 s și cere `STARE`.
- Reconectează doar după 45 s de tăcere (pe baterie, Arduino trimite la 10 s sau 30 s).
- Fiecare comandă așteaptă ack-ul (`sursa: "pi"`) 1 s; fără el, o singură retrimitere.
- Cartela RFID (`tip: "rfid"`): backend-ul caută amprenta UID-ului, deschide ușa pentru locatar/admin, scrie în jurnal; 5 cartele necunoscute într-un minut blochează cititorul 2 minute.
- Master–slave: la fiecare `config` de la Arduino, backend-ul trimite `WATCHDOG:ON|OFF` și `SURSA:ON|OFF` (din `.env`: `WATCHDOG_PI`, `SURSA_PI`), doar pentru funcțiile pe care placa le are. Fără ordinul Pi-ului, Arduino nu acționează releul Pi-ului.
- Camere simulate (`CAMERE_SIMULATE` în `.env`, ex. `hol,living,baie,dormitor`): cât e montată doar bucătăria, backend-ul generează la 2 s valori pentru celelalte camere, din `simulator/casa.py`. Câmpurile pe care placa le măsoară deja în acea cameră (după `senzori` din `config`, ex. `pir@hol`) și `curent` rămân reale. Mesajele simulate merg la motor, în baza de date și pe WebSocket, dar **nu** la viziune.
- Watchdog: repornirile făcute de Arduino (`restart_pi` în jurnalul EEPROM) ajung în jurnalul de acces și pe display. Pe Pi mai sunt două niveluri: systemd (`WatchdogSec`) și watchdog-ul hardware (vezi `backend/deploy/README.md`).
- Pana de curent: `curent: 0` → scrie în baza de date și face checkpoint; luminile și releele rămân cum erau (Arduino doar semnalează, `PANA_DOAR_SEMNAL`). Interfața arată ecranul minimal cu bateria și reduce lumina. Opțional oprește Pi-ul controlat (`OPRIRE_LA_PANA=1`; implicit 0). La revenire sau la pornire: `LOG:CITESTE` → raport pe display → `LOG:STERGE`.
