# Integrarea: algoritm si viziune ↔ backend

> **Pentru:** Stefan (algoritmul) si Sebi (viziunea). **Scris de:** Daria.
> Descrie cum lucreaza backend-ul de pe `develop` cu codul vostru. Schimbarile se fac prin Pull Request.

```
                 ┌──────────────── Raspberry Pi ──────────────────────┐
 Arduino ──USB──▶│ BACKEND :8000 (Daria)                              │
  (CH340,        │   ├── importa algoritm/  (Stefan)  ← cod Python    │
  /dev/ttyUSB0)  │   └── HTTP 127.0.0.1 ◀──────▶ VIZIUNE :8001 (Sebi) │◀── camera
                 └────────────────────────────────────────────────────┘
```

Singurul care deschide portul serial e **backend-ul**. Viziunea primeste mesajele Arduino de la backend (`SURSA_ARDUINO=backend`).

---

## Partea 1: Stefan, motorul de reguli

Contractul e chiar codul tau: `algoritm/README.md`. Backend-ul il foloseste asa:

```python
from algoritm import Config, MotorReguli
motor = MotorReguli(Config(), locatari=db.lista_locatari(), id_start=db.max_id_alerta() + 1)
```

| Cand | Ce apeleaza backend-ul |
|---|---|
| mesaj de camera de la Arduino (fara `tip`) | `analizeaza(mesaj)` |
| mesaj `tip: "sistem"` (curent, baterie) | `analizeaza(mesaj)` |
| `config`, `ack`, `pornire`, `log`, `log_sfarsit`, `config_gresita` | nu se trimit |
| o data pe secunda | `tick()` |
| viziunea spune unde e cineva | `actualizeaza_persoana(id, camera)` |
| Arduino confirma usa deschisa | `eveniment_usa(True)` |
| cineva confirma o alerta | `confirma(id, utilizator=nume)` |
| butonul „Cheama ajutor” | `cere_ajutor(locatar_id=..., camera=...)` |
| adminul adauga / sterge un locatar | `seteaza_locatari(...)` / `sterge_locatar(id)` |
| starea initiala pentru un display nou | `alerte_active()`, `stare_camere()`, `pozitii()` |

Ce face backend-ul cu lista intoarsa:

| `tip` | Ce face |
|---|---|
| `comanda` | trimite `cmd` la Arduino (cu ack si o retrimitere) |
| `alerta` | salveaza in baza de date, trimite pe WebSocket; la `urgenta` cere viziunii un clip de 10 s |
| `alerta_rezolvata`, `alerta_confirmata` | marcheaza in baza de date, trimite pe WebSocket |
| `stare_camera` | trimite pe WebSocket (culoarea camerei pe plan) |
| `escaladare` | trimite pe WebSocket (Telegram: optional, mai tarziu) |

Niveluri: `info` / `atentie` / `urgenta`. Culori: `verde` / `galben` / `rosu` / `gri`.
Motorul foloseste `threading.RLock` si `logging`; nu face I/O de retea sau fisiere. E acceptat.

---

## Partea 2: Sebi, viziunea

Contractul e `docs/protocol_viziune.md`. Pe scurt, ce face backend-ul:

- Antetul `X-Cheie-Interna` cu valoarea `CHEIE_INTERNA` din `.env`, pe toate rutele `/intern/*`, in ambele sensuri. Backend-ul accepta `/intern/viziune` doar de la 127.0.0.1.
- `JWT_SECRET` e comun: viziunea verifica token-urile pe care le face backend-ul.
- Adresa viziunii: `VIZIUNE_URL=http://127.0.0.1:8001`.

