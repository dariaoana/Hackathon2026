/*
  =====================================================================
   casa_arduino.ino  -  Persoana 1: Arduino, senzori și siguranța fizică
   Placa: Arduino Mega 2560 + ESP8266 (ESP-12S) pe aceeași placă.
  =====================================================================
   - senzorii sunt definiți într-un TABEL (config.h): un senzor nou = un rând;
   - mai mulți senzori de același tip într-o cameră = redundanță
     (gaz/CO: cel mai mare; temperatură: media senzorilor buni);
   - alarma LOCALĂ (gaz / CO / flacără) merge și cu Pi-ul oprit;
   - fail-safe: senzor defect = eroare raportată, nu tăcere;
   - aceleași linii JSON + CRC-8 pleacă la Pi (USB) ȘI la ESP8266 (Serial3);
     dacă Pi-ul cade, ESP-ul servește pagina web de urgență;
   - standby la căderea curentului, jurnal EEPROM, watchdog 4 s;
   - watchdog pentru Pi: dacă nu mai trimite HEARTBEAT, îl repornește (releul 3);
   - cititor RFID: UID-ul cartelei pleacă la Pi, care decide dacă deschide ușa.
   Protocol: /docs/protocol_arduino_pi.md     Pini: /docs/pini.txt
   Biblioteci: "DHT sensor library" + "Adafruit Unified Sensor", "Servo", "MFRC522".
*/
#include <avr/wdt.h>
#include <EEPROM.h>
#include <DHT.h>
#include <Servo.h>
#include "tipuri.h"
#include "config.h"
#if RFID_MONTAT
#include <SPI.h>
#include <MFRC522.h>
#endif

#define FW_VERSIUNE "2.1"

// ======================= MOTIVUL RESETULUI =========================
uint8_t motivReset __attribute__((section(".noinit")));
void captureazaMotivReset(void) __attribute__((naked, used, section(".init3")));
void captureazaMotivReset(void) {
  uint8_t r2;
  __asm__ __volatile__("mov %0, r2" : "=r"(r2));  // bootloader-ul pune MCUSR în r2
  uint8_t m = MCUSR;
  motivReset = (m ? m : r2) & 0x0F;
  MCUSR = 0;
  wdt_disable();  // obligatoriu după un reset de watchdog
}

const char *textMotivReset(uint8_t m) {
  if (m & _BV(WDRF))  return "watchdog";
  if (m & _BV(BORF))  return "tensiune_scazuta";
  if (m & _BV(EXTRF)) return "reset_extern";
  if (m & _BV(PORF))  return "pornire";
  return "necunoscut";
}

// ============================ NUME =================================
const char NUME_CAMERA[NR_CAMERE][10] = {"hol", "living", "bucatarie", "baie", "dormitor"};
const char *const NUME_RELEU[NR_FUNCTII] = {"ventilator", "lumini", "pi_display", "valva", "baterie"};

const char *numeTip(uint8_t t) {
  switch (t) {
    case S_DHT11: case S_DHT22: return "dht";
    case S_MQ2:     return "mq2";
    case S_MQ7:     return "mq7";
    case S_MQ135:   return "mq135";
    case S_FLACARA: return "flacara";
    case S_PIR:     return "pir";
    case S_APA:     return "apa";
    case S_PAT:     return "pat";
    case S_PREZENTA: return "prezenta";
    default:        return "necunoscut";
  }
}
bool esteDht(uint8_t t)       { return t == S_DHT11 || t == S_DHT22; }
bool esteMq(uint8_t t)        { return t == S_MQ2 || t == S_MQ7 || t == S_MQ135; }
bool esteAnalog(uint8_t t)    { return esteMq(t) || t == S_APA || t == S_PAT; }
// citiți și pe baterie
bool esteSiguranta(uint8_t t) { return esteDht(t) || t == S_MQ2 || t == S_MQ7 || t == S_FLACARA; }

// ============================ STARE ================================
#if USA_CU_SERVO
Servo servoUsa;
#endif
StareSenzor st[NR_SENZORI];

Mod mod = MOD_NORMAL;
unsigned long standbyStart = 0;
bool piTaiat = false, ciclarePi = false;
unsigned long ciclarePiStart = 0;

// releul de sursă: Pi-ul pe alimentator (NC) sau pe baterie (NO)
bool piPeBaterie = false;
unsigned long reteaBunaDin = 0;      // de când tensiunea alimentatorului e bună, fără întrerupere

// watchdog pentru Pi
// Ordinele Pi-ului (master): oprite până le cere el, păstrate în EEPROM (antet.steaguri)
const uint8_t STEAG_WATCHDOG = 1, STEAG_SURSA = 2;
bool watchdogPi = false;             // WATCHDOG:ON / WATCHDOG:OFF
bool sursaActiva = false;            // SURSA:ON / SURSA:OFF
bool piRaspunsDupaPornire = false;   // a venit vreun HEARTBEAT de când Pi-ul a primit curent?
unsigned long piPornitLa = 0;        // când a primit Pi-ul curent ultima oară
uint8_t piRestarturi = 0;            // repornirile la rând fără niciun HEARTBEAT

#if RFID_MONTAT
MFRC522 rfid(RFID_SS_PIN, RFID_RST_PIN);
bool rfidOk = false;
uint8_t ultimUid[10], ultimUidLung = 0;
unsigned long ultimCautareRfid = 0, ultimaCartela = 0, ultimaVerificareRfid = 0;
#endif

bool curentPrezent = true;
uint8_t cntCurentJos = 0, cntCurentSus = 0;
int8_t bateriePct = -1;
bool simPana = false;              // pană simulată (SIMULARE_ALIMENTARE)
unsigned long simStart = 0;
#if SIMULARE_ALIMENTARE && (DETECTIE_CURENT || MASURARE_BATERIE)
#error "SIMULARE_ALIMENTARE 1 cere DETECTIE_CURENT 0 si MASURARE_BATERIE 0"
#endif
uint8_t cntBaterieCritica = 0, cntBaterieTaiePi = 0;
unsigned long ultimCurentMs = 0, ultimBaterieMs = 0;

// MOD AUTONOM: Pi-ul nu trimite HEARTBEAT. Doar senzorii de siguranță rămân activi.
bool autonom = true;
bool clipesteLumini = false;

bool alarmaGaz = false, alarmaCo = false, alarmaFlacara = false, apa = false;
bool aFostAlarmaAer = false;
unsigned long ultimaAlarmaAerMs = 0;
bool apaBlocata = false;

StareCalibrare calib = CAL_VERIFICARE;
bool calibManual = false, calibInvalida = false;
unsigned long calibStart = 0;
uint8_t nrCal = 0;

bool cerutReleu[NR_FUNCTII], stareReleu[NR_FUNCTII];
bool buzzerPi = false;

bool sonerieBrut = HIGH, sonerieStabil = HIGH, sonerieDeTrimis = false, bipSonerie = false;
unsigned long sonerieSchimbare = 0, ultimaSonerie = 0, bipSonerieStart = 0;

bool luminaIntrare = false;
bool luminaCamera[NR_CAMERE];   // cererea pentru lumina din fiecare camera
unsigned long luminaIntrareStart = 0;

bool usaDeschisa = false, detasareServo = false;
unsigned long usaDeschisaLa = 0, detasareServoLa = 0;

uint16_t seq = 0;
bool piVazut = false, piOnlineAnt = false, espVazut = false, espOnlineAnt = false;
unsigned long ultimHeartbeat = 0, ultimPingEsp = 0;
uint16_t crcGresitCmd = 0;
unsigned long ultimaTrimitere = 0, ultimEsantion = 0, ultimPeriodicJurnal = 0, ultimDhtMs = 0;
uint8_t urmDht = 0, nrDht = 0;

BufCmd bufPi, bufEsp;

// jurnal EEPROM
const uint16_t ADR_ANTET = 0;
const uint16_t ADR_BAZE = 16;
const uint8_t  NR_SLOTURI = 24;
const uint16_t ADR_INREG = ADR_BAZE + NR_SLOTURI * sizeof(SlotBaza);
const uint16_t MAGIC = 0xCA5A;
const uint8_t  VERSIUNE_EEPROM = 2;
uint16_t nrMaxInreg;
Antet antet;
bool dumpActiv = false;
uint16_t dumpIdx = 0;
bool dpInPauza, dpArePauza, dpIncompleta, dpUltimaIncompleta;
uint16_t dpStart, dpIncidente, dpUltimaIncidente;
int32_t dpUltimaDurata;

// pe baterie sau în mod autonom se trimit/citesc doar senzorii importanți
bool restrans() { return mod != MOD_NORMAL || autonom; }
// Se citește senzorul acesta în starea curentă?
//  - normal + Pi viu: toți
//  - normal + Pi căzut (autonom): siguranță + apă (inundația e urgență fizică)
//  - baterie: doar siguranță
bool esteActiv(uint8_t t) {
  if (mod != MOD_NORMAL) return esteSiguranta(t);
  if (autonom) return esteSiguranta(t) || t == S_APA;
  return true;
}

// =================== CRC-8 (poly 0x07, init 0x00) ==================
uint8_t crc8(const uint8_t *d, uint16_t n) {
  uint8_t c = 0;
  while (n--) {
    c ^= *d++;
    for (uint8_t i = 0; i < 8; i++) c = (c & 0x80) ? (uint8_t)((c << 1) ^ 0x07) : (uint8_t)(c << 1);
  }
  return c;
}

// ======================== CONSTRUCTOR JSON =========================
char linie[420];
uint16_t lung = 0;
bool depasire = false;

void jAdauga(const char *s) {
  while (*s) { if (lung < sizeof(linie) - 1) linie[lung++] = *s; else depasire = true; s++; }
  linie[lung] = 0;
}
void jAdaugaP(const __FlashStringHelper *fs) {
  PGM_P p = reinterpret_cast<PGM_P>(fs);
  char c;
  while ((c = pgm_read_byte(p++))) { if (lung < sizeof(linie) - 1) linie[lung++] = c; else depasire = true; }
  linie[lung] = 0;
}
void jInceput() {
  lung = 0; depasire = false; linie[0] = 0;
  jAdaugaP(F("{\"seq\":"));
  char b[8]; utoa(seq, b, 10); jAdauga(b);
}
void jCheie(const __FlashStringHelper *k) { jAdaugaP(F(",\"")); jAdaugaP(k); jAdaugaP(F("\":")); }
void jNr(const __FlashStringHelper *k, long v) { jCheie(k); char b[12]; ltoa(v, b, 10); jAdauga(b); }
void jText(const __FlashStringHelper *k, const char *v) { jCheie(k); jAdauga("\""); jAdauga(v); jAdauga("\""); }
void jReal(const __FlashStringHelper *k, float v) { jCheie(k); char b[12]; dtostrf(v, 1, 1, b); jAdauga(b); }

