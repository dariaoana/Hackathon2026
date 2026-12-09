# Contractele de integrare: algoritm și viziune ↔ backend

> **Pentru:** Ștefan (algoritmul) și Sebi (viziune). **Scris de:** Daria.
> 📝 = propunere, se poate discuta, ❓ = întrebare deschisă. Schimbările se fac prin Pull Request.

```
                 ┌──────────────── Raspberry Pi ────────────────────┐
 Arduino ──USB──▶│ BACKEND (Daria)                                  │
                 │   ├── importă algoritm/  (Ștefan)  ← cod Python  │
                 │   └── HTTP local ◀──────▶ VIZIUNE (Sebi)         │◀── camera
                 │        127.0.0.1           proces separat        │
                 └──────────────────────────────────────────────────┘
```

---

# Partea 1: Ștefan, motorul de reguli 📝

**Ideea:** motorul tău e o **bibliotecă Python**, nu un program separat. Backend-ul o importă și o apelează la fiecare mesaj. Tu nu te ocupi de serial, bază de date, WebSocket sau Telegram: primești date și întorci decizii.

### Unde și ce

```
algoritm/
├── __init__.py
├── motor.py          ← clasa MotorReguli (obligatoriu)
├── profiluri.py      ← pragurile pe categorii (cum vrei tu)
└── tests/            ← testele tale (pytest)
```

**Reguli tehnice:**
- **Doar biblioteca standard Python.** Dacă ai nevoie de un pachet, spune-mi: îl adaug în `backend/requirements.txt`.
- **Fără I/O**: fără fișiere, rețea, `print` sau `time.sleep`. Timpul îl primești ca parametru (`acum`), ca să poți testa căderea „după 30 de secunde” în 1 milisecundă.
- **Rapid**: sub 10 ms pe apel, pentru că pe Pi se apelează de multe ori pe secundă.

### Interfața

```python
# algoritm/motor.py
class MotorReguli:
    def __init__(self, locatari: list[dict]) -> None:
        """locatari: [{"id": 1, "nume": "Ion", "categorie": "varstnic"}, ...]"""

    def actualizeaza_locatari(self, locatari: list[dict]) -> None:
        """Apelat când adminul adaugă sau șterge pe cineva."""

    def proceseaza(self, mesaj: dict, acum: float) -> dict:
        """Apelat la FIECARE mesaj (vezi tipurile mai jos). acum = secunde (time.time())."""

    def tick(self, acum: float) -> dict:
        """Apelat o dată pe secundă, chiar dacă nu vine nimic.
        Aici verifici regulile de timp, de ex. „nu s-a mișcat de 30 s”."""
```

`proceseaza` și `tick` întorc același lucru:
```python
{
    "alerte": [
        {"cod": "CADERE_POSIBILA", "nivel": "urgenta", "camera": "baie",
         "locatar_id": 1, "mesaj": "Ion nu s-a mai mișcat de 30 s în baie. Posibilă cădere!"}
    ],
    "localizari": [            # 📝 tracking: cine unde e (vezi ❓ mai jos)
        {"locatar_id": 1, "camera": "baie"}
    ],
}
```

- `nivel`: `info` | `avertizare` | `urgenta`. La `urgenta`, backend-ul pornește buzzerul și trimite pe telefon și Telegram.
- `cod`: un nume fix pentru tipul alertei (`CADERE_POSIBILA`, `GAZ`, `CO`, `FUM`, `TEMPERATURA`, `INUNDATIE`, `SENZOR_DEFECT`...). Lista o faci tu.
- **Nu repeta aceeași alertă** la fiecare mesaj: o singură alertă pe „episod”. Asta ține de tine, pentru că tu știi când un episod s-a terminat.
- `localizari`: întorci doar **schimbările**, nu pe toată lumea, la fiecare apel.

### Ce mesaje primești în `proceseaza`

```python
# citire de senzori (exact ce trimite Arduino, fără seq)
{"camera": "baie", "t": 25.1, "h": 65, "gaz": 180, "co": 40, "aer": 210,
 "flacara": 0, "pir": 1, "apa": 0, "pat": 0, "curent": 1}

# eveniment Arduino (docs/protocol.md)
{"tip": "eveniment", "ev": "ALARMA_GAZ", "camera": "bucatarie", "valoare": 512}

# cineva recunoscut la ușă (de la viziune)
{"tip": "recunoastere", "locatar_id": 1, "camera": "hol"}
```

### Ce NU primești, intenționat
**Date medicale, PIN-uri, fețe.** Pentru reguli ajunge categoria. E principiul „minimizării datelor”, bun de spus juriului: algoritmul nu vede nimic din ce nu-i trebuie.

📝 Dacă vrei praguri personalizate pe persoană (de ex. Ion are voie 60 s în baie, nu 30), adăugăm un câmp `praguri` în dicționarul locatarului. Spune-mi.

### Cum testezi fără backend
```python
from algoritm.motor import MotorReguli
m = MotorReguli([{"id": 1, "nume": "Ion", "categorie": "varstnic"}])
m.proceseaza({"tip": "recunoastere", "locatar_id": 1, "camera": "hol"}, acum=0)
m.proceseaza({"camera": "baie", "pir": 1, ...}, acum=10)
assert m.tick(acum=45)["alerte"][0]["cod"] == "CADERE_POSIBILA"
```
Date realiste: `simulator/casa.py` (`Casa("cadere").citire("baie")`) dă exact formatul de mai sus.

