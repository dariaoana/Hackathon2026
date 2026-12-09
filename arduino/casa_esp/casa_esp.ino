/*
  =====================================================================
   casa_esp.ino  -  ESP8266 (ESP-12S) de pe placa Mega 2560 + WiFi
   PAGINA WEB DE URGENȚĂ, servită doar cât timp Raspberry Pi-ul e căzut.
  =====================================================================
   - primește de la Mega (Serial3 <-> Serial) aceleași linii JSON + CRC-8
     pe care le primește și Pi-ul;
   - Mega spune dacă Pi-ul trăiește ("pi":1 în mesajul "sistem"); dacă nu
     (sau dacă Mega nu mai răspunde), pagina devine activă;
   - cât timp Pi-ul merge, pagina NU arată nimic (datele se văd doar
     prin interfața principală, securizată);
   - minim: o pagină de stare (fără date personale) + o pagină cu valori
     și comanda ventilatorului, protejată cu parolă; fără JavaScript;
   - Wi-Fi-ul casei; dacă nu merge 30 s (de ex. routerul e fără curent),
     pornește rețeaua proprie "CasaSigura-Urgenta" -> http://192.168.4.1
   Placa: "Generic ESP8266 Module", Flash 4MB. Încărcare: DIP 5,6,7 ON.
   Funcționare: DIP 1,2,3,4 ON (vezi /docs/pini.txt).
*/
#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <ESP8266mDNS.h>
#include "secrets.h"

const unsigned long BAUD = 115200;
const unsigned long MEGA_TIMEOUT_MS = 10000;   // fără linii 10 s -> Arduino offline
const unsigned long DATE_VECHI_MS   = 70000;   // pe baterie mesajele vin la 10-30 s
const unsigned long PING_MS         = 5000;
const unsigned long AP_DUPA_MS      = 30000;   // Wi-Fi-ul casei nu merge -> rețea proprie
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
  int curent, baterie, pi, autonom, incalzire, apa, pragGaz, pragCo;
  char mod[12], alarma[24], erori[96], relee[8];
} sis;

bool megaVazut = false;
unsigned long ultimaLinieMega = 0, ultimPing = 0, deconectatDin = 0;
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
bool megaOnline() { return megaVazut && millis() - ultimaLinieMega < MEGA_TIMEOUT_MS; }
// Pagina e activă dacă Pi-ul e căzut SAU dacă Arduino nu mai răspunde.
bool modUrgenta() { return !megaOnline() || (sis.vazut && sis.pi == 0); }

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

void gestioneazaWifi() {
  if (!strlen(WIFI_SSID)) return;   // doar rețea proprie
  if (WiFi.status() == WL_CONNECTED) {
    deconectatDin = millis();
    if (apActiv) { WiFi.softAPdisconnect(true); WiFi.mode(WIFI_STA); apActiv = false; }
    if (!mdnsPornit && MDNS.begin(NUME_HOST)) { MDNS.addService("http", "tcp", 80); mdnsPornit = true; }
  } else if (!apActiv && millis() - deconectatDin > AP_DUPA_MS) {
    pornesteAP();
  }
}

// ============================== WEB ================================
const char CSS[] PROGMEM =
  "body{margin:0;font:18px/1.4 system-ui,sans-serif;background:#f4f4f2;color:#1a1a1a}"
  "header{background:#1a1a1a;color:#fff;padding:12px 16px;font-weight:600}"
  ".b{padding:12px 16px;font-weight:700;font-size:20px}.r{background:#c62828;color:#fff}"
  ".g{background:#f9a825}.i{background:#e0e0e0;font-weight:400;font-size:17px}"
  "main{padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}"
  ".c{background:#fff;border-radius:8px;padding:12px;border-left:8px solid #9e9e9e}"
  ".c h2{margin:0 0 4px;font-size:20px}.ok{border-color:#2e7d32}.al{border-color:#c62828;background:#ffebee}"
  ".df{border-color:#757575;background:#eee}.c p{margin:2px 0}"
  "a,button{display:inline-block;min-height:48px;padding:12px 18px;margin:4px 12px;font-size:18px;"
  "border-radius:8px;border:0;background:#1a1a1a;color:#fff;text-decoration:none}"
  "footer{padding:12px 16px;color:#666;font-size:14px}";

