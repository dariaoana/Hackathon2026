# Arduino - Persoana 1

Placa: **Arduino Mega 2560 + ESP8266 (ESP-12S)** pe aceeași placă.

```
arduino/casa_arduino/   firmware-ul Mega: senzori, alarmă locală, relee, jurnal
    config.h            TABELUL DE SENZORI + pini, praguri, timpi (tot ce se reglează)
arduino/casa_esp/       firmware-ul ESP8266: pagina web de urgență
    secrets.h           parola Wi-Fi și parola paginii (NU se urcă pe GitHub)
arduino/test_serial.py  tester: verifică CRC/seq, trimite HEARTBEAT
docs/pini.txt           pini, comutatoare DIP, cablaj, LED de stare
docs/protocol_arduino_pi.md   ce trimite / primește Arduino (îl dai Persoanei 2)
```

## Ce face fiecare parte

| Când | Ce merge |
|---|---|
| Totul funcționează | Mega → Pi: date la 2 s; Pi → interfața principală. Pagina ESP nu arată nimic. |
| **Cade Pi-ul** | Mega continuă alarma locală. După 15 s fără HEARTBEAT, ESP-ul pornește **pagina de urgență**: starea camerelor public, iar cu parolă valorile și butonul de ventilator. |
| Cade și Wi-Fi-ul | ESP-ul face rețeaua lui, **CasaSigura-Urgenta** → http://192.168.4.1 |
| Cade Mega | ESP-ul afișează „SENZORII NU RĂSPUND”; watchdog-ul resetează Mega în 4 s. |
| Cade curentul | Mega trece în standby (după ce montați UPS-ul). Placa e pe baterie, deci și pagina de urgență merge. |

## Mod autonom (Pi-ul s-a oprit)

La 15 s fără HEARTBEAT, Arduino trece singur în mod autonom, ca să folosească tot timpul
pentru siguranță:

| Rămâne activ | Se oprește |
|---|---|
| gaz (MQ-2), CO (MQ-7), flacără, apă (inundație), alarma locală și ventilatorul | PIR (tracking), MQ-135, FSR pat, ușa, soneria, lumina de la intrare, luminile |
| temperatura (DHT), citită la 10 s | trimiterea cadrelor către Pi |

- Bucla de siguranță rulează la 50 ms (în loc de 100 ms): alarma se declanșează în ~150 ms.
- ESP-ul servește pagina web de urgență automat (serverul rulează mereu pe ESP, dar
  arată date doar cât timp Pi-ul e căzut). Camerele cu senzorii opriți apar „Senzori opriți
  (economie)”, nu „Fără date”.
- Când Pi-ul revine, primul HEARTBEAT repornește tot. Senzorii opriți nu apar defecți.
- Parametri în `config.h`: `INTERVAL_AUTONOM_MS`, `INTERVAL_DHT_AUTONOM_MS`.
- Firmware-ul nu a fost compilat în această sesiune (fără Arduino IDE): compilați și
  rulați testul „Pi deconectat” de mai jos.

## Master–slave

Pi-ul e masterul: Arduino execută comenzile și le confirmă. Singur face doar alarma locală
(gaz/CO/flacără) și modul autonom. **Releul Pi-ului îl atinge doar la ordinul Pi-ului:**
watchdog-ul și comutarea pe baterie sunt oprite până când Pi-ul trimite `WATCHDOG:ON` și
`SURSA:ON` (backend-ul le trimite la fiecare conectare). Ordinul rămâne în EEPROM.
Pe o placă nouă sau după ștergerea EEPROM-ului, ambele sunt oprite.

## Comutatorul rețea → baterie (RELEU:5, D3)

Releul montat mută consumatorii (Pi-ul) de pe rețea pe acumulator când cade curentul și
înapoi după 3 s de tensiune stabilă. Arduino verifică tensiunea la fiecare tură de `loop()`
și comută din prima citire sub prag. Cablajul e în `docs/pini.txt`. Merge cu
`DETECTIE_CURENT 1` (după montarea divizorului pe sursa de la rețea) și pornește la
`SURSA:ON` de la Pi. `RELEU:5` dat manual e refuzat (`automat`).
`sistem` arată `"sursa_pi":"retea"|"baterie"` și `"sursa_activa"`.

