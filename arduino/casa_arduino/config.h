// =====================================================================
//  CONFIG - Persoana 1 (Arduino Mega 2560 + ESP8266 pe aceeași placă)
//  TOT ce se reglează e în fișierul ăsta. Pinii sunt și în /docs/pini.txt.
//
//  CUM ADAUGI UN SENZOR: îl legi, apoi în tabelul SENZORI de mai jos îi
//  pui pinul real și "true" la montat. Atât. Poți pune oricâți senzori de
//  același tip în aceeași cameră (redundanță): la gaz/CO contează cel mai
//  mare, la temperatură se face media senzorilor buni, iar dacă unul se
//  strică, ceilalți continuă și eroarea e raportată.
// =====================================================================
#pragma once
#include <Arduino.h>
#include "tipuri.h"

#define NIMIC (-1)

// ---------------------------------------------------------------------
// FUNCȚII CARE SE ACTIVEAZĂ PE PARCURS
// ---------------------------------------------------------------------
// 1 DOAR după ce ai montat divizorul de tensiune pe 5V-ul de la rețea.
// Cu 0, sistemul consideră că e mereu curent (nu intră aiurea în standby).
#define DETECTIE_CURENT   0
// 1 DOAR după ce ai montat divizorul pe acumulator. Cu 0, "baterie" = -1.
#define MASURARE_BATERIE  0
// 1 = ESP8266 de pe placă e legat la Serial3 (comutatoarele DIP 1-4 ON).
// Mega îi trimite aceleași date ca Pi-ului; dacă Pi-ul cade, ESP-ul
// servește pagina web de urgență.
#define ESP_INTEGRAT      1

#define SERIAL_PI  Serial    // USB către Raspberry Pi
#define SERIAL_ESP Serial3   // ESP8266 de pe placă (pinii 14/15 - NU-i folosi)

// ---------------------------------------------------------------------
// SENZORII
// ---------------------------------------------------------------------
// !!! Pune pinii REALI la care i-ați legat. Dacă DHT-ul vostru e albastru,
//     e DHT11 -> schimbă S_DHT22 în S_DHT11 (altfel apare "eroare":"dht").
const DefSenzor SENZORI[] = {
  //  tip        camera     pin  montat
  // ================= MONTATE ACUM =================
  { S_DHT22,   LIVING,     4,  true  },
  { S_MQ2,     BUCATARIE, A0,  true  },
  { S_PIR,     BAIE,      43,  true  },   // baie = detectarea căderii (demo pas 3)

  // ============ PLACEHOLDER: pune true când îl montezi ============
  // temperatură / umiditate în fiecare cameră
  { S_DHT22,   HOL,        5,  false },
  { S_DHT22,   BUCATARIE,  6,  false },
  { S_DHT22,   BAIE,       7,  false },
  { S_DHT22,   DORMITOR,   8,  false },
  // mișcare în fiecare cameră (tracking)
  { S_PIR,     HOL,       40,  false },
  { S_PIR,     LIVING,    41,  false },
  { S_PIR,     BUCATARIE, 42,  false },
  { S_PIR,     DORMITOR,  44,  false },
  // gaz: al doilea senzor în bucătărie = redundanță
  { S_MQ2,     BUCATARIE, A8,  false },
  // monoxid de carbon (MQ-7): bucătărie + dormitor (sobe, centrală)
  { S_MQ7,     BUCATARIE, A1,  false },
  { S_MQ7,     DORMITOR,  A7,  false },
  // flacără
  { S_FLACARA, BUCATARIE, 45,  false },
  // calitatea aerului
  { S_MQ135,   LIVING,    A2,  false },
  // inundație
  { S_APA,     BAIE,      A4,  false },
  // prezență în pat (persoane imobilizate)
  { S_PAT,     DORMITOR,  A3,  false },
};
const uint8_t NR_SENZORI = sizeof(SENZORI) / sizeof(SENZORI[0]);

// ---------------------------------------------------------------------
// RELEELE (poziția în tabel = funcția = numărul din comanda RELEU:<n>)
// ---------------------------------------------------------------------
// Modulul vostru cu 2 canale: canalul 1 pe contactul NO -> ventilator,
// canalul 2 pe contactul NC -> Pi + display (dacă Arduino se resetează,
// releul se relaxează și Pi-ul RĂMÂNE alimentat).
const bool RELEU_ACTIV_LOW = true;   // modulele albastre: LOW = acționat
const DefReleu RELEE[NR_FUNCTII] = {
  //  pin  peNC   initial montat
  {  22,  false, false,  true  },   // RELEU:1  ventilator     (canalul 1, NO)
  {  24,  false, false,  false },   // RELEU:2  lumini         (placeholder)
  {  23,  true,  true,   true  },   // RELEU:3  Pi + display   (canalul 2, NC)
  {  25,  false, true,   false },   // RELEU:4  electrovalvă   (placeholder)
};

