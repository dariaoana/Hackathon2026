# /algoritm – profiluri de risc și motorul de reguli (Persoana 3)

Inteligența casei decide ce înseamnă „ceva nu e în regulă” pentru fiecare persoană.
Folosește **doar biblioteca standard Python (3.9+)**, fără `pip install`, și procesează
o citire în ~18 µs pe un PC, adică sub 0,2 ms pe un Raspberry Pi 4. Ocupă câțiva KB de memorie.

```
algoritm/
  config.py            praguri, timpi, MOD_DEMO, numerele releelor  <- SE AJUSTEAZĂ AICI
  profiluri.py         3.1-3.4  profilul de bază + categorii, „cel mai strict câștigă”
  motor.py             3.5-3.10 reguli, scor de risc, escaladare, fail-safe, anti-alarmă falsă
  rutina.py            3.14     învățarea rutinei (opțional, 24 de numere pe cameră)
  praguri_adaptive.py  3.14     praguri de inactivitate învățate pentru fiecare persoană
                                (baie, pauze de zi); motor.praguri_invatate(),
                                exporta_adaptiv()/importa_adaptiv() pentru salvare în baza de date
  demo_adaptiv.py      demo     3 persoane, aceeași cameră: python -m algoritm.demo_adaptiv [--live|--invata]
  ruleaza_scenariu.py  3.12     rulează și verifică scenariile JSON / redare live
  scenarii/*.json      un scenariu pe fiecare categorie + demo-ul complet
  teste/               teste unitare (python -m unittest)
  teste_securitate_api.py  3.11 teste de securitate pentru API-ul Persoanei 2
```

## Rulare rapidă

```bash
python -m unittest discover -s algoritm/teste -t .         # toate testele (21)
python -m algoritm.ruleaza_scenariu --toate                 # 19 scenarii, rezumat OK/EȘEC
python -m algoritm.ruleaza_scenariu demo_complet.json       # demo-ul, pas cu pas
python -m algoritm.ruleaza_scenariu demo_complet.json --live --json   # flux live de mesaje WS
```

`--live --json` scoate câte o linie JSON pe mesaj, în timp real, în **exact** formatul
din backend. Persoana 5 îl poate folosi pentru culori/alerte înainte de integrare,
iar Persoana 2 îl poate trimite prin simulator.

---

## Contractul cu ceilalți

### Persoana 2 (backend) – cum se leagă

```python
import asyncio
from algoritm import MotorReguli, Config

cfg = Config.din_json("/etc/casa/algoritm.json") if os.path.exists(...) else Config()
motor = MotorReguli(cfg, locatari=locatari_din_db(), id_start=max_id_alerte_db() + 1)

async def distribuie(mesaje):
    for m in mesaje:
        if m["tip"] == "comanda":                       # -> Arduino
            serial_trimite(m["comanda"])
            if "durata_s" in m:                         # bip scurt (nivel „atenție”)
                asyncio.get_running_loop().call_later(
                    m["durata_s"], lambda: motor.buzzer_pornit or serial_trimite("BUZZER:OFF"))
        elif m["tip"] == "escaladare":                  # -> contactul de urgență (decriptat de tine)
            await notifica_contact_urgenta(m["locatar_ids"], m["mesaj"])
        else:                                           # -> WebSocket (interfața)
            if m["tip"] == "alerta":
                db_salveaza_alerta(m)                   # id-ul vine din motor
                if "telefon" in m["canale"]:
                    await notifica_telefon(m["mesaj_telefon"])   # fără nume/diagnostic (10.9)
            await ws_broadcast(m)

# la fiecare linie validă de pe serial (după CRC + seq):
await distribuie(motor.analizeaza(citire))
# o dată pe secundă (task asyncio):
await distribuie(motor.tick())
# evenimentele de la Persoana 4:
await distribuie(motor.actualizeaza_persoana(ev["id"], ev["camera"]))
# POST /alerte/{id}/confirma   (butonul „Sunt OK”)
await distribuie(motor.confirma(id, utilizator=user))
# butonul „Cheamă ajutor”
await distribuie(motor.cere_ajutor(locatar_id=uid))
# când trimiți USA:DESCHIDE (după ce Persoana 4 a identificat persoana!)
await distribuie(motor.eveniment_usa(True));  ...;  motor.eveniment_usa(False)
# POST/DEL /locatari:
motor.seteaza_locatari(locatari_din_db());   await distribuie(motor.sterge_locatar(id))
# la conectarea unui client WS: trimite-i starea completă a hărții
for m in motor.stare_camere(): await ws.send_json(m)
```