void scrieLinie(Stream &s, uint8_t c) {
  const char hex[] = "0123456789ABCDEF";
  s.write((const uint8_t *)linie, lung);
  s.write('*'); s.write(hex[c >> 4]); s.write(hex[c & 0x0F]); s.write('\n');
}
// Aceeași linie (același seq) pleacă și la Pi, și la ESP.
void jTrimite() {
  jAdauga("}");
  if (depasire) return;   // nu trimitem JSON tăiat
  uint8_t c = crc8((const uint8_t *)linie, lung);
  scrieLinie(SERIAL_PI, c);
#if ESP_INTEGRAT
  scrieLinie(SERIAL_ESP, c);
#endif
  seq++;
}
// Doar la Pi (de ex. UID-ul cartelei: pagina de urgență a ESP-ului nu are ce face cu el).
void jTrimiteDoarPi() {
  jAdauga("}");
  if (depasire) return;
  scrieLinie(SERIAL_PI, crc8((const uint8_t *)linie, lung));
  seq++;
}

// ============================ UTILE ================================
bool piOnline(unsigned long acum)  { return piVazut && (acum - ultimHeartbeat < HEARTBEAT_TIMEOUT_MS); }
bool espOnline(unsigned long acum) { return espVazut && (acum - ultimPingEsp < ESP_TIMEOUT_MS); }
bool alarmaActiva() { return alarmaGaz || alarmaCo || alarmaFlacara; }
// lumina dintr-o camera e aprinsa doar cu curent de la retea si cu Pi-ul viu
bool luminaAprinsa(uint8_t c) { return luminaCamera[c] && mod == MOD_NORMAL && !autonom; }
// camera are macar o lumina montata?
bool areLumina(uint8_t c) {
  for (uint8_t i = 0; i < NR_LUMINI; i++) if (LUMINI[i].montat && LUMINI[i].camera == c) return true;
  return false;
}
bool releuExista(uint8_t f) { return RELEE[f].montat && RELEE[f].pin != NIMIC; }

bool incalzire() {
  return calib == CAL_VERIFICARE || calib == CAL_INCALZIRE || (calib == CAL_MASURARE && !calibManual);
}

uint16_t pragSenzor(uint8_t i) {
  const StareSenzor &s = st[i];
  if (incalzire() || !s.bazaOk) return PRAG_ABSOLUT;
  uint16_t p = s.baza + (SENZORI[i].tip == S_MQ7 ? PRAG_PESTE_BAZA_MQ7 : PRAG_PESTE_BAZA_MQ2);
  return p > 1000 ? 1000 : p;
}

// cel mai mic prag dintre senzorii de un tip (pentru mesajul "sistem")
int16_t pragMinim(uint8_t tip) {
  int16_t p = -1;
  for (uint8_t i = 0; i < NR_SENZORI; i++)
    if (SENZORI[i].montat && SENZORI[i].tip == tip && (p < 0 || pragSenzor(i) < (uint16_t)p)) p = pragSenzor(i);
  return p;
}

uint16_t valoareMaxima(uint8_t tip) {
  uint16_t m = 0;
  for (uint8_t i = 0; i < NR_SENZORI; i++)
    if (SENZORI[i].montat && SENZORI[i].tip == tip && st[i].val > m) m = st[i].val;
  return m;
}

float temperaturaCasa() {
  float s = 0; uint8_t n = 0;
  for (uint8_t i = 0; i < NR_SENZORI; i++)
    if (SENZORI[i].montat && esteDht(SENZORI[i].tip) && !st[i].eroare && !isnan(st[i].t)) { s += st[i].t; n++; }
  return n ? s / n : NAN;
}

int8_t tempInt8() {
  float t = temperaturaCasa();
  if (isnan(t)) return -128;
  long r = lround(t);
  return (int8_t)(r < -127 ? -127 : (r > 127 ? 127 : r));
}

uint16_t citesteMedie(int8_t pin) {
  uint16_t s = 0;
  for (uint8_t i = 0; i < 4; i++) s += analogRead(pin);
  return s / 4;
}
uint16_t citesteMv(int8_t pin, uint8_t divizor) {
  return (uint16_t)((uint32_t)citesteMedie(pin) * VCC_MV * divizor / 1023UL);
}
uint16_t minutAcum() { return (uint16_t)(millis() / 60000UL); }

bool oriceEroare() {
  for (uint8_t i = 0; i < NR_SENZORI; i++) if (SENZORI[i].montat && st[i].eroare) return true;
  return false;
}
bool eroareSiguranta() {   // un senzor de gaz/CO e defect
  for (uint8_t i = 0; i < NR_SENZORI; i++)
    if (SENZORI[i].montat && st[i].eroare && (SENZORI[i].tip == S_MQ2 || SENZORI[i].tip == S_MQ7)) return true;
  return false;
}

void adaugaLista(char *out, size_t n, const char *s) {
  if (out[0]) strlcat(out, ",", n);
  strlcat(out, s, n);
}

const char *textMod() {
  switch (mod) {
    case MOD_STANDBY: return "standby";
    case MOD_CRITIC:  return "critic";
    default:          return "normal";
  }
}

// ========================= EEPROM: BAZE MQ =========================
uint16_t adrSlot(uint8_t k) { return ADR_BAZE + k * sizeof(SlotBaza); }

bool citesteBaza(uint8_t tip, uint8_t pin, uint16_t &baza) {
  for (uint8_t k = 0; k < NR_SLOTURI; k++) {
    SlotBaza s; EEPROM.get(adrSlot(k), s);
    if (s.tip == tip && s.pin == pin) { baza = s.baza; return true; }
  }
  return false;
}

void salveazaBaza(uint8_t tip, uint8_t pin, uint16_t baza) {
  int8_t liber = -1;
  for (uint8_t k = 0; k < NR_SLOTURI; k++) {
    SlotBaza s; EEPROM.get(adrSlot(k), s);
    if (s.tip == tip && s.pin == pin) {
      if (abs((int)s.baza - (int)baza) > 5) { s.baza = baza; EEPROM.put(adrSlot(k), s); }  // cruțăm EEPROM-ul
      return;
    }
    if (s.tip == 0xFF && liber < 0) liber = k;
  }
  if (liber >= 0) { SlotBaza s = {tip, (uint8_t)pin, baza}; EEPROM.put(adrSlot(liber), s); }
}

// ========================= JURNAL EEPROM ===========================
void salveazaAntet() { EEPROM.put(ADR_ANTET, antet); }

// Un ordin al Pi-ului care trebuie ținut minte. EEPROM.put scrie doar octeții schimbați.
void seteazaSteag(uint8_t steag, bool pornit) {
  uint8_t nou = pornit ? (antet.steaguri | steag) : (antet.steaguri & ~steag);
  if (nou != antet.steaguri) { antet.steaguri = nou; salveazaAntet(); }
}

void initJurnal() {
  nrMaxInreg = (EEPROM.length() - ADR_INREG) / sizeof(Inregistrare);
  EEPROM.get(ADR_ANTET, antet);
  if (antet.magic != MAGIC || antet.versiune != VERSIUNE_EEPROM || antet.cap >= nrMaxInreg || antet.nr > nrMaxInreg) {
    memset(&antet, 0, sizeof(antet));
    antet.magic = MAGIC; antet.versiune = VERSIUNE_EEPROM;
    salveazaAntet();
    SlotBaza gol = {0xFF, 0xFF, 0xFFFF};
    for (uint8_t k = 0; k < NR_SLOTURI; k++) EEPROM.put(adrSlot(k), gol);
  }
  watchdogPi = WATCHDOG_PI && (antet.steaguri & STEAG_WATCHDOG);
  sursaActiva = releuExista(R_BATERIE) && DETECTIE_CURENT && (antet.steaguri & STEAG_SURSA);
  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    uint16_t b;
    if (SENZORI[i].montat && esteMq(SENZORI[i].tip) && citesteBaza(SENZORI[i].tip, SENZORI[i].pin, b) && b <= BAZA_MAX_VALIDA) {
      st[i].baza = b; st[i].bazaOk = true;
    }
  }
}

void scrieJurnal(uint8_t tip, uint16_t gaz, uint16_t co) {
  Inregistrare r;
  r.minut = minutAcum(); r.tip = tip; r.gaz = gaz; r.co = co; r.temp = tempInt8();
  EEPROM.put(ADR_INREG + antet.cap * sizeof(Inregistrare), r);
  antet.cap = (antet.cap + 1) % nrMaxInreg;
  if (antet.nr < nrMaxInreg) antet.nr++;
  salveazaAntet();
}
void scrieJurnal(uint8_t tip) { scrieJurnal(tip, valoareMaxima(S_MQ2), valoareMaxima(S_MQ7)); }

const char *numeEveniment(uint8_t t) {
  switch (t) {
    case EV_PORNIRE:         return "pornire";
    case EV_CADERE_CURENT:   return "cadere_curent";
    case EV_PERIODIC:        return "periodic";
    case EV_ALARMA_GAZ:      return "alarma_gaz";
    case EV_ALARMA_CO:       return "alarma_co";
    case EV_ALARMA_FLACARA:  return "alarma_flacara";
    case EV_ALARMA_STOP:     return "alarma_stop";
    case EV_BATERIE_CRITICA: return "baterie_critica";
    case EV_REVENIRE_CURENT: return "revenire_curent";
    case EV_SENZOR_DEFECT:   return "senzor_defect";
    case EV_ALARMA_APA:      return "alarma_apa";
    case EV_RESTART_PI:      return "restart_pi";
    default:                 return "necunoscut";
  }
}

void incepeDump() {
  dumpActiv = true; dumpIdx = 0;
  dpInPauza = dpArePauza = dpIncompleta = dpUltimaIncompleta = false;
  dpStart = dpIncidente = dpUltimaIncidente = 0;
  dpUltimaDurata = -1;
}

