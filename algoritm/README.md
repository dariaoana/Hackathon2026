# /algoritm – profiluri de risc si motorul de reguli (Persoana 3)

Inteligenta casei decide ce inseamna „ceva nu e in regula” pentru fiecare persoana.
Foloseste **doar biblioteca standard Python (3.9+)**, fara `pip install`, si proceseaza
o citire in ~18 µs pe un PC, adica sub 0,2 ms pe un Raspberry Pi 4. Ocupa cativa KB de memorie.

```
algoritm/
  config.py            praguri, timpi, MOD_DEMO, numerele releelor  <- SE AJUSTEAZA AICI
  profiluri.py         3.1-3.4  profilul de baza + categorii, „cel mai strict castiga”
  motor.py             3.5-3.10 reguli, scor de risc, escaladare, fail-safe, anti-alarma falsa
  rutina.py            3.14     invatarea rutinei (optional, 24 de numere pe camera)
  praguri_adaptive.py  3.14     praguri de inactivitate invatate pentru fiecare persoana
                                (baie, pauze de zi); motor.praguri_invatate(),
                                exporta_adaptiv()/importa_adaptiv() pentru salvare in baza de date
  demo_adaptiv.py      demo     3 persoane, aceeasi camera: python -m algoritm.demo_adaptiv [--live|--invata]
  ruleaza_scenariu.py  3.12     ruleaza si verifica scenariile JSON / redare live
  scenarii/*.json      un scenariu pe fiecare categorie + demo-ul complet
  teste/               teste unitare (python -m unittest)
  teste_securitate_api.py  3.11 teste de securitate pentru API-ul Persoanei 2
```

## Rulare rapida

```bash
python -m unittest discover -s algoritm/teste -t .         # toate testele (21)
python -m algoritm.ruleaza_scenariu --toate                 # 19 scenarii, rezumat OK/ESEC
python -m algoritm.ruleaza_scenariu demo_complet.json       # demo-ul, pas cu pas
python -m algoritm.ruleaza_scenariu demo_complet.json --live --json   # flux live de mesaje WS
```

`--live --json` scoate cate o linie JSON pe mesaj, in timp real, in **exact** formatul
din backend. Persoana 5 il poate folosi pentru culori/alerte inainte de integrare,
iar Persoana 2 il poate trimite prin simulator.

---

## Contractul cu ceilalti

### Persoana 2 (backend) – cum se leaga

```python
import asyncio
from algoritm import MotorReguli, Config

cfg = Config.din_json("/etc/casa/algoritm.json") if os.path.exists(...) else Config()
motor = MotorReguli(cfg, locatari=locatari_din_db(), id_start=max_id_alerte_db() + 1)

async def distribuie(mesaje):
    for m in mesaje:
        if m["tip"] == "comanda":                       # -> Arduino
            serial_trimite(m["comanda"])
            if "durata_s" in m:                         # bip scurt (nivel „atentie”)
                asyncio.get_running_loop().call_later(
                    m["durata_s"], lambda: motor.buzzer_pornit or serial_trimite("BUZZER:OFF"))
        elif m["tip"] == "escaladare":                  # -> contactul de urgenta (decriptat de tine)
            await notifica_contact_urgenta(m["locatar_ids"], m["mesaj"])
        else:                                           # -> WebSocket (interfata)
            if m["tip"] == "alerta":
                db_salveaza_alerta(m)                   # id-ul vine din motor
                if "telefon" in m["canale"]:
                    await notifica_telefon(m["mesaj_telefon"])   # fara nume/diagnostic (10.9)
            await ws_broadcast(m)

# la fiecare linie valida de pe serial (dupa CRC + seq):
await distribuie(motor.analizeaza(citire))
# o data pe secunda (task asyncio):
await distribuie(motor.tick())
# evenimentele de la Persoana 4:
await distribuie(motor.actualizeaza_persoana(ev["id"], ev["camera"]))
# POST /alerte/{id}/confirma   (butonul „Sunt OK”)
await distribuie(motor.confirma(id, utilizator=user))
# butonul „Cheama ajutor”
await distribuie(motor.cere_ajutor(locatar_id=uid))
# cand trimiti USA:DESCHIDE (dupa ce Persoana 4 a identificat persoana!)
await distribuie(motor.eveniment_usa(True));  ...;  motor.eveniment_usa(False)
# POST/DEL /locatari:
motor.seteaza_locatari(locatari_din_db());   await distribuie(motor.sterge_locatar(id))
# la conectarea unui client WS: trimite-i starea completa a hartii
for m in motor.stare_camere(): await ws.send_json(m)
```

