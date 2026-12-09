# backend/: Daria

FastAPI + SQLite criptat + securitate. Legătura dintre toate părțile.

## Stare

| Pas | Ce | Stare |
|---|---|---|
| 1 | Schelet, configurare `.env`, `genereaza_chei.py` | ✅ |
| 2 | Arduino fals + simulator WebSocket (`simulator/`) | ✅ |
| 3 | Cititor serial: CRC, seq, reconectare (`app/serial_arduino.py`) | ✅ |
| - | Contractele `docs/api.md`, `docs/integrare.md` | ✅ |
| 4 | Baza de date (2.4), WAL (2.5), criptare Fernet (2.11) | ⏳ următorul |
| 5 | API REST + WebSocket (2.6, 2.7) | |
| 6 | Securitate: Argon2, JWT, RBAC, blocare, slowapi, jurnal cu lanț de hash-uri (2.9–2.12, 2.15) | |
| 7 | Pana de curent (2.16, 2.17) | |
| 8 | Pi: setup, ufw, Tailscale, systemd, backup (2.2, 2.14, 2.19–2.21) | |

## Comenzi

```powershell
.venv\Scripts\activate
python -m pytest -q                           # testele merg fără .env
python -m simulator.arduino_fals              # Arduino fals pe socket://localhost:7000
uvicorn app.main:app --reload                 # backend pe :8000; /diagnostic/serial
```

## Reguli

- Backend-ul implementează **exact** `docs/api.md` și `docs/integrare.md`. Orice abatere se trece întâi în document.
- Răspunsurile ❓ de la colegi (tracking, categorii, butonul soneriei, CRC) se trec în `docs/`, apoi se adaptează codul.
- Codul lui Ștefan (`algoritm/`) e doar importat. Nu-l modifica de aici.
