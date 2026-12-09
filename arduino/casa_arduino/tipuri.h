// Tipuri comune (separate de .ino ca Arduino IDE să nu se încurce la prototipuri).
// Nu e nevoie să modifici nimic aici: senzorii se adaugă în config.h.
#pragma once
#include <Arduino.h>

class DHT;

// ID-urile camerelor - FIXATE la Pasul 0, nu se schimbă.
enum Camera : uint8_t { HOL = 0, LIVING, BUCATARIE, BAIE, DORMITOR, NR_CAMERE };

enum Mod : uint8_t { MOD_NORMAL = 0, MOD_STANDBY, MOD_CRITIC };

enum StareCalibrare : uint8_t { CAL_VERIFICARE, CAL_INCALZIRE, CAL_MASURARE, CAL_GATA };

// Tipurile de senzori suportate. Un tip nou se adaugă aici + în numeTip().
enum TipSenzor : uint8_t {
  S_DHT11 = 0,  // temperatură + umiditate (albastru)
  S_DHT22,      // temperatură + umiditate (alb, mai precis)
  S_MQ2,        // gaz / fum            -> "gaz"
  S_MQ7,        // monoxid de carbon    -> "co"
  S_MQ135,      // calitatea aerului    -> "aer"
  S_FLACARA,    // modul flacără, ieșirea DO -> "flacara"
  S_PIR,        // mișcare              -> "pir"
  S_APA,        // inundație (analogic) -> "apa"
  S_PAT,        // FSR în pat (analogic) -> "pat"
  S_PREZENTA    // prezenta in fata usii, AFARA (radar RCWL-0516 / PIR) -> "prezenta": porneste camera
};

// Funcțiile releelor. Numărul din comanda RELEU:<n> = funcția + 1.
// R_BATERIE (RELEU:5) = comutatorul retea -> baterie: il comanda DOAR Arduino, la pana de curent.
enum FunctieReleu : uint8_t { R_VENTILATOR = 0, R_LUMINI, R_PI_DISPLAY, R_VALVA, R_BATERIE, NR_FUNCTII };

// De unde vine o comandă.
enum Sursa : uint8_t { SURSA_PI = 0, SURSA_ESP };

// Tipurile de înregistrări din jurnalul EEPROM ("BIOS").
enum TipEveniment : uint8_t {
  EV_PORNIRE         = 1,   // câmpul gaz = motivul resetului
  EV_CADERE_CURENT   = 2,
  EV_PERIODIC        = 3,   // o dată pe minut cât timp e pe baterie
  EV_ALARMA_GAZ      = 4,
  EV_ALARMA_CO       = 5,
  EV_ALARMA_FLACARA  = 6,
  EV_ALARMA_STOP     = 7,
  EV_BATERIE_CRITICA = 8,
  EV_REVENIRE_CURENT = 9,
  EV_SENZOR_DEFECT   = 10,  // câmpul gaz = indexul senzorului, co = tipul
  EV_ALARMA_APA      = 11,
  EV_RESTART_PI      = 12   // watchdog-ul a repornit Pi-ul; câmpul gaz = a câta încercare
};

// Un rând din tabelul de senzori din config.h
struct DefSenzor {
  TipSenzor tip;
  uint8_t camera;
  int8_t pin;
  bool montat;   // false = loc rezervat (placeholder) pentru un senzor viitor
};

// Un rand din tabelul de lumini din config.h. O camera poate avea oricate lumini:
// LUMINA:<CAMERA>:ON|OFF le aprinde/stinge pe toate.
struct DefLumina {
  uint8_t camera;
  int8_t pin;
  bool montat;
};

// Un rând din tabelul de relee din config.h (poziția = funcția)
struct DefReleu {
  int8_t pin;
  bool peNC;     // consumatorul e pe contactul NC (are curent când releul e în repaus)
  bool initial;  // starea logică la pornire (true = consumatorul are curent)
  bool montat;
};

struct Alarma {
  bool activa;
  uint8_t cntPeste;
  bool areLiber;
  unsigned long liberDin;
};

// Starea din timpul funcționării a unui senzor
struct StareSenzor {
  uint16_t val;              // valoare analogică (0-1023)
  bool digital;              // flacără / PIR / apă / pat (după prag)
  bool latch;                // PIR: a fost mișcare de la ultimul mesaj
  bool ant;                  // PIR: starea anterioară (front)
  unsigned long ultimTrimis; // PIR: ultimul mesaj imediat
  float t, h;                // DHT
  uint8_t nanCnt;            // DHT: citiri eșuate la rând
  uint16_t ultimaVal;        // pentru "înghețat"
  unsigned long ultimaSchimbare;
  bool extremActiv;          // 0 / 1023 continuu
  unsigned long extremDin;
  bool eroare;
  bool eroareAnt;
  uint16_t baza;             // valoarea în aer curat (MQ)
  bool bazaOk;
  uint32_t sumaCal;
  Alarma alarma;
  DHT *dht;
};

// Ce se trimite pentru o cameră (combinat din toți senzorii ei)
struct Agregat {
  bool areCeva;
  bool montat;               // camera are senzori montati (chiar dacă acum sunt opriți)
  bool areT;
  float t, h;
  int16_t gaz, co, aer;      // -1 = camera nu are senzorul
  int8_t flacara, pir, apa, pat, prezenta;
  bool alarma;
  char eroare[40];
};

// Bufferul de comenzi pentru un port serial
struct BufCmd { char b[48]; uint8_t n; bool preaLung; };

// O înregistrare din jurnal = exact 8 bytes.
struct Inregistrare {
  uint16_t minut;   // minutul de funcționare al Arduino (millis/60000)
  uint8_t tip;
  uint16_t gaz;
  uint16_t co;
  int8_t temp;      // °C rotunjit; -128 = necunoscut
} __attribute__((packed));

// Antetul jurnalului = primii 16 bytes din EEPROM.
struct Antet {
  uint16_t magic;
  uint8_t versiune;
  uint8_t rezervat;
  uint16_t cap;      // unde se scrie următoarea înregistrare
  uint16_t nr;       // câte înregistrări valide sunt
  uint8_t steaguri;  // ordinele Pi-ului care trebuie să supraviețuiască unui reset (STEAG_*)
  uint8_t rezervat2[7];
} __attribute__((packed));

// Valoarea de bază a unui senzor MQ, păstrată în EEPROM.
// Identificată prin (tip, pin), deci reordonarea tabelului nu o strică.
struct SlotBaza {
  uint8_t tip;      // 0xFF = liber
  uint8_t pin;
  uint16_t baza;
} __attribute__((packed));
