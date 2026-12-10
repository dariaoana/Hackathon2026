# Protocolul Arduino ↔ Raspberry Pi (și ESP8266)

Pentru: Persoana 2 (backend). Conține informații utile și pentru Persoanele 3 și 5.
Firmware: `arduino/casa_arduino/` (Mega 2560) și `arduino/casa_esp/` (ESP8266 de pe aceeași placă).
Testare fără backend: `arduino/test_serial.py`.

## Master–slave

**Pi-ul e masterul, Arduino e slave.** Arduino execută comenzile Pi-ului și confirmă fiecare
comandă cu `ack`. Acționează singur doar ca reflex de siguranță, când Pi-ul nu poate:
alarma locală de gaz/CO/flacără și modul autonom. Releul Pi-ului (watchdog-ul și comutarea
pe baterie) îl acționează **doar după ce Pi-ul i-a cerut** (`WATCHDOG:ON`, `SURSA:ON`).
Arduino ține minte ultimul ordin în EEPROM, ca să rămână valabil și după un reset.

## Arhitectura

```
 senzori ──> MEGA 2560 ──USB (Serial)────> Raspberry Pi   (sistemul principal)
                 │
                 └──Serial3──> ESP8266 ──Wi-Fi──> pagina web de URGENȚĂ
                                                  (activă doar când Pi-ul e căzut)
```

Camera și recunoașterea facială (Persoana 4) primesc evenimentele Arduino prin backend:
vezi `docs/protocol_viziune.md`. Backend-ul le trimite mai departe mesajele de cameră.

Mega trimite **aceleași linii** (același `seq`) și pe USB, și la ESP. ESP-ul află din
mesajul `sistem` (`"pi":0`) că Pi-ul nu mai trimite HEARTBEAT și pornește pagina de
urgență. Cât timp Pi-ul funcționează, pagina ESP-ului nu arată nicio dată.

## Legătura

- USB serial, **115200 baud**, 8N1. Pe Pi: `/dev/ttyUSB0` (placa are cip CH340) sau `/dev/ttyACM0`.
- O linie = un mesaj, terminat cu `\n`.
- Arduino se resetează când Pi-ul deschide portul. După `open()` așteptați 2 s înainte să
  trimiteți comenzi. Calibrarea e salvată în EEPROM, deci după reset nu se mai așteaptă
  cele 2 minute de încălzire.

## Arduino → Pi: format

```
{"seq":152,"camera":"bucatarie","gaz":180,"co":40,"flacara":0,"curent":1}*01
```

- `*01` = CRC-8 în hex (2 cifre, majuscule), calculat pe **tot textul JSON, inclusiv
  acoladele**, adică tot ce e înainte de ultimul `*`.
- CRC-8/SMBUS: polinom `0x07`, valoare inițială `0x00`. Verificare:
  `crc8(b"123456789") == 0xF4`. Exemplul de mai sus dă `01`.
- `seq` crește cu 1 la fiecare linie (0–65535, apoi revine la 0). Linia `pornire` cu
  `seq` 0 înseamnă că Arduino s-a resetat, nu că s-au pierdut mesaje.

### Parser Python (de copiat în backend)

```python
import json

def crc8(data: bytes) -> int:
    crc = 0
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if crc & 0x80 else (crc << 1) & 0xFF
    return crc

def parseaza_linie(linie: bytes):
    """Întoarce dict sau None dacă linia e coruptă."""
    try:
        text = linie.decode("ascii").strip()
        corp, crc_hex = text.rsplit("*", 1)
        if len(crc_hex) != 2 or crc8(corp.encode("ascii")) != int(crc_hex, 16):
            return None
        return json.loads(corp)
    except (ValueError, UnicodeDecodeError):
        return None
```

### Mesaje de cameră (fără cheia `tip`)