// ---------------------------------------------------------------------
// ALTE IEȘIRI ȘI INTRĂRI
// ---------------------------------------------------------------------
const int8_t PIN_LED_STATUS = 13;     // LED-ul de pe placă: mereu folosit
const int8_t PIN_BUZZER = 26;   const bool BUZZER_MONTAT = false;   // placeholder
const int8_t PIN_LED_ROSU = 30; const bool LED_ROSU_MONTAT = false;
const int8_t PIN_LED_GALBEN = 31; const bool LED_GALBEN_MONTAT = false;
const int8_t PIN_LED_VERDE = 32; const bool LED_VERDE_MONTAT = false;
// LED alb la intrare (prin tranzistor sau releu): îl aprinde PIR-ul din hol,
// soneria sau camera (Persoana 4) când e prea întuneric pentru recunoașterea feței.
const int8_t PIN_LUMINA_INTRARE = 27; const bool LUMINA_INTRARE_MONTATA = false;
const int8_t PIN_SONERIE = 2;   const bool SONERIE_MONTATA = false;  // buton la GND
const int8_t PIN_USA = 3;       const bool USA_MONTATA = false;      // servo SG90
#define USA_CU_SERVO 1             // 0 = releu/electromagnet pe PIN_USA
const int8_t PIN_CURENT = A5;      // divizor 10k/10k pe 5V de la rețea
const int8_t PIN_BATERIE = A6;     // divizor 10k/10k pe acumulator

// ---------------------------------------------------------------------
// PRAGURI ȘI CALIBRARE
// ---------------------------------------------------------------------
const uint16_t PRAG_PESTE_BAZA_MQ2 = 150;   // alarmă = baza + 150
const uint16_t PRAG_PESTE_BAZA_MQ7 = 150;
const uint16_t HISTEREZIS          = 30;
const uint16_t PRAG_ABSOLUT        = 750;   // folosit cât senzorii se încălzesc
const uint16_t BAZA_MAX_VALIDA     = 600;
const uint16_t MARJA_SENZOR_CALD   = 60;
const unsigned long TIMP_INCALZIRE_MS = 120000UL;
const uint8_t  ESANTIOANE_CALIBRARE = 50;
const bool     FLACARA_ACTIV_LOW = true;
const bool     FLACARA_PORNESTE_VENTILATOR = false;  // aerul întețește focul
const uint16_t PRAG_PAT = 300;
const uint16_t PRAG_APA = 300;
const bool     APA_INCHIDE_VALVA = true;

// ---------------------------------------------------------------------
// ALIMENTARE
// ---------------------------------------------------------------------
const uint16_t VCC_MV           = 5000;
const uint8_t  DIVIZOR_CURENT   = 2;
const uint8_t  DIVIZOR_BATERIE  = 2;
const uint16_t PRAG_CADERE_MV   = 4000;
const uint16_t PRAG_REVENIRE_MV = 4500;
const uint16_t BAT_GOL_MV       = 3300;
const uint16_t BAT_PLIN_MV      = 4150;
const uint16_t BAT_LIPSA_MV     = 2500;
const uint8_t  BAT_CRITIC_PCT   = 20;
const bool          TAIE_PI_LA_STANDBY = true;
const unsigned long TAIE_PI_DUPA_MS    = 45000UL;

// ---------------------------------------------------------------------
// MUTAREA PI-ULUI PE BATERIE (un releu SEPARAT, înaintea releului 3)
// ---------------------------------------------------------------------
//   alimentator 5V -> NC ┐
//                        ├ COM -> releul 3 (NC) -> Pi
//   baterie 5V     -> NO ┘
// Cere DETECTIE_CURENT 1 (divizorul de pe A5 măsoară ALIMENTATORUL, nu bateria).
// La prima citire sub PRAG_CADERE_MV, Pi-ul trece pe baterie; înapoi pe
// alimentator după SURSA_PI_REVENIRE_MS de tensiune stabilă.
// Comutarea durează ~10-30 ms: fără un condensator mare pe 5V-ul Pi-ului
// (supercondensator ~0.5 F), Pi 4 poate reporni o dată. Sistemul își revine singur.
// Releul nu se comandă prin RELEU:<n>.
// MASTER-SLAVE: comutarea e OPRITĂ până când Pi-ul trimite SURSA:ON (la conectare).
// Arduino ține minte ultimul ordin în EEPROM (rămâne valabil și după un reset).
const bool   SURSA_PI_MONTATA = false;
const int8_t PIN_SURSA_PI     = 28;
const unsigned long SURSA_PI_REVENIRE_MS = 3000;

