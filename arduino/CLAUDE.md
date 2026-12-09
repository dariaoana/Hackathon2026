# arduino/: Paul

Senzorii, logica locală de siguranță (gaz, fum, CO, flacără), detectarea penei de curent, jurnalul în EEPROM. C++ în Arduino IDE.

## Contractul tău: `docs/protocol_arduino_pi.md`

E scris după firmware-ul tău și e sursa adevărului. Backend-ul și Arduino-ul fals (`backend/simulator/arduino_fals.py`) îl respectă: mesaje de cameră fără `tip`, `sistem`, `config`, `pornire`, `ack` (cu `motiv` și `sursa`), `log`/`log_sfarsit`, comenzile `HEARTBEAT`, `RELEU`, `USA`, `LUMINA`, `LOG`, `STARE`, `CALIBREAZA`.
Dacă schimbi formatul în firmware, schimbă întâi documentul (prin PR) și anunț-o pe Daria.

Ce face backend-ul cu placa ta: așteaptă 2 s după deschiderea portului, trimite `HEARTBEAT` la 5 s, reconectează abia după 45 s de tăcere, așteaptă ack-ul 1 s și retrimite o singură dată, la pornire citește jurnalul (`LOG:CITESTE` → `LOG:STERGE`).

## Principii (din plan, punctate de juriu)

- **Alarmele de gaz, fum și CO merg fără Pi.** Logica de siguranță e locală, pe Arduino.
- **Fail-safe**: un senzor defect (valoare imposibilă, deconectat) = alertă, nu tăcere.
- Folosește **watchdog-ul** (`avr/wdt.h`), ca un blocaj să ducă la resetare.
- Fără `String` dinamic în bucla principală (fragmentează memoria): `char[]` și `snprintf`.
- Atenție la `snprintf` cu `%f`: **nu merge pe AVR**. Folosește `dtostrf` pentru temperatură.

## Cum testezi fără Pi

Backend-ul Dariei are un Arduino fals (`backend/simulator/arduino_fals.py`) care imită firmware-ul după `docs/protocol_arduino_pi.md`. Compară ieșirea plăcii tale cu a lui.
Test rapid al CRC-ului: trimite o linie de pe placă și verific-o în Python cu `from app.protocol import parseaza_linie` (din `backend/`).