void antete() {
  server.sendHeader("Cache-Control", "no-store");
  server.sendHeader("X-Frame-Options", "DENY");
  server.sendHeader("X-Content-Type-Options", "nosniff");
  server.sendHeader("Referrer-Policy", "no-referrer");
  server.sendHeader("Content-Security-Policy",
                    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
}

void inceputPagina(String &h, const char *titlu, bool refresh) {
  h.reserve(5000);
  h = F("<!doctype html><html lang=\"ro\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
  if (refresh) h += F("<meta http-equiv=\"refresh\" content=\"3\">");
  h += F("<title>");
  h += titlu;
  h += F("</title><style>");
  h += FPSTR(CSS);
  h += F("</style></head><body><header>Casa sigură · ");
  h += titlu;
  h += F("</header>");
}

void trimitePagina(int cod, String &h) {
  h += F("<footer>Pagina de urgență, servită de placa Arduino. Funcții minime: doar starea casei.</footer></body></html>");
  antete();
  server.send(cod, "text/html; charset=utf-8", h);
}

// Cât timp Pi-ul merge, pagina de rezervă nu arată NICIO dată.
bool verificaUrgenta() {
  if (modUrgenta()) return true;
  String h;
  inceputPagina(h, "Sistemul principal funcționează", false);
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
    h += F("<p class=\"b g\">Pană de curent: pe baterie");
    if (sis.baterie >= 0) { h += F(" ("); h += sis.baterie; h += F("%)"); }
    h += F(". Se monitorizează doar gazul, CO-ul și temperatura.</p>");
  }
  h += F("<p class=\"b i\">Raspberry Pi nu răspunde. Alarmele locale funcționează în continuare.</p>");
  if (sis.autonom && sis.curent) h += F("<p class=\"b i\">Mod autonom: se monitorizează doar gazul, CO-ul, flacăra, apa și temperatura. Mișcarea, soneria și luminile sunt oprite.</p>");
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

void paginaPrincipala() {
  if (!verificaUrgenta()) return;
  String h;
  inceputPagina(h, "Mod de urgență", true);
  bannere(h);
  h += F("<main>");
  for (uint8_t c = 0; c < NR_CAMERE; c++) {
    static const char *const CLS[] = {"ok", "al", "df", "df", "", ""};
    static const char *const TXT[] = {"OK", "ALERTĂ", "Senzor defect", "Fără date", "Nemonitorizată", "Senzori opriți (economie)"};
    uint8_t s = stareCamera(c);
    h += F("<div class=\"c ");
    h += CLS[s];
    h += F("\"><h2>");
    h += NUME_CAMERA[c];
    h += F("</h2><p>");
    h += TXT[s];
    h += F("</p></div>");
  }
  h += F("</main><a href=\"/detalii\">Valori și ventilator (locatari)</a>");
  trimitePagina(200, h);
}

// ------------------------- autentificare ---------------------------
bool autentificat() {
  if (blocat && millis() - blocatDin >= BLOCARE_MS) { blocat = false; esecuri = 0; }
  if (blocat) {
    String h;
    inceputPagina(h, "Acces blocat", false);
    h += F("<p class=\"b r\">Prea multe parole greșite. Încercați din nou peste 5 minute.</p>");
    trimitePagina(429, h);
    return false;
  }
  if (server.authenticate(WEB_UTILIZATOR, WEB_PAROLA)) { esecuri = 0; return true; }
  if (server.hasHeader("Authorization") && ++esecuri >= 5) { blocat = true; blocatDin = millis(); }
  server.requestAuthentication(BASIC_AUTH, "Casa - doar locatarii");
  return false;
}

void randValoare(String &h, const __FlashStringHelper *eticheta, const String &valoare) {
  h += F("<p>");
  h += eticheta;
  h += F(": <b>");
  h += valoare;
  h += F("</b></p>");
}

void paginaDetalii() {
  if (!verificaUrgenta() || !autentificat()) return;
  String h;
  inceputPagina(h, "Valori (locatari)", true);
  bannere(h);
  h += F("<main>");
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
    h += F("</b></p><form method=\"post\" action=\"/ventilator\"><input type=\"hidden\" name=\"t\" value=\"");
    h += tokenCsrf;
    h += F("\"><input type=\"hidden\" name=\"stare\" value=\"");
    h += pornit ? F("off") : F("on");
    h += F("\"><button>");
    h += pornit ? F("Oprește ventilatorul") : F("Pornește ventilatorul");
    h += F("</button></form>");
    if (ultimAck[0]) { h += F("<p class=\"b i\">Ultima comandă: "); h += ultimAck; h += F("</p>"); }
  }
  h += F("<a href=\"/\">Înapoi</a>");
  trimitePagina(200, h);
}

void comandaVentilator() {
  if (!verificaUrgenta() || !autentificat()) return;
  if (server.arg("t") != tokenCsrf) { server.send(403, "text/plain", "Cerere respinsă"); return; }
  String s = server.arg("stare");
  if (s == "on") trimiteMega("RELEU:1:ON");
  else if (s == "off") trimiteMega("RELEU:1:OFF");
  antete();
  server.sendHeader("Location", "/detalii");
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

  server.on("/", HTTP_GET, paginaPrincipala);
  server.on("/detalii", HTTP_GET, paginaDetalii);
  server.on("/ventilator", HTTP_POST, comandaVentilator);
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