Câte un mesaj pentru fiecare cameră care are senzori, la **2 s** (pe baterie la 10 s, în
modul critic la 30 s). **Conține doar senzorii montați în camera respectivă.** O cheie
lipsă înseamnă „camera nu are senzorul”, nu „valoarea 0”. Lista senzorilor montați vine
în mesajul `config`.

Dacă o cameră are mai mulți senzori de același tip (redundanță), mesajul conține deja
valoarea combinată:

- gaz, CO, aer: cea mai mare valoare;
- temperatură și umiditate: media senzorilor care funcționează;
- flacără, PIR, apă, pat: 1 dacă oricare dintre senzori raportează 1.

| Cheie | Tip | Sens |
|---|---|---|
| `camera` | text | `hol`, `living`, `bucatarie`, `baie`, `dormitor` |
| `t`, `h` | real | °C, %. Lipsesc dacă toți senzorii DHT din cameră sunt defecți |
| `gaz` | 0–1023 | MQ-2, valoare brută |
| `co` | 0–1023 | MQ-7, valoare brută |
| `aer` | 0–1023 | MQ-135, valoare brută |
| `flacara` | 0/1 | |
| `pir` | 0/1 | 1 = mișcare de la ultimul mesaj |
| `apa` | 0/1 | |
| `pat` | 0/1 | FSR: 1 = cineva în pat |
| `prezenta` | 0/1 | doar în hol: senzorul de prezență de **afară**, din fața ușii (`S_PREZENTA`, D46, placeholder). 1 = cineva la ușă: viziunea pornește singură camera și recunoașterea, Arduino aprinde lumina de la intrare. Mesaj imediat |
| `alarma` | 1 | apare doar dacă un senzor din cameră e în alarmă → camera devine **ROȘIE** |
| `usa` | 0/1 | doar în hol, când există ușă |
| `sonerie` | 1 | o singură dată, imediat la apăsare |
| `eroare` | text | ex. `"dht"`, `"mq2,dht"` → camera devine **GRI** |
| `curent` | 0/1 | 0 = pe baterie |

Unele mesaje se trimit **imediat**, nu doar la 2 s: mișcare nouă la PIR, sonerie, ușă,
pornirea sau oprirea unei alarme, un senzor care se strică, apă detectată.

Pe baterie vin doar `gaz`, `co`, `flacara`, `t` și `h` (în modul critic nu mai vin nici
`t`, `h`).

**Mod autonom (Pi căzut, fără HEARTBEAT 15 s):** Arduino oprește senzorii neesențiali: PIR,
MQ-135, FSR pat, ușa, soneria, luminile. Rămân gaz, CO, flacără, apă și temperatura
(DHT la 10 s). Bucla de siguranță rulează la 50 ms în loc de 100 ms. O cameră ai cărei
senzori sunt toți opriți (pe baterie sau în mod autonom) trimite doar
`{"camera":"baie","economie":1,"curent":1}`: nu e defectă, e oprită intenționat. Pagina
ESP o arată „Senzori opriți (economie)”, iar motorul o ignoră. La revenirea Pi-ului
(primul HEARTBEAT) senzorii se pornesc la loc.

**Montat acum:** DHT în `living`, MQ-2 în `bucatarie`, PIR în `baie`. Deci vin trei
mesaje de cameră. Restul camerelor apar singure când se montează senzorii.

### `tip: "config"` (la pornire și la comanda `STARE`)

```json
{"seq":2,"tip":"config","senzori":"dht@living,mq2@bucatarie,pir@baie",
 "relee":"ventilator,pi_display","buzzer":0,"sonerie":0,"usa":0,"lumina_intrare":0,
 "rfid":1,"sursa_pi":0,"watchdog_pi":1}
```

`rfid`: 1 = firmware-ul are cititorul de cartele activ. `sursa_pi`: 1 = există releul care
mută Pi-ul pe baterie (releul 5, vezi „Releul de sursă” mai jos). `watchdog_pi`: 1 = Arduino poate
reporni Pi-ul prin releul 3 (vezi „Watchdog pentru Pi” mai jos).

