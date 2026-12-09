# algoritm/: Ștefan

Profilurile de risc, regulile de alertă și tracking-ul persoanelor. Persoana 3 ajută și la backend după ora 14.

## Contractul tău: `docs/integrare.md`, partea 1

Pe scurt: motorul e o **bibliotecă Python** pe care backend-ul o importă, **nu** un program separat.

```python
# algoritm/motor.py
class MotorReguli:
    def __init__(self, locatari: list[dict]) -> None: ...
    def actualizeaza_locatari(self, locatari: list[dict]) -> None: ...
    def proceseaza(self, mesaj: dict, acum: float) -> dict: ...   # {"alerte": [...], "localizari": [...]}
    def tick(self, acum: float) -> dict: ...                       # apelat o dată pe secundă
```

## Reguli stricte (din contract)

- **Doar biblioteca standard Python.** Pentru un pachet extern, cere-i Dariei să-l adauge în `backend/requirements.txt`.
- **Fără I/O**: fără fișiere, rețea, `print`, `time.sleep`, fire de execuție. Timpul vine ca parametrul `acum`.
- **Sub 10 ms pe apel** (rulează pe Raspberry Pi).
- O singură alertă pe „episod”, fără repetări la fiecare mesaj.
- Motorul **nu primește** date medicale, PIN-uri sau fețe, intenționat (minimizarea datelor). Nu le cere.

## Cum lucrezi acum

- Teste în `algoritm/tests/` cu `pytest`. Timpul fiind parametru, poți testa „nicio mișcare 30 s” instant.
- Date realiste: `from simulator.casa import Casa; Casa("cadere").citire("baie")` (rulează din `backend/`).
- Scenarii disponibile: `demo`, `normal`, `gaz`, `cadere`, `pana_curent`.

## ❓ De lămurit cu utilizatorul ÎNAINTE de a scrie motorul
Daria așteaptă răspuns la acestea. Decizia se trece apoi în `docs/integrare.md`:
1. **Tracking-ul** (cine e în ce cameră, din PIR și recunoașterea de la ușă) e la Ștefan? Contractul presupune că da, prin `localizari`.
2. **Categoriile de persoane**: propunerea e `varstnic`, `imobilizat`, `copil`, `dizabilitate`, `adult`.
3. **Praguri personalizate pe persoană** (de ex. timp maxim în baie)? Dacă da, se adaugă un câmp `praguri` la locatar.
