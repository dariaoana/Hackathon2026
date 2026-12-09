# algoritm/: Ștefan

Profilurile de risc, regulile de alertă și tracking-ul persoanelor. Persoana 3 ajută și la backend după ora 14.

## Contractul tău: `algoritm/README.md` + `docs/integrare.md`, partea 1

Motorul e o **bibliotecă Python** pe care backend-ul o importă (`MotorReguli(Config(), locatari=..., id_start=...)`), **nu** un program separat.
Backend-ul apelează `analizeaza` (camere + `tip: "sistem"`), `tick` (o dată pe secundă), `actualizeaza_persoana`, `eveniment_usa`, `confirma`, `cere_ajutor`, `seteaza_locatari`, `sterge_locatar`, `alerte_active`, `stare_camere`, `pozitii`, și tratează mesajele întoarse după `tip` (`comanda`, `alerta`, `alerta_rezolvata`, `alerta_confirmata`, `stare_camera`, `escaladare`).
Dacă schimbi una din aceste semnături sau un câmp din mesaje, anunț-o pe Daria: backend-ul trebuie adaptat.

## Reguli stricte (din contract)

- **Doar biblioteca standard Python.** Pentru un pachet extern, cere-i Dariei să-l adauge în `backend/requirements.txt`.
- **Fără I/O**: fără fișiere, rețea, `print`, `time.sleep`. (`threading.RLock` și `logging` sunt acceptate.) Timpul poate veni ca parametrul `acum`.
- **Sub 10 ms pe apel** (rulează pe Raspberry Pi).
- O singură alertă pe „episod”, fără repetări la fiecare mesaj.
- Motorul **nu primește** date medicale, PIN-uri sau fețe, intenționat (minimizarea datelor). Nu le cere.

## Cum lucrezi acum

- Teste în `algoritm/tests/` cu `pytest`. Timpul fiind parametru, poți testa „nicio mișcare 30 s” instant.
- Date realiste: `from simulator.casa import Casa; Casa("cadere").citire("baie")` (rulează din `backend/`).
- Scenarii disponibile: `demo`, `normal`, `gaz`, `cadere`, `pana_curent`.