Apelurile sunt sincrone, foarte rapide si sigure din mai multe thread-uri (RLock), deci se pot
face direct din bucla asyncio. Locatarii se dau ca
`{"id", "nume", "rol", "categorii": [...] sau "categorie": "varstnic,astm", "varsta"?}`.
Motorul **nu** primeste date medicale, PIN-uri sau contacte, ci doar categoriile.

### Mesajele produse (WebSocket, Persoana 5)

```json
{"tip":"alerta","id":17,"regula":"inactivitate_baie","nivel":"urgenta","scor":100,
 "camera":"baie","locatar_id":3,"mesaj":"Ion nu s-a mai miscat in baie de 31 s – posibila cadere!",
 "mesaj_telefon":"URGENTA: alerta in baie. Deschideti aplicatia casei.",
 "canale":["display","buzzer","telefon"],"vizual":false,"eveniment":false,
 "timp":1765371662.0,"confirmata":false,"escaladata":false}
{"tip":"alerta_rezolvata","id":17,"regula":"inactivitate_baie","camera":"baie","timp":...}
{"tip":"alerta_confirmata","id":17,"utilizator":"ion","timp":...}
{"tip":"stare_camera","camera":"baie","scor":100,"nivel":"urgenta","culoare":"rosu"}
{"tip":"escaladare","alerta_id":17,"catre":"contact_urgenta","locatar_ids":[3],"mesaj":"..."}
{"tip":"comanda","comanda":"BUZZER:ON","durata_s":1.0}
```

* `culoare` ∈ `verde | galben | rosu | gri` (5.3). `gri` = senzor defect / camera nu raporteaza.
* `vizual: true` sau `"lumini_clipesc"` in `canale` inseamna ca ecranul de alerta **clipeste** (5.10, deficiente de auz).
* `nivel`: `info` = doar pe display, `atentie` = display + bip scurt, `urgenta` = display + buzzer + telefon.
* `camera` poate fi `null` pentru alertele la nivel de casa (pana de curent, senzori offline).

Regulile (`regula`): `gaz, co, flacara, incendiu, apa, aer, temperatura, umiditate,
inactivitate, inactivitate_baie, pat_gol_noapte, pat_fara_miscare, iesire_noapte,
usa_fara_adult, copil_singur_bucatarie, usa_deschisa, senzor_defect, camera_offline,
senzori_offline, pana_curent, baterie_critica, rutina, ajutor`.

### Persoana 1 (Arduino) – ce astept in JSON

Formatul fixat la Pasul 0. Campurile care lipsesc dintr-o linie inseamna „senzorul nu e in camera asta”.

| camp | valori | observatii |
|---|---|---|
| `camera` | `hol, living, bucatarie, baie, dormitor` | obligatoriu |
| `t`, `h` | °C, % | NaN/lipsa → trimite `"eroare":"dht"` |
| `gaz`, `co`, `aer` | ADC 0-1023 | pragurile se seteaza in `config.py` dupa calibrare (1.5) |
| `flacara`, `apa`, `pat`, `pir` | 0/1 | **1 = eveniment detectat** (daca modulul de flacara e activ-LOW, inverseaza in sketch) |
| `curent` | 0/1 | 0 = pana de curent |
| `baterie` | % (optional) | sub 20% → alerta „baterie critica” |
| `usa` | 0/1 (optional) | daca puneti un reed switch pe usa; altfel Persoana 2 apeleaza `eveniment_usa` |
| `eroare` | `"dht"` sau `["dht","mq7"]` | nume: `dht, mq2, mq7, mq135, flacara, pir, apa, fsr` |