Interfața (Persoana 5) poate colora automat în gri camerele fără senzori.

### `tip: "sistem"` (la 2 s și la orice schimbare)

```json
{"seq":7,"tip":"sistem","curent":1,"baterie":-1,"mod":"normal","pi":1,"esp":1,
 "autonom":0,"alarma":"","apa":0,"apa_blocata":0,"erori":"","incalzire":0,"calib_invalida":0,
 "prag_gaz":330,"relee":"----0","sursa_pi":"retea","sursa_activa":1,"watchdog_pi":1,"restart_pi":0,"rfid":1,
 "crc_gresit":0,"uptime_s":1234}
```

- `mod`: `normal` | `standby` (pe baterie) | `critic` (baterie sub 20%).
- `autonom`: 1 = Pi-ul nu trimite HEARTBEAT, senzorii neesențiali sunt opriți.
- `lumini`: luminile pe camere, în ordinea hol, living, bucatarie, baie, dormitor: `1` aprinsă, `0` stinsă, `-` nemontată (ex. `"-1---"`). Pe baterie și când Pi-ul cade se sting și rămân stinse la revenirea curentului.
- `baterie`: 0–100 sau **-1 = necunoscut** (bateria nu e măsurată încă).
- `pi`: Arduino primește HEARTBEAT. `esp`: ESP-ul răspunde.
- `alarma`: alarmele LOCALE active: `gaz`, `co`, `flacara`, separate prin virgulă.
  Ventilatorul e deja pornit de Arduino.
- `erori`: senzorii defecți în formatul `tip@camera`, de exemplu `"dht@living,mq2@bucatarie"`.
- `prag_gaz`, `prag_co`: cel mai mic prag local (baza + 150). Apar doar dacă există
  senzorul respectiv. **Persoana 3:** regulile de profil se calculează pe Pi din valorile
  brute; alarma Arduino e plasa de siguranță.
- `incalzire`: 1 = MQ-urile se încălzesc (2 min). Între timp alarma folosește pragul
  absolut 750.
- `relee`: starea reală a releelor 1–5 (`1` = pornit, `0` = oprit, `-` = nu e montat). Releul 5 = comutatorul rețea → baterie: `1` = casa e pe acumulator.
- `watchdog_pi`: 1 = activ, 0 = oprit cu `WATCHDOG:OFF`. `restart_pi`: câte reporniri la
  rând a făcut fără niciun HEARTBEAT (revine la 0 la primul HEARTBEAT).
- `rfid`: 1 = cititorul de cartele răspunde, 0 = nelegat / fără 3.3V (verificat la 30 s).
- `sursa_pi`: `retea` | `baterie`, aceeași informație ca releul 5. `sursa_activa`: 1 =
  Pi-ul a cerut comutarea automată (`SURSA:ON`). Apar doar dacă releul 5 e montat.

### `tip: "rfid"` (o cartelă apropiată de cititorul de la intrare)

```json
{"seq":12,"tip":"rfid","uid":"04A1B2C3"}
```

- `uid`: 4, 7 sau 10 octeți, în hex cu majuscule.
- **Doar la Pi**, nu și la ESP. Aceeași cartelă nu se retrimite mai des de o dată la 3 s.
- Arduino **nu** deschide ușa: Pi-ul (backend-ul) caută cartela, decide, scrie în jurnalul
  de acces și trimite `USA:DESCHIDE`. Activ doar ca ușa: cu curent și cu Pi-ul viu.

### `tip: "pornire"` și `tip: "config_gresita"`

```json
{"seq":0,"tip":"pornire","motiv":"watchdog","fw":"2.0","placa":"mega_esp8266","jurnal_max":498}
{"seq":1,"tip":"config_gresita","pin":43,"ce":"pir","motiv":"folosit_de_doua_ori"}
```

