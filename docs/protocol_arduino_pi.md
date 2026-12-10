# Protocolul Arduino ↔ Raspberry Pi (si ESP8266)

Pentru: Persoana 2 (backend). Contine informatii utile si pentru Persoanele 3 si 5.
Firmware: `arduino/casa_arduino/` (Mega 2560) si `arduino/casa_esp/` (ESP8266 de pe aceeasi placa).
Testare fara backend: `arduino/test_serial.py`.

## Master–slave

**Pi-ul e masterul, Arduino e slave.** Arduino executa comenzile Pi-ului si confirma fiecare
comanda cu `ack`. Actioneaza singur doar ca reflex de siguranta, cand Pi-ul nu poate:
alarma locala de gaz/CO/flacara si modul autonom. Releul Pi-ului (watchdog-ul si comutarea
pe baterie) il actioneaza **doar dupa ce Pi-ul i-a cerut** (`WATCHDOG:ON`, `SURSA:ON`).
Arduino tine minte ultimul ordin in EEPROM, ca sa ramana valabil si dupa un reset.

## Arhitectura

```
 senzori ──> MEGA 2560 ──USB (Serial)────> Raspberry Pi   (sistemul principal)
                 │
                 └──Serial3──> ESP8266 ──Wi-Fi──> pagina web de URGENTA
                                                  (activa doar cand Pi-ul e cazut)
```

Camera si recunoasterea faciala (Persoana 4) primesc evenimentele Arduino prin backend:
vezi `docs/protocol_viziune.md`. Backend-ul le trimite mai departe mesajele de camera.

Mega trimite **aceleasi linii** (acelasi `seq`) si pe USB, si la ESP. ESP-ul afla din
mesajul `sistem` (`"pi":0`) ca Pi-ul nu mai trimite HEARTBEAT si porneste pagina de
urgenta. Cat timp Pi-ul functioneaza, pagina ESP-ului nu arata nicio data.

## Legatura

- USB serial, **115200 baud**, 8N1. Pe Pi: `/dev/ttyUSB0` (placa are cip CH340) sau `/dev/ttyACM0`.
- O linie = un mesaj, terminat cu `\n`.
- Arduino se reseteaza cand Pi-ul deschide portul. Dupa `open()` asteptati 2 s inainte sa
  trimiteti comenzi. Calibrarea e salvata in EEPROM, deci dupa reset nu se mai asteapta
  cele 2 minute de incalzire.

## Arduino → Pi: format

```
{"seq":152,"camera":"bucatarie","gaz":180,"co":40,"flacara":0,"curent":1}*01
```

- `*01` = CRC-8 in hex (2 cifre, majuscule), calculat pe **tot textul JSON, inclusiv
  acoladele**, adica tot ce e inainte de ultimul `*`.
- CRC-8/SMBUS: polinom `0x07`, valoare initiala `0x00`. Verificare:
  `crc8(b"123456789") == 0xF4`. Exemplul de mai sus da `01`.
- `seq` creste cu 1 la fiecare linie (0–65535, apoi revine la 0). Linia `pornire` cu
  `seq` 0 inseamna ca Arduino s-a resetat, nu ca s-au pierdut mesaje.

### Parser Python (de copiat in backend)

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
    """Intoarce dict sau None daca linia e corupta."""
    try:
        text = linie.decode("ascii").strip()
        corp, crc_hex = text.rsplit("*", 1)
        if len(crc_hex) != 2 or crc8(corp.encode("ascii")) != int(crc_hex, 16):
            return None
        return json.loads(corp)
    except (ValueError, UnicodeDecodeError):
        return None