* Merge si formatul cu o singura linie pentru toata casa: `"pir":{"hol":0,"baie":1}`.
* Fiecare camera trebuie sa raporteze **cel putin o data la 30 s** (altfel camera devine gri); toata casa macar la 10 s (altfel apare SENZORI OFFLINE).
* Valorile imposibile (gaz 2000, t = 150) sunt tratate ca **senzor defect**, nu ca alarma (10.7).
* **Comanda noua propusa:** `RELEU:<nr>:CLIPESTE` (luminile clipesc cu `millis()` pana la `RELEU:<nr>:OFF`) pentru persoanele cu deficiente de auz. Releul pentru lumini = `releu_lumini` (implicit 2), pentru ventilator = `releu_ventilator` (implicit 1), ambele in `config.py`.
* Alarma locala de gaz de pe Arduino **are prioritate**: un `BUZZER:OFF` venit de la Pi nu trebuie sa opreasca buzzerul cat timp gazul e peste prag.

### Persoana 4 (camera/tracking)

Trimite catre backend `{"tip":"persoana","id":3,"camera":"living"}`, iar Persoana 2 apeleaza
`motor.actualizeaza_persoana(3, "living")`. `camera: "afara"` sau `null` inseamna ca persoana a plecat.
Fetele necunoscute **nu** se trimit in motor, pentru ca nu au profil. Cand e o singura persoana acasa,
motorul face singur tracking de rezerva dupa PIR (9.4: daca pica camera, tracking-ul ramane pe PIR).

---

## Cum gandeste motorul

1. **Profil** = baza (3.1) + regulile categoriilor bifate (3.2). La conflict castiga cea mai stricta (3.4).
   Varsta ≥ 70 adauga automat categoria „varstnic”.
2. **Ce profil se aplica:** pericolele (gaz, CO, aer) folosesc profilul tuturor celor de acasa, pentru ca gazul se
   raspandeste. Confortul (temperatura, umiditate) foloseste profilul celor din camera respectiva.
3. **Scor de risc (3.7):** `scor = min(100, puncte_regula × pondere_vulnerabilitate)`;
   `0-30 info | 31-70 atentie | 71-100 urgenta`. Gazul, CO-ul, flacara si caderea in baie au ≥ 80 de puncte, deci sunt
   urgenta pentru oricine. Ponderea = categoria cea mai vulnerabila + 0,05 pentru fiecare categorie in plus (max 1,5).
   Scorul unei camere = suma alertelor active din ea (max 100).
4. **Anti-alarma falsa (3.10):** o regula se declanseaza dupa 3 citiri consecutive si se rezolva dupa 3 citiri normale.
   Exceptie: gazul, CO-ul si flacara alerteaza **imediat**.
5. **Escaladare (3.8):** o urgenta neconfirmata in 2 min (30 s in demo) e trimisa la contactul de urgenta.
   „Sunt OK” opreste buzzerul si escaladarea; alerta ramane pe harta pana dispare cauza.
6. **Fail-safe (3.9):** un senzor defect, o valoare imposibila, o camera tacuta sau Arduino offline produc o alerta si camera devine gri. Niciodata tacere.
7. **MOD_DEMO:** 1 minut real = 2 s (baia: 15 min → 30 s; varstnic: 60 min → 2 min). Se activeaza cu `CASA_MOD_DEMO=1`
   (implicit activ). `ora_fortata` in config simuleaza noaptea pentru demo.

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

## Limitari declarate (le spunem onest la juriu)

* Tracking-ul e precis cu o persoana acasa. Cu mai multe, depindem de evenimentele camerei (Persoana 4).
* Senzorii MQ dau valori relative, nu ppm. Pragurile sunt demonstrative si calibrate fata de aerul curat.
  Un produs real ar folosi detectoare certificate (EN 50291 pentru CO, EN 50194 pentru gaz).
* Inactivitatea e detectata prin PIR: o persoana care sta nemiscata citind poate declansa „atentie” (nu urgenta) ziua.
* Severitatea unei alerte se fixeaza la declansare. Daca situatia se agraveaza (temperatura creste), alerta nu urca
  automat de nivel. Se poate adauga usor.
