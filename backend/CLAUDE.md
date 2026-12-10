# backend/: Daria

FastAPI + SQLite criptat + securitate. Legatura dintre toate partile.

## Stare

| Pas | Ce | Stare |
|---|---|---|
| 1 | Schelet, configurare `.env`, `genereaza_chei.py` | ✅ |
| 2 | Arduino fals + simulator WebSocket (`simulator/`) | ✅ |
| 3 | Cititor serial: CRC, seq, reconectare (`app/serial_arduino.py`) | ✅ |
| - | Contractele `docs/api.md`, `docs/integrare.md` | ✅ |
| 4 | Baza de date (2.4), WAL (2.5), criptare Fernet (2.11) (`app/db.py`) | ✅ |
| 5 | API REST + WebSocket (2.6, 2.7) cu motorul lui Stefan (`app/main.py`, `app/nucleu.py`) | ✅ |
| 6 | Securitate: Argon2, JWT, RBAC, blocare, slowapi, jurnal cu lant, antete (2.9–2.12, 2.15) | ✅ (HTTPS 2.13 la pasul 8) |
| 7 | Pana de curent (2.16, 2.17) | ✅ |
| - | Integrare cu firmware-ul real, viziunea si motorul (`docs/probleme_backend.txt` 1–7) | ✅ |
| - | Cartela RFID (acces la usa) si watchdog pentru Pi (Arduino + systemd, `deploy/`) | ✅ |
| - | Cheia fizica: TOATE datele criptate (X25519 + AES-256-GCM), cheia pe stick USB; telefonul vede doar starea (`app/seif.py`, `app/stick.py`, `docs/securitate.md`) | ✅ |
| - | Stick pierdut: parola de recuperare (Argon2id), cheie noua pentru casa, scriere pe stick nou; pagina Administratie, doar pe ecran (`/admin/*`, `tests/test_recuperare.py`) | ✅ |
| 8 | Pi: setup, ufw, Tailscale, systemd, backup (2.2, 2.14, 2.19–2.21) | partial: `deploy/backend.service`, `deploy/watchdog.conf` |

## Comenzi

```powershell
.venv\Scripts\activate
python -m pytest -q                           # testele merg fara .env
python -m simulator.arduino_fals              # Arduino fals pe socket://localhost:7000
python scripts/adauga_locatar.py --demo       # Ion (PIN 111111) + Maria admin (PIN 222222)
uvicorn app.main:app --reload                 # backend pe :8000; documentatie: /docs
python -m algoritm.teste_securitate_api --url http://127.0.0.1:8000 --cheie-jwt <JWT_SECRET>   # din radacina
```

## Reguli

- Backend-ul implementeaza **exact** `docs/protocol_arduino_pi.md` (Arduino), `docs/protocol_viziune.md` (viziunea), `docs/api.md` (interfata). Orice abatere se trece intai in document.
- `docs/integrare.md` descrie cum leaga backend-ul totul; se actualizeaza odata cu codul.
- Codul lui Stefan (`algoritm/`) e doar importat. Nu-l modifica de aici.
