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

## Camera de la usa (serviciul de viziune)

- Ruleaza ca serviciu al utilizatorului (fara sudo), pornit la login:
  `~/.config/systemd/user/casa-viziune.service` (copie: `deploy/casa-viziune.user.service`).
- `server_interfata.py` face puntea dintre pagina si viziune (`/viziune/*`): imaginea live,
  scanarea fetei, evenimentele. DOAR de pe ecranul Pi-ului; din retea raspunde 403.
- Fetele: `~/casa/viziune/date/fete.enc`, criptate cu `date/cheie.key` (chmod 600), doar pe Pi.

```bash
cd ~/casa/viziune && python3 -m venv --system-site-packages .venv
.venv/bin/pip install -r requirements.txt && .venv/bin/python descarca_modele.py
mkdir -p ~/.config/systemd/user && cp ~/casa/deploy/casa-viziune.user.service ~/.config/systemd/user/casa-viziune.service
systemctl --user daemon-reload && systemctl --user enable --now casa-viziune
# (unitatea are Nice=10: ecranul are prioritate la procesor; dupa ce o actualizati, la fel: cp + daemon-reload + restart)
journalctl --user -u casa-viziune -f      # ce face camera
```

## Acces cu amprenta de pe telefon (WebAuthn / passkey, prin Tailscale)

Amprenta NU paraseste telefonul: telefonul semneaza cu o cheie deblocata de amprenta, iar casa
pastreaza doar cheia PUBLICA, in `backend/data/casa.db`, tabelul `chei_biometrice`, legata de
locatar (`deploy/acces.py`). Browserul permite amprenta doar pe `https://` cu nume de domeniu,
de aceea pagina se deschide prin Tailscale.

Reguli: inregistrarea porneste doar de pe ecranul casei (cod QR, 5 minute, o singura data);
usa se deschide doar cu telefonul pe Wi-Fi-ul casei (conexiune Tailscale directa in reteaua
locala); amprenta obligatorie; 5 esecuri -> blocat 2 minute; jurnalul de acces al backend-ului.

1. Pe Pi (o singura data, cere parola):
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up --operator=fourtrace     # afiseaza un link: logati-va in contul Tailscale
   ```
2. In https://login.tailscale.com/admin/dns : MagicDNS si "HTTPS Certificates" -> Enable.
3. Pe Pi (fara sudo, datorita --operator):
   ```bash
   tailscale serve --bg 3000                  # https://casa-sigura.<tailnet>.ts.net -> interfata
   # aplicatia intreaga si pe telefon: API-ul si WebSocket-ul ajung la backend
   tailscale serve --bg --set-path /api http://127.0.0.1:8000/api
   tailscale serve --bg --set-path /ws  http://127.0.0.1:8000/ws
   tailscale serve status
   ```
   Pe telefon, datele casei apar dupa PIN (backend-ul cere token; ecranul Pi-ului nu).
   Interfata pentru Pi se compileaza cu:
   `NEXT_PUBLIC_API_URL=http://localhost:8000/api NEXT_PUBLIC_WS_URL=ws://localhost:8000/ws npx next build`
   (pe telefon, adresele localhost sunt inlocuite singure cu adresa https a casei).
4. Pe telefon: aplicatia Tailscale, acelasi cont.
5. Ecranul casei: Persoane -> persoana -> "Amprenta pe telefon" -> se scaneaza QR-ul cu telefonul
   -> "Inregistreaza" -> amprenta. Apoi, pe telefon: https://raspberrypi4.<tailnet>.ts.net/usa/
   -> "Deschide usa" (adaugati pagina pe ecranul principal al telefonului).
6. Notificari pe telefon (alerte, remindere, chat; fara Telegram / SMS). O data, pe Pi:
   ```bash
   cd ~/casa/backend && .venv/bin/python scripts/genereaza_vapid.py   # scrie VAPID_PRIVAT in .env
   sudo systemctl restart backend
   ```
   Pi-ul are nevoie de internet: notificarea trece, criptata, prin serviciul telefonului (Google / Apple).
   Pe fiecare telefon: deschideti adresa https Tailscale, deblocati cu PIN-ul (locatar sau admin),
   Setari -> „Notificari pe telefon” -> Activeaza -> Permite -> „Trimite un test”.
   iPhone: intai Partajare -> „Adauga pe ecranul principal” (iOS 16.4+) si deschideti Dome de acolo.

## Instalare (o singura data)

```bash
sudo cp ~/casa/deploy/casa-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now casa-arduino-fals casa-interfata casa-backend
chmod +x ~/casa/deploy/kiosk.sh
mkdir -p ~/.config/autostart
printf '[Desktop Entry]\nType=Application\nName=Casa Sigura (kiosk)\nExec=/home/fourtrace/casa/deploy/kiosk.sh\n' > ~/.config/autostart/casa-kiosk.desktop
```