Apelurile sunt sincrone, foarte rapide și sigure din mai multe thread-uri (RLock), deci se pot
face direct din bucla asyncio. Locatarii se dau ca
`{"id", "nume", "rol", "categorii": [...] sau "categorie": "varstnic,astm", "varsta"?}`.
Motorul **nu** primește date medicale, PIN-uri sau contacte, ci doar categoriile.

### Mesajele produse (WebSocket, Persoana 5)

```json
{"tip":"alerta","id":17,"regula":"inactivitate_baie","nivel":"urgenta","scor":100,
 "camera":"baie","locatar_id":3,"mesaj":"Ion nu s-a mai mișcat în baie de 31 s – posibilă cădere!",
 "mesaj_telefon":"URGENȚĂ: alertă în baie. Deschideți aplicația casei.",
 "canale":["display","buzzer","telefon"],"vizual":false,"eveniment":false,
 "timp":1765371662.0,"confirmata":false,"escaladata":false}
{"tip":"alerta_rezolvata","id":17,"regula":"inactivitate_baie","camera":"baie","timp":...}
{"tip":"alerta_confirmata","id":17,"utilizator":"ion","timp":...}
{"tip":"stare_camera","camera":"baie","scor":100,"nivel":"urgenta","culoare":"rosu"}
{"tip":"escaladare","alerta_id":17,"catre":"contact_urgenta","locatar_ids":[3],"mesaj":"..."}
{"tip":"comanda","comanda":"BUZZER:ON","durata_s":1.0}
```

* `culoare` ∈ `verde | galben | rosu | gri` (5.3). `gri` = senzor defect / camera nu raportează.
* `vizual: true` sau `"lumini_clipesc"` în `canale` înseamnă că ecranul de alertă **clipește** (5.10, deficiențe de auz).
* `nivel`: `info` = doar pe display, `atentie` = display + bip scurt, `urgenta` = display + buzzer + telefon.
* `camera` poate fi `null` pentru alertele la nivel de casă (pană de curent, senzori offline).

Regulile (`regula`): `gaz, co, flacara, incendiu, apa, aer, temperatura, umiditate,
inactivitate, inactivitate_baie, pat_gol_noapte, pat_fara_miscare, iesire_noapte,
usa_fara_adult, copil_singur_bucatarie, usa_deschisa, senzor_defect, camera_offline,
senzori_offline, pana_curent, baterie_critica, rutina, ajutor`.

### Persoana 1 (Arduino) – ce aștept în JSON

Formatul fixat la Pasul 0. Câmpurile care lipsesc dintr-o linie înseamnă „senzorul nu e în camera asta”.

| câmp | valori | observații |
|---|---|---|
| `camera` | `hol, living, bucatarie, baie, dormitor` | obligatoriu |
| `t`, `h` | °C, % | NaN/lipsă → trimite `"eroare":"dht"` |
| `gaz`, `co`, `aer` | ADC 0-1023 | pragurile se setează în `config.py` după calibrare (1.5) |
| `flacara`, `apa`, `pat`, `pir` | 0/1 | **1 = eveniment detectat** (dacă modulul de flacără e activ-LOW, inversează în sketch) |
| `curent` | 0/1 | 0 = pană de curent |
| `baterie` | % (opțional) | sub 20% → alertă „baterie critică” |
| `usa` | 0/1 (opțional) | dacă puneți un reed switch pe ușă; altfel Persoana 2 apelează `eveniment_usa` |
| `eroare` | `"dht"` sau `["dht","mq7"]` | nume: `dht, mq2, mq7, mq135, flacara, pir, apa, fsr` |

* Merge și formatul cu o singură linie pentru toată casa: `"pir":{"hol":0,"baie":1}`.
* Fiecare cameră trebuie să raporteze **cel puțin o dată la 30 s** (altfel camera devine gri); toată casa măcar la 10 s (altfel apare SENZORI OFFLINE).
* Valorile imposibile (gaz 2000, t = 150) sunt tratate ca **senzor defect**, nu ca alarmă (10.7).
* **Comandă nouă propusă:** `RELEU:<nr>:CLIPESTE` (luminile clipesc cu `millis()` până la `RELEU:<nr>:OFF`) pentru persoanele cu deficiențe de auz. Releul pentru lumini = `releu_lumini` (implicit 2), pentru ventilator = `releu_ventilator` (implicit 1), ambele în `config.py`.
* Alarma locală de gaz de pe Arduino **are prioritate**: un `BUZZER:OFF` venit de la Pi nu trebuie să oprească buzzerul cât timp gazul e peste prag.