// O înregistrare pe tură de loop(), ca să nu blocăm senzorii.
void pasDump() {
  if (!dumpActiv) return;
  if (dumpIdx < antet.nr) {
    uint16_t idx = (antet.cap + nrMaxInreg - antet.nr + dumpIdx) % nrMaxInreg;
    Inregistrare r;
    EEPROM.get(ADR_INREG + idx * sizeof(Inregistrare), r);
    switch (r.tip) {
      case EV_CADERE_CURENT:
        if (dpInPauza) dpIncompleta = true;
        dpInPauza = true; dpStart = r.minut; dpIncidente = 0;
        break;
      case EV_PORNIRE:
        if (dpInPauza) dpIncompleta = true;
        break;
      case EV_REVENIRE_CURENT:
        dpArePauza = true;
        if (dpInPauza) { dpUltimaDurata = (int32_t)r.minut - dpStart; dpUltimaIncidente = dpIncidente; dpUltimaIncompleta = dpIncompleta; }
        else { dpUltimaDurata = -1; dpUltimaIncidente = 0; dpUltimaIncompleta = true; }
        dpInPauza = false; dpIncompleta = false;
        break;
      case EV_ALARMA_GAZ: case EV_ALARMA_CO: case EV_ALARMA_FLACARA: case EV_ALARMA_APA:
      case EV_BATERIE_CRITICA: case EV_SENZOR_DEFECT:
        if (dpInPauza) dpIncidente++;
        break;
    }
    jInceput();
    jText(F("tip"), "log");
    jNr(F("nr"), dumpIdx);
    jNr(F("min"), r.minut);
    jText(F("ev"), numeEveniment(r.tip));
    if (r.tip == EV_PORNIRE) {
      jText(F("motiv"), textMotivReset((uint8_t)r.gaz));
    } else if (r.tip == EV_RESTART_PI) {
      jNr(F("incercare"), r.gaz);
    } else if (r.tip == EV_SENZOR_DEFECT) {
      jText(F("senzor"), numeTip((uint8_t)r.co));
      if (r.gaz < NR_SENZORI) jText(F("camera"), NUME_CAMERA[SENZORI[r.gaz].camera]);
    } else {
      jNr(F("gaz"), r.gaz);
      jNr(F("co"), r.co);
    }
    if (r.temp != -128) jNr(F("t"), r.temp);
    jTrimite();
    dumpIdx++;
  } else {
    jInceput();
    jText(F("tip"), "log_sfarsit");
    jNr(F("total"), antet.nr);
    jNr(F("acum_min"), minutAcum());
    jNr(F("ultima_pauza_min"), dpArePauza ? dpUltimaDurata : -1);
    jNr(F("incidente_pauza"), dpArePauza ? dpUltimaIncidente : 0);
    jNr(F("pauza_incompleta"), dpArePauza && dpUltimaIncompleta ? 1 : 0);
    jNr(F("pauza_in_curs"), dpInPauza ? 1 : 0);
    jTrimite();
    dumpActiv = false;
  }
}

// ======================= MESAJE CĂTRE PI / ESP =====================
// Combină toți senzorii unei camere într-un singur mesaj.
void agrega(uint8_t c, Agregat &a) {
  memset(&a, 0, sizeof(a));
  a.gaz = a.co = a.aer = -1;
  a.flacara = a.pir = a.apa = a.pat = a.prezenta = -1;
  float sumT = 0, sumH = 0;
  uint8_t nT = 0;
  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    const DefSenzor &d = SENZORI[i];
    if (!d.montat || d.camera != c) continue;
    a.montat = true;
    if (!esteActiv(d.tip)) continue;
    if (mod == MOD_CRITIC && esteDht(d.tip)) continue;
    StareSenzor &s = st[i];
    a.areCeva = true;
    switch (d.tip) {
      case S_DHT11: case S_DHT22:
        if (!s.eroare && !isnan(s.t)) { sumT += s.t; sumH += s.h; nT++; }
        break;
      case S_MQ2:   if ((int16_t)s.val > a.gaz) a.gaz = s.val; if (s.alarma.activa) a.alarma = true; break;
      case S_MQ7:   if ((int16_t)s.val > a.co)  a.co = s.val;  if (s.alarma.activa) a.alarma = true; break;
      case S_MQ135: if ((int16_t)s.val > a.aer) a.aer = s.val; break;
      case S_FLACARA: if (s.digital || a.flacara < 0) a.flacara = s.digital; if (s.alarma.activa) a.alarma = true; break;
      case S_PIR: {
        bool p = s.latch || digitalRead(d.pin) == HIGH;
        s.latch = false;
        if (p || a.pir < 0) a.pir = p;
        break;
      }
      case S_APA: if (s.digital || a.apa < 0) a.apa = s.digital; if (s.digital) a.alarma = true; break;
      case S_PAT: if (s.digital || a.pat < 0) a.pat = s.digital; break;
      case S_PREZENTA: {   // ca PIR-ul: 1 = cineva la usa de la ultimul mesaj
        bool p = s.latch || digitalRead(d.pin) == HIGH;
        s.latch = false;
        if (p || a.prezenta < 0) a.prezenta = p;
        break;
      }
    }
    if (s.eroare && !strstr(a.eroare, numeTip(d.tip))) adaugaLista(a.eroare, sizeof(a.eroare), numeTip(d.tip));
  }
  if (nT) { a.areT = true; a.t = sumT / nT; a.h = sumH / nT; }
}

// fortat = trimite chiar dacă nu are senzori activi.
// O cameră cu senzori montați, dar toți opriți (baterie / mod autonom), trimite
// "economie":1: pagina de urgență știe că e oprită intenționat, nu defectă.
void trimiteCamera(uint8_t c, bool fortat) {
  Agregat a;
  agrega(c, a);
  bool areCeva = a.areCeva || fortat;
  bool economie = restrans() && a.montat && !a.areCeva;
  if (economie) areCeva = true;
  jInceput();
  jText(F("camera"), NUME_CAMERA[c]);
  if (economie) jNr(F("economie"), 1);
  if (a.areT) { jReal(F("t"), a.t); jReal(F("h"), a.h); }
  if (a.gaz >= 0) jNr(F("gaz"), a.gaz);
  if (a.co >= 0) jNr(F("co"), a.co);
  if (a.aer >= 0) jNr(F("aer"), a.aer);
  if (a.flacara >= 0) jNr(F("flacara"), a.flacara);
  if (a.pir >= 0) jNr(F("pir"), a.pir);
  if (a.apa >= 0) jNr(F("apa"), a.apa);
  if (a.pat >= 0) jNr(F("pat"), a.pat);
  if (a.prezenta >= 0) jNr(F("prezenta"), a.prezenta);
  if (a.alarma) jNr(F("alarma"), 1);
  if (c == HOL) {
    if (USA_MONTATA && !autonom) { jNr(F("usa"), usaDeschisa ? 1 : 0); if (!restrans()) areCeva = true; }
    if (sonerieDeTrimis) { jNr(F("sonerie"), 1); sonerieDeTrimis = false; areCeva = true; }
  }
  if (a.eroare[0]) jText(F("eroare"), a.eroare);
  jNr(F("curent"), curentPrezent ? 1 : 0);
  if (areCeva) jTrimite();
}

void trimiteSistem(unsigned long acum) {
  char a[24] = "", e[80] = "", r[NR_FUNCTII + 1];
  if (alarmaGaz) adaugaLista(a, sizeof(a), "gaz");
  if (alarmaCo) adaugaLista(a, sizeof(a), "co");
  if (alarmaFlacara) adaugaLista(a, sizeof(a), "flacara");
  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    if (!SENZORI[i].montat || !st[i].eroare) continue;
    char x[20];
    snprintf(x, sizeof(x), "%s@%s", numeTip(SENZORI[i].tip), NUME_CAMERA[SENZORI[i].camera]);
    adaugaLista(e, sizeof(e), x);
  }
  for (uint8_t f = 0; f < NR_FUNCTII; f++) r[f] = releuExista(f) ? (stareReleu[f] ? '1' : '0') : '-';
  r[NR_FUNCTII] = 0;

  jInceput();
  jText(F("tip"), "sistem");
  jNr(F("curent"), curentPrezent ? 1 : 0);
  jNr(F("baterie"), bateriePct);
  if (simPana) jNr(F("simulare"), 1);
  jText(F("mod"), textMod());
  jNr(F("autonom"), autonom ? 1 : 0);
  {
    char l[NR_CAMERE + 1];   // "01---": hol, living, bucatarie, baie, dormitor; '-' = nemontata
    for (uint8_t c = 0; c < NR_CAMERE; c++) l[c] = areLumina(c) ? (luminaAprinsa(c) ? '1' : '0') : '-';
    l[NR_CAMERE] = 0;
    jText(F("lumini"), l);
  }
  jNr(F("pi"), piOnline(acum) ? 1 : 0);
#if ESP_INTEGRAT
  jNr(F("esp"), espOnline(acum) ? 1 : 0);
#endif
  jText(F("alarma"), a);
  jNr(F("apa"), apa ? 1 : 0);
  jNr(F("apa_blocata"), apaBlocata ? 1 : 0);
  jText(F("erori"), e);
  jNr(F("incalzire"), incalzire() ? 1 : 0);
  jNr(F("calib_invalida"), calibInvalida ? 1 : 0);
  int16_t p = pragMinim(S_MQ2); if (p >= 0) jNr(F("prag_gaz"), p);
  p = pragMinim(S_MQ7);         if (p >= 0) jNr(F("prag_co"), p);
  jText(F("relee"), r);
  if (LUMINA_INTRARE_MONTATA) jNr(F("lumina_intrare"), (luminaIntrare && mod == MOD_NORMAL) ? 1 : 0);
  if (releuExista(R_BATERIE)) { jText(F("sursa_pi"), piPeBaterie ? "baterie" : "retea"); jNr(F("sursa_activa"), sursaActiva ? 1 : 0); }
#if WATCHDOG_PI
  jNr(F("watchdog_pi"), watchdogPi ? 1 : 0);
  jNr(F("restart_pi"), piRestarturi);
#endif
#if RFID_MONTAT
  jNr(F("rfid"), rfidOk ? 1 : 0);
#endif
  jNr(F("crc_gresit"), crcGresitCmd);
  jNr(F("uptime_s"), (long)(acum / 1000UL));
  jTrimite();
}