`motiv` la pornire: `pornire` | `reset_extern` (inclusiv deschiderea portului) |
`watchdog` | `tensiune_scazuta`.

### `tip: "ack"`

Răspunsul la fiecare comandă, cu excepția `HEARTBEAT`, `ESP:PING`, `STARE` și
`LOG:CITESTE`. Câmpul `sursa` spune cui îi răspunde: `pi` sau `esp`. **Pi-ul ignoră
ack-urile cu `"sursa":"esp"`.**

```json
{"seq":9,"tip":"ack","cmd":"RELEU:1:OFF","ok":0,"motiv":"alarma_locala_activa","sursa":"pi"}
```

Valori pentru `motiv`: `alarma_locala_activa`, `standby`, `rezervat`, `releu_inexistent`,
`apa_detectata`, `autonom` (luminile nu merg fără Pi), `automat` (RELEU:5), `format`, `necunoscuta`, `crc`, `fara_usa`, `fara_buzzer`, `fara_lumina`,
`interzis_esp`, `pi_activ`, `fara_watchdog`, `fara_sursa`.
Dacă nu vine ack în 1 s, retrimiteți comanda: în timpul citirii unui DHT se pot pierde
caractere.

## Pi → Arduino: comenzi

O comandă pe linie, **cu majuscule**, terminată cu `\n`. CRC-ul e opțional pentru Pi
(`RELEU:1:ON*21`). Dacă există, se verifică.

| Comandă | Efect |
|---|---|
| `HEARTBEAT` | la fiecare **5 s**. Lipsă 15 s → Pi offline, iar ESP-ul pornește pagina de urgență |
| `RELEU:<1-4>:ON\|OFF` | 1 = ventilator, 2 = lumini (toată casa), 3 = Pi/display (**refuzat**), 4 = electrovalvă. `RELEU:5` (rețea → baterie) e **refuzat** cu `automat`: îl comută doar Arduino |
| `LUMINA:<CAMERA>:ON\|OFF` | lumina dintr-o singura camera: `LUMINA:LIVING:ON`. Camerele: HOL, LIVING, BUCATARIE, BAIE, DORMITOR. `fara_lumina` daca nu e montata (tabelul `LUMINI` din config.h). Pe baterie: `standby` |
| `RELEU:2:CLIPESTE` | luminile clipesc (alerte vizuale pentru deficiențe de auz) până la `RELEU:2:OFF` |
| `BUZZER:ON\|OFF` | buzzerul (acum `ok:0`, `fara_buzzer`, până se montează) |
| `USA:DESCHIDE` / `USA:INCHIDE` | ușa (acum `fara_usa`) |
| `LUMINA:INTRARE:ON\|OFF` | LED-ul alb de la intrare, aprins 30 s (acum `fara_lumina`). Îl cere viziunea (Persoana 4) când e întuneric; Arduino îl aprinde și singur la PIR-ul din hol și la sonerie |
| `LOG:CITESTE` / `LOG:STERGE` | jurnalul EEPROM (vezi mai jos) |
| `STARE` | retrimite imediat `config`, toate camerele și `sistem` |
| `CALIBREAZA` | recalibrează MQ-urile. **Doar în aer curat**, cu senzorii calzi |
| `WATCHDOG:ON\|OFF` | pornește / oprește watchdog-ul pentru Pi. **Oprit până îl pornește Pi-ul**; ținut minte în EEPROM. Backend-ul îl trimite la fiecare conectare (`WATCHDOG_PI` din `.env`) |
| `SURSA:ON\|OFF` | pornește / oprește comutarea automată a Pi-ului pe baterie. Tot oprită până o pornește Pi-ul (`SURSA_PI` din `.env`). `fara_sursa` dacă releul nu e montat |

Reguli de siguranță aplicate de Arduino:

