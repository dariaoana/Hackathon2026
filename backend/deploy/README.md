# Instalarea pe Raspberry Pi 4

## Watchdog: trei niveluri

| Ce se blocheaza | Cine observa | Ce face | In cat timp |
|---|---|---|---|
| backend-ul (bucla asyncio) | systemd (`WatchdogSec=30`) | reporneste doar backend-ul | ~30 s |
| tot Pi-ul (kernel, systemd) | watchdog-ul hardware al Pi-ului | reporneste placa | ~15 s |
| Pi-ul nu mai trimite HEARTBEAT (orice motiv) | Arduino, dupa ce backend-ul i-a trimis `WATCHDOG:ON` | taie curentul Pi-ului 10 s (releul 3) | 2 min (4 min dupa o pornire) |

Arduino renunta dupa 3 reporniri la rand fara niciun HEARTBEAT (e o defectiune, nu un blocaj) si ramane in modul autonom: alarmele de gaz/CO/flacara merg mai departe.
Repornirile facute de Arduino apar in jurnalul de acces si pe display (`restart_pi`).

**Oprire planificata a Pi-ului** (mentenanta): intai `POST /sistem/watchdog {"activ": false}` (admin), altfel Arduino il reporneste dupa 4 minute. La urmatoarea pornire, backend-ul il porneste din nou (`WATCHDOG_PI=1` in `.env`).

## Pasi

```bash
# 1. watchdog-ul hardware (pe Trixie, config.txt e in /boot/firmware/)
echo "dtparam=watchdog=on" | sudo tee -a /boot/firmware/config.txt
sudo mkdir -p /etc/systemd/system.conf.d
sudo cp deploy/watchdog.conf /etc/systemd/system.conf.d/

# 2. backend-ul ca serviciu (verifica User si caile din fisier)
sudo cp deploy/backend.service /etc/systemd/system/backend.service
sudo systemctl daemon-reload
sudo systemctl enable --now backend

# 3. dupa o repornire
sudo reboot
systemctl status backend                 # active (running)
systemctl show -p RuntimeWatchdogUSec    # 15s
journalctl -u backend -f                 # logurile
```

Test pentru watchdog-ul backend-ului: `sudo kill -STOP $(pidof -s uvicorn)` → dupa ~30 s systemd il reporneste (`journalctl -u backend` arata „Watchdog timeout”).
