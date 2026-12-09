# Casă inteligentă sigură și privată pentru persoane vulnerabile

Hackathon de 48 h, echipă de 5. Arduino (senzori, siguranță locală) + Raspberry Pi (backend, viziune, display de 7").
Fiecare membru lucrează cu Claude Code. Acest fișier ține toate sesiunile aliniate.

## Cine ce face (fiecare lucrează DOAR în folderul lui)

| Folder | Persoană | Ce |
|---|---|---|
| `arduino/` | Paul | senzori, alarmă locală gaz/fum/CO, baterie, jurnal EEPROM |
| `backend/` | Daria | API FastAPI, bază de date criptată, securitate, legătura dintre toate părțile |
| `algoritm/` | Ștefan | profiluri de risc, reguli de alertă, tracking |
| `viziune/` | Sebi | camera, recunoaștere facială (YuNet + SFace), sonerie |
| `interfata/` | Ana | display-ul de 7" și interfața de pe telefon |
| `docs/` | toți | contractele dintre părți |

**Nu modifica fișiere din folderul altcuiva.** Dacă ai nevoie de o schimbare acolo, spune-i utilizatorului ce să ceară persoanei respective.

## Contractele sunt sursa adevărului

Înainte să scrii cod care comunică cu altă parte, **citește contractul**:

| Legătura | Contract |
|---|---|
| Arduino ↔ Pi (serial, JSON + CRC-8) | `docs/protocol_arduino_pi.md` |
| Backend ↔ viziune (HTTP intern, 127.0.0.1:8001) | `docs/protocol_viziune.md` |
| Backend ↔ interfață (REST + WebSocket) | `docs/api.md` |
| Cum folosește backend-ul algoritmul, viziunea și Arduino | `docs/integrare.md` |
| Lucrul cu Git | `docs/CONTRIBUTING.md` |

- Implementează **exact** formatele din contract: nume de câmpuri, tipuri, coduri de eroare. Nu „îmbunătăți” un format pe cont propriu.
- Ce e marcat 📝 e propunere, iar ce e marcat ❓ e întrebare deschisă. **Nu decide singur un ❓**: întreabă utilizatorul, iar decizia se trece în document.
- Un contract se schimbă **doar prin Pull Request** care modifică documentul din `docs/`, și utilizatorul trebuie să anunțe echipa.

## Lucrează fără placă

Până există hardware, toată lumea folosește simulatoarele din `backend/simulator/` (vezi `backend/simulator/README.md`):
- `python -m simulator.ws_simulator --scenariu demo` → `ws://localhost:8001/ws`, mesajele exacte pentru interfață
- `python -m simulator.arduino_fals --scenariu demo` → `socket://localhost:7000`, ca placa Arduino

## Reguli tehnice

- **Python 3.13** (versiunea de pe Raspberry Pi OS Trixie). Mediul virtual se creează cu `py -3.13 -m venv .venv`.
- Versiunile pachetelor sunt **fixate** în `requirements.txt` (`==`). Nu adăuga pachete fără să fixezi versiunea.
- Fișierele care rulează pe Pi trebuie să meargă pe Linux: căi cu `pathlib`, fără căi Windows scrise în cod.
- Testele cu `pytest`. Rulează-le înainte de orice commit.

## Git (detalii în `docs/CONTRIBUTING.md`)

- `main` = stabil, pentru demo. `develop` = integrare. Lucrul se face pe `feature/<zona>-<ce>`, pornit din `develop`.
- **Niciodată push direct pe `main` sau `develop`.** Totul trece prin Pull Request.
- La începutul fiecărei sesiuni: `git pull origin develop` în branch-ul curent.
- Commit-uri: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
- La merge-ul PR-urilor folosește „Create a merge commit”, nu squash.

## Securitate și confidențialitate (proiectul e punctat pe asta)

- **Niciodată pe GitHub:** `.env`, chei (`*.key`, `*.pem`), baze de date (`*.db`), poze și fețe (`fete/`, `poze/`). Verifică `git status` înainte de commit.
- Secretele stau doar în `.env`, niciodată în cod.
- Pozele cu fețe **nu se salvează pe disc**. Se păstrează doar embedding-urile, criptate de backend.
- Datele medicale nu se pun în loguri, în `print` sau în mesaje de eroare.

## Calendar

Ora 12–16: Integrarea 1. Ora 32–38: Integrarea 2. **Ora 38: înghețarea funcțiilor**, după care doar reparații de bug-uri, pe `hotfix/*`.