// Ce e montat (o dată la pornire și la STARE): interfața poate face gri
// automat camerele fără senzori, fără să mai modifice codul.
void trimiteConfig() {
  char s[300] = "", r[60] = "";
  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    if (!SENZORI[i].montat) continue;
    char x[20];
    snprintf(x, sizeof(x), "%s@%s", numeTip(SENZORI[i].tip), NUME_CAMERA[SENZORI[i].camera]);
    adaugaLista(s, sizeof(s), x);
  }
  for (uint8_t f = 0; f < NR_FUNCTII; f++) if (releuExista(f)) adaugaLista(r, sizeof(r), NUME_RELEU[f]);
  jInceput();
  jText(F("tip"), "config");
  jText(F("senzori"), s);
  jText(F("relee"), r);
  jNr(F("buzzer"), BUZZER_MONTAT ? 1 : 0);
  jNr(F("sonerie"), SONERIE_MONTATA ? 1 : 0);
  jNr(F("usa"), USA_MONTATA ? 1 : 0);
  jNr(F("lumina_intrare"), LUMINA_INTRARE_MONTATA ? 1 : 0);
  jNr(F("rfid"), RFID_MONTAT ? 1 : 0);
  jNr(F("sursa_pi"), (releuExista(R_BATERIE) && DETECTIE_CURENT) ? 1 : 0);
  jNr(F("watchdog_pi"), (WATCHDOG_PI && releuExista(R_PI_DISPLAY)) ? 1 : 0);
  jTrimite();
}

void trimiteTot(unsigned long acum) {
  for (uint8_t c = 0; c < NR_CAMERE; c++) trimiteCamera(c, false);
  trimiteSistem(acum);
}

void trimiteAck(const char *cmd, bool ok, const char *motiv, Sursa sursa) {
  jInceput();
  jText(F("tip"), "ack");
  jText(F("cmd"), cmd);
  jNr(F("ok"), ok ? 1 : 0);
  if (motiv) jText(F("motiv"), motiv);
  jText(F("sursa"), sursa == SURSA_ESP ? "esp" : "pi");
  jTrimite();
}

// ============================== IEȘIRI =============================
void scrieReleu(uint8_t f, bool pornit) {
  stareReleu[f] = pornit;
  if (!releuExista(f)) return;
  bool energizat = pornit ^ RELEE[f].peNC;
  bool nivel = energizat ^ RELEU_ACTIV_LOW;   // activ LOW: energizat -> LOW
  digitalWrite(RELEE[f].pin, nivel ? HIGH : LOW);
}

void scrieLed(int8_t pin, bool montat, bool aprins) { if (montat && pin != NIMIC) digitalWrite(pin, aprins ? HIGH : LOW); }

// Pe baterie, Pi-ul și display-ul rămân pornite până la una din condițiile din config.h
// (bateria sub BAT_TAIE_PI_PCT, Pi-ul oprit singur, bateria nemăsurabilă + timp).
// Odată tăiat, Pi-ul rămâne tăiat până revine curentul (piTaiat).
bool taiePiPeBaterie(unsigned long acum) {
  if (!TAIE_PI_LA_STANDBY || mod == MOD_NORMAL) return false;
  if (piTaiat || mod == MOD_CRITIC) return true;
  unsigned long peBaterie = acum - standbyStart;
  if (cntBaterieTaiePi >= 10) return true;
  if (bateriePct < 0 && peBaterie >= TAIE_PI_DUPA_MS) return true;
  // tăcerea Pi-ului: de la ultimul HEARTBEAT sau, dacă tăcea deja, de la începutul penei
  unsigned long ref = (piVazut && (long)(ultimHeartbeat - standbyStart) > 0) ? ultimHeartbeat : standbyStart;
  return acum - ref >= TAIE_PI_TACUT_MS;
}

void actualizeazaIesiri(unsigned long acum) {
  bool alarmaAer = alarmaGaz || alarmaCo || (alarmaFlacara && FLACARA_PORNESTE_VENTILATOR);
  if (alarmaAer) { aFostAlarmaAer = true; ultimaAlarmaAerMs = acum; }
  bool ventilatieDupa = aFostAlarmaAer && (acum - ultimaAlarmaAerMs < VENTILATIE_DUPA_ALARMA_MS);
  bool normal = (mod == MOD_NORMAL);

  scrieReleu(R_VENTILATOR, alarmaAer || ventilatieDupa || (normal && cerutReleu[R_VENTILATOR]));
  bool lumini = normal && !autonom && cerutReleu[R_LUMINI];   // neesențiale când Pi-ul e căzut
  if (lumini && clipesteLumini) lumini = (acum % 600) < 300;   // alerte vizuale (deficiențe de auz)
  scrieReleu(R_LUMINI, lumini);
  bool r3 = true;
  if (taiePiPeBaterie(acum)) { r3 = false; piTaiat = true; }
  if (ciclarePi) {
    if (acum - ciclarePiStart < PI_TAIERE_MS) r3 = false;
    else { ciclarePi = false; piPornitLa = acum; piRaspunsDupaPornire = false; }   // Pi-ul pornește acum
  }
  scrieReleu(R_PI_DISPLAY, r3);
#if SIMULARE_ALIMENTARE
  if (SIM_RELEU_D3_TAIE_PI) scrieReleu(R_BATERIE, simPana && piTaiat);
#endif
  scrieReleu(R_VALVA, normal && cerutReleu[R_VALVA] && !apaBlocata);

  // lumina de la intrare: se stinge singură; pe baterie e neesențială
  if (luminaIntrare && acum - luminaIntrareStart >= LUMINA_INTRARE_MS) luminaIntrare = false;
  scrieLed(PIN_LUMINA_INTRARE, LUMINA_INTRARE_MONTATA, normal && !autonom && luminaIntrare);
  for (uint8_t i = 0; i < NR_LUMINI; i++)
    if (LUMINI[i].montat) digitalWrite(LUMINI[i].pin, luminaAprinsa(LUMINI[i].camera) ^ LUMINA_ACTIV_LOW ? HIGH : LOW);
  // comutatorul retea -> baterie (RELEU:5): îl conduce verificaSursaPi(), la fiecare tură

  bool alarma = alarmaActiva();
  bool online = piOnline(acum);

  // buzzer (când va fi montat)
  bool b = false;
  if (alarma) b = (acum % 500) < 300;
  if (buzzerPi) b = true;
  if (bipSonerie) {
    unsigned long t = acum - bipSonerieStart;
    if (t < 150 || (t >= 250 && t < 400)) b = true;
    if (t >= 400) bipSonerie = false;
  }
  if (!online && eroareSiguranta() && (acum % 30000UL) < 100) b = true;
  if (!online && apa && (acum % 2000) < 100) b = true;
  if (BUZZER_MONTAT && PIN_BUZZER != NIMIC) digitalWrite(PIN_BUZZER, b ? HIGH : LOW);

  // LED-ul de pe placă (13): un singur LED, priorități
  bool s;
  if (alarma)                   s = (acum % 250) < 125;   // clipește foarte repede
  else if (apa)                 s = (acum % 500) < 250;
  else if (oriceEroare())       s = (acum % 1000) < 100 || ((acum % 1000) >= 200 && (acum % 1000) < 300);  // dublu
  else if (!online)             s = (acum % 1000) < 500;  // Pi offline
  else if (mod != MOD_NORMAL)   s = (acum % 2000) < 100;  // pe baterie
  else if (incalzire())         s = (acum % 2000) < 1000;
  else                          s = true;                 // totul OK
  digitalWrite(PIN_LED_STATUS, s ? HIGH : LOW);

  // LED-uri separate (când vor fi montate)
  scrieLed(PIN_LED_ROSU, LED_ROSU_MONTAT, alarma ? (acum % 250) < 125 : (apa ? (acum % 1000) < 500 : false));
  scrieLed(PIN_LED_GALBEN, LED_GALBEN_MONTAT, oriceEroare() ? (acum % 400) < 200 : !online);
  scrieLed(PIN_LED_VERDE, LED_VERDE_MONTAT, mod == MOD_NORMAL ? (incalzire() ? (acum % 1000) < 500 : true) : (acum % 2000) < 100);
}

// ======================== LUMINA DE LA INTRARE =====================
// Aprinsă de PIR-ul din hol, de sonerie sau la cererea camerei (prea
// întuneric pentru recunoașterea feței). Fiecare aprindere prelungește 30 s.
void aprindeLuminaIntrare(unsigned long acum) {
  luminaIntrare = true;
  luminaIntrareStart = acum;
}

// =============================== UȘA ===============================
bool deschideUsa(unsigned long acum) {
  if (!USA_MONTATA) return false;
  if (USA_CU_SERVO) {
#if USA_CU_SERVO
    if (!servoUsa.attached()) servoUsa.attach(PIN_USA);
    servoUsa.write(UNGHI_USA_DESCHISA);
    detasareServo = false;
#endif
  } else {
    digitalWrite(PIN_USA, HIGH);
  }
  bool eraInchisa = !usaDeschisa;
  usaDeschisa = true;
  usaDeschisaLa = acum;
  if (eraInchisa) trimiteCamera(HOL, true);
  return true;
}

void inchideUsa(unsigned long acum) {
  if (!USA_MONTATA) return;
  if (USA_CU_SERVO) {
#if USA_CU_SERVO
    if (!servoUsa.attached()) servoUsa.attach(PIN_USA);
    servoUsa.write(UNGHI_USA_INCHISA);
    detasareServo = true; detasareServoLa = acum;
#endif
  } else {
    digitalWrite(PIN_USA, LOW);
  }
  bool eraDeschisa = usaDeschisa;
  usaDeschisa = false;
  if (eraDeschisa) trimiteCamera(HOL, true);
}

void gestioneazaUsa(unsigned long acum) {
  if (usaDeschisa && acum - usaDeschisaLa >= USA_DESCHISA_MS) inchideUsa(acum);
#if USA_CU_SERVO
  if (detasareServo && acum - detasareServoLa >= 800) { servoUsa.detach(); detasareServo = false; }
#endif
}

// ===================== MOD AUTONOM (Pi căzut) ======================
// Apelat la fiecare tură și imediat ce vine o comandă de la Pi.
void actualizeazaAutonom(unsigned long acum) {
  bool nou = !piOnline(acum);
  if (nou == autonom) return;
  autonom = nou;
  if (autonom) {
    // Pi-ul a murit: oprim tot ce ținea doar de el
    cerutReleu[R_LUMINI] = false; clipesteLumini = false;
    for (uint8_t c = 0; c < NR_CAMERE; c++) luminaCamera[c] = false;
    luminaIntrare = false; bipSonerie = false; sonerieDeTrimis = false;
  } else {
    // senzorii opriți n-au fost citiți: să nu pară "înghețați" sau cu mișcare veche
    for (uint8_t i = 0; i < NR_SENZORI; i++) { st[i].ultimaSchimbare = acum; st[i].latch = false; st[i].ant = false; }
  }
}

