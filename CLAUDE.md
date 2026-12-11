# Casa inteligenta sigura si privata pentru persoane vulnerabile

Hackathon de 48 h, echipa de 5. Arduino (senzori, siguranta locala) + Raspberry Pi (backend, viziune, display de 7").
Fiecare membru lucreaza cu Claude Code. Acest fisier tine toate sesiunile aliniate.

## Cine ce face (fiecare lucreaza DOAR in folderul lui)

| Folder | Persoana | Ce |
|---|---|---|
| `arduino/` | Paul | senzori, alarma locala gaz/fum/CO, baterie, jurnal EEPROM |
| `backend/` | Daria | API FastAPI, baza de date criptata, securitate, legatura dintre toate partile |
| `algoritm/` | Stefan | profiluri de risc, reguli de alerta, tracking |
| `viziune/` | Sebi | camera, recunoastere faciala (YuNet + SFace), sonerie |
| `interfata/` | Ana | display-ul de 7" si interfata de pe telefon |
| `docs/` | toti | contractele dintre parti |

**Nu modifica fisiere din folderul altcuiva.** Daca ai nevoie de o schimbare acolo, spune-i utilizatorului ce sa ceara persoanei respective.

## Contractele sunt sursa adevarului

Inainte sa scrii cod care comunica cu alta parte, **citeste contractul**:

| Legatura | Contract |
|---|---|
| Arduino ↔ Pi (serial, JSON + CRC-8) | `docs/protocol_arduino_pi.md` |
| Backend ↔ viziune (HTTP intern, 127.0.0.1:8001) | `docs/protocol_viziune.md` |
| Backend ↔ interfata (REST + WebSocket) | `docs/api.md` |
| Cum foloseste backend-ul algoritmul, viziunea si Arduino | `docs/integrare.md` |
| Lucrul cu Git | `docs/CONTRIBUTING.md` |

- Implementeaza **exact** formatele din contract: nume de campuri, tipuri, coduri de eroare. Nu „imbunatati” un format pe cont propriu.
- Ce e marcat 📝 e propunere, iar ce e marcat ❓ e intrebare deschisa. **Nu decide singur un ❓**: intreaba utilizatorul, iar decizia se trece in document.
- Un contract se schimba **doar prin Pull Request** care modifica documentul din `docs/`, si utilizatorul trebuie sa anunte echipa.

## Lucreaza fara placa

Pana exista hardware, toata lumea foloseste simulatoarele din `backend/simulator/` (vezi `backend/simulator/README.md`):
- `python -m simulator.ws_simulator --scenariu demo` → `ws://localhost:8001/ws`, mesajele exacte pentru interfata
- `python -m simulator.arduino_fals --scenariu demo` → `socket://localhost:7000`, ca placa Arduino

## Reguli tehnice

- **Python 3.13** (versiunea de pe Raspberry Pi OS Trixie). Mediul virtual se creeaza cu `py -3.13 -m venv .venv`.
- Versiunile pachetelor sunt **fixate** in `requirements.txt` (`==`). Nu adauga pachete fara sa fixezi versiunea.
- Fisierele care ruleaza pe Pi trebuie sa mearga pe Linux: cai cu `pathlib`, fara cai Windows scrise in cod.
- Testele cu `pytest`. Ruleaza-le inainte de orice commit.

## Git (detalii in `docs/CONTRIBUTING.md`)

- `main` = stabil, pentru demo. `develop` = integrare. Lucrul se face pe `feature/<zona>-<ce>`, pornit din `develop`.
- **Niciodata push direct pe `main` sau `develop`.** Totul trece prin Pull Request.
- La inceputul fiecarei sesiuni: `git pull origin develop` in branch-ul curent.
- Commit-uri: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
- La merge-ul PR-urilor foloseste „Create a merge commit”, nu squash.

## Securitate si confidentialitate (proiectul e punctat pe asta)

- **Niciodata pe GitHub:** `.env`, chei (`*.key`, `*.pem`), baze de date (`*.db`), poze si fete (`fete/`, `poze/`). Verifica `git status` inainte de commit.
- Secretele stau doar in `.env`, niciodata in cod.
- Pozele cu fete **nu se salveaza pe disc**. Se pastreaza doar embedding-urile, criptate de backend.
- Datele medicale nu se pun in loguri, in `print` sau in mesaje de eroare.

## Calendar

Ora 12–16: Integrarea 1. Ora 32–38: Integrarea 2. **Ora 38: inghetarea functiilor**, dupa care doar reparatii de bug-uri, pe `hotfix/*`.