### ❓ De hotărât cu Ștefan
1. **Tracking-ul** (cine e în ce cameră, din PIR și recunoașterea de la ușă) e la tine? Eu așa am presupus, prin `localizari`.
2. **Lista de categorii** (eu am propus `varstnic`, `imobilizat`, `copil`, `dizabilitate`, `adult`).
3. Simulatorul are deja două reguli simple, căderea la 30 s și gazul ≥ 400. **Ale tale le vor înlocui.**

---

# Partea 2: Sebi, viziune și sonerie 📝

**Ideea:** viziunea e un **proces separat** (serviciul systemd `viziune`, cu `viziune/requirements.txt` propriu, pentru că OpenCV e mare). Comunică cu backend-ul prin HTTP **doar pe 127.0.0.1**, adică doar în interiorul Pi-ului.

### Principii de confidențialitate (de spus juriului)
- **Pozele nu se salvează niciodată pe disc.** Se păstrează doar embedding-ul (vectorul de 128 de numere), iar acesta e **criptat în baza de date de backend**.
- Viziunea **nu are acces la baza de date**. Primește embedding-urile de la backend la pornire și le ține doar în RAM.
- **Decizia de a deschide ușa o ia backend-ul**, nu camera. Așa orice deschidere ajunge în jurnalul de acces.

### Securitatea legăturii
Ambele părți citesc același secret din `.env`: `INTERN_TOKEN=...`. Fiecare cerere îl trimite în header:
```
X-Intern-Token: <INTERN_TOKEN>
```
Backend-ul refuză orice cerere la `/intern/*` care nu vine de pe 127.0.0.1 sau nu are token-ul corect.

### A. Rute pe care le oferi TU (viziune, port 8100) 📝

| Rută | Ce face | Răspuns |
|---|---|---|
| `GET /recunoaste` | Ia un cadru de la cameră și caută o față cunoscută | `{"gasit": true, "locatar_id": 1, "scor": 0.87}` sau `{"gasit": false, "fata_detectata": true}` |
| `POST /inregistreaza` `{"locatar_id": 1}` | Face 5 cadre, calculează embedding-ul mediu și îl trimite la backend (vezi B) | `{"ok": true}` / `{"ok": false, "motiv": "nicio fata"}` |
| `POST /camera/opreste`, `POST /camera/porneste` | Pentru pana de curent (2.16): economisește bateria | `{"ok": true}` |
| `GET /video/usa` | Stream MJPEG (`multipart/x-mixed-replace`). Backend-ul îl retransmite interfeței, după verificarea token-ului. | stream |
| `GET /health` | Funcționezi? Camera merge? | `{"status": "ok", "camera": true, "fete_incarcate": 2}` |

- **Pragul de recunoaștere îl alegi tu** (OpenCV recomandă 0.363 pentru SFace cu similaritate cosinus). Pui `gasit: true` doar peste prag.
- Când camera e oprită, `/recunoaste` răspunde **503**.

### B. Rute pe care le ofer EU (backend, port 8000) 📝

| Rută | Când o apelezi | Corp |
|---|---|---|
| `GET /intern/fete` | La pornire și după fiecare `POST /intern/fete` | → `[{"locatar_id": 1, "embedding": [0.12, ...]}]` |
| `POST /intern/fete` | După înregistrare | `{"locatar_id": 1, "embedding": [0.12, ...]}` |
| `POST /intern/sonerie` | **Doar dacă** butonul soneriei e legat la Pi (vezi ❓) | `{}` |

### Fluxul soneriei (pasul 1 din demo)
```
buton sonerie ─▶ Arduino trimite SONERIE  (sau Sebi: POST /intern/sonerie)
     │
     ▼
backend ──GET /recunoaste──▶ viziune
     │                         │
     │◀── {gasit, locatar_id} ─┘
     ├── locatar recunoscut → USA:DESCHIDE la Arduino + jurnal de acces
     ├── WebSocket către display: {"tip":"sonerie","stream":"/video/usa","identificat":"Ion" | null}
     └── motorul lui Ștefan: {"tip":"recunoastere","locatar_id":1,"camera":"hol"}
```

### Cum testezi fără backend
- Pornește-ți serverul pe 8100 și apelează-l cu `curl` sau din browser.
- Pentru `GET /intern/fete`, pune temporar un fișier JSON cu embedding-uri de test (**nu pe GitHub**: `fete/` e deja în `.gitignore`).

### ❓ De hotărât cu Sebi
1. **Butonul soneriei** e la Arduino (Paul) sau pe GPIO-ul Pi-ului (tu)? Fluxul de mai sus merge în ambele cazuri.
2. Folosești **FastAPI** și pentru serverul tău? Recomand, ca să avem aceeași tehnologie. Versiunile le iei din `backend/requirements.txt`.
3. Cât durează `/recunoaste` pe Pi? Dacă trece de 2 s, display-ul arată „se verifică...”.