- În timpul unei alarme de gaz sau CO, `RELEU:1:OFF` e refuzat (ventilatorul mai rămâne
  pornit 60 s după alarmă).
- Pe baterie, releele 2 și 4 rămân oprite. Comanda se reține pentru revenirea curentului.
- Apă detectată → electrovalva se închide. Se redeschide doar cu `RELEU:4:ON`, după ce
  senzorul s-a uscat.

## Releul de sursă (Pi-ul pe baterie)

Releul 5 (`RELEU:5`, D3): NC = sursa de la rețea, NO = acumulatorul, COM = Pi-ul și ceilalți
consumatori protejați. Arduino măsoară sursa de la rețea (divizorul de pe A5) la fiecare
trecere prin buclă și, la prima citire sub prag, trece pe acumulator. Înapoi pe rețea după
3 s de tensiune stabilă. Comutarea durează zeci de ms: fără un condensator mare pe 5V-ul
Pi-ului, Pi 4 poate reporni o dată. Cere `DETECTIE_CURENT 1`, iar Arduino comută abia
după ce Pi-ul trimite `SURSA:ON`. Dacă Pi-ul trimite `SURSA:OFF` cât e pe baterie,
rămâne pe baterie până revine rețeaua (nu-l lasă fără curent).

## Watchdog pentru Pi

Doar după `WATCHDOG:ON` (backend-ul îl trimite la conectare). Dacă Pi-ul nu mai trimite
nicio comandă, Arduino îi taie curentul **10 s** prin releul 3 (contact NC) și îl repornește:

- după **4 min** de la pornirea Pi-ului, dacă n-a venit niciun HEARTBEAT (boot + backend);
- după **2 min** fără HEARTBEAT, dacă Pi-ul a mers înainte.

După 3 reporniri la rând fără niciun HEARTBEAT renunță (e o defecțiune) și rămâne în modul
autonom. Doar cu curent de la rețea. Fiecare repornire se scrie în jurnalul EEPROM
(`restart_pi`); Pi-ul o găsește la `LOG:CITESTE` după ce pornește.
Timpii sunt în `config.h` (`PI_BLOCAT_DUPA_MS`, `PI_PORNIRE_MAX_MS`, `PI_TAIERE_MS`,
`PI_RESTARTURI_MAX`).

## ESP → Arduino (pentru informare)

- CRC **obligatoriu**. Liniile fără CRC valid se ignoră, pentru că la pornire ESP-ul
  scoate caractere aleatoare pe serial.
- Comenzi permise: `ESP:PING` (la 5 s), `STARE` și `RELEU:1:ON|OFF` (ventilatorul), doar
  cât timp Pi-ul e căzut. Orice altă comandă primește `interzis_esp`.
- Comenzile de la ESP **nu** contează ca HEARTBEAT.

## Jurnalul EEPROM („BIOS”)

`LOG:CITESTE` → câte o linie pe înregistrare, de la cea mai veche la cea mai nouă, apoi
linia de final:

```json
{"seq":40,"tip":"log","nr":0,"min":12,"ev":"cadere_curent","gaz":180,"co":0,"t":22}
{"seq":41,"tip":"log","nr":1,"min":13,"ev":"senzor_defect","senzor":"dht","camera":"living"}
{"seq":42,"tip":"log","nr":2,"min":19,"ev":"revenire_curent","gaz":181,"co":0,"t":22}
{"seq":43,"tip":"log_sfarsit","total":3,"acum_min":20,"ultima_pauza_min":7,"incidente_pauza":1,"pauza_incompleta":0,"pauza_in_curs":0}
```

- `min` = minutul de funcționare al Arduino. Ora reală = `acum − (acum_min − min)` minute
  (valabil pentru înregistrările de după ultima `pornire`).
- `ev`: `pornire`, `cadere_curent`, `periodic` (1/minut pe baterie), `alarma_gaz`,
  `alarma_co`, `alarma_flacara`, `alarma_apa`, `alarma_stop`, `baterie_critica`,
  `senzor_defect`, `revenire_curent`, `restart_pi` (cu `incercare`: 1, 2, 3).