// ================ RELEUL DE SURSĂ (alimentator / baterie) ==========
// Apelat la FIECARE trecere prin loop(), înaintea oricărui alt lucru: Pi-ul are
// doar câteva milisecunde de rezervă. O singură citire (~0,1 ms), fără medie.
// Detecția „oficială” a penei (standby, jurnal, mesajul către Pi) rămâne în
// verificaAlimentare(), cu confirmări: o pană scurtă mută doar sursa.
void verificaSursaPi(unsigned long acum) {
#if DETECTIE_CURENT
  if (!releuExista(R_BATERIE)) return;
  uint16_t mv = (uint16_t)((uint32_t)analogRead(PIN_CURENT) * VCC_MV * DIVIZOR_CURENT / 1023UL);
  bool reteaAcum = mv > (piPeBaterie ? PRAG_REVENIRE_MV : PRAG_CADERE_MV);   // histerezis
  if (!reteaAcum) reteaBunaDin = acum;
  bool reteaStabila = reteaAcum && curentPrezent && acum - reteaBunaDin >= SURSA_PI_REVENIRE_MS;
  // Neactivat de Pi: nu trecem pe baterie; dacă e deja pe baterie, rămâne până revine rețeaua.
  bool baterie = !reteaStabila && (sursaActiva || piPeBaterie);
  if (baterie == piPeBaterie) return;
  piPeBaterie = baterie;
  scrieReleu(R_BATERIE, baterie);   // NO = baterie: acționat doar cât stă pe baterie
  trimiteSistem(acum);
#else
  (void)acum;
#endif
}

// ===================== WATCHDOG PENTRU PI ==========================
// Pi-ul trimite HEARTBEAT la 5 s. Dacă tace prea mult (blocat, kernel panic,
// backend mort), îi tăiem curentul prin releul 3 (contact NC) și îl repornim.
// Două limite: PI_PORNIRE_MAX_MS după ce a primit curent (boot + backend) și
// PI_BLOCAT_DUPA_MS după ultimul HEARTBEAT. După PI_RESTARTURI_MAX încercări
// fără niciun HEARTBEAT renunțăm: e o defecțiune, nu un blocaj.
void verificaWatchdogPi(unsigned long acum) {
#if WATCHDOG_PI
  if (!watchdogPi || mod != MOD_NORMAL || ciclarePi || !releuExista(R_PI_DISPLAY)) return;
  if (piRestarturi >= PI_RESTARTURI_MAX) return;
  unsigned long ref = piRaspunsDupaPornire ? ultimHeartbeat : piPornitLa;
  unsigned long limita = piRaspunsDupaPornire ? PI_BLOCAT_DUPA_MS : PI_PORNIRE_MAX_MS;
  if (acum - ref < limita) return;

  piRestarturi++;
  scrieJurnal(EV_RESTART_PI, piRestarturi, 0);
  ciclarePi = true; ciclarePiStart = acum;
  actualizeazaIesiri(acum);   // taie curentul imediat
  trimiteSistem(acum);        // pagina de urgență a ESP-ului vede "restart_pi"
#else
  (void)acum;
#endif
}