// ---------------------------------------------------------------------
// WATCHDOG PENTRU RASPBERRY PI (prin releul 3, care alimentează Pi-ul)
// ---------------------------------------------------------------------
// Dacă Pi-ul nu mai trimite HEARTBEAT (s-a blocat sau backend-ul a murit),
// Arduino îi taie curentul PI_TAIERE_MS și îl repornește. După
// PI_RESTARTURI_MAX încercări fără niciun HEARTBEAT se oprește (e o
// defecțiune, nu un blocaj) și rămâne în modul autonom.
// Merge doar cu curent de la rețea (pe baterie Pi-ul e oprit intenționat).
// MASTER-SLAVE: watchdog-ul e OPRIT până când Pi-ul trimite WATCHDOG:ON (la
// conectare). Arduino ține minte ultimul ordin în EEPROM. Oprire pentru
// mentenanță: WATCHDOG:OFF. Placa nouă / EEPROM șters = oprit (fără „clic” pe laptop).
#define WATCHDOG_PI 1
const unsigned long PI_BLOCAT_DUPA_MS = 120000UL;  // fără HEARTBEAT, după ce Pi-ul a mers
const unsigned long PI_PORNIRE_MAX_MS = 240000UL;  // cât îi lăsăm să pornească (boot + backend)
const unsigned long PI_TAIERE_MS      = 10000UL;   // cât stă fără curent la o repornire
const uint8_t       PI_RESTARTURI_MAX = 3;

// ---------------------------------------------------------------------
// CITITOR RFID (MFRC522, pe SPI) - cartela de acces de la intrare
// ---------------------------------------------------------------------
// ATENȚIE: modulul RC522 se alimentează la 3.3V, NU la 5V.
// SPI pe Mega: MISO 50, MOSI 51, SCK 52. Pinul 53 rămâne liber (e SS-ul plăcii).
// Arduino doar citește cartela și trimite UID-ul Pi-ului; backend-ul decide
// dacă deschide ușa (ca la recunoașterea facială). Nu se trimite la ESP.
// Biblioteca: "MFRC522" (GithubCommunity), din Library Manager.
#define RFID_MONTAT 1
const uint8_t RFID_SS_PIN  = 48;
const uint8_t RFID_RST_PIN = 49;
const unsigned long RFID_INTERVAL_MS  = 150;    // cât de des caută o cartelă
const unsigned long RFID_PAUZA_MS     = 3000;   // aceeași cartelă nu se trimite de 2 ori în 3 s
const unsigned long RFID_VERIFICARE_MS = 30000; // verifică dacă modulul mai răspunde

// ---------------------------------------------------------------------
// TIMPI
// ---------------------------------------------------------------------
const unsigned long BAUD                      = 115200;  // și către Pi, și către ESP
const unsigned long INTERVAL_TRIMITERE_MS     = 2000;
const unsigned long INTERVAL_RAPID_MS         = 100;
const unsigned long INTERVAL_STANDBY_MS       = 10000;
const unsigned long INTERVAL_CRITIC_MS        = 30000;
const unsigned long INTERVAL_ALARMA_BAT_MS    = 1000;
const unsigned long INTERVAL_DHT_MS           = 2000;   // pentru fiecare DHT
// MOD AUTONOM (Pi-ul nu mai trimite HEARTBEAT): rămân doar senzorii de siguranță
// (gaz, CO, flacără, apă, temperatură). PIR, MQ-135, FSR pat, ușa, soneria, luminile
// se opresc. Cu mai puțini senzori, bucla de siguranță rulează mai des.
const unsigned long INTERVAL_AUTONOM_MS       = 50;
const unsigned long INTERVAL_DHT_AUTONOM_MS   = 10000;  // temperatura e doar pentru pagina de urgență
const unsigned long HEARTBEAT_TIMEOUT_MS      = 15000;
const unsigned long ESP_TIMEOUT_MS            = 15000;
const unsigned long USA_DESCHISA_MS           = 5000;
const unsigned long LUMINA_INTRARE_MS         = 30000;  // cât stă aprinsă lumina de la intrare
const unsigned long VENTILATIE_DUPA_ALARMA_MS = 60000;
const unsigned long TIMP_OPRIRE_ALARMA_MS     = 5000;
const unsigned long EXTREM_MS                 = 5000;
const unsigned long INGHETAT_MS               = 300000UL;
const unsigned long DHT_INGHETAT_MS           = 900000UL;
const uint8_t       CONFIRMARI_ALARMA         = 3;
const bool          SONERIE_BIP               = true;

const uint8_t UNGHI_USA_INCHISA  = 0;
const uint8_t UNGHI_USA_DESCHISA = 90;
