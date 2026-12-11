/*
  =====================================================================
   casa_esp.ino  -  ESP8266 (ESP-12S) de pe placa Mega 2560 + WiFi
   INTERFAȚA DE URGENȚĂ, salvată doar pe placă: la pană de curent sau
   când Raspberry Pi-ul e căzut.
  =====================================================================
   - primește de la Mega (Serial3 <-> Serial) aceleași linii JSON + CRC-8
     pe care le primește și Pi-ul;
   - pagina devine activă la pană de curent ("curent":0), când Pi-ul nu
     mai trăiește ("pi":0) sau când Mega nu mai răspunde;
   - cât timp e curent și Pi-ul merge, pagina NU arată nimic (datele se
     văd doar prin interfața principală, securizată);
   - /standby: ecranul casei pe baterie, doar ora și procentul bateriei;
     Pi-ul și display-ul rămân pornite cu lumina redusă până la 50%
     baterie, apoi Arduino le taie (config.h, BAT_TAIE_PI_PCT);
   - /: starea camerelor și senzorii principali (temperatură, umiditate,
     gaz/fum, CO, flacără, apă; fără date personale); /detalii: valorile
     brute și comanda ventilatorului, cu parolă; /stare.json: alimentarea;
   - fără JavaScript: aceleași pagini merg direct de pe placă și prin Pi
     (https://.../urgenta/, deploy/server_interfata.py);
   - Wi-Fi-ul casei (http://casa-urgenta.local); rețeaua proprie
     "CasaSigura-Urgenta" -> http://192.168.4.1 pornește când Pi-ul pică,
     la pană de curent sau dacă Wi-Fi-ul casei nu merge 30 s
   Placa: "Generic ESP8266 Module", Flash 4MB. Încărcare: DIP 5,6,7 ON.
   Funcționare: DIP 1,2,3,4 ON (vezi /docs/pini.txt).
*/
#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <ESP8266mDNS.h>
#include <time.h>
#include <sys/time.h>
#include <coredecls.h>   // settimeofday_cb
#include "secrets.h"
#include "pagini.h"

const unsigned long BAUD = 115200;
const unsigned long MEGA_TIMEOUT_MS = 10000;   // fără linii 10 s -> Arduino offline
const unsigned long DATE_VECHI_MS   = 70000;   // pe baterie mesajele vin la 10-30 s
const unsigned long PING_MS         = 5000;
const unsigned long AP_DUPA_MS      = 30000;   // Wi-Fi-ul casei nu merge -> rețea proprie
const unsigned long AP_TINE_MS      = 120000;  // rețeaua proprie rămâne 2 min după ce urgența trece
const unsigned long BLOCARE_MS      = 300000;  // 5 parole greșite -> 5 minute blocat

ESP8266WebServer server(80);

const uint8_t NR_CAMERE = 5;
const char *const ID_CAMERA[NR_CAMERE]   = {"hol", "living", "bucatarie", "baie", "dormitor"};
const char *const NUME_CAMERA[NR_CAMERE] = {"Hol", "Living", "Bucătărie", "Baie", "Dormitor"};

struct Camera {
  bool vazut;
  unsigned long actualizat;
  bool areT;
  float t, h;
  int gaz, co, aer, flacara, pir, apa, pat;
  bool alarma;
  bool economie;   // senzorii camerei sunt opriți intenționat (Pi căzut / baterie)
  char eroare[40];
  bool aMiscat;
  unsigned long ultimaMiscare;
};
Camera cam[NR_CAMERE];

struct Sistem {
  bool vazut;
  int curent, baterie, pi, autonom, incalzire, apa, pragGaz, pragCo, simulare;
  char mod[12], alarma[24], erori[96], relee[8];
} sis;

bool megaVazut = false;
unsigned long ultimaLinieMega = 0, ultimPing = 0, deconectatDin = 0, ultimaUrgenta = 0;
bool apActiv = false, mdnsPornit = false;
char ultimAck[64] = "";
char tokenCsrf[17];
uint8_t esecuri = 0;
bool blocat = false;
unsigned long blocatDin = 0;