```

### Mesaje de camera (fara cheia `tip`)

Cate un mesaj pentru fiecare camera care are senzori, la **2 s** (pe baterie la 10 s, in
modul critic la 30 s). **Contine doar senzorii montati in camera respectiva.** O cheie
lipsa inseamna „camera nu are senzorul”, nu „valoarea 0”. Lista senzorilor montati vine
in mesajul `config`.

Daca o camera are mai multi senzori de acelasi tip (redundanta), mesajul contine deja
valoarea combinata:

- gaz, CO, aer: cea mai mare valoare;
- temperatura si umiditate: media senzorilor care functioneaza;
- flacara, PIR, apa, pat: 1 daca oricare dintre senzori raporteaza 1.

| Cheie | Tip | Sens |
|---|---|---|
| `camera` | text | `hol`, `living`, `bucatarie`, `baie`, `dormitor` |
| `t`, `h` | real | °C, %. Lipsesc daca toti senzorii DHT din camera sunt defecti |
| `gaz` | 0–1023 | MQ-2, valoare bruta |
| `co` | 0–1023 | MQ-7, valoare bruta |
| `aer` | 0–1023 | MQ-135, valoare bruta |
| `flacara` | 0/1 | |
| `pir` | 0/1 | 1 = miscare de la ultimul mesaj |
| `apa` | 0/1 | |
| `pat` | 0/1 | FSR: 1 = cineva in pat |
| `prezenta` | 0/1 | doar in hol: senzorul de prezenta de **afara**, din fata usii (`S_PREZENTA`, D46, placeholder). 1 = cineva la usa: viziunea porneste singura camera si recunoasterea, Arduino aprinde lumina de la intrare. Mesaj imediat |
| `alarma` | 1 | apare doar daca un senzor din camera e in alarma → camera devine **ROSIE** |
| `usa` | 0/1 | doar in hol, cand exista usa |
| `sonerie` | 1 | o singura data, imediat la apasare |
| `eroare` | text | ex. `"dht"`, `"mq2,dht"` → camera devine **GRI** |
| `curent` | 0/1 | 0 = pe baterie |

Unele mesaje se trimit **imediat**, nu doar la 2 s: miscare noua la PIR, sonerie, usa,
pornirea sau oprirea unei alarme, un senzor care se strica, apa detectata.

Pe baterie vin doar `gaz`, `co`, `flacara`, `t` si `h` (in modul critic nu mai vin nici
`t`, `h`).

**Mod autonom (Pi cazut, fara HEARTBEAT 15 s):** Arduino opreste senzorii neesentiali: PIR,
MQ-135, FSR pat, usa, soneria, luminile. Raman gaz, CO, flacara, apa si temperatura
(DHT la 10 s). Bucla de siguranta ruleaza la 50 ms in loc de 100 ms. O camera ai carei
senzori sunt toti opriti (pe baterie sau in mod autonom) trimite doar
`{"camera":"baie","economie":1,"curent":1}`: nu e defecta, e oprita intentionat. Pagina
ESP o arata „Senzori opriti (economie)”, iar motorul o ignora. La revenirea Pi-ului
(primul HEARTBEAT) senzorii se pornesc la loc.

**Montat acum:** DHT in `living`, MQ-2 in `bucatarie`, PIR in `baie`. Deci vin trei
mesaje de camera. Restul camerelor apar singure cand se monteaza senzorii.

### `tip: "config"` (la pornire si la comanda `STARE`)

```json
{"seq":2,"tip":"config","senzori":"dht@living,mq2@bucatarie,pir@baie",
 "relee":"ventilator,pi_display","buzzer":0,"sonerie":0,"usa":0,"lumina_intrare":0,
 "rfid":1,"sursa_pi":0,"watchdog_pi":1}
```

`rfid`: 1 = firmware-ul are cititorul de cartele activ. `sursa_pi`: 1 = exista releul care
muta Pi-ul pe baterie (releul 5, vezi „Releul de sursa” mai jos). `watchdog_pi`: 1 = Arduino poate
reporni Pi-ul prin releul 3 (vezi „Watchdog pentru Pi” mai jos).

Interfata (Persoana 5) poate colora automat in gri camerele fara senzori.

### `tip: "sistem"` (la 2 s si la orice schimbare)

```json
{"seq":7,"tip":"sistem","curent":1,"baterie":-1,"mod":"normal","pi":1,"esp":1,
 "autonom":0,"alarma":"","apa":0,"apa_blocata":0,"erori":"","incalzire":0,"calib_invalida":0,
 "prag_gaz":330,"relee":"----0","sursa_pi":"retea","sursa_activa":1,"watchdog_pi":1,"restart_pi":0,"rfid":1,
 "crc_gresit":0,"uptime_s":1234}
