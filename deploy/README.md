# Pornirea automata pe Raspberry Pi

La pornirea Pi-ului, fara nicio comanda:

1. **systemd** porneste serviciile (si le reporneste daca se opresc):
   - `casa-backend` - FastAPI pe portul 8000 (citeste Arduino-ul, baza de date, motorul)
   - `casa-interfata` - fisierele din `interfata/out` pe portul 3000
   - `casa-arduino-fals` - Arduino SIMULAT; doar cat placa reala nu e legata
2. Pi-ul se logheaza singur (autologin `fourtrace`), iar `kiosk.sh` (din
   `~/.config/autostart/casa-kiosk.desktop`) asteapta serverul si deschide Chromium
   pe tot ecranul. Fara F11, fara tastatura.

Fisierele presupun utilizatorul `fourtrace` si proiectul in `/home/fourtrace/casa`.

## Instalare (o singura data)

```bash
sudo cp ~/casa/deploy/casa-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now casa-arduino-fals casa-interfata casa-backend
chmod +x ~/casa/deploy/kiosk.sh
mkdir -p ~/.config/autostart
printf '[Desktop Entry]\nType=Application\nName=Casa Sigura (kiosk)\nExec=/home/fourtrace/casa/deploy/kiosk.sh\n' > ~/.config/autostart/casa-kiosk.desktop
```

## Comenzi utile

```bash
systemctl status casa-backend            # merge? (q iese)
journalctl -u casa-backend -f            # jurnalul backend-ului in timp real
sudo systemctl restart casa-backend      # dupa ce schimbi codul sau backend/.env
pkill -f "chromium.*casa-kios[k]"        # inchide pagina de pe ecran
```

## Iesirea din interfata (kiosk)

- **TEMPORAR, pentru teste:** o atingere pe logo-ul din stanga sus inchide interfata
  (`server_interfata.py`, doar de pe Pi). La final: `LOGO_IESE_IN_OS = false` in
  `interfata/components/Taskbar.tsx` si `IESIRE_KIOSK=0` in `casa-interfata.service`.
- **Cu tastatura:** `Alt+F4` inchide interfata si ramane desktop-ul.
- **Fara tastatura (din SSH):** `~/casa/deploy/iesi.sh`
- **Inapoi in interfata:** dublu-clic pe iconita **Casa Sigura** de pe desktop, sau
  `~/casa/deploy/ecran.sh` din SSH. La urmatoarea pornire a Pi-ului se deschide oricum singura.

Serviciile (backend, interfata) raman pornite cand inchideti doar pagina.

## Cand legati Arduino-ul real

```bash
sudo systemctl disable --now casa-arduino-fals
# in ~/casa/backend/.env:  SURSA_DATE=serial  si  SERIAL_URL=/dev/ttyUSB0   (ls /dev/ttyUSB*)
sudo systemctl restart casa-backend
```

## Cand interfata e legata de backend (plan, punctul 5.1)

In `kiosk.sh` schimbati `URL="http://localhost:3000/?simulator"` in adresa backend-ului
(ex. `http://localhost:8000/`), iar `casa-interfata` nu mai e necesar
(`sudo systemctl disable --now casa-interfata`).