| Backend → viziune | Cand |
|---|---|
| `POST /intern/arduino` | fiecare mesaj de camera si `config` de la Arduino |
| `POST /intern/fete` | la pornire si dupa orice inrolare: toate fetele, `[{id, nume, embedding}]`, embedding = base64 din 128 × float32 |
| `DELETE /intern/fete/{id}` | cand adminul sterge un locatar |
| `POST /intern/inrolare` | butonul „Inregistreaza fata” (cu consimtamant); backend-ul cripteaza si salveaza embedding-ul primit |
| `POST /intern/verifica` | `POST /auth/fata`; backend-ul cere `viu: true` |
| `POST /intern/alerta` | alerta de urgenta: clipul de 10 s |
| `GET /intern/clipuri`, `POST /intern/mod` | din interfata, pentru admin |

Evenimentele de la viziune vin la `POST /intern/viziune`:

| `tip` | Ce face backend-ul |
|---|---|
| `identificare` | muta persoana pe plan; daca `viu`, e locatar/admin, **are o dizabilitate** si `usa_fata` e pornit → `USA:DESCHIDE`; altfel refuz (ceilalti intra cu cartela sau PIN-ul). Totul in jurnalul de acces, cu motivul |
| `necunoscut` | jurnal („usa ramane inchisa”) + WebSocket |
| `persoana` | `motor.actualizeaza_persoana` |
| `cerere_comanda` | doar `LUMINA:INTRARE:ON/OFF` e permis; orice altceva e refuzat si scris in jurnal |
| `camera_stare` | pastrat pentru display-urile noi + WebSocket |
| `sonerie`, `cere_miscare_cap`, `clip_salvat`, `miscare_camera` | WebSocket |

Video-ul (`/video/usa`, `/avatar/{id}`, `/clip/{id}`) trece prin backend: el verifica rolul utilizatorului si ii da viziunii un token scurt.

---

## Partea 3: Arduino

Contractul e `docs/protocol_arduino_pi.md`. Ce face backend-ul:

- Dupa deschiderea portului asteapta 2 s (Arduino se reseteaza), apoi trimite `HEARTBEAT` la 5 s si cere `STARE`.
- Reconecteaza doar dupa 45 s de tacere (pe baterie, Arduino trimite la 10 s sau 30 s).
- Fiecare comanda asteapta ack-ul (`sursa: "pi"`) 1 s; fara el, o singura retrimitere.
- Cartela RFID (`tip: "rfid"`): backend-ul cauta amprenta UID-ului, deschide usa pentru locatar/admin, scrie in jurnal; 5 cartele necunoscute intr-un minut blocheaza cititorul 2 minute.
- Master–slave: la fiecare `config` de la Arduino, backend-ul trimite `WATCHDOG:ON|OFF` si `SURSA:ON|OFF` (din `.env`: `WATCHDOG_PI`, `SURSA_PI`), doar pentru functiile pe care placa le are. Fara ordinul Pi-ului, Arduino nu actioneaza releul Pi-ului.
- Camere simulate (`CAMERE_SIMULATE` in `.env`, ex. `hol,living,baie,dormitor`): cat e montata doar bucataria, backend-ul genereaza la 2 s valori pentru celelalte camere, din `simulator/casa.py`. Campurile pe care placa le masoara deja in acea camera (dupa `senzori` din `config`, ex. `pir@hol`) si `curent` raman reale. Mesajele simulate merg la motor, in baza de date si pe WebSocket, dar **nu** la viziune.
- Watchdog: repornirile facute de Arduino (`restart_pi` in jurnalul EEPROM) ajung in jurnalul de acces si pe display. Pe Pi mai sunt doua niveluri: systemd (`WatchdogSec`) si watchdog-ul hardware (vezi `backend/deploy/README.md`).
- Pana de curent: `curent: 0` → scrie in baza de date si face checkpoint; luminile si releele raman cum erau (Arduino doar semnaleaza, `PANA_DOAR_SEMNAL`). Interfata arata ecranul minimal cu bateria si reduce lumina. Optional opreste Pi-ul controlat (`OPRIRE_LA_PANA=1`; implicit 0). La revenire sau la pornire: `LOG:CITESTE` → raport pe display → `LOG:STERGE`.