// ============================ CRC-8 ================================
uint8_t crc8(const uint8_t *d, size_t n) {
  uint8_t c = 0;
  while (n--) {
    c ^= *d++;
    for (uint8_t i = 0; i < 8; i++) c = (c & 0x80) ? (uint8_t)((c << 1) ^ 0x07) : (uint8_t)(c << 1);
  }
  return c;
}

void trimiteMega(const char *cmd) {
  Serial.printf("%s*%02X\n", cmd, crc8((const uint8_t *)cmd, strlen(cmd)));
}

// ===================== CITIREA MESAJELOR DE LA MEGA ================
// JSON-ul de la Mega e plat și cu chei cunoscute: nu e nevoie de bibliotecă.
const char *gaseste(const char *s, const char *cheie) {
  char model[24];
  snprintf(model, sizeof(model), "\"%s\":", cheie);
  const char *p = strstr(s, model);
  return p ? p + strlen(model) : nullptr;
}
int nr(const char *s, const char *cheie, int implicit) {
  const char *p = gaseste(s, cheie);
  return (p && *p != '"') ? atoi(p) : implicit;
}
void text(const char *s, const char *cheie, char *out, size_t n) {
  out[0] = 0;
  const char *p = gaseste(s, cheie);
  if (!p || *p != '"') return;
  p++;
  size_t i = 0;
  while (*p && *p != '"' && i < n - 1) {
    char c = *p++;
    if (isalnum((unsigned char)c) || c == ',' || c == '_' || c == '@' || c == ':' || c == '-') out[i++] = c;  // nimic ce ar putea strica HTML-ul
  }
  out[i] = 0;
}

void proceseazaLinie(char *l) {
  char *stea = strrchr(l, '*');
  if (!stea || strlen(stea) != 3) return;
  *stea = 0;
  if (crc8((const uint8_t *)l, strlen(l)) != (uint8_t)strtol(stea + 1, nullptr, 16)) return;

  unsigned long acum = millis();
  megaVazut = true;
  ultimaLinieMega = acum;

  char tip[16], buf[16];
  text(l, "tip", tip, sizeof(tip));
  if (!tip[0]) {   // mesaj de cameră
    text(l, "camera", buf, sizeof(buf));
    for (uint8_t c = 0; c < NR_CAMERE; c++) {
      if (strcmp(buf, ID_CAMERA[c])) continue;
      Camera &k = cam[c];
      k.vazut = true;
      k.actualizat = acum;
      const char *pt = gaseste(l, "t");
      k.areT = pt != nullptr;
      if (pt) { k.t = atof(pt); k.h = atof(gaseste(l, "h") ? gaseste(l, "h") : "0"); }
      k.gaz = nr(l, "gaz", -1); k.co = nr(l, "co", -1); k.aer = nr(l, "aer", -1);
      k.flacara = nr(l, "flacara", -1); k.pir = nr(l, "pir", -1);
      k.apa = nr(l, "apa", -1); k.pat = nr(l, "pat", -1);
      k.alarma = nr(l, "alarma", 0) == 1;
      k.economie = nr(l, "economie", 0) == 1;
      text(l, "eroare", k.eroare, sizeof(k.eroare));
      if (k.pir == 1) { k.aMiscat = true; k.ultimaMiscare = acum; }
    }
  } else if (!strcmp(tip, "sistem")) {
    sis.vazut = true;
    sis.curent = nr(l, "curent", 1);
    sis.baterie = nr(l, "baterie", -1);
    sis.simulare = nr(l, "simulare", 0);   // pană simulată pentru prezentare
    sis.pi = nr(l, "pi", 0);
    sis.autonom = nr(l, "autonom", 0);
    sis.incalzire = nr(l, "incalzire", 0);
    sis.apa = nr(l, "apa", 0);
    sis.pragGaz = nr(l, "prag_gaz", -1);
    sis.pragCo = nr(l, "prag_co", -1);
    text(l, "mod", sis.mod, sizeof(sis.mod));
    text(l, "alarma", sis.alarma, sizeof(sis.alarma));
    text(l, "erori", sis.erori, sizeof(sis.erori));
    text(l, "relee", sis.relee, sizeof(sis.relee));
  } else if (!strcmp(tip, "ack")) {
    char sursa[8], cmd[24], motiv[24];
    text(l, "sursa", sursa, sizeof(sursa));
    if (strcmp(sursa, "esp")) return;
    text(l, "cmd", cmd, sizeof(cmd));
    text(l, "motiv", motiv, sizeof(motiv));
    snprintf(ultimAck, sizeof(ultimAck), "%s: %s%s", cmd, nr(l, "ok", 0) ? "executat" : "refuzat ", motiv);
  }
}

