# arduino/: Paul

Senzorii, logica locală de siguranță (gaz, fum, CO, flacără), detectarea penei de curent, jurnalul în EEPROM. C++ în Arduino IDE.

## Contractul tău: `docs/protocol.md`

- **O linie pe mesaj**: JSON + `*` + CRC-8 în hex, trimisă cu `Serial.println` la 115200 baud.
- **CRC-8**: polinom `0x07`, valoare inițială `0x00`, calculat pe tot JSON-ul (inclusiv acoladele), scris cu `%02X` (**nu** `Serial.print(crc, HEX)`, care pierde zeroul din față). Verificare: `crc8("123456789") == 0xF4`. Codul C++ e în contract.
- `seq` (`uint16_t`) crește la **fiecare** linie trimisă.
- Comenzi primite de la Pi: `HEARTBEAT`, `BUZZER:ON|OFF`, `RELEU:<1-4>:ON|OFF`, `USA:DESCHIDE`, `LOG:CITESTE`, `LOG:STERGE`.

## Principii (din plan, punctate de juriu)

- **Alarmele de gaz, fum și CO merg fără Pi.** Logica de siguranță e locală, pe Arduino.
- **Fail-safe**: un senzor defect (valoare imposibilă, deconectat) = alertă, nu tăcere.
- Folosește **watchdog-ul** (`avr/wdt.h`), ca un blocaj să ducă la resetare.
- Fără `String` dinamic în bucla principală (fragmentează memoria): `char[]` și `snprintf`.
- Atenție la `snprintf` cu `%f`: **nu merge pe AVR**. Folosește `dtostrf` pentru temperatură.

## Cum testezi fără Pi

Backend-ul Dariei are un Arduino fals (`backend/simulator/arduino_fals.py`) care respectă exact protocolul. Compară ieșirea plăcii tale cu a lui.
Test rapid al CRC-ului: trimite o linie de pe placă și verific-o în Python cu `from app.protocol import parseaza_linie` (din `backend/`).

## ❓ De confirmat cu utilizatorul ÎNAINTE de implementare
Punctele marcate ❓ în `docs/protocol.md` sunt propuneri ale Dariei. Confirmă-le sau schimbă-le **în document**, apoi anunț-o pe Daria:
1. Varianta de CRC-8 de mai sus.
2. Formatul evenimentelor spontane (`ALARMA_GAZ`, `CURENT_OFF`, `CURENT_ON`, `SONERIE`...) și al răspunsurilor (`ack`, `log`).
3. **Butonul soneriei** e legat la Arduino sau la Pi?
4. Pragurile: gaz ≥ 400 pornește alarma, < 350 o oprește (le calibrezi tu pe senzorii reali).