## Watchdog (repornire automata cand ceva se blocheaza)

| Ce | Cum | Se reporneste |
|---|---|---|
| backend | `Type=notify`, `WatchdogSec=30`: bucla asyncio anunta systemd la 1 s (`app/systemd.py`) | backend-ul, dupa 30 s blocat |
| interfata | `server_interfata.py` isi cere singur pagina la 5 s si anunta systemd doar daca a raspuns | serverul interfetei, dupa 30 s |
| camera | timer-ul `casa-paznic-camera` (30 s): `/stare` fara imagini de 2 ori la rand (`paznic_camera.py`) | serviciul de viziune; cel mult 4 ori pe ora (apoi: cablul camerei) |
| tot Pi-ul | watchdog-ul hardware (`casa-watchdog.conf`: `RuntimeWatchdogSec=15s`) | Pi-ul, daca sistemul ingheata 15 s |

Instalare, o singura data (cere sudo: serviciile, watchdog-ul hardware si regula Wi-Fi):
```bash
sudo ~/casa/deploy/instaleaza_watchdog.sh
```
Paznicul camerei e al utilizatorului (fara sudo):
```bash
cp ~/casa/deploy/casa-paznic-camera.user.service ~/.config/systemd/user/casa-paznic-camera.service
cp ~/casa/deploy/casa-paznic-camera.user.timer   ~/.config/systemd/user/casa-paznic-camera.timer
systemctl --user daemon-reload && systemctl --user enable --now casa-paznic-camera.timer
journalctl --user -u casa-paznic-camera -f        # ce a facut
```
Watchdog-ul Arduino -> Pi (releul 3) cere releul Pi/display montat; acum e montat doar releul bateriei.

## Comenzi utile

```bash
systemctl status casa-backend            # merge? (q iese)
journalctl -u casa-backend -f            # jurnalul backend-ului in timp real
sudo systemctl restart casa-backend      # dupa ce schimbi codul sau backend/.env
pkill -f "chromium.*casa-kios[k]"        # inchide pagina de pe ecran
```

## Pana de curent: ecranul de standby si interfata de urgenta (placa ESP)

La pana, ecranul casei trece singur pe `/urgenta/standby` (ora + bateria, pagina de pe placa
ESP, data mai departe de `server_interfata.py`), cu lumina display-ului redusa. Telefonul
trece pe `/urgenta/`. Detalii: `arduino/README.md`, "Pana de curent".

Variabile (in `casa-interfata.service`, optional):
- `ESP_URL` - adresele placii, in ordine (implicit `http://casa-urgenta.local,http://192.168.4.1`)
- `LUMINA_REDUSA` - lumina display-ului la pana, din maxim (implicit `0.15`)

**Lumina display-ului** (`/sys/class/backlight/*/brightness`) cere drepturi de scriere pentru
grupul `video` (utilizatorul `fourtrace` e deja in el):

```bash
echo 'SUBSYSTEM=="backlight", RUN+="/bin/chgrp video /sys/class/backlight/%k/brightness", RUN+="/bin/chmod g+w /sys/class/backlight/%k/brightness"' \
  | sudo tee /etc/udev/rules.d/99-casa-lumina.rules
sudo udevadm control --reload && sudo udevadm trigger --subsystem-match=backlight
curl -s -X POST -d '{"mod":"redus"}' http://127.0.0.1:3000/__lumina    # {"ok": true}; inapoi: "normal"
```

**Fara router** (fara UPS, routerul cade odata cu curentul): Pi-ul trebuie sa se poata lega
singur la reteaua placii, ca ecranul sa ajunga la pagina de standby. Parola: `AP_PAROLA` din
`arduino/casa_esp/secrets.h`. Prioritate mica: Wi-Fi-ul casei ramane preferat.

```bash
sudo nmcli connection add type wifi ifname wlan0 con-name casa-urgenta ssid CasaSigura-Urgenta \
  wifi-sec.key-mgmt wpa-psk wifi-sec.psk '<AP_PAROLA>' connection.autoconnect yes connection.autoconnect-priority -10
```

Fara internet, Tailscale nu merge: telefonul din afara casei nu mai ajunge la Pi. Local, pe
Wi-Fi-ul casei sau in `CasaSigura-Urgenta`, pagina placii merge direct (http://192.168.4.1).

`.env` din backend: `OPRIRE_LA_PANA=0` (cu `PANA_DOAR_SEMNAL` din firmware Pi-ul ramane pornit si
arata ecranul minimal cu bateria). Pentru oprirea controlata de altadata: `OPRIRE_LA_PANA=1`,
`OPRIRE_BATERIE_PCT=55`, `OPRIRE_DUPA_S=480`.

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
