# Arduino - Persoana 1

Placa: **Arduino Mega 2560 + ESP8266 (ESP-12S)** pe aceeași placă.

```
arduino/casa_arduino/   firmware-ul Mega: senzori, alarmă locală, relee, jurnal
    config.h            TABELUL DE SENZORI + pini, praguri, timpi (tot ce se reglează)
arduino/casa_esp/       firmware-ul ESP8266: interfața de urgență + ecranul de standby (pe baterie)
    pagini.h            stilul paginilor (aceleași culori ca interfața principală)
    secrets.h           parola Wi-Fi și parola paginii (NU se urcă pe GitHub)
arduino/test_serial.py  tester: verifică CRC/seq, trimite HEARTBEAT
docs/pini.txt           pini, comutatoare DIP, cablaj, LED de stare
docs/protocol_arduino_pi.md   ce trimite / primește Arduino (îl dai Persoanei 2)
```

## Ce face fiecare parte

| Când | Ce merge |
|---|---|
| Totul funcționează | Mega → Pi: date la 2 s; Pi → interfața principală. Interfața de urgență (ESP) nu arată nimic. |
| **Cade Pi-ul** | Mega continuă alarma locală. După 15 s fără HEARTBEAT, ESP-ul pornește **pagina de urgență** și **rețeaua lui, CasaSigura-Urgenta** → http://192.168.4.1 (și pe Wi-Fi-ul casei: http://casa-urgenta.local). Fără parolă: starea camerelor și senzorii principali (temperatură, umiditate, gaz/fum, CO, flacără, apă); cu parolă: valorile brute și ventilatorul. Rețeaua se oprește la 2 min după ce Pi-ul revine. |
| Cade doar Wi-Fi-ul | După 30 s ESP-ul face rețeaua lui, **CasaSigura-Urgenta** → http://192.168.4.1 |
| Cade Mega | ESP-ul afișează „SENZORII NU RĂSPUND”; watchdog-ul resetează Mega în 4 s. |
| **Cade curentul** | Mega trece în standby (doar senzorii esențiali). Ecranul casei arată doar ora și bateria (pagina plăcii), telefonul trece pe interfața de urgență. Sub 50% baterie, Arduino taie Pi-ul și display-ul; placa rămâne. |

## Pană de curent: ecranul de standby și interfața de urgență

> **Acum (`PANA_DOAR_SEMNAL = true` în config.h):** placa doar comută releul de sursă pe baterie și
> trimite `"curent":0` + procentul bateriei. Senzorii, luminile și Pi-ul merg mai departe; ecranul
> casei arată doar bateria (procentul mare), cu lumina redusă. Ce urmează mai jos e comportamentul
> vechi (`PANA_DOAR_SEMNAL = false`).

Interfața de urgență e salvată **doar pe placă** (ESP8266, `casa_esp/`, stilul în `pagini.h`),
fără JavaScript, ca să meargă pe orice telefon și fără Raspberry Pi.

| Pagina | Ce arată |
|---|---|
| `/standby` | **ecranul casei pe baterie**: doar ora și procentul bateriei, aproape negru, reîncărcat la 15 s. O alarmă (gaz, CO, flacără, apă, senzori offline) acoperă tot ecranul, cu roșu. Atingere → starea casei. |
| `/` | starea camerelor (fără date personale), bateria, ora |
| `/detalii` | valorile senzorilor și ventilatorul, cu parolă (`secrets.h`) |
| `/stare.json` | doar alimentarea (`{"urgenta":1,"curent":0,"baterie":73,...}`), pentru interfața principală |

Ce se întâmplă când cade curentul:

1. **Mega** trece în standby și citește doar senzorii esențiali: gaz (MQ-2), CO (MQ-7),
   flacără, temperatura (DHT, la 10 s). PIR, MQ-135, apa, patul, ușa, soneria și luminile
   se opresc; cititorul RFID intră în power-down (~25 mA → sub 1 mA).
2. **Pi-ul și display-ul rămân pornite** (releul de sursă le mută pe acumulator). Interfața
   principală vede `"curent":0` și, după 3 s:
   - pe **ecranul casei**: reduce lumina display-ului (`/__lumina`, 15%) și deschide
     `/urgenta/standby`, adică pagina de pe placă, prin puntea Pi-ului
     (`deploy/server_interfata.py`). Dacă placa nu răspunde, interfața arată singură același
     ecran (ora + bateria) și reîncearcă la 30 s. La o alarmă, lumina revine la normal;
   - pe **telefon** (prin Tailscale): o fereastră „Trec pe interfața de urgență” cu
     numărătoare de 8 s (sau „Rămân aici”) → `/urgenta/`, aceeași interfață de pe placă.