```

- `mod`: `normal` | `standby` (pe baterie) | `critic` (baterie sub 20%).
- `autonom`: 1 = Pi-ul nu trimite HEARTBEAT, senzorii neesentiali sunt opriti.
- `lumini`: luminile pe camere, in ordinea hol, living, bucatarie, baie, dormitor: `1` aprinsa, `0` stinsa, `-` nemontata (ex. `"-1---"`). Pe baterie si cand Pi-ul cade se sting si raman stinse la revenirea curentului.
- `baterie`: 0–100 sau **-1 = necunoscut** (bateria nu e masurata inca).
- `pi`: Arduino primeste HEARTBEAT. `esp`: ESP-ul raspunde.
- `alarma`: alarmele LOCALE active: `gaz`, `co`, `flacara`, separate prin virgula.
  Ventilatorul e deja pornit de Arduino.
- `erori`: senzorii defecti in formatul `tip@camera`, de exemplu `"dht@living,mq2@bucatarie"`.
- `prag_gaz`, `prag_co`: cel mai mic prag local (baza + 150). Apar doar daca exista
  senzorul respectiv. **Persoana 3:** regulile de profil se calculeaza pe Pi din valorile
  brute; alarma Arduino e plasa de siguranta.
- `incalzire`: 1 = MQ-urile se incalzesc (2 min). Intre timp alarma foloseste pragul
  absolut 750.
- `relee`: starea reala a releelor 1–5 (`1` = pornit, `0` = oprit, `-` = nu e montat). Releul 5 = comutatorul retea → baterie: `1` = casa e pe acumulator.
- `watchdog_pi`: 1 = activ, 0 = oprit cu `WATCHDOG:OFF`. `restart_pi`: cate reporniri la
  rand a facut fara niciun HEARTBEAT (revine la 0 la primul HEARTBEAT).
- `rfid`: 1 = cititorul de cartele raspunde, 0 = nelegat / fara 3.3V (verificat la 30 s).
- `sursa_pi`: `retea` | `baterie`, aceeasi informatie ca releul 5. `sursa_activa`: 1 =
  Pi-ul a cerut comutarea automata (`SURSA:ON`). Apar doar daca releul 5 e montat.

### `tip: "rfid"` (o cartela apropiata de cititorul de la intrare)

```json
{"seq":12,"tip":"rfid","uid":"04A1B2C3"}
```

- `uid`: 4, 7 sau 10 octeti, in hex cu majuscule.
- **Doar la Pi**, nu si la ESP. Aceeasi cartela nu se retrimite mai des de o data la 3 s.
- Arduino **nu** deschide usa: Pi-ul (backend-ul) cauta cartela, decide, scrie in jurnalul
  de acces si trimite `USA:DESCHIDE`. Activ doar ca usa: cu curent si cu Pi-ul viu.

### `tip: "pornire"` si `tip: "config_gresita"`

```json
{"seq":0,"tip":"pornire","motiv":"watchdog","fw":"2.0","placa":"mega_esp8266","jurnal_max":498}
{"seq":1,"tip":"config_gresita","pin":43,"ce":"pir","motiv":"folosit_de_doua_ori"}
```

`motiv` la pornire: `pornire` | `reset_extern` (inclusiv deschiderea portului) |
`watchdog` | `tensiune_scazuta`.

### `tip: "ack"`

Raspunsul la fiecare comanda, cu exceptia `HEARTBEAT`, `ESP:PING`, `STARE` si
`LOG:CITESTE`. Campul `sursa` spune cui ii raspunde: `pi` sau `esp`. **Pi-ul ignora
ack-urile cu `"sursa":"esp"`.**

```json
{"seq":9,"tip":"ack","cmd":"RELEU:1:OFF","ok":0,"motiv":"alarma_locala_activa","sursa":"pi"}
```

Valori pentru `motiv`: `alarma_locala_activa`, `standby`, `rezervat`, `releu_inexistent`,
`apa_detectata`, `autonom` (luminile nu merg fara Pi), `automat` (RELEU:5), `format`, `necunoscuta`, `crc`, `fara_usa`, `fara_buzzer`, `fara_lumina`,
`interzis_esp`, `pi_activ`, `fara_watchdog`, `fara_sursa`.
Daca nu vine ack in 1 s, retrimiteti comanda: in timpul citirii unui DHT se pot pierde
caractere.

## Pi → Arduino: comenzi

O comanda pe linie, **cu majuscule**, terminata cu `\n`. CRC-ul e optional pentru Pi
(`RELEU:1:ON*21`). Daca exista, se verifica.

| Comanda | Efect |
|---|---|
| `HEARTBEAT` | la fiecare **5 s**. Lipsa 15 s → Pi offline, iar ESP-ul porneste pagina de urgenta |
| `RELEU:<1-4>:ON\|OFF` | 1 = ventilator, 2 = lumini (toata casa), 3 = Pi/display (**refuzat**), 4 = electrovalva. `RELEU:5` (retea → baterie) e **refuzat** cu `automat`: il comuta doar Arduino |
| `LUMINA:<CAMERA>:ON\|OFF` | lumina dintr-o singura camera: `LUMINA:LIVING:ON`. Camerele: HOL, LIVING, BUCATARIE, BAIE, DORMITOR. `fara_lumina` daca nu e montata (tabelul `LUMINI` din config.h). Pe baterie: `standby` |
| `RELEU:2:CLIPESTE` | luminile clipesc (alerte vizuale pentru deficiente de auz) pana la `RELEU:2:OFF` |
| `BUZZER:ON\|OFF` | buzzerul (acum `ok:0`, `fara_buzzer`, pana se monteaza) |
| `USA:DESCHIDE` / `USA:INCHIDE` | usa (acum `fara_usa`) |
| `LUMINA:INTRARE:ON\|OFF` | LED-ul alb de la intrare, aprins 30 s (acum `fara_lumina`). Il cere viziunea (Persoana 4) cand e intuneric; Arduino il aprinde si singur la PIR-ul din hol si la sonerie |
| `LOG:CITESTE` / `LOG:STERGE` | jurnalul EEPROM (vezi mai jos) |
| `STARE` | retrimite imediat `config`, toate camerele si `sistem` |
| `CALIBREAZA` | recalibreaza MQ-urile. **Doar in aer curat**, cu senzorii calzi |
| `WATCHDOG:ON\|OFF` | porneste / opreste watchdog-ul pentru Pi. **Oprit pana il porneste Pi-ul**; tinut minte in EEPROM. Backend-ul il trimite la fiecare conectare (`WATCHDOG_PI` din `.env`) |
| `SURSA:ON\|OFF` | porneste / opreste comutarea automata a Pi-ului pe baterie. Tot oprita pana o porneste Pi-ul (`SURSA_PI` din `.env`). `fara_sursa` daca releul nu e montat |

Reguli de siguranta aplicate de Arduino:

- In timpul unei alarme de gaz sau CO, `RELEU:1:OFF` e refuzat (ventilatorul mai ramane
  pornit 60 s dupa alarma).
- Pe baterie, releele 2 si 4 raman oprite. Comanda se retine pentru revenirea curentului.
- Apa detectata → electrovalva se inchide. Se redeschide doar cu `RELEU:4:ON`, dupa ce
  senzorul s-a uscat.

## Releul de sursa (Pi-ul pe baterie)

Releul 5 (`RELEU:5`, D3): NC = sursa de la retea, NO = acumulatorul, COM = Pi-ul si ceilalti
consumatori protejati. Arduino masoara sursa de la retea (divizorul de pe A5) la fiecare
trecere prin bucla si, la prima citire sub prag, trece pe acumulator. Inapoi pe retea dupa
3 s de tensiune stabila. Comutarea dureaza zeci de ms: fara un condensator mare pe 5V-ul
Pi-ului, Pi 4 poate reporni o data. Cere `DETECTIE_CURENT 1`, iar Arduino comuta abia
dupa ce Pi-ul trimite `SURSA:ON`. Daca Pi-ul trimite `SURSA:OFF` cat e pe baterie,
ramane pe baterie pana revine reteaua (nu-l lasa fara curent).

## Watchdog pentru Pi

Doar dupa `WATCHDOG:ON` (backend-ul il trimite la conectare). Daca Pi-ul nu mai trimite
nicio comanda, Arduino ii taie curentul **10 s** prin releul 3 (contact NC) si il reporneste:

- dupa **4 min** de la pornirea Pi-ului, daca n-a venit niciun HEARTBEAT (boot + backend);
- dupa **2 min** fara HEARTBEAT, daca Pi-ul a mers inainte.

Dupa 3 reporniri la rand fara niciun HEARTBEAT renunta (e o defectiune) si ramane in modul
autonom. Doar cu curent de la retea. Fiecare repornire se scrie in jurnalul EEPROM
(`restart_pi`); Pi-ul o gaseste la `LOG:CITESTE` dupa ce porneste.
Timpii sunt in `config.h` (`PI_BLOCAT_DUPA_MS`, `PI_PORNIRE_MAX_MS`, `PI_TAIERE_MS`,
`PI_RESTARTURI_MAX`).

## ESP → Arduino (pentru informare)

- CRC **obligatoriu**. Liniile fara CRC valid se ignora, pentru ca la pornire ESP-ul
  scoate caractere aleatoare pe serial.
- Comenzi permise: `ESP:PING` (la 5 s), `STARE` si `RELEU:1:ON|OFF` (ventilatorul), doar
  cat timp Pi-ul e cazut. Orice alta comanda primeste `interzis_esp`.
- Comenzile de la ESP **nu** conteaza ca HEARTBEAT.

## Jurnalul EEPROM („BIOS”)

`LOG:CITESTE` → cate o linie pe inregistrare, de la cea mai veche la cea mai noua, apoi
linia de final:

```json
{"seq":40,"tip":"log","nr":0,"min":12,"ev":"cadere_curent","gaz":180,"co":0,"t":22}
{"seq":41,"tip":"log","nr":1,"min":13,"ev":"senzor_defect","senzor":"dht","camera":"living"}
{"seq":42,"tip":"log","nr":2,"min":19,"ev":"revenire_curent","gaz":181,"co":0,"t":22}
{"seq":43,"tip":"log_sfarsit","total":3,"acum_min":20,"ultima_pauza_min":7,"incidente_pauza":1,"pauza_incompleta":0,"pauza_in_curs":0}
```

- `min` = minutul de functionare al Arduino. Ora reala = `acum − (acum_min − min)` minute
  (valabil pentru inregistrarile de dupa ultima `pornire`).
- `ev`: `pornire`, `cadere_curent`, `periodic` (1/minut pe baterie), `alarma_gaz`,
  `alarma_co`, `alarma_flacara`, `alarma_apa`, `alarma_stop`, `baterie_critica`,
  `senzor_defect`, `revenire_curent`, `restart_pi` (cu `incercare`: 1, 2, 3).
- `gaz` si `co` = valoarea cea mai mare din casa la momentul respectiv.
- **Raportul de la pasul 7 al demo-ului:** „Pauza de curent: `ultima_pauza_min` minute,
  `incidente_pauza` incidente”. Valoarea `-1` inseamna ca n-a existat nicio pauza.
- Capacitate: 498 de inregistrari. Cand se umple, se suprascriu cele mai vechi. Asteptati
  `log_sfarsit`, apoi trimiteti `LOG:STERGE`.

## Pana de curent simulata (prezentare, `SIMULARE_ALIMENTARE 1`)

Fara divizoarele de tensiune, pana se simuleaza:

- `PANA:ON` / `PANA:OFF` de la Pi → `ack` (`fara_simulare` daca firmware-ul e compilat fara ea).
- ESP-ul poate trimite doar `PANA:OFF`, si numai cat tine o pana simulata.
- Cat tine: `"curent":0`, `"baterie"` inventata (70%, -1% la 2 s, minim 45%) si `"simulare":1`
  in mesajul `sistem`; `"mod"` ramane `"normal"` cu `PANA_DOAR_SEMNAL` (altfel `"standby"`).
  Releul de sursa (RELEU:5, daca e montat) trece pe baterie. Curentul revine singur dupa 5 minute.
- Backend: `POST /demo/scenariu {"nume":"pana"}` / `"pana_stop"`.

## La caderea curentului (pasii 2.16 si 2.17)

**Cu `PANA_DOAR_SEMNAL = true` (config.h, implicit acum):** Arduino doar comuta releul de sursa pe
baterie si trimite `"curent":0` + `"baterie"`; `"mod"` ramane `"normal"`. Senzorii, luminile,
releele si Pi-ul merg ca de obicei (fara standby, fara taierea Pi-ului), iar jurnalul EEPROM
noteaza caderea, revenirea si o intrare pe minut. Pe Pi, interfata arata ecranul minimal (bateria
si durata penei) cu lumina display-ului redusa; backend-ul nu mai opreste Pi-ul (`OPRIRE_LA_PANA=0`).

Cu `PANA_DOAR_SEMNAL = false` (comportamentul vechi):

1. Pi-ul primeste `"curent":0` → salveaza si trimite alerta. **Pi-ul si display-ul raman
   pornite pe baterie:** interfata muta ecranul casei pe pagina de standby a ESP-ului
   (ora + bateria, `/urgenta/standby`, cu lumina redusa), iar telefonul pe interfata de
   urgenta a placii (`/urgenta/`). Detalii: `arduino/README.md`, „Pana de curent”.
2. Backend-ul porneste `sudo shutdown -h now` sub `OPRIRE_BATERIE_PCT` (55%) sau, daca
   `"baterie"` e `-1` (nemasurata), dupa `OPRIRE_DUPA_S` (8 minute).
3. Arduino ii taie alimentarea prin releul 3 (NC) cand bateria e sub 50% (10 citiri la rand),
   la 60 s dupa ultimul `HEARTBEAT` sau, cu bateria nemasurata, dupa 10 minute
   (`config.h`: `BAT_TAIE_PI_PCT`, `TAIE_PI_TACUT_MS`, `TAIE_PI_DUPA_MS`).
4. ESP-ul vede `"curent":0` (si apoi `"pi":0`) si tine pagina de urgenta activa: pe Wi-Fi-ul
   casei sau, daca routerul e fara curent, in reteaua proprie `CasaSigura-Urgenta`
   (http://192.168.4.1).
5. La revenirea curentului, Arduino ii reda alimentarea si Pi-ul porneste singur. Apoi:
   `LOG:CITESTE` → salvati → afisati raportul → `LOG:STERGE`.