Limită: comutarea durează 10–100 ms. Fără un supercondensator pe 5V-ul Pi-ului, Pi 4 poate
reporni o dată la o pană; backend-ul pornește singur și citește jurnalul.

## Watchdog pentru Pi

Dacă Pi-ul nu mai trimite HEARTBEAT 2 minute (4 minute după pornire), Arduino îi taie
curentul 10 s prin releul 3 și îl repornește. După 3 încercări fără succes renunță și
rămâne în modul autonom. Repornirile se scriu în jurnalul EEPROM (`restart_pi`).
Pornește doar la `WATCHDOG:ON` de la Pi; se scoate complet cu `#define WATCHDOG_PI 0`.

**Testele pe laptop:** pe o placă pe care Pi-ul nu a pornit încă watchdog-ul, releul nu face
nimic. Dacă placa a fost legată la Pi înainte (ordinul e în EEPROM), scrie `WATCHDOG:OFF`
în Serial Monitor cât testezi.

## Cititorul de cartele (RFID)

Modul MFRC522 pe SPI: SS = D48, RST = D49, MOSI 51, MISO 50, SCK 52, **alimentat la 3.3V**
(cablajul e în `docs/pini.txt`). La o cartelă, Arduino trimite `{"tip":"rfid","uid":"04A1B2C3"}`
doar Pi-ului, face un bip scurt și aprinde lumina de la intrare. **Nu deschide ușa singur**:
backend-ul decide. Fără modul legat, `sistem` arată `"rfid":0` și restul merge normal.
Se oprește cu `#define RFID_MONTAT 0`.

Test rapid: Serial Monitor (115200), scrie `HEARTBEAT`, apropie o cartelă → apare linia `rfid`.

## Instalare și încărcare

1. Arduino IDE → Library Manager: **DHT sensor library** (Adafruit), **Adafruit Unified
   Sensor**, **Servo**, **MFRC522** (GithubCommunity, pentru cititorul de cartele). Board Manager: **esp8266** (URL:
   `https://arduino.esp8266.com/stable/package_esp8266com_index.json`).
2. **Mega:** DIP 1–4 ON, placa „Arduino Mega or Mega 2560”, deschizi
   `casa_arduino.ino` → Upload.
3. **ESP:**
   1. Completează `casa_esp/secrets.h`: Wi-Fi-ul casei și **parole noi**.
   2. Pune DIP 5, 6, 7 ON, restul OFF.
   3. Alege placa „Generic ESP8266 Module”, Flash Size 4MB.
   4. Deschizi `casa_esp.ino` → Upload.
   5. Pune înapoi DIP 1–4 ON, restul OFF, și apasă RESET.
4. Serial Monitor (115200, „Newline”) pe Mega: vezi mesajele și poți scrie comenzi
   (`STARE`, `RELEU:1:ON`).

Compilat și verificat: Mega 11% flash / 38% RAM (RFID, watchdog, releul de baterie, lumini), ESP 28% flash / 38% RAM.

## Primul lucru de verificat pe placa voastră

În `config.h`, tabelul `SENZORI`, rândurile „MONTATE ACUM”:

- **pinii reali** la care ați legat DHT-ul, MQ-2 și PIR-ul;
- DHT **albastru** = `S_DHT11`, alb = `S_DHT22`;
- în ce cameră e fiecare. Acum: DHT în living, gaz în bucătărie, PIR în baie;
- releul: dacă se aude „clic” invers față de ce aștepți, `RELEU_ACTIV_LOW = false`.

La pornire, linia `config` arată ce e montat, iar `config_gresita` arată pinii folosiți
de două ori.

## Releele si luminile (scalabil: un rand in tabel)

