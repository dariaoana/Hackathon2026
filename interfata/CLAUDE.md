# interfata/: Ana

Display-ul de 7" (Chromium kiosk pe Pi) si interfata de pe telefon. HTML, CSS, JS, SVG, Chart.js, WebSocket.

## Contractul tau: `docs/api.md`

Citeste-l inainte de orice cod care vorbeste cu serverul. Pe scurt:
- **REST** pentru actiuni: login cu PIN sau fata, confirmarea alertelor, comenzi, profiluri.
- **WebSocket `/ws?token=...`** pentru datele live. La conectare vine starea completa, apoi doar schimbari.
- Rolul `afisaj`: display-ul vede planul si alertele **fara login**. Profilurile si datele medicale cer **PIN**.
- Token expirat → 401 sau inchiderea WebSocket-ului cu codul 4401 → inapoi la ecranul de PIN.

## Cum lucrezi acum (fara backend)

```powershell
cd backend
.venv\Scripts\activate          # daca nu exista: py -3.13 -m venv .venv ; pip install -r requirements.txt
python -m simulator.ws_simulator --scenariu demo
```
- Te conectezi la `ws://localhost:8001/ws?token=test`. Simulatorul ignora token-ul.
- La http://localhost:8001/ e o pagina de test cu mesajele live.
- Simulatorul trimite doar WebSocket. Rutele REST (`/auth/pin` etc.) vin de la Daria mai tarziu: pana atunci, simuleaza raspunsurile din `docs/api.md` intr-un fisier separat, usor de scos.

## Reguli

- **Adresa serverului sta intr-un singur loc** (`interfata/config.js`), ca trecerea simulator → backend → Pi sa fie o singura linie schimbata.
- Interfata va fi servita de backend la `/`, deci foloseste cai relative cand e posibil.
- Display-ul e pentru **toate persoanele vulnerabile** (dizabilitati, recuperare, varsta), nu doar pentru varstnici: butoane mari, contrast puternic, text mare, alertele urgente imposibil de ratat. Un utilizator tanar si priceput cu tehnologia trebuie sa se simta tot acasa (amprenta, fata, telefon); modul simplu de asistenta porneste doar cand persoana ramasa singura acasa are nevoie de el (vezi `docs/api.md`, „modul de asistenta”).
- Reconectare automata la WebSocket (1 s, 2 s, 4 s... cel mult 10 s), cu un indicator vizibil „reconectare...”.
- Nu salva date personale in `localStorage`. Token-ul tine doar in memorie.

## ❓ Deschise
- Contractul e o propunere a Dariei. Daca un format nu-ti convine (de ex. ai nevoie de un camp in plus), **intreab-o pe Daria** inainte sa-l implementezi altfel.
