# Protocolul Arduino ↔ Raspberry Pi

> **Status:** propunere Daria. ✅ = fixat la Pasul 0, ❓ = de confirmat cu Paul.

Legătura e serial USB la **115200 baud**. Arduino trimite **o linie pe mesaj**, terminată cu `\r\n` (`Serial.println`).

## Formatul unei linii ✅

```
{"seq":152,"camera":"baie","t":23.4,"h":51,"gaz":180,"co":40,"aer":210,"flacara":0,"pir":1,"apa":0,"pat":1,"curent":1}*A7
└───────────────────────────────── JSON ─────────────────────────────────────────────────────────────────────┘ └CRC┘
```

- **`seq`**: număr de ordine, crește cu 1 la **fiecare** linie trimisă (citiri, evenimente, răspunsuri). Este `uint16_t`, deci după 65535 revine la 0. Pi-ul îl folosește ca să numere mesajele pierdute.
- **CRC** ❓: CRC-8, polinom `0x07`, valoare inițială `0x00` (CRC-8/SMBUS).
  - se calculează pe **tot JSON-ul, inclusiv acoladele**, adică tot ce e înainte de `*`;
  - se scrie mereu cu **2 cifre hex mari**: `%02X` (`07`, nu `7`);
  - verificare: `crc8("123456789") == 0xF4`.

```cpp
uint8_t crc8(const char* s, size_t len) {
  uint8_t crc = 0x00;
  for (size_t i = 0; i < len; i++) {
    crc ^= (uint8_t)s[i];
    for (uint8_t b = 0; b < 8; b++)
      crc = (crc & 0x80) ? (crc << 1) ^ 0x07 : (crc << 1);
  }
  return crc;
}

void trimite(const char* json) {
  char crcText[3];
  sprintf(crcText, "%02X", crc8(json, strlen(json)));
  Serial.print(json); Serial.print('*'); Serial.println(crcText);
}
```

## 1. Citiri de senzori ✅

O linie pentru fiecare cameră, la fiecare interval (propunere: 2 s). Camerele sunt `hol`, `living`, `bucatarie`, `baie`, `dormitor`.

| Câmp | Ce e | Valori |
|---|---|---|
| `t` | temperatură (°C) | zecimal, 1 zecimală |
| `h` | umiditate (%) | întreg |
| `gaz` | MQ-2 | 0–1023 |
| `co` | MQ-7 | 0–1023 |
| `aer` | MQ-135 | 0–1023 |
| `flacara`, `pir`, `apa`, `pat` | senzori digitali | 0 / 1 |
| `curent` | există curent de la rețea | 0 / 1 |

O citire **nu** are câmpul `tip`. Așa o deosebește Pi-ul de celelalte mesaje.

## 2. Evenimente spontane ❓

Arduino le trimite imediat, fără să le ceară Pi-ul:

```
{"seq":9,"tip":"eveniment","ev":"ALARMA_GAZ","camera":"bucatarie","valoare":512}*C2
```

| `ev` | Când |
|---|---|
| `ALARMA_GAZ` | gaz ≥ 400. Arduino pornește **local** buzzerul și ventilatorul (releul 1). |
| `ALARMA_GAZ_OPRITA` | gaz < 350 (histerezis, ca să nu „pâlpâie”) |
| `CURENT_OFF` | a căzut curentul. Releele neesențiale (2, 3, 4) se taie. |
| `CURENT_ON` | a revenit curentul |
| `SONERIE` | s-a apăsat butonul soneriei (❓ butonul e la Arduino sau la Pi?) |

## 3. Comenzi Pi → Arduino ✅

Text simplu, o comandă pe linie, terminată cu `\n`:

```
HEARTBEAT   BUZZER:ON|OFF   RELEU:<1-4>:ON|OFF   USA:DESCHIDE   LOG:CITESTE   LOG:STERGE
```

## 4. Răspunsuri la comenzi ❓

```
{"seq":10,"tip":"ack","cmd":"BUZZER:ON","ok":1}*7A
{"seq":11,"tip":"ack","cmd":"RELEU:3:ON","ok":0,"eroare":"pe baterie: releu neesential blocat"}*5B
{"seq":12,"tip":"log","intrari":[{"s":0,"ev":"CURENT_OFF"},{"s":25,"ev":"CURENT_ON"}],"incidente":0}*11
```

- `ok`: 1 = executat, 0 = refuzat (cu `eroare`).
- **Jurnalul** (`LOG:CITESTE`): ce s-a întâmplat în ultima pană de curent. `s` = secunde de la începutul penei, `incidente` = câte evenimente au fost în afară de `CURENT_OFF` și `CURENT_ON`.

## De testat fără placă

Arduino-ul fals din `backend/simulator/arduino_fals.py` respectă exact acest protocol. Vezi [backend/simulator/README.md](../backend/simulator/README.md).