| Ce | Pin | Stare |
|---|---|---|
| **Comutator retea -> baterie** (`RELEU:5`) | D3 | **MONTAT**. NC = retea, NO = acumulator, COM = consumatorii. Arduino il actioneaza la pana de curent (cu `DETECTIE_CURENT 1`, dupa `SURSA:ON` de la Pi) |
| Ventilator (`RELEU:1`) | D28 | placeholder |
| Lumini toata casa (`RELEU:2`, alerte vizuale) | D24 | placeholder |
| Pi + display (`RELEU:3`, pe NC) | D23 | placeholder |
| Electrovalva (`RELEU:4`) | D25 | placeholder |
| Lumini pe camere (`LUMINA:<CAMERA>:ON`) | D33-D39, D29 | 8 placeholdere: cate una pe camera + lampa living, banda LED bucatarie, veioza dormitor |

O lumina noua: un rand `{ CAMERA, pin, true }` in tabelul `LUMINI` din `config.h`. Oricate
lumini pe camera; comanda le aprinde pe toate. Un releu nou: pinul + `true` in `RELEE`.
Interfata si pagina ESP le preiau singure din mesajele `config` si `sistem`.

## Cum adaugi un senzor nou

Îl legi, apoi în `config.h` schimbi `false` → `true` pe rândul lui (și pinul, dacă e
altul). Nimic altceva. Interfața și pagina ESP îl preiau automat. Pentru redundanță,
adaugi încă un rând de același tip în aceeași cameră.

## Testele de acceptare

- [ ] **Pi deconectat + brichetă NEAPRINSĂ lângă MQ-2** → ventilatorul pornește și LED-ul
  13 clipește foarte repede.
- [ ] **`python test_serial.py PORT --fara-heartbeat`** → după 15 s `"autonom":1`, dispar mesajele PIR; cu HEARTBEAT reluat revin.
- [ ] **Pi deconectat** → după 15 s, pagina http://casa-urgenta.local (sau IP-ul ESP-ului)
  arată „Mod de urgență”. Cu Pi-ul conectat, aceeași pagină nu arată nicio dată.
- [ ] **Routerul oprit** → după 30 s apare rețeaua `CasaSigura-Urgenta` → http://192.168.4.1
- [ ] **Firul de date DHT scos** → după ~6 s, `"eroare":"dht"` în living și LED-ul 13 face
  clipiri duble.
- [ ] **Fir MQ-2 scos** (cu pulldown 100k) → după 5 s, `"eroare":"mq2"`.
- [ ] **Pagina de detalii** cere parolă; după 5 parole greșite se blochează 5 minute.
- [ ] **`python test_serial.py PORT --fara-heartbeat`** → `pi=0`, alarma de gaz merge în
  continuare.
- [ ] După UPS: **alimentatorul scos** → nu apare o linie nouă `pornire`; apare
  `mod: standby`.

## Pentru juriu

- **„Ce se întâmplă dacă pică Pi-ul?”**
  - Alarma rulează pe Mega, independent de Pi.
  - ESP-ul de pe aceeași placă preia automat o pagină web minimă, fără JavaScript și
    fără date personale în partea publică.
  - Merge chiar și fără router, prin rețeaua proprie a ESP-ului.
- **Scalabil:** un senzor nou = un rând în tabel. Codul nu se modifică.
- **Redundant:**
  - se pot pune mai mulți senzori pe cameră;
  - Mega, ESP-ul și Pi-ul se supraveghează reciproc (HEARTBEAT, PING, timeout);
  - watchdog hardware;
  - calibrarea se păstrează în EEPROM.
- **Securitatea paginii de urgență:**
  - e activă doar cât timp Pi-ul e căzut;
  - valorile se văd doar cu parolă, cu blocare după 5 încercări greșite;
  - comanda are token anti-CSRF;
  - ESP-ul poate comanda doar ventilatorul, și numai cât timp Pi-ul e căzut. Regula e
    verificată și de Mega.
- **Limite spuse onest:**
  - pagina de urgență e HTTP, nu HTTPS. Pe ESP8266 un server HTTPS e prea greu.
    Traficul e protejat doar de criptarea WPA2 a rețelei Wi-Fi.
  - nu avem încă buzzer, deci cu Pi-ul căzut alarma se vede (ventilator, LED, pagină),
    dar nu se aude.
  - MQ-7 lipsește, așa că nu detectăm încă monoxidul de carbon. Locul lui e rezervat în
    tabel.