char bufLinie[480];
size_t lenLinie = 0;
bool preaLunga = false;

void citesteMega() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      if (!preaLunga) { bufLinie[lenLinie] = 0; proceseazaLinie(bufLinie); }
      lenLinie = 0; preaLunga = false;
    } else if (lenLinie < sizeof(bufLinie) - 1) {
      bufLinie[lenLinie++] = c;
    } else {
      preaLunga = true;
    }
  }
}

// ============================== STARE ==============================
// Pe baterie Mega trimite rar (10 s în standby, 30 s în critic): limita crește odată cu modul.
bool megaOnline() {
  unsigned long limita = !strcmp(sis.mod, "critic") ? 70000UL : (!strcmp(sis.mod, "standby") ? 25000UL : MEGA_TIMEOUT_MS);
  return megaVazut && millis() - ultimaLinieMega < limita;
}
// Pagina e activă la pană de curent, dacă Pi-ul e căzut SAU dacă Arduino nu mai răspunde.
bool modUrgenta() { return !megaOnline() || (sis.vazut && (sis.pi == 0 || sis.curent == 0)); }

enum : uint8_t { ST_OK, ST_ALERTA, ST_DEFECT, ST_FARA_DATE, ST_NEMONITORIZAT, ST_ECONOMIE };
uint8_t stareCamera(uint8_t c) {
  const Camera &k = cam[c];
  if (!k.vazut) return ST_NEMONITORIZAT;
  if (!megaOnline() || millis() - k.actualizat > DATE_VECHI_MS) return ST_FARA_DATE;
  if (k.economie) return ST_ECONOMIE;
  if (k.alarma) return ST_ALERTA;
  if (k.eroare[0]) return ST_DEFECT;
  return ST_OK;
}

// ============================== WI-FI ==============================
void pornesteAP() {
  WiFi.mode(strlen(WIFI_SSID) ? WIFI_AP_STA : WIFI_AP);
  WiFi.softAP(AP_SSID, AP_PAROLA);
  apActiv = true;
}

// Rețeaua proprie pornește când:
//  - Pi-ul pică, se ia curentul sau Mega nu mai răspunde (modUrgenta), chiar dacă Wi-Fi-ul casei merge:
//    telefonul se poate lega direct la placă;
//  - Wi-Fi-ul casei nu merge de 30 s.
// Se oprește abia după 2 minute fără urgență și cu Wi-Fi-ul casei conectat (fără opriri la o sughițare).
void gestioneazaWifi() {
  if (!strlen(WIFI_SSID)) return;   // doar rețea proprie (pornită în setup, mereu activă)
  unsigned long acum = millis();
  bool conectat = WiFi.status() == WL_CONNECTED;
  if (conectat) {
    deconectatDin = acum;
    if (!mdnsPornit && MDNS.begin(NUME_HOST)) { MDNS.addService("http", "tcp", 80); mdnsPornit = true; }
  }
  if (modUrgenta()) ultimaUrgenta = acum;
  bool vreauAP = modUrgenta() || (!conectat && acum - deconectatDin > AP_DUPA_MS);
  if (vreauAP && !apActiv) pornesteAP();
  else if (!vreauAP && apActiv && conectat && acum - ultimaUrgenta > AP_TINE_MS) {
    WiFi.softAPdisconnect(true);
    WiFi.mode(WIFI_STA);
    apActiv = false;
  }
}

