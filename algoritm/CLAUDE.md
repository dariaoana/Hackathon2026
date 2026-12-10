# algoritm/: Stefan

Profilurile de risc, regulile de alerta si tracking-ul persoanelor. Persoana 3 ajuta si la backend dupa ora 14.

## Contractul tau: `algoritm/README.md` + `docs/integrare.md`, partea 1

Motorul e o **biblioteca Python** pe care backend-ul o importa (`MotorReguli(Config(), locatari=..., id_start=...)`), **nu** un program separat.
Backend-ul apeleaza `analizeaza` (camere + `tip: "sistem"`), `tick` (o data pe secunda), `actualizeaza_persoana`, `eveniment_usa`, `confirma`, `cere_ajutor`, `seteaza_locatari`, `sterge_locatar`, `alerte_active`, `stare_camere`, `pozitii`, si trateaza mesajele intoarse dupa `tip` (`comanda`, `alerta`, `alerta_rezolvata`, `alerta_confirmata`, `stare_camera`, `escaladare`).
Daca schimbi una din aceste semnaturi sau un camp din mesaje, anunt-o pe Daria: backend-ul trebuie adaptat.

## Reguli stricte (din contract)

- **Doar biblioteca standard Python.** Pentru un pachet extern, cere-i Dariei sa-l adauge in `backend/requirements.txt`.
- **Fara I/O**: fara fisiere, retea, `print`, `time.sleep`. (`threading.RLock` si `logging` sunt acceptate.) Timpul poate veni ca parametrul `acum`.
- **Sub 10 ms pe apel** (ruleaza pe Raspberry Pi).
- O singura alerta pe „episod”, fara repetari la fiecare mesaj.
- Motorul **nu primeste** date medicale, PIN-uri sau fete, intentionat (minimizarea datelor). Nu le cere.

## Cum lucrezi acum

- Teste in `algoritm/tests/` cu `pytest`. Timpul fiind parametru, poti testa „nicio miscare 30 s” instant.
- Date realiste: `from simulator.casa import Casa; Casa("cadere").citire("baie")` (ruleaza din `backend/`).
- Scenarii disponibile: `demo`, `normal`, `gaz`, `cadere`, `pana_curent`.