// ============================ COMENZI ==============================
int8_t hexVal(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

void executaComanda(char *cmd, unsigned long acum, Sursa sursa) {
  uint8_t n = strlen(cmd);
  while (n && cmd[n - 1] == ' ') cmd[--n] = 0;
  while (*cmd == ' ') { cmd++; n--; }
  if (!n) return;
  for (uint8_t i = 0; i < n; i++) {
    char c = toupper(cmd[i]);
    if (!((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == ':' || c == '_' || c == '*')) c = '?';
    cmd[i] = c;
  }
  // CRC: opțional de la Pi, OBLIGATORIU de la ESP (la pornire ESP-ul scoate
  // "gunoi" pe serial - liniile fără CRC valid de la ESP se ignoră în tăcere)
  char *stea = strrchr(cmd, '*');
  if (stea) {
    int8_t h = hexVal(stea[1]), l = hexVal(stea[2]);
    bool crcOk = h >= 0 && l >= 0 && stea[3] == 0 && crc8((const uint8_t *)cmd, stea - cmd) == (uint8_t)(h << 4 | l);
    *stea = 0;
    if (!crcOk) {
      crcGresitCmd++;
      if (sursa == SURSA_PI) trimiteAck(cmd, false, "crc", sursa);
      return;
    }
  } else if (sursa == SURSA_ESP) {
    return;
  }

  // ---------------- comenzi de la ESP: doar ce e strict necesar ----------------
  if (sursa == SURSA_ESP) {
    espVazut = true; ultimPingEsp = acum;
    if (!strcmp(cmd, "ESP:PING")) return;
    if (!strcmp(cmd, "STARE")) { trimiteConfig(); trimiteTot(acum); return; }
    // oprirea penei SIMULATE din pagina plăcii (cu parolă); nu atinge nimic real
    if (!strcmp(cmd, "PANA:OFF") && simPana) { simuleazaPana(false, acum); trimiteAck(cmd, true, NULL, sursa); return; }
    bool ventOn = !strcmp(cmd, "RELEU:1:ON"), ventOff = !strcmp(cmd, "RELEU:1:OFF");
    if (!ventOn && !ventOff) { trimiteAck(cmd, false, "interzis_esp", sursa); return; }
    // ESP-ul comandă doar cât timp Pi-ul e căzut (apărare în adâncime)
    if (piOnline(acum)) { trimiteAck(cmd, false, "pi_activ", sursa); return; }
    // altfel continuă mai jos, ca o comandă RELEU normală
  } else {
    piVazut = true; ultimHeartbeat = acum;   // orice comandă validă de la Pi = Pi viu
    piRaspunsDupaPornire = true; piRestarturi = 0;
    actualizeazaAutonom(acum);
    if (!strcmp(cmd, "HEARTBEAT")) return;
    if (!strcmp(cmd, "WATCHDOG:ON") || !strcmp(cmd, "WATCHDOG:OFF")) {
      bool ok = WATCHDOG_PI && releuExista(R_PI_DISPLAY);
      if (ok) {
        watchdogPi = !strcmp(cmd + 9, "ON");
        seteazaSteag(STEAG_WATCHDOG, watchdogPi);
      }
      trimiteAck(cmd, ok, ok ? NULL : "fara_watchdog", sursa);
      if (ok) trimiteSistem(acum);
      return;
    }
    if (!strcmp(cmd, "SURSA:ON") || !strcmp(cmd, "SURSA:OFF")) {
      bool ok = releuExista(R_BATERIE) && DETECTIE_CURENT;
      if (ok) { sursaActiva = !strcmp(cmd + 6, "ON"); seteazaSteag(STEAG_SURSA, sursaActiva); }
      trimiteAck(cmd, ok, ok ? NULL : "fara_sursa", sursa);
      if (ok) trimiteSistem(acum);
      return;
    }
    if (!strcmp(cmd, "STARE")) { trimiteConfig(); trimiteTot(acum); return; }
    if (!strcmp(cmd, "BUZZER:ON")) {
      buzzerPi = true;
      trimiteAck(cmd, BUZZER_MONTAT, BUZZER_MONTAT ? NULL : "fara_buzzer", sursa);
      return;
    }
    if (!strcmp(cmd, "BUZZER:OFF")) {
      buzzerPi = false;
      trimiteAck(cmd, !alarmaActiva(), alarmaActiva() ? "alarma_locala_activa" : NULL, sursa);
      return;
    }
    if (!strcmp(cmd, "USA:DESCHIDE")) { bool ok = deschideUsa(acum); trimiteAck(cmd, ok, ok ? NULL : "fara_usa", sursa); return; }
    if (!strcmp(cmd, "USA:INCHIDE"))  { inchideUsa(acum); trimiteAck(cmd, USA_MONTATA, USA_MONTATA ? NULL : "fara_usa", sursa); return; }
    if (!strcmp(cmd, "LUMINA:INTRARE:ON") || !strcmp(cmd, "LUMINA:INTRARE:OFF")) {
      if (!strcmp(cmd + 15, "ON")) aprindeLuminaIntrare(acum); else luminaIntrare = false;
      bool ok = LUMINA_INTRARE_MONTATA && mod == MOD_NORMAL;
      trimiteAck(cmd, ok, !LUMINA_INTRARE_MONTATA ? "fara_lumina" : (ok ? NULL : "standby"), sursa);
      return;
    }
    if (!strncmp(cmd, "LUMINA:", 7)) {   // LUMINA:<CAMERA>:ON|OFF (INTRARE e tratata mai sus)
      char *p = cmd + 7, *dp = strchr(p, ':');
      int8_t cam = -1;
      if (dp) {
        *dp = 0;
        for (uint8_t c = 0; c < NR_CAMERE; c++) if (!strcasecmp(p, NUME_CAMERA[c])) cam = c;
        *dp = ':';
      }
      bool on = dp && !strcmp(dp, ":ON"), off = dp && !strcmp(dp, ":OFF");
      if (cam < 0 || (!on && !off)) { trimiteAck(cmd, false, "format", sursa); return; }
      if (!areLumina(cam)) { trimiteAck(cmd, false, "fara_lumina", sursa); return; }
      if (mod != MOD_NORMAL && on) { trimiteAck(cmd, false, "standby", sursa); return; }
      luminaCamera[cam] = on;
      actualizeazaIesiri(acum);
      trimiteAck(cmd, true, NULL, sursa);
      trimiteSistem(acum);   // interfata vede imediat starea noua
      return;
    }
    if (!strcmp(cmd, "PANA:ON") || !strcmp(cmd, "PANA:OFF")) {
      if (SIMULARE_ALIMENTARE) simuleazaPana(!strcmp(cmd + 5, "ON"), acum);
      trimiteAck(cmd, SIMULARE_ALIMENTARE, SIMULARE_ALIMENTARE ? NULL : "fara_simulare", sursa);
      return;
    }
    if (!strcmp(cmd, "LOG:CITESTE")) { incepeDump(); return; }
    if (!strcmp(cmd, "LOG:STERGE")) { antet.cap = 0; antet.nr = 0; salveazaAntet(); trimiteAck(cmd, true, NULL, sursa); return; }
    if (!strcmp(cmd, "CALIBREAZA")) {
      calib = CAL_MASURARE; calibManual = true; nrCal = 0;
      for (uint8_t i = 0; i < NR_SENZORI; i++) st[i].sumaCal = 0;
      trimiteAck(cmd, true, NULL, sursa);
      return;
    }
  }

  if (!strncmp(cmd, "RELEU:", 6)) {
    char *p = cmd + 6;
    uint8_t nr = p[0] - '0';
    bool on = !strcmp(p + 1, ":ON"), off = !strcmp(p + 1, ":OFF");
    bool clip = !strcmp(p + 1, ":CLIPESTE");   // doar luminile: alerte vizuale
    if (nr < 1 || nr > NR_FUNCTII || (!on && !off && !clip) || (clip && nr - 1 != R_LUMINI)) { trimiteAck(cmd, false, "format", sursa); return; }
    uint8_t f = nr - 1;
    if (!releuExista(f)) { trimiteAck(cmd, false, "releu_inexistent", sursa); return; }
    if (f == R_PI_DISPLAY) { trimiteAck(cmd, false, "rezervat", sursa); return; }
    if (f == R_BATERIE) { trimiteAck(cmd, false, "automat", sursa); return; }   // doar Arduino il comuta
    if (f == R_VALVA && on) {
      if (apa) { trimiteAck(cmd, false, "apa_detectata", sursa); return; }
      apaBlocata = false;
    }
    cerutReleu[f] = on || clip;
    if (f == R_LUMINI) clipesteLumini = clip;
    actualizeazaIesiri(acum);
    if (mod != MOD_NORMAL) { trimiteAck(cmd, false, "standby", sursa); return; }
    if (f == R_LUMINI && autonom) { trimiteAck(cmd, false, "autonom", sursa); return; }
    if (!clip && stareReleu[f] != on) { trimiteAck(cmd, false, "alarma_locala_activa", sursa); return; }
    trimiteAck(cmd, true, NULL, sursa);
    return;
  }
  trimiteAck(cmd, false, "necunoscuta", sursa);
}

void citestePort(Stream &port, BufCmd &buf, Sursa sursa, unsigned long acum) {
  uint8_t max = 64;
  while (port.available() && max--) {
    char c = port.read();
    if (c == '\r') continue;
    if (c == '\n') {
      if (!buf.preaLung) { buf.b[buf.n] = 0; executaComanda(buf.b, acum, sursa); }
      buf.n = 0; buf.preaLung = false;
    } else if (buf.n < sizeof(buf.b) - 1) {
      buf.b[buf.n++] = c;
    } else {
      buf.preaLung = true;
    }
  }
}

// ============================ SENZORI ==============================
void citesteAnalog(uint8_t i, unsigned long acum) {
  StareSenzor &s = st[i];
  uint8_t tip = SENZORI[i].tip;
  uint16_t v = citesteMedie(SENZORI[i].pin);
  s.val = v;
  if (tip == S_APA) { s.digital = v > PRAG_APA; return; }   // 0 constant e normal (uscat)
  if (tip == S_PAT) { s.digital = v > PRAG_PAT; return; }   // 0 constant e normal (pat gol)
  // MQ: deconectat (0) / scurtcircuit (1023) continuu, sau "înghețat"
  if (v <= 3 || v >= 1020) { if (!s.extremActiv) { s.extremActiv = true; s.extremDin = acum; } }
  else s.extremActiv = false;
  if (v != s.ultimaVal) { s.ultimaVal = v; s.ultimaSchimbare = acum; }
  s.eroare = (s.extremActiv && acum - s.extremDin >= EXTREM_MS) || (acum - s.ultimaSchimbare >= INGHETAT_MS);
}

void citesteDigital(uint8_t i) {
  bool v = digitalRead(SENZORI[i].pin);
  st[i].digital = (SENZORI[i].tip == S_FLACARA && FLACARA_ACTIV_LOW) ? !v : v;
}

void citesteDht(uint8_t i, unsigned long acum) {
  StareSenzor &s = st[i];
  if (!s.dht) return;
  float t = s.dht->readTemperature();
  float h = s.dht->readHumidity();
  if (isnan(t) || isnan(h)) {
    if (s.nanCnt < 255) s.nanCnt++;
    if (s.nanCnt >= 3) { s.t = NAN; s.h = NAN; }
  } else {
    s.nanCnt = 0;
    if (t != s.t || h != s.h) s.ultimaSchimbare = acum;
    s.t = t; s.h = h;
  }
  s.eroare = s.nanCnt >= 3 || (acum - s.ultimaSchimbare >= DHT_INGHETAT_MS);
}

// DHT-urile se citesc pe rând (fiecare blochează întreruperile ~5 ms).
void citesteUrmatorulDht(unsigned long acum) {
  if (!nrDht) return;
  unsigned long pas = (autonom ? INTERVAL_DHT_AUTONOM_MS : INTERVAL_DHT_MS) / nrDht;
  if (pas < 250) pas = 250;
  if (acum - ultimDhtMs < pas) return;
  ultimDhtMs = acum;
  for (uint8_t k = 0; k < NR_SENZORI; k++) {
    uint8_t i = (urmDht + k) % NR_SENZORI;
    if (SENZORI[i].montat && esteDht(SENZORI[i].tip)) { citesteDht(i, acum); urmDht = (i + 1) % NR_SENZORI; return; }
  }
}

// +1 = a pornit, -1 = s-a oprit, 0 = nimic nou
int8_t evalueazaAlarma(Alarma &a, bool peste, bool liber, uint8_t confirmari, unsigned long acum) {
  if (!a.activa) {
    if (peste) { if (++a.cntPeste >= confirmari) { a.activa = true; a.areLiber = false; return 1; } }
    else a.cntPeste = 0;
  } else {
    if (liber) {
      if (!a.areLiber) { a.areLiber = true; a.liberDin = acum; }
      else if (acum - a.liberDin >= TIMP_OPRIRE_ALARMA_MS) { a.activa = false; a.cntPeste = 0; return -1; }
    } else {
      a.areLiber = false;
    }
  }
  return 0;
}

void evalueazaAlarme(unsigned long acum) {
  uint8_t conf = (mod == MOD_NORMAL) ? CONFIRMARI_ALARMA : 1;
  bool gaz = false, co = false, fl = false, apaNou = false;
  uint8_t camereSchimbate = 0;

  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    const DefSenzor &d = SENZORI[i];
    if (!d.montat) continue;
    StareSenzor &s = st[i];
    int8_t r = 0;
    if (d.tip == S_MQ2 || d.tip == S_MQ7) {
      uint16_t p = pragSenzor(i);
      r = evalueazaAlarma(s.alarma, s.val > p, s.val + HISTEREZIS < p, conf, acum);
    } else if (d.tip == S_FLACARA) {
      r = evalueazaAlarma(s.alarma, s.digital, !s.digital, conf, acum);
    }
    if (r) camereSchimbate |= _BV(d.camera);
    if (d.tip == S_MQ2 && s.alarma.activa) gaz = true;
    if (d.tip == S_MQ7 && s.alarma.activa) co = true;
    if (d.tip == S_FLACARA && s.alarma.activa) fl = true;
    if (d.tip == S_APA && s.digital && mod == MOD_NORMAL) apaNou = true;

    // senzor nou defect -> jurnal + mesaj imediat
    if (s.eroare && !s.eroareAnt) { scrieJurnal(EV_SENZOR_DEFECT, i, d.tip); camereSchimbate |= _BV(d.camera); }
    if (s.eroare != s.eroareAnt) camereSchimbate |= _BV(d.camera);
    s.eroareAnt = s.eroare;
  }

  bool eraActiva = alarmaActiva();
  if (gaz && !alarmaGaz) scrieJurnal(EV_ALARMA_GAZ);
  if (co && !alarmaCo) scrieJurnal(EV_ALARMA_CO);
  if (fl && !alarmaFlacara) scrieJurnal(EV_ALARMA_FLACARA);
  alarmaGaz = gaz; alarmaCo = co; alarmaFlacara = fl;
  if (eraActiva && !alarmaActiva()) scrieJurnal(EV_ALARMA_STOP);

  if (mod == MOD_NORMAL) {
    if (apaNou && !apa) {
      scrieJurnal(EV_ALARMA_APA);
      if (APA_INCHIDE_VALVA && releuExista(R_VALVA)) apaBlocata = true;
      for (uint8_t i = 0; i < NR_SENZORI; i++) if (SENZORI[i].montat && SENZORI[i].tip == S_APA) camereSchimbate |= _BV(SENZORI[i].camera);
    }
    if (apaNou != apa) camereSchimbate |= 0x80;
    apa = apaNou;
  }

  if (camereSchimbate) {
    actualizeazaIesiri(acum);   // ventilator IMEDIAT
    for (uint8_t c = 0; c < NR_CAMERE; c++) if (camereSchimbate & _BV(c)) trimiteCamera(c, true);
    trimiteSistem(acum);
  }
}

// ============================ CALIBRARE ============================
void pasCalibrare(unsigned long acum) {
  switch (calib) {
    case CAL_VERIFICARE:
      // după un reset (de ex. Pi-ul a deschis portul serial) MQ-urile sunt
      // deja calde: folosim baza salvată și nu mai așteptăm 2 minute.
      if (acum - calibStart >= 3000) {
        bool areMq = false, toateCalde = true;
        for (uint8_t i = 0; i < NR_SENZORI; i++) {
          if (!SENZORI[i].montat || !esteMq(SENZORI[i].tip) || SENZORI[i].tip == S_MQ135) continue;
          areMq = true;
          if (!st[i].bazaOk || st[i].val > st[i].baza + MARJA_SENZOR_CALD) toateCalde = false;
        }
        calib = (areMq && toateCalde) ? CAL_GATA : CAL_INCALZIRE;
        if (!areMq) calib = CAL_GATA;
        trimiteSistem(acum);
      }
      break;
    case CAL_INCALZIRE:
      if (acum - calibStart >= TIMP_INCALZIRE_MS) {
        calib = CAL_MASURARE; calibManual = false; nrCal = 0;
        for (uint8_t i = 0; i < NR_SENZORI; i++) st[i].sumaCal = 0;
      }
      break;
    case CAL_MASURARE:
      for (uint8_t i = 0; i < NR_SENZORI; i++)
        if (SENZORI[i].montat && esteMq(SENZORI[i].tip)) st[i].sumaCal += st[i].val;
      if (++nrCal >= ESANTIOANE_CALIBRARE) {
        calibInvalida = false;
        for (uint8_t i = 0; i < NR_SENZORI; i++) {
          if (!SENZORI[i].montat || !esteMq(SENZORI[i].tip)) continue;
          uint16_t medie = st[i].sumaCal / nrCal;
          if (medie >= 5 && medie <= BAZA_MAX_VALIDA) {
            st[i].baza = medie; st[i].bazaOk = true;
            salveazaBaza(SENZORI[i].tip, SENZORI[i].pin, medie);
          } else if (SENZORI[i].tip != S_MQ135) {
            calibInvalida = true;   // rămâne baza veche sau pragul absolut
          }
        }
        calib = CAL_GATA; calibManual = false;
        trimiteSistem(acum);
      }
      break;
    default: break;
  }
}

// ========================== ALIMENTARE =============================
void intraStandby(unsigned long acum) {
  if (PANA_DOAR_SEMNAL) {
    // doar semnalul: releul de sursă pe baterie, jurnalul și mesajul către Pi; restul merge normal
    standbyStart = acum;
    scrieJurnal(EV_CADERE_CURENT);
    ultimPeriodicJurnal = acum;
#if SIMULARE_ALIMENTARE
    // cu divizorul montat (DETECTIE_CURENT) releul îl comută verificaSursaPi(), imediat
    if (releuExista(R_BATERIE)) { piPeBaterie = true; scrieReleu(R_BATERIE, true); }
#endif
    trimiteSistem(acum);
    return;
  }
  mod = MOD_STANDBY;
  standbyStart = acum;
  piTaiat = false; ciclarePi = false;
  cntBaterieCritica = 0; cntBaterieTaiePi = 0;
  scrieJurnal(EV_CADERE_CURENT);
  ultimPeriodicJurnal = acum;
  // luminile se sting si raman stinse la revenirea curentului (nu se aprind singure noaptea)
  for (uint8_t c = 0; c < NR_CAMERE; c++) luminaCamera[c] = false;
  cerutReleu[R_LUMINI] = false; clipesteLumini = false; luminaIntrare = false;
  actualizeazaIesiri(acum);
  trimiteSistem(acum);   // Pi-ul află "curent":0 și se oprește controlat
}

void iesiStandby(unsigned long acum) {
  if (PANA_DOAR_SEMNAL) {
    scrieJurnal(EV_REVENIRE_CURENT);
#if SIMULARE_ALIMENTARE
    if (releuExista(R_BATERIE)) { piPeBaterie = false; scrieReleu(R_BATERIE, false); }
#endif
    trimiteSistem(acum);
    return;
  }
  mod = MOD_NORMAL;
  scrieJurnal(EV_REVENIRE_CURENT);
  if (TAIE_PI_LA_STANDBY && !piTaiat && !piOnline(acum)) { ciclarePi = true; ciclarePiStart = acum; }
  if (piTaiat && releuExista(R_PI_DISPLAY)) {   // Pi-ul era oprit de releul 3: pornește direct pe rețea
    piPornitLa = acum; piRaspunsDupaPornire = false;
    reteaBunaDin = acum - SURSA_PI_REVENIRE_MS;
  }
  piTaiat = false; piRestarturi = 0;
  // senzorii necitiți pe baterie nu trebuie să pară "înghețați"
  for (uint8_t i = 0; i < NR_SENZORI; i++) { st[i].ultimaSchimbare = acum; st[i].latch = false; }
  actualizeazaIesiri(acum);
  trimiteSistem(acum);
}

// ------------------------- pana SIMULATĂ (prezentare) -------------------
void simuleazaPana(bool porneste, unsigned long acum) {
  if (porneste == simPana) return;
  simPana = porneste;
  curentPrezent = !porneste;
  if (porneste) {
    simStart = acum;
    bateriePct = SIM_BATERIE_START;
    intraStandby(acum);
  } else {
    bateriePct = -1;
    cntBaterieTaiePi = 0;
    iesiStandby(acum);
  }
}

void pasSimulare(unsigned long acum) {
  if (!simPana) return;
  unsigned long t = acum - simStart;
  if ((long)t < 0) return;
  if (t >= SIM_REVENIRE_MS) { simuleazaPana(false, acum); return; }
  long pct = (long)SIM_BATERIE_START - (long)(t / SIM_PAS_MS);
  if (pct < SIM_BATERIE_MIN) pct = SIM_BATERIE_MIN;
  if (pct == bateriePct) return;
  bateriePct = (int8_t)pct;
  cntBaterieTaiePi = pct < BAT_TAIE_PI_PCT ? 10 : 0;   // pragul de tăiere, ca la bateria reală
  trimiteSistem(acum);
}

void verificaAlimentare(unsigned long acum) {
#if SIMULARE_ALIMENTARE
  pasSimulare(acum);
#endif
#if DETECTIE_CURENT
  if (acum - ultimCurentMs >= 100) {
    ultimCurentMs = acum;
    uint16_t mv = citesteMv(PIN_CURENT, DIVIZOR_CURENT);
    if (curentPrezent) {
      if (mv < PRAG_CADERE_MV) { if (++cntCurentJos >= 3) { curentPrezent = false; cntCurentJos = 0; intraStandby(acum); } }
      else cntCurentJos = 0;
    } else {
      if (mv > PRAG_REVENIRE_MV) { if (++cntCurentSus >= 30) { curentPrezent = true; cntCurentSus = 0; iesiStandby(acum); } }
      else cntCurentSus = 0;
    }
  }
#endif
#if MASURARE_BATERIE
  if (acum - ultimBaterieMs >= 1000) {
    ultimBaterieMs = acum;
    uint16_t mv = citesteMv(PIN_BATERIE, DIVIZOR_BATERIE);
    if (mv < BAT_LIPSA_MV) bateriePct = -1;
    else if (mv <= BAT_GOL_MV) bateriePct = 0;
    else if (mv >= BAT_PLIN_MV) bateriePct = 100;
    else bateriePct = (int8_t)((uint32_t)(mv - BAT_GOL_MV) * 100 / (BAT_PLIN_MV - BAT_GOL_MV));
    if (mod == MOD_STANDBY && bateriePct >= 0 && bateriePct < BAT_CRITIC_PCT) {
      if (++cntBaterieCritica >= 10) { mod = MOD_CRITIC; scrieJurnal(EV_BATERIE_CRITICA); trimiteSistem(acum); }
    } else {
      cntBaterieCritica = 0;
    }
    // sub BAT_TAIE_PI_PCT: Pi-ul și display-ul se taie (taiePiPeBaterie)
    if (mod != MOD_NORMAL && bateriePct >= 0 && bateriePct < BAT_TAIE_PI_PCT) { if (cntBaterieTaiePi < 255) cntBaterieTaiePi++; }
    else cntBaterieTaiePi = 0;
  }
#endif
  (void)acum;
}

// ===================== EȘANTIONARE PE MODURI =======================
void esantioneaza(unsigned long acum) {
  unsigned long interval;
  if (mod == MOD_NORMAL) interval = INTERVAL_RAPID_MS;
  else if (alarmaActiva()) interval = INTERVAL_ALARMA_BAT_MS;
  else interval = (mod == MOD_STANDBY) ? INTERVAL_STANDBY_MS : INTERVAL_CRITIC_MS;
  if (mod == MOD_NORMAL && autonom) interval = INTERVAL_AUTONOM_MS;   // puțini senzori -> bucla mai deasă
  if (acum - ultimEsantion < interval) return;
  ultimEsantion = acum;

  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    const DefSenzor &d = SENZORI[i];
    if (!d.montat || d.tip == S_PIR || d.tip == S_PREZENTA) continue;   // citite separat, imediat
    if (!esteActiv(d.tip)) continue;
    if (esteDht(d.tip)) { if (mod == MOD_STANDBY) citesteDht(i, acum); continue; }  // în normal: pe rând
    if (esteAnalog(d.tip)) citesteAnalog(i, acum);
    else citesteDigital(i);   // flacără: nu consumă nimic, se citește și în critic
  }
  pasCalibrare(acum);
  evalueazaAlarme(acum);
  if (mod != MOD_NORMAL) trimiteTot(acum);
}