### Persoana 4 (cameră/tracking)

Trimite către backend `{"tip":"persoana","id":3,"camera":"living"}`, iar Persoana 2 apelează
`motor.actualizeaza_persoana(3, "living")`. `camera: "afara"` sau `null` înseamnă că persoana a plecat.
Fețele necunoscute **nu** se trimit în motor, pentru că nu au profil. Când e o singură persoană acasă,
motorul face singur tracking de rezervă după PIR (9.4: dacă pică camera, tracking-ul rămâne pe PIR).

---

## Cum gândește motorul

1. **Profil** = baza (3.1) + regulile categoriilor bifate (3.2). La conflict câștigă cea mai strictă (3.4).
   Vârsta ≥ 70 adaugă automat categoria „vârstnic”.
2. **Ce profil se aplică:** pericolele (gaz, CO, aer) folosesc profilul tuturor celor de acasă, pentru că gazul se
   răspândește. Confortul (temperatură, umiditate) folosește profilul celor din camera respectivă.
3. **Scor de risc (3.7):** `scor = min(100, puncte_regulă × pondere_vulnerabilitate)`;
   `0-30 info | 31-70 atenție | 71-100 urgență`. Gazul, CO-ul, flacăra și căderea în baie au ≥ 80 de puncte, deci sunt
   urgență pentru oricine. Ponderea = categoria cea mai vulnerabilă + 0,05 pentru fiecare categorie în plus (max 1,5).
   Scorul unei camere = suma alertelor active din ea (max 100).
4. **Anti-alarmă falsă (3.10):** o regulă se declanșează după 3 citiri consecutive și se rezolvă după 3 citiri normale.
   Excepție: gazul, CO-ul și flacăra alertează **imediat**.
5. **Escaladare (3.8):** o urgență neconfirmată în 2 min (30 s în demo) e trimisă la contactul de urgență.
   „Sunt OK” oprește buzzerul și escaladarea; alerta rămâne pe hartă până dispare cauza.
6. **Fail-safe (3.9):** un senzor defect, o valoare imposibilă, o cameră tăcută sau Arduino offline produc o alertă și camera devine gri. Niciodată tăcere.
7. **MOD_DEMO:** 1 minut real = 2 s (baia: 15 min → 30 s; vârstnic: 60 min → 2 min). Se activează cu `CASA_MOD_DEMO=1`
   (implicit activ). `ora_fortata` în config simulează noaptea pentru demo.

## Scenarii (format)

```json
{"nume": "...", "ora_start": "2026-12-10T14:00:00", "config": {"mod_demo": true},
 "pas_tick": 1, "locatari": [{"id":3,"nume":"Ion","categorii":["varstnic"]}],
 "pasi": [
   {"t": 0, "persoana": {"id":3, "camera":"hol"}},
   {"t": 5, "usa": 1},
   {"t": 6, "citire": {"camera":"baie","pir":1}},
   {"repeta": {"citire": {...}}, "de_la": 0, "pana_la": 200, "la_fiecare": 2},
   {"t": 100, "confirma": "inactivitate_baie"},
   {"t": 120, "ajutor": {"locatar_id": 3}}],
 "durata": 200,
 "asteptat": {"alerte": [...], "fara": [...], "nivel": {...}, "alerte_dupa": {...},
              "alerte_inainte_de": {...}, "numar": {...}, "rezolvate": [...],
              "escaladari": 1, "comenzi": [...], "fara_comenzi": [...],
              "culori_vazute": {...}, "culori_final": {...}}}
```

## Limitări declarate (le spunem onest la juriu)

* Tracking-ul e precis cu o persoană acasă. Cu mai multe, depindem de evenimentele camerei (Persoana 4).
* Senzorii MQ dau valori relative, nu ppm. Pragurile sunt demonstrative și calibrate față de aerul curat.
  Un produs real ar folosi detectoare certificate (EN 50291 pentru CO, EN 50194 pentru gaz).
* Inactivitatea e detectată prin PIR: o persoană care stă nemișcată citind poate declanșa „atenție” (nu urgență) ziua.
* Severitatea unei alerte se fixează la declanșare. Dacă situația se agravează (temperatura crește), alerta nu urcă
  automat de nivel. Se poate adăuga ușor.