3. **Backend-ul** oprește Pi-ul controlat sub **55%** baterie (`OPRIRE_BATERIE_PCT`).
   **Arduino taie** Pi-ul și display-ul (releul 3) sub **50%** (`BAT_TAIE_PI_PCT`), la 60 s
   după ultimul HEARTBEAT (Pi-ul s-a oprit singur) sau, fără măsurarea bateriei
   (`MASURARE_BATERIE 0`), după 10 minute (`TAIE_PI_DUPA_MS`; backend-ul se oprește la 8).
4. De aici rămâne doar placa: telefonul ajunge la interfața de urgență **local**, pe Wi-Fi-ul
   casei (http://casa-urgenta.local) sau în rețeaua plăcii (`CasaSigura-Urgenta` →
   http://192.168.4.1).
5. **Curentul revine:** Arduino repornește Pi-ul; pagina de standby vede că nu mai e urgență
   și se întoarce singură la interfața principală, cu lumina normală.

Ora: ESP-ul nu are ceas cu baterie. O ia prin NTP cât are internet și, prin Pi, din antetul
`X-Ora` pus de punte. După aceea o ține singur (e alimentat din acumulator).

**Atenție:** fără curent, routerul cade și el (dacă nu are UPS), deci și internetul, deci și
Tailscale: telefonul din afara casei nu mai ajunge la Pi. Ca ecranul casei să ajungă la placă
fără router, Pi-ul trebuie să aibă un profil Wi-Fi pentru `CasaSigura-Urgenta`
(`deploy/README.md`).

### Prezentare fără divizoare (`SIMULARE_ALIMENTARE 1`, activ acum)

1. Ecranul casei → **Setări → Test → Pana de curent**. Bateria pornește de la 70% și scade
   cu 1% la 2 s. După 3 s ecranul trece pe modul pe baterie (planul casei + senzorii).
2. La **55%** (după ~30 s) display-ul se stinge și backend-ul oprește Pi-ul. Rămâne doar placa: telefonul, pe Wi-Fi-ul
   casei, la http://casa-urgenta.local.
3. Oprire mai devreme: **Revine curentul** (Setări, cât Pi-ul merge) sau, din pagina plăcii,
   **Valori → Revine curentul (simulare)**. Altfel revine singur după 5 minute.
4. Releul Pi-ului (RELEU:3) nu e montat: Pi-ul oprit se repornește scoțând și punând la loc
   alimentarea. Vezi `SIM_RELEU_D3_TAIE_PI` în `config.h`.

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
- Firmware-ul e compilat cu arduino-cli (Mega și ESP8266); testul „Pi deconectat” de mai
  jos se face pe placă.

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

Compilat cu arduino-cli 1.6 (`arduino:avr:mega`, `esp8266:esp8266:generic:eesz=4M2M`): Mega 11% flash / 39% RAM (RFID, watchdog, releul de baterie, lumini, standby), ESP 30% flash / 38% RAM (interfața de urgență + ecranul de standby).

```powershell
arduino-cli compile -b arduino:avr:mega casa_arduino
arduino-cli compile -b esp8266:esp8266:generic:eesz=4M2M casa_esp
```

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
- [ ] **Pi deconectat, routerul pornit** → apare rețeaua `CasaSigura-Urgenta`; telefonul legat la ea vede
  pe http://192.168.4.1 camerele cu temperatura, umiditatea, gazul, CO-ul și flacăra. Pi-ul repornit →
  după 2 min rețeaua dispare.
- [ ] **Routerul oprit** → după 30 s apare rețeaua `CasaSigura-Urgenta` → http://192.168.4.1
- [ ] **Firul de date DHT scos** → după ~6 s, `"eroare":"dht"` în living și LED-ul 13 face
  clipiri duble.
- [ ] **Fir MQ-2 scos** (cu pulldown 100k) → după 5 s, `"eroare":"mq2"`.
- [ ] **Pagina de detalii** cere parolă; după 5 parole greșite se blochează 5 minute.
- [ ] **`python test_serial.py PORT --fara-heartbeat`** → `pi=0`, alarma de gaz merge în
  continuare.
- [ ] **Pagina de standby:** http://casa-urgenta.local/standby → ora și bateria (cu Pi-ul pornit și
  curent: „Curentul a revenit” și trimite la `/`). Cu alarmă de gaz: ecran roșu.
- [ ] **Pană cu tot sistemul** (`DETECTIE_CURENT 1`): ecranul casei trece pe ora + bateria,
  cu lumina redusă; telefonul (Tailscale) primește „Trec pe interfața de urgență”; la
  revenirea curentului, ecranul se întoarce singur la interfața principală.
- [ ] **Bateria sub 50%** (`MASURARE_BATERIE 1`): după 10 s, releul 3 taie Pi-ul și display-ul;
  pagina plăcii rămâne în `CasaSigura-Urgenta`.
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
  - e activă doar la pană de curent sau cât timp Pi-ul e căzut;
  - fără JavaScript: prin Pi (`/urgenta/`), puntea îi pune o politică CSP fără scripturi și cu
    formularele doar spre `/urgenta/`, deci o placă falsă din rețea nu poate folosi drepturile
    ecranului casei;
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