void citestePirSiSonerie(unsigned long acum) {
  if (mod == MOD_NORMAL && !autonom) {
    for (uint8_t i = 0; i < NR_SENZORI; i++) {
      if (!SENZORI[i].montat || (SENZORI[i].tip != S_PIR && SENZORI[i].tip != S_PREZENTA)) continue;
      StareSenzor &s = st[i];
      bool p = digitalRead(SENZORI[i].pin) == HIGH;
      if (p) s.latch = true;
      // mișcare nouă -> mesaj imediat (avatarul se mută repede pe plan)
      if (p && SENZORI[i].camera == HOL) aprindeLuminaIntrare(acum);   // pentru camera de la intrare
      if (p && !s.ant && acum - s.ultimTrimis >= 1000) { s.ultimTrimis = acum; trimiteCamera(SENZORI[i].camera, false); }
      s.ant = p;
    }
  }
  if (!SONERIE_MONTATA || autonom) return;
  bool brut = digitalRead(PIN_SONERIE);
  if (brut != sonerieBrut) { sonerieBrut = brut; sonerieSchimbare = acum; }
  if (acum - sonerieSchimbare >= 50 && brut != sonerieStabil) {
    sonerieStabil = brut;
    if (sonerieStabil == LOW && acum - ultimaSonerie >= 3000) {
      ultimaSonerie = acum;
      sonerieDeTrimis = true;
      if (SONERIE_BIP) { bipSonerie = true; bipSonerieStart = acum; }
      aprindeLuminaIntrare(acum);
      trimiteCamera(HOL, true);
    }
  }
}

// ============================== RFID ===============================
// Arduino doar citește cartela; backend-ul decide dacă deschide ușa și scrie
// în jurnalul de acces. Activ ca ușa și soneria: doar cu curent și cu Pi-ul viu.
#if RFID_MONTAT
// Registrul de versiune: 0x00 sau 0xFF = modulul nu răspunde (nelegat, fără 3.3V).
bool rfidRaspunde() {
  uint8_t v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  return v != 0x00 && v != 0xFF;
}

void initRfid() {
  pinMode(53, OUTPUT);   // SS-ul plăcii trebuie să fie OUTPUT, altfel SPI trece în modul slave
  SPI.begin();
  rfid.PCD_Init();
  rfidOk = rfidRaspunde();
}

