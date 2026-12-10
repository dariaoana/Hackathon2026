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

// PREZENTARE (fără divizoare): pana de curent e SIMULATĂ. Se pornește cu comanda PANA:ON
// (butonul "Pana de curent" din Setări > Test) și se oprește cu PANA:OFF, din pagina
// plăcii sau singură, după SIM_REVENIRE_MS. Bateria e inventată și scade singură.
// Cu divizoarele montate: puneți 0 aici și 1 la DETECTIE_CURENT / MASURARE_BATERIE.
#define SIMULARE_ALIMENTARE 1
const uint8_t       SIM_BATERIE_START = 70;         // procentul la începutul penei
const uint8_t       SIM_BATERIE_MIN   = 45;         // aici se oprește din scăzut
const unsigned long SIM_PAS_MS        = 2000UL;     // -1% la 2 s: 70 -> 55 în 30 s
const unsigned long SIM_REVENIRE_MS   = 300000UL;   // curentul revine singur după 5 minute
// true DOAR dacă borna NO a releului de pe D3 e LIBERĂ (fără acumulator) și Arduino are
// alimentarea lui: atunci Arduino taie Pi-ul cu releul și îl repornește la revenire.
// Cu false, după oprire Pi-ul se repornește scoțând și punând la loc alimentarea.
const bool          SIM_RELEU_D3_TAIE_PI = false;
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
  { S_DHT11,   BUCATARIE, A1,  true  },   // DHT11 albastru (montat)
  { S_MQ2,     BUCATARIE, A0,  true  },
  { S_PIR,     HOL,       A2,  true  },   // ușa de la intrare: pornește camera (recunoaștere facială)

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
  // prezenta in fata usii de intrare (pe dinafara): activeaza singur camera de la usa
  // si recunoasterea faciala. Radar RCWL-0516 sau PIR, iesire digitala (1 = cineva la usa).
  { S_PREZENTA, HOL,      46,  false },
  // gaz: al doilea senzor în bucătărie = redundanță
  { S_MQ2,     BUCATARIE, A8,  false },
  // monoxid de carbon (MQ-7): bucătărie + dormitor (sobe, centrală)
  { S_MQ7,     BUCATARIE, A9,  false },   // A1 e DHT-ul montat
  { S_MQ7,     DORMITOR,  A7,  false },
  // flacără
  { S_FLACARA, BUCATARIE, 45,  false },
  // calitatea aerului
  { S_MQ135,   LIVING,   A10,  false },   // A2 e PIR-ul montat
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
// Montat ACUM: un singur releu, pe D3 = comutatorul retea -> baterie (RELEU:5).
//   COM = consumatorii protejati (Pi-ul), NC = sursa de la retea, NO = acumulatorul.
//   In repaus casa e pe retea; la pana de curent Arduino actioneaza releul -> baterie;
//   cand curentul revine (stabil SURSA_PI_REVENIRE_MS) comuta inapoi.
//   Are nevoie de DETECTIE_CURENT 1 si de ordinul Pi-ului (SURSA:ON, master-slave).
//   Daca releul vostru e pe alt pin, schimbati DOAR numarul 3 de mai jos.
// Restul: placeholdere. Un releu nou = pinul lui + "true" la montat.
const DefReleu RELEE[NR_FUNCTII] = {
  //  pin  peNC   initial montat
  {  28,  false, false,  false },   // RELEU:1  ventilator     (placeholder)
  {  24,  false, false,  false },   // RELEU:2  lumini, toata casa (placeholder; alertele vizuale)
  {  23,  true,  true,   false },   // RELEU:3  Pi + display   (placeholder, pe NC)
  {  25,  false, true,   false },   // RELEU:4  electrovalva   (placeholder)
  {   3,  false, false,  true  },   // RELEU:5  retea -> baterie (MONTAT, automat)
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
// LUMINILE: tabel ca cel de senzori. O lumina noua = un rand (camera, pin, true).
// Oricate lumini pe camera: LUMINA:<CAMERA>:ON|OFF (ex. LUMINA:LIVING:ON) le comanda
// pe toate din camera. Se sting singure pe baterie si cand Pi-ul cade.
const bool LUMINA_ACTIV_LOW = true;   // modul de relee albastru: LOW = aprins
const DefLumina LUMINI[] = {
  //  camera     pin  montat
  { HOL,        33,  false },   // plafoniera hol
  { LIVING,     34,  false },   // plafoniera living
  { BUCATARIE,  35,  false },   // plafoniera bucatarie
  { BAIE,       36,  false },   // plafoniera baie
  { DORMITOR,   37,  false },   // plafoniera dormitor
  // a doua lumina in aceeasi camera = redundanta / zone diferite
  { LIVING,     38,  false },   // lampa de lectura (living)
  { BUCATARIE,  39,  false },   // banda LED sub blat (bucatarie)
  { DORMITOR,   29,  false },   // veioza (dormitor)
};
const uint8_t NR_LUMINI = sizeof(LUMINI) / sizeof(LUMINI[0]);
const int8_t PIN_LUMINA_INTRARE = 27; const bool LUMINA_INTRARE_MONTATA = false;
const int8_t PIN_SONERIE = 2;   const bool SONERIE_MONTATA = false;  // buton la GND
const int8_t PIN_USA = 9;       const bool USA_MONTATA = true;       // servo SG90 (D3 e releul de baterie). Activă și fără servo: ușa apare roșie pe display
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

// ---------------------------------------------------------------------
// PI-UL ȘI DISPLAY-UL PE BATERIE (releul 3)
// ---------------------------------------------------------------------
// La pană, Pi-ul și display-ul RĂMÂN pornite: ecranul arată doar ora și bateria
// (pagina /standby a ESP-ului, cu lumina redusă), iar telefonul ajunge la pagina de
// urgență prin Pi. Arduino le taie curentul, ca bateria să țină senzorii, când:
//  - bateria scade sub BAT_TAIE_PI_PCT (10 citiri la rând, una pe secundă);
//  - Pi-ul nu mai trimite HEARTBEAT de TAIE_PI_TACUT_MS (s-a oprit singur, controlat:
//    backend-ul face "shutdown" la OPRIRE_BATERIE_PCT, puțin peste pragul de aici);
//  - bateria nu se poate măsura (MASURARE_BATERIE 0 / acumulator lipsă): după TAIE_PI_DUPA_MS;
//  - bateria e critică (BAT_CRITIC_PCT).
// La revenirea curentului, Pi-ul pornește din nou.
const bool          TAIE_PI_LA_STANDBY = true;
// PANĂ DOAR SEMNALATĂ: la căderea curentului Arduino doar comută releul de sursă pe baterie și
// trimite "curent":0 + procentul bateriei. Senzorii, luminile, releele și Pi-ul merg mai departe
// ca de obicei: fără standby, fără senzori opriți, fără tăierea Pi-ului (atunci TAIE_PI_LA_STANDBY
// nu mai contează). Ecranul minimal și lumina redusă le face interfața de pe Pi.
// false = comportamentul vechi (standby, doar senzorii de siguranță, Pi-ul tăiat la BAT_TAIE_PI_PCT).
const bool          PANA_DOAR_SEMNAL   = true;
const uint8_t       BAT_TAIE_PI_PCT    = 50;
const unsigned long TAIE_PI_TACUT_MS   = 60000UL;    // > durata unui "shutdown" al Pi-ului
const unsigned long TAIE_PI_DUPA_MS    = 600000UL;   // 10 minute

// ---------------------------------------------------------------------
// COMUTATORUL RETEA -> BATERIE (RELEU:5, în tabelul de relee de mai sus)
// ---------------------------------------------------------------------
// Divizorul de pe A5 măsoară sursa de la REȚEA (înainte de releu), nu bateria.
// La prima citire sub PRAG_CADERE_MV trece pe baterie (verificat la fiecare tură
// de loop); înapoi pe rețea după SURSA_PI_REVENIRE_MS de tensiune stabilă.
// Comutarea durează ~10-100 ms: fără un condensator mare pe 5V (supercondensator
// ~0.5 F), Pi 4 poate reporni o dată. Sistemul își revine singur.
// MASTER-SLAVE: comutarea e OPRITĂ până când Pi-ul trimite SURSA:ON (la conectare).
// Arduino ține minte ultimul ordin în EEPROM (rămâne valabil și după un reset).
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