// ============================== ORA ================================
// ESP-ul nu are ceas cu baterie. Ora vine:
//  - prin NTP, cât Wi-Fi-ul casei are internet (de obicei înainte de pană);
//  - de la Raspberry Pi: puntea ecranului trimite "X-Ora" (secunde Unix) la fiecare cerere.
// Odată primită, ESP-ul o ține singur: e alimentat din bateria plăcii și la pană.
const char *const FUS_ORAR = "EET-2EEST,M3.5.0/3,M10.5.0/4";   // România
const unsigned long NTP_VALABIL_MS = 6UL * 3600000UL;          // cât timp NTP are prioritate
bool oraNtp = false;
unsigned long ultimNtp = 0;

bool oraValida() { return time(nullptr) > 1700000000; }

void oraDinCerere() {
  if (!server.hasHeader("X-Ora")) return;
  if (oraNtp && millis() - ultimNtp < NTP_VALABIL_MS) return;
  long long t = strtoll(server.header("X-Ora").c_str(), nullptr, 10);
  if (t < 1700000000LL || t > 4102444800LL) return;   // valoare imposibilă
  long long dif = t - (long long)time(nullptr);
  if (dif > -20 && dif < 20) return;                   // diferență mică: nu atingem ceasul
  timeval tv = {(time_t)t, 0};
  settimeofday(&tv, nullptr);
}

bool oraText(char *out, size_t n) {
  out[0] = 0;
  if (!oraValida()) return false;
  time_t t = time(nullptr);
  tm l;
  localtime_r(&t, &l);
  snprintf(out, n, "%02d:%02d", l.tm_hour, l.tm_min);
  return true;
}

// ============================== WEB ================================
// Toate legăturile sunt RELATIVE ("detalii", "./", "standby"): aceleași pagini merg direct de pe
// placă (http://192.168.4.1/) și prin Raspberry Pi (https://.../urgenta/), unde puntea
// (deploy/server_interfata.py) le dă mai departe. Prin Pi, puntea adaugă "X-Prin-Pi: 1".
bool prinPi() { return server.hasHeader("X-Prin-Pi"); }
// Ceva ce trebuie văzut imediat: puntea readuce lumina ecranului la normal ("X-Alarma: 1").
bool deVazut() { return !megaOnline() || sis.alarma[0] || sis.apa; }