- `gaz` și `co` = valoarea cea mai mare din casă la momentul respectiv.
- **Raportul de la pasul 7 al demo-ului:** „Pauză de curent: `ultima_pauza_min` minute,
  `incidente_pauza` incidente”. Valoarea `-1` înseamnă că n-a existat nicio pauză.
- Capacitate: 498 de înregistrări. Când se umple, se suprascriu cele mai vechi. Așteptați
  `log_sfarsit`, apoi trimiteți `LOG:STERGE`.

## Pana de curent simulată (prezentare, `SIMULARE_ALIMENTARE 1`)

Fără divizoarele de tensiune, pana se simulează:

- `PANA:ON` / `PANA:OFF` de la Pi → `ack` (`fara_simulare` dacă firmware-ul e compilat fără ea).
- ESP-ul poate trimite doar `PANA:OFF`, și numai cât ține o pană simulată.
- Cât ține: `"curent":0`, `"baterie"` inventată (70%, -1% la 2 s, minim 45%) și `"simulare":1`
  în mesajul `sistem`; `"mod"` rămâne `"normal"` cu `PANA_DOAR_SEMNAL` (altfel `"standby"`).
  Releul de sursă (RELEU:5, dacă e montat) trece pe baterie. Curentul revine singur după 5 minute.
- Backend: `POST /demo/scenariu {"nume":"pana"}` / `"pana_stop"`.

## La căderea curentului (pașii 2.16 și 2.17)

**Cu `PANA_DOAR_SEMNAL = true` (config.h, implicit acum):** Arduino doar comută releul de sursă pe
baterie și trimite `"curent":0` + `"baterie"`; `"mod"` rămâne `"normal"`. Senzorii, luminile,
releele și Pi-ul merg ca de obicei (fără standby, fără tăierea Pi-ului), iar jurnalul EEPROM
notează căderea, revenirea și o intrare pe minut. Pe Pi, interfața arată ecranul minimal (bateria
și durata penei) cu lumina display-ului redusă; backend-ul nu mai oprește Pi-ul (`OPRIRE_LA_PANA=0`).

Cu `PANA_DOAR_SEMNAL = false` (comportamentul vechi):

1. Pi-ul primește `"curent":0` → salvează și trimite alerta. **Pi-ul și display-ul rămân
   pornite pe baterie:** interfața mută ecranul casei pe pagina de standby a ESP-ului
   (ora + bateria, `/urgenta/standby`, cu lumina redusă), iar telefonul pe interfața de
   urgență a plăcii (`/urgenta/`). Detalii: `arduino/README.md`, „Pană de curent”.
2. Backend-ul pornește `sudo shutdown -h now` sub `OPRIRE_BATERIE_PCT` (55%) sau, dacă
   `"baterie"` e `-1` (nemăsurată), după `OPRIRE_DUPA_S` (8 minute).
3. Arduino îi taie alimentarea prin releul 3 (NC) când bateria e sub 50% (10 citiri la rând),
   la 60 s după ultimul `HEARTBEAT` sau, cu bateria nemăsurată, după 10 minute
   (`config.h`: `BAT_TAIE_PI_PCT`, `TAIE_PI_TACUT_MS`, `TAIE_PI_DUPA_MS`).
4. ESP-ul vede `"curent":0` (și apoi `"pi":0`) și ține pagina de urgență activă: pe Wi-Fi-ul
   casei sau, dacă routerul e fără curent, în rețeaua proprie `CasaSigura-Urgenta`
   (http://192.168.4.1).
5. La revenirea curentului, Arduino îi redă alimentarea și Pi-ul pornește singur. Apoi:
   `LOG:CITESTE` → salvați → afișați raportul → `LOG:STERGE`.
