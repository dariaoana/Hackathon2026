# interfata/: Ana

Display-ul de 7" (Chromium kiosk pe Pi) și interfața de pe telefon. HTML, CSS, JS, SVG, Chart.js, WebSocket.

## Contractul tău: `docs/api.md`

Citește-l înainte de orice cod care vorbește cu serverul. Pe scurt:
- **REST** pentru acțiuni: login cu PIN sau față, confirmarea alertelor, comenzi, profiluri.
- **WebSocket `/ws?token=...`** pentru datele live. La conectare vine starea completă, apoi doar schimbări.
- Rolul `afisaj`: display-ul vede planul și alertele **fără login**. Profilurile și datele medicale cer **PIN**.
- Token expirat → 401 sau închiderea WebSocket-ului cu codul 4401 → înapoi la ecranul de PIN.

## Cum lucrezi acum (fără backend)

```powershell
cd backend
.venv\Scripts\activate          # dacă nu există: py -3.13 -m venv .venv ; pip install -r requirements.txt
python -m simulator.ws_simulator --scenariu demo
```
- Te conectezi la `ws://localhost:8001/ws?token=test`. Simulatorul ignoră token-ul.
- La http://localhost:8001/ e o pagină de test cu mesajele live.
- Simulatorul trimite doar WebSocket. Rutele REST (`/auth/pin` etc.) vin de la Daria mai târziu: până atunci, simulează răspunsurile din `docs/api.md` într-un fișier separat, ușor de scos.

## Reguli

- **Adresa serverului stă într-un singur loc** (`interfata/config.js`), ca trecerea simulator → backend → Pi să fie o singură linie schimbată.
- Interfața va fi servită de backend la `/`, deci folosește căi relative când e posibil.
- Display-ul e pentru **vârstnici**: butoane mari, contrast puternic, text mare, alertele urgente imposibil de ratat.
- Reconectare automată la WebSocket (1 s, 2 s, 4 s... cel mult 10 s), cu un indicator vizibil „reconectare...”.
- Nu salva date personale în `localStorage`. Token-ul ține doar în memorie.

## ❓ Deschise
- Contractul e o propunere a Dariei. Dacă un format nu-ți convine (de ex. ai nevoie de un câmp în plus), **întreab-o pe Daria** înainte să-l implementezi altfel.