void antete() {
  server.sendHeader("Cache-Control", "no-store");
  server.sendHeader("X-Frame-Options", "DENY");
  server.sendHeader("X-Content-Type-Options", "nosniff");
  server.sendHeader("Referrer-Policy", "no-referrer");
  server.sendHeader("Content-Security-Policy",
                    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  if (modUrgenta() && deVazut()) server.sendHeader("X-Alarma", "1");
}

void inceputPagina(String &h, const char *titlu, uint8_t refreshS, const char *spre = nullptr) {
  h.reserve(8000);
  h = F("<!doctype html><html lang=\"ro\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
  if (refreshS) {
    h += F("<meta http-equiv=\"refresh\" content=\"");
    h += refreshS;
    if (spre) { h += F(";url="); h += spre; }
    h += F("\">");
  }
  h += F("<title>");
  h += titlu;
  h += F(" · Casa sigură</title><style>");
  h += FPSTR(CSS);
  h += F("</style></head><body>");
}

void trimitePagina(int cod, String &h) {
  h += F("<footer>Pagina de urgență, servită de placa Arduino (ESP8266). Merge și fără Raspberry Pi.</footer></body></html>");
  antete();
  server.send(cod, "text/html; charset=utf-8", h);
}

void iconBaterie(String &h) {
  int b = sis.baterie;
  h += F("<span class=\"ic\"><i class=\"");
  h += b < 0 ? "bn" : (b < 20 ? "br" : (b < 50 ? "bg" : "bv"));
  h += F("\" style=\"width:");
  h += b < 0 ? 100 : (b > 100 ? 100 : b);
  h += F("%\"></i></span>");
}

// "Pe baterie 73%" / "Pe baterie" / "Rețea"
void textAlimentare(String &h) {
  if (sis.curent) { h += F("Rețea"); return; }
  if (sis.baterie >= 0) { h += sis.baterie; h += '%'; }
  else h += F("Pe baterie");
}

void bara(String &h) {
  h += F("<header><span class=\"pl\"><i class=\"pt\"></i>Casa sigură · urgență</span><span class=\"pl\">");
  char ora[6];
  if (oraText(ora, sizeof(ora))) { h += ora; h += F(" · "); }
  iconBaterie(h);
  textAlimentare(h);
  h += F("</span></header>");
}

// Cât timp Pi-ul merge (și e curent), pagina de rezervă nu arată NICIO dată.
bool verificaUrgenta() {
  if (modUrgenta()) return true;
  String h;
  inceputPagina(h, "Sistemul principal funcționează", 0);
  h += F("<p class=\"b i\">Raspberry Pi funcționează normal. Folosiți ecranul casei sau aplicația de pe telefon.</p>");
  trimitePagina(200, h);
  return false;
}

void bannere(String &h) {
  if (!megaOnline()) {
    h += F("<p class=\"b r\">SENZORII NU RĂSPUND (Arduino offline). Casa NU este monitorizată.</p>");
    return;
  }
  if (sis.alarma[0]) {
    String a = sis.alarma;
    a.toUpperCase();
    a.replace(",", ", ");
    h += F("<p class=\"b r\">ALARMĂ: ");
    h += a;
    h += F("<br>Părăsiți locuința și sunați la 112. Nu aprindeți lumina, nu folosiți flacără.</p>");
  }
  if (sis.apa) h += F("<p class=\"b r\">Apă detectată în casă. Electrovalva se închide automat (dacă e montată).</p>");
  if (!sis.curent) {
    h += F("<p class=\"b g\">Pană de curent: casa e pe baterie");
    if (sis.baterie >= 0) { h += F(" ("); h += sis.baterie; h += F("%)"); }
    h += F(". Se urmăresc doar gazul, CO-ul, flacăra și temperatura.</p>");
  }
  if (!sis.pi) h += F("<p class=\"b i\">Raspberry Pi nu răspunde. Alarmele locale funcționează în continuare.</p>");
  if (sis.autonom && sis.curent) h += F("<p class=\"b i\">Mod autonom: se urmăresc doar gazul, CO-ul, flacăra, apa și temperatura. Mișcarea, soneria și luminile sunt oprite.</p>");
  if (sis.erori[0]) {
    String e = sis.erori;
    e.replace(",", ", ");
    h += F("<p class=\"b i\">Senzori defecți: ");
    h += e;
    h += F("</p>");
  }
  if (sis.incalzire) h += F("<p class=\"b i\">Senzorii de gaz se încălzesc (2 minute).</p>");
  if (!strcmp(WEB_PAROLA, "schimba-ma-acum")) h += F("<p class=\"b g\">Parola implicită! Schimbați-o în secrets.h.</p>");
}

void navigare(String &h, bool detalii) {
  h += F("<nav>");
  if (detalii) h += F("<a class=\"bt\" href=\"detalii\">Valori și ventilator</a>");
  else h += F("<a class=\"bt\" href=\"./\">Starea casei</a>");
  h += F("<a class=\"bt sec\" href=\"standby\">Ceas</a>");
  // prin Pi: "/" e interfața principală (mai are ?interfata ca să nu comute imediat înapoi aici)
  if (prinPi()) h += F("<a class=\"bt sec\" href=\"/?interfata\">Interfața completă</a>");
  h += F("</nav>");
}

void randValoare(String &h, const __FlashStringHelper *eticheta, const String &valoare) {
  h += F("<p><span>");
  h += eticheta;
  h += F("</span><b>");
  h += valoare;
  h += F("</b></p>");
}

// Gaz / CO pe pagina principală: doar „normal” sau „PESTE PRAG” (valorile brute: /detalii, cu parolă).
String fataDePrag(int valoare, int prag) {
  if (prag <= 0) return String(valoare);
  return valoare >= prag ? String("PESTE PRAG") : String("normal");
}

void paginaPrincipala() {
  oraDinCerere();
  if (!verificaUrgenta()) return;
  String h;
  inceputPagina(h, "Starea casei", 5);
  bara(h);
  bannere(h);
  h += F("<main class=\"v\">");
  for (uint8_t c = 0; c < NR_CAMERE; c++) {
    static const char *const CLS[] = {"ok", "al", "df", "df", "", ""};
    static const char *const TXT[] = {"OK", "ALERTĂ", "Senzor defect", "Fără date", "Nemonitorizată", "Senzori opriți (economie)"};
    uint8_t s = stareCamera(c);
    const Camera &k = cam[c];
    h += F("<div class=\"c ");
    h += CLS[s];
    h += F("\"><h2>");
    h += NUME_CAMERA[c];
    h += F("</h2><p>");
    h += TXT[s];
    h += F("</p>");
    // senzorii principali, doar cu date proaspete (nu valori vechi afișate ca actuale)
    if (s == ST_OK || s == ST_ALERTA || s == ST_DEFECT) {
      if (k.areT) { randValoare(h, F("Temperatură"), String(k.t, 1) + " °C"); randValoare(h, F("Umiditate"), String(k.h, 0) + " %"); }
      if (k.gaz >= 0) randValoare(h, F("Gaz / fum"), fataDePrag(k.gaz, sis.pragGaz));
      if (k.co >= 0) randValoare(h, F("CO"), fataDePrag(k.co, sis.pragCo));
      if (k.flacara >= 0) randValoare(h, F("Flacără"), k.flacara ? "DA" : "nu");
      if (k.apa >= 0) randValoare(h, F("Apă"), k.apa ? "DA" : "nu");
    }
    h += F("</div>");
  }
  h += F("</main>");
  navigare(h, true);
  trimitePagina(200, h);
}

// ------------------------- ecranul de standby -------------------------
// Ecranul casei, pe baterie: doar ora și procentul bateriei, aproape negru, reîncărcat la
// 15 s (5 s cât e o alarmă). O atingere duce la starea casei. Alarma acoperă tot ecranul.
void paginaRevenire() {
  // Curentul a revenit și Pi-ul merge: prin Pi, "/" e interfața principală; direct pe placă,
  // "/" spune doar că sistemul principal funcționează.
  String h;
  inceputPagina(h, "Curentul a revenit", 2, "/");
  h += F("<div class=\"sb\"><span class=\"bat\">Curentul a revenit</span><span class=\"ind\">Se deschide interfața casei…</span></div></body></html>");
  antete();
  server.send(200, "text/html; charset=utf-8", h);
}

void paginaStandby() {
  oraDinCerere();
  if (!modUrgenta()) { paginaRevenire(); return; }
  bool alarma = deVazut();
  String h;
  inceputPagina(h, "Ceas", alarma ? 5 : 15);
  h += alarma ? F("<a class=\"sb sbal\" href=\"./\">") : F("<a class=\"sb\" href=\"./\">");
  if (alarma) {
    h += F("<b class=\"mare\">");
    if (!megaOnline()) h += F("SENZORII NU RĂSPUND");
    else if (sis.alarma[0]) {
      String a = sis.alarma;
      a.toUpperCase();
      a.replace(",", ", ");
      h += F("ALARMĂ: ");
      h += a;
    } else h += F("APĂ ÎN CASĂ");
    h += F("</b><span class=\"sub\">");
    if (!megaOnline()) h += F("Casa nu este monitorizată.");
    else if (sis.alarma[0]) h += F("Părăsiți locuința și sunați la 112.");
    else h += F("Electrovalva se închide automat.");
    h += F("</span>");
  }
  char ora[6];
  if (oraText(ora, sizeof(ora))) { h += F("<span class=\"ceas\">"); h += ora; h += F("</span>"); }
  h += F("<span class=\"bat\">");
  iconBaterie(h);
  textAlimentare(h);
  h += F("</span><span class=\"ind\">Atingeți ecranul pentru starea casei</span></a></body></html>");
  antete();
  server.send(200, "text/html; charset=utf-8", h);
}

// Pentru interfața principală (verifică dacă placa răspunde înainte să comute) și pentru teste.
// Fără date personale: doar alimentarea și dacă e ceva de văzut.
void stareJson() {
  oraDinCerere();
  char b[128];
  if (!modUrgenta()) snprintf(b, sizeof(b), "{\"urgenta\":0}");
  else snprintf(b, sizeof(b), "{\"urgenta\":1,\"arduino\":%d,\"curent\":%d,\"baterie\":%d,\"pi\":%d,\"alarma\":%d}",
                megaOnline() ? 1 : 0, sis.curent, sis.baterie, sis.pi, deVazut() ? 1 : 0);
  antete();
  server.send(200, "application/json", b);
}

// ------------------------- autentificare ---------------------------
bool autentificat() {
  if (blocat && millis() - blocatDin >= BLOCARE_MS) { blocat = false; esecuri = 0; }
  if (blocat) {
    String h;
    inceputPagina(h, "Acces blocat", 0);
    h += F("<p class=\"b r\">Prea multe parole greșite. Încercați din nou peste 5 minute.</p>");
    trimitePagina(429, h);
    return false;
  }
  if (server.authenticate(WEB_UTILIZATOR, WEB_PAROLA)) { esecuri = 0; return true; }
  if (server.hasHeader("Authorization") && ++esecuri >= 5) { blocat = true; blocatDin = millis(); }
  server.requestAuthentication(BASIC_AUTH, "Casa - doar locatarii");
  return false;
}

void paginaDetalii() {
  oraDinCerere();
  if (!verificaUrgenta() || !autentificat()) return;
  String h;
  inceputPagina(h, "Valori", 5);
  bara(h);
  bannere(h);
  h += F("<main class=\"v\">");
  unsigned long acum = millis();
  for (uint8_t c = 0; c < NR_CAMERE; c++) {
    const Camera &k = cam[c];
    if (!k.vazut) continue;
    uint8_t s = stareCamera(c);
    h += F("<div class=\"c ");
    h += s == ST_OK ? "ok" : (s == ST_ALERTA ? "al" : "df");
    h += F("\"><h2>");
    h += NUME_CAMERA[c];
    h += F("</h2>");
    if (k.areT) { randValoare(h, F("Temperatură"), String(k.t, 1) + " °C"); randValoare(h, F("Umiditate"), String(k.h, 0) + " %"); }
    if (k.gaz >= 0) randValoare(h, F("Gaz"), String(k.gaz) + (sis.pragGaz > 0 ? " / prag " + String(sis.pragGaz) : ""));
    if (k.co >= 0) randValoare(h, F("CO"), String(k.co) + (sis.pragCo > 0 ? " / prag " + String(sis.pragCo) : ""));
    if (k.aer >= 0) randValoare(h, F("Calitatea aerului"), String(k.aer));
    if (k.flacara >= 0) randValoare(h, F("Flacără"), k.flacara ? "DA" : "nu");
    if (k.apa >= 0) randValoare(h, F("Apă"), k.apa ? "DA" : "nu");
    if (k.pat >= 0) randValoare(h, F("În pat"), k.pat ? "da" : "nu");
    if (k.pir >= 0 || k.aMiscat) {
      randValoare(h, F("Ultima mișcare"), k.aMiscat ? "acum " + String((acum - k.ultimaMiscare) / 60000UL) + " min" : String("necunoscută"));
    }
    if (k.eroare[0]) randValoare(h, F("Senzori defecți"), k.eroare);
    h += F("</div>");
  }
  h += F("</main>");

  // ventilatorul: singura comandă disponibilă în modul de urgență
  if (megaOnline() && sis.relee[0] && sis.relee[0] != '-') {
    bool pornit = sis.relee[0] == '1';
    h += F("<p class=\"b i\">Ventilator: <b>");
    h += pornit ? F("PORNIT") : F("oprit");
    h += F("</b></p><nav><form method=\"post\" action=\"ventilator\"><input type=\"hidden\" name=\"t\" value=\"");
    h += tokenCsrf;
    h += F("\"><input type=\"hidden\" name=\"stare\" value=\"");
    h += pornit ? F("off") : F("on");
    h += F("\"><button>");
    h += pornit ? F("Oprește ventilatorul") : F("Pornește ventilatorul");
    h += F("</button></form></nav>");
    if (ultimAck[0]) { h += F("<p class=\"b i\">Ultima comandă: "); h += ultimAck; h += F("</p>"); }
  }
  if (sis.simulare) {
    h += F("<nav><form method=\"post\" action=\"curent\"><input type=\"hidden\" name=\"t\" value=\"");
    h += tokenCsrf;
    h += F("\"><button>Revine curentul (simulare)</button></form></nav>");
  }
  navigare(h, false);
  trimitePagina(200, h);
}

void comandaCurent() {   // doar pentru pana simulată: o oprește
  if (!verificaUrgenta() || !autentificat()) return;
  if (server.arg("t") != tokenCsrf) { server.send(403, "text/plain", "Cerere respinsă"); return; }
  trimiteMega("PANA:OFF");
  antete();
  server.sendHeader("Location", "detalii");
  server.send(303, "text/plain", "");
}

void comandaVentilator() {
  if (!verificaUrgenta() || !autentificat()) return;
  if (server.arg("t") != tokenCsrf) { server.send(403, "text/plain", "Cerere respinsă"); return; }
  String s = server.arg("stare");
  if (s == "on") trimiteMega("RELEU:1:ON");
  else if (s == "off") trimiteMega("RELEU:1:OFF");
  antete();
  server.sendHeader("Location", "detalii");   // relativ: merge și prin Pi (/urgenta/detalii)
  server.send(303, "text/plain", "");
}

// ============================== SETUP ==============================
void setup() {
  Serial.setRxBufferSize(2048);   // Mega trimite rafale de ~1 KB la 2 s
  Serial.begin(BAUD);
  Serial.setDebugOutput(false);   // NIMIC altceva pe serial: linia e a Mega-ului
  delay(100);

  memset(cam, 0, sizeof(cam));
  memset(&sis, 0, sizeof(sis));
  sis.curent = 1; sis.baterie = -1; sis.pi = 1;
  snprintf(tokenCsrf, sizeof(tokenCsrf), "%08lx%08lx", (unsigned long)RANDOM_REG32, (unsigned long)RANDOM_REG32);

  WiFi.persistent(false);
  WiFi.hostname(NUME_HOST);
  if (strlen(WIFI_SSID)) { WiFi.mode(WIFI_STA); WiFi.begin(WIFI_SSID, WIFI_PAROLA); }
  else pornesteAP();
  deconectatDin = millis();

  settimeofday_cb([](bool dinSntp) { if (dinSntp) { oraNtp = true; ultimNtp = millis(); } });
  configTime(FUS_ORAR, "pool.ntp.org", "time.google.com");

  server.collectHeaders("X-Ora", "X-Prin-Pi");   // + Authorization, adăugat de bibliotecă
  server.on("/", HTTP_GET, paginaPrincipala);
  server.on("/standby", HTTP_GET, paginaStandby);
  server.on("/stare.json", HTTP_GET, stareJson);
  server.on("/detalii", HTTP_GET, paginaDetalii);
  server.on("/ventilator", HTTP_POST, comandaVentilator);
  server.on("/curent", HTTP_POST, comandaCurent);
  server.onNotFound([]() { antete(); server.send(404, "text/plain", "Nu exista"); });
  server.begin();

  trimiteMega("STARE");   // cere imediat configurația și starea
}

void loop() {
  citesteMega();
  gestioneazaWifi();
  if (mdnsPornit) MDNS.update();
  server.handleClient();
  if (millis() - ultimPing >= PING_MS) { ultimPing = millis(); trimiteMega("ESP:PING"); }
}