void citesteRfid(unsigned long acum) {
  // pe baterie modulul doarme (~25 mA cu antena pornită -> sub 1 mA): ușa nu se deschide oricum
  static bool adormit = false;
  if ((mod != MOD_NORMAL) != adormit) {
    adormit = !adormit;
    if (adormit) rfid.PCD_SoftPowerDown();
    else { rfid.PCD_SoftPowerUp(); rfid.PCD_Init(); ultimaVerificareRfid = acum; }
  }
  if (adormit) return;
  // modul s-a deconectat sau s-a resetat (zgomot pe 3.3V)? încercăm să-l repornim
  if (acum - ultimaVerificareRfid >= RFID_VERIFICARE_MS) {
    ultimaVerificareRfid = acum;
    bool ok = rfidRaspunde();
    if (!ok) { rfid.PCD_Init(); ok = rfidRaspunde(); }
    if (ok != rfidOk) { rfidOk = ok; trimiteSistem(acum); }
  }
  if (!rfidOk || mod != MOD_NORMAL || autonom) return;
  if (acum - ultimCautareRfid < RFID_INTERVAL_MS) return;
  ultimCautareRfid = acum;
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;

  uint8_t n = rfid.uid.size > sizeof(ultimUid) ? sizeof(ultimUid) : rfid.uid.size;
  bool aceeasi = n == ultimUidLung && !memcmp(ultimUid, rfid.uid.uidByte, n);
  if (!aceeasi || acum - ultimaCartela >= RFID_PAUZA_MS) {
    const char hex[] = "0123456789ABCDEF";
    char uid[2 * sizeof(ultimUid) + 1];
    for (uint8_t i = 0; i < n; i++) { uid[2 * i] = hex[rfid.uid.uidByte[i] >> 4]; uid[2 * i + 1] = hex[rfid.uid.uidByte[i] & 0x0F]; }
    uid[2 * n] = 0;
    jInceput();
    jText(F("tip"), "rfid");
    jText(F("uid"), uid);
    jTrimiteDoarPi();
    bipSonerie = true; bipSonerieStart = acum;   // bip scurt: cartela a fost citită
    aprindeLuminaIntrare(acum);
  }
  memcpy(ultimUid, rfid.uid.uidByte, n); ultimUidLung = n;
  ultimaCartela = acum;
  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();
}
#endif

// ===================== VERIFICAREA CONFIGURAȚIEI ===================
// Doi senzori pe același pin sau un pin rezervat = greșeală de cablaj.
void verificaPin(int8_t pin, uint8_t *folosit, const char *ce) {
  if (pin == NIMIC) return;
  const char *motiv = NULL;
  if (pin <= 1) motiv = "rezervat_usb";
#if ESP_INTEGRAT
  if (pin == 14 || pin == 15) motiv = "rezervat_esp";
#endif
  if (!motiv && (folosit[pin / 8] & _BV(pin % 8))) motiv = "folosit_de_doua_ori";
  folosit[pin / 8] |= _BV(pin % 8);
  if (!motiv) return;
  jInceput();
  jText(F("tip"), "config_gresita");
  jNr(F("pin"), pin);
  jText(F("ce"), ce);
  jText(F("motiv"), motiv);
  jTrimite();
}

void verificaConfig() {
  uint8_t folosit[16] = {0};   // 128 de pini
  for (uint8_t i = 0; i < NR_SENZORI; i++) if (SENZORI[i].montat) verificaPin(SENZORI[i].pin, folosit, numeTip(SENZORI[i].tip));
  for (uint8_t f = 0; f < NR_FUNCTII; f++) if (RELEE[f].montat) verificaPin(RELEE[f].pin, folosit, NUME_RELEU[f]);
  verificaPin(PIN_LED_STATUS, folosit, "led_status");
  if (BUZZER_MONTAT) verificaPin(PIN_BUZZER, folosit, "buzzer");
  if (LED_ROSU_MONTAT) verificaPin(PIN_LED_ROSU, folosit, "led_rosu");
  if (LED_GALBEN_MONTAT) verificaPin(PIN_LED_GALBEN, folosit, "led_galben");
  if (LED_VERDE_MONTAT) verificaPin(PIN_LED_VERDE, folosit, "led_verde");
  if (SONERIE_MONTATA) verificaPin(PIN_SONERIE, folosit, "sonerie");
  if (LUMINA_INTRARE_MONTATA) verificaPin(PIN_LUMINA_INTRARE, folosit, "lumina_intrare");
  for (uint8_t i = 0; i < NR_LUMINI; i++) if (LUMINI[i].montat) verificaPin(LUMINI[i].pin, folosit, "lumina");
  if (USA_MONTATA) verificaPin(PIN_USA, folosit, "usa");
  if (DETECTIE_CURENT) verificaPin(PIN_CURENT, folosit, "curent");
  if (MASURARE_BATERIE) verificaPin(PIN_BATERIE, folosit, "baterie");
#if RFID_MONTAT
  verificaPin(RFID_SS_PIN, folosit, "rfid_ss");
  verificaPin(RFID_RST_PIN, folosit, "rfid_rst");
  for (int8_t p = 50; p <= 53; p++) verificaPin(p, folosit, "spi");   // MISO, MOSI, SCK, SS
#endif
}

// ============================== SETUP ==============================
void setup() {
  // relee: întâi nivelul, apoi OUTPUT -> fără "clic" la pornire
  for (uint8_t f = 0; f < NR_FUNCTII; f++) {
    cerutReleu[f] = RELEE[f].initial;
    scrieReleu(f, RELEE[f].initial);
    if (releuExista(f)) pinMode(RELEE[f].pin, OUTPUT);
  }
  reteaBunaDin = millis() - SURSA_PI_REVENIRE_MS;   // la pornire rețeaua e considerată stabilă (RELEU:5 pe NC)
  pinMode(PIN_LED_STATUS, OUTPUT);
  if (BUZZER_MONTAT) { digitalWrite(PIN_BUZZER, LOW); pinMode(PIN_BUZZER, OUTPUT); }
  if (LED_ROSU_MONTAT) pinMode(PIN_LED_ROSU, OUTPUT);
  if (LED_GALBEN_MONTAT) pinMode(PIN_LED_GALBEN, OUTPUT);
  if (LED_VERDE_MONTAT) pinMode(PIN_LED_VERDE, OUTPUT);
  if (LUMINA_INTRARE_MONTATA) { digitalWrite(PIN_LUMINA_INTRARE, LOW); pinMode(PIN_LUMINA_INTRARE, OUTPUT); }
  for (uint8_t c = 0; c < NR_CAMERE; c++) luminaCamera[c] = false;
  for (uint8_t i = 0; i < NR_LUMINI; i++)
    if (LUMINI[i].montat) { digitalWrite(LUMINI[i].pin, LUMINA_ACTIV_LOW ? HIGH : LOW); pinMode(LUMINI[i].pin, OUTPUT); }
  if (SONERIE_MONTATA) pinMode(PIN_SONERIE, INPUT_PULLUP);

  SERIAL_PI.begin(BAUD);
#if ESP_INTEGRAT
  SERIAL_ESP.begin(BAUD);
#endif

  unsigned long acum = millis();
  memset(st, 0, sizeof(st));
  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    const DefSenzor &d = SENZORI[i];
    st[i].t = st[i].h = NAN;
    st[i].ultimaSchimbare = acum;
    if (!d.montat) continue;
    if (esteDht(d.tip)) {
      st[i].dht = new DHT(d.pin, d.tip == S_DHT11 ? DHT11 : DHT22);
      st[i].dht->begin();
      nrDht++;
    } else if (!esteAnalog(d.tip)) {
      pinMode(d.pin, INPUT);   // PIR, flacără
    }
  }
  initJurnal();
#if RFID_MONTAT
  initRfid();
#endif
  piPornitLa = acum;   // Pi-ul primește curent odată cu placa (releul 3 pe NC)

  if (USA_MONTATA) {
    if (USA_CU_SERVO) {
#if USA_CU_SERVO
      servoUsa.attach(PIN_USA);
      servoUsa.write(UNGHI_USA_INCHISA);
      detasareServo = true; detasareServoLa = acum;
#endif
    } else {
      digitalWrite(PIN_USA, LOW); pinMode(PIN_USA, OUTPUT);
    }
  }

  // prima citire, ca valorile să nu fie 0 la primul mesaj
  for (uint8_t i = 0; i < NR_SENZORI; i++) {
    if (!SENZORI[i].montat) continue;
    if (esteAnalog(SENZORI[i].tip)) { citesteAnalog(i, acum); st[i].ultimaSchimbare = acum; }
    else if (SENZORI[i].tip == S_FLACARA) citesteDigital(i);
  }
  calibStart = acum;

  scrieJurnal(EV_PORNIRE, motivReset, 0);
  jInceput();
  jText(F("tip"), "pornire");
  jText(F("motiv"), textMotivReset(motivReset));
  jText(F("fw"), FW_VERSIUNE);
  jText(F("placa"), "mega_esp8266");
  jNr(F("jurnal_max"), nrMaxInreg);
  jTrimite();
  verificaConfig();
  trimiteConfig();

#if DETECTIE_CURENT
  if (citesteMv(PIN_CURENT, DIVIZOR_CURENT) < PRAG_CADERE_MV) { curentPrezent = false; intraStandby(acum); }
#endif

  wdt_enable(WDTO_4S);
}

// =============================== LOOP ==============================
void loop() {
  unsigned long acum = millis();

  verificaSursaPi(acum);   // primul: Pi-ul are doar câteva ms de rezervă la o pană
  citestePort(SERIAL_PI, bufPi, SURSA_PI, acum);
#if ESP_INTEGRAT
  citestePort(SERIAL_ESP, bufEsp, SURSA_ESP, acum);
#endif
  actualizeazaAutonom(acum);
  verificaAlimentare(acum);
  esantioneaza(acum);
  citestePirSiSonerie(acum);
#if RFID_MONTAT
  citesteRfid(acum);
#endif
  verificaWatchdogPi(acum);

  if (mod == MOD_NORMAL) {
    citesteUrmatorulDht(acum);
    if (acum - ultimaTrimitere >= INTERVAL_TRIMITERE_MS) { ultimaTrimitere = acum; trimiteTot(acum); }
  }
  // pe baterie (standby sau doar semnalată): o intrare în jurnal pe minut
  if ((mod != MOD_NORMAL || !curentPrezent) && acum - ultimPeriodicJurnal >= 60000UL) {
    ultimPeriodicJurnal = acum;
    scrieJurnal(EV_PERIODIC);
  }

  bool online = piOnline(acum);
  if (piOnlineAnt && !online) buzzerPi = false;   // Pi-ul a murit: nu lăsăm buzzerul pornit
  bool espOn = espOnline(acum);
  if (online != piOnlineAnt || espOn != espOnlineAnt) { piOnlineAnt = online; espOnlineAnt = espOn; trimiteSistem(acum); }

  gestioneazaUsa(acum);
  pasDump();
  actualizeazaIesiri(acum);
  wdt_reset();
}
