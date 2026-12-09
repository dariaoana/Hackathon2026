# Instalarea pe Raspberry Pi 4

## Watchdog: trei niveluri

| Ce se blochează | Cine observă | Ce face | În cât timp |
|---|---|---|---|
| backend-ul (bucla asyncio) | systemd (`WatchdogSec=30`) | repornește doar backend-ul | ~30 s |
| tot Pi-ul (kernel, systemd) | watchdog-ul hardware al Pi-ului | repornește placa | ~15 s |
| Pi-ul nu mai trimite HEARTBEAT (orice motiv) | Arduino, după ce backend-ul i-a trimis `WATCHDOG:ON` | taie curentul Pi-ului 10 s (releul 3) | 2 min (4 min după o pornire) |

Arduino renunță după 3 reporniri la rând fără niciun HEARTBEAT (e o defecțiune, nu un blocaj) și rămâne în modul autonom: alarmele de gaz/CO/flacără merg mai departe.
Repornirile făcute de Arduino apar în jurnalul de acces și pe display (`restart_pi`).

**Oprire planificată a Pi-ului** (mentenanță): întâi `POST /sistem/watchdog {"activ": false}` (admin), altfel Arduino îl repornește după 4 minute. La următoarea pornire, backend-ul îl pornește din nou (`WATCHDOG_PI=1` în `.env`).

## Pași

```bash
# 1. watchdog-ul hardware (pe Trixie, config.txt e în /boot/firmware/)
echo "dtparam=watchdog=on" | sudo tee -a /boot/firmware/config.txt
sudo mkdir -p /etc/systemd/system.conf.d
sudo cp deploy/watchdog.conf /etc/systemd/system.conf.d/

# 2. backend-ul ca serviciu (verifică User și căile din fișier)
sudo cp deploy/backend.service /etc/systemd/system/backend.service
sudo systemctl daemon-reload
sudo systemctl enable --now backend

# 3. după o repornire
sudo reboot
systemctl status backend                 # active (running)
systemctl show -p RuntimeWatchdogUSec    # 15s
journalctl -u backend -f                 # logurile
```

Test pentru watchdog-ul backend-ului: `sudo kill -STOP $(pidof -s uvicorn)` → după ~30 s systemd îl repornește (`journalctl -u backend` arată „Watchdog timeout”).
