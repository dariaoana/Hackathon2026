# Dome - casa care are grija de oamenii din ea

Dome este un sistem de siguranta pentru casa, gandit pentru persoane vulnerabile: varstnici, persoane cu dizabilitati, cu dementa, cu autism sau copii.
Urmareste senzorii din fiecare camera, recunoaste locatarii si aplica pentru fiecare persoana propriul profil de risc.
Datele raman in casa, criptate, iar casa poate fi controlata in siguranta si de pe telefon.

Proiect facut la Hackathon 2026, in 48 de ore.

![Ecranul casei: planul camerelor, senzorii si alertele](interfata/public/prezentare/acasa.png)

## Pe scurt

- **Fara cloud, fara abonament.** Totul ruleaza pe un Raspberry Pi din casa.
- **Profil pe persoana.** Aceeasi situatie (de exemplu 10 minute in baie) e normala pentru cineva si urgenta pentru altcineva.
- **Merge si fara curent.** Arduino are baterie si tine alarma de gaz / fum / CO pornita oricum.
- **Datele sunt criptate.** Cheia sta pe un stick USB: scoti stick-ul, datele se blocheaza.
- **Recunoastere faciala locala.** Fetele nu se salveaza ca poze si nu pleaca din casa.

## Cum functioneaza

```
 senzori (gaz, fum, CO, flacara, apa,      Arduino Mega + ESP8266
 temperatura, umiditate, miscare, usa) --> alarma locala, baterie, pagina de urgenta
                                                   |
                                                   | serial (JSON)
                                                   v
 camera --> viziune (fata, mana ridicata,   Raspberry Pi 4
            cadere)                    -->  backend: reguli de risc, alerte, baza criptata
                                                   |
                                    +--------------+--------------+
                                    v                             v
                          ecranul casei (7")             telefonul (prin Tailscale)
```

1. **Arduino** citeste senzorii si porneste singur alarma la gaz, fum sau CO, chiar daca Pi-ul e oprit.
2. **Raspberry Pi** primeste citirile, le trece prin regulile de risc ale fiecarei persoane si da alerte.
3. **Camera** recunoaste locatarii la usa. Intr-o camera, o mana tinuta ridicata 2 secunde cheama ajutor.
4. **Ecranul casei** arata planul casei, cine e unde si alertele. Urgentele suna si pe boxa, cu camera si persoana.
5. **Telefonul** primeste notificari si poate controla casa de oriunde, dupa PIN.

## Aplicatia in imagini

| | |
|---|---|
| ![Modul de asistenta](interfata/public/prezentare/acasa_simplu.png) | ![Alerte](interfata/public/prezentare/alerte.png) |
| **Modul de asistenta**: ecran simplu, un singur buton mare de ajutor. | **Alerte**: ce s-a intamplat, unde si ce trebuie facut. |
| ![Remindere](interfata/public/prezentare/remindere.png) | ![Chat](interfata/public/prezentare/chat.png) |
| **Remindere**: medicamente si rutine, citite cu voce. | **Chat**: mesaje rapide intre locatari si familie. |
| ![Ghid](interfata/public/prezentare/ghid.png) | ![Dispozitive](interfata/public/prezentare/dispozitive.png) |
| **Ghid**: ora, locul si ce urmeaza, pentru orientare. | **Dispozitive**: lumini, ventilator si apa. |
| ![Persoane](interfata/public/prezentare/persoane.png) | |
| **Persoane**: profiluri si mod de asistenta, doar dupa PIN. | |

Imaginile sunt din simulator, cu date inventate.

## Pentru cine

| Persoana | Ce face Dome pentru ea |
|---|---|
| Varstnic, mobilitate redusa | alerta daca sta prea mult in baie sau nu se misca |
| Dementa | ghid cu ora si locul, alerta daca iese noaptea sau lasa usa deschisa |
| Autism | interfata calma, fara clipiri, fraze gata de spus |
| Nu vede | totul citit cu voce, comenzi vocale |
| Nu vorbeste | ajutor cu mana ridicata, fraze rostite de ecran |
| Imobilizat, boli de inima | praguri mai stricte, familia anuntata mai repede |
| Copil | fara acces la alerte, persoane si jurnal |

## Securitate

- Baza de date criptata (AES-256), cheia pe stick-ul USB.
- PIN pentru fiecare persoana; jurnal de acces cu lant de hash-uri (o modificare se vede).
- Telefonul ajunge la casa prin Tailscale (VPN): niciun port deschis in router.
- O santinela blocheaza automat adresele care incearca atacuri.

Detalii: [docs/securitate.md](docs/securitate.md).

## Structura proiectului

| Folder | Ce contine |
|---|---|
| [arduino/](arduino/) | senzori, alarma locala, baterie, pagina de urgenta pe ESP8266 |
| [backend/](backend/) | serverul (FastAPI), baza criptata, notificari, securitate |
| [algoritm/](algoritm/) | profilurile de risc si regulile de alerta |
| [viziune/](viziune/) | camera: recunoastere faciala, gest de ajutor, cadere |
| [interfata/](interfata/) | ecranul casei si aplicatia de pe telefon (Next.js) |
| [deploy/](deploy/) | instalarea pe Raspberry Pi (servicii, kiosk, stick) |
| [docs/](docs/) | cum comunica partile intre ele |

## Pornire rapida (fara hardware)

```bash
# interfata, cu casa simulata
cd interfata
npm install
npm run dev          # http://localhost:3000/?simulator

# backend
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q
```

Instalarea pe Raspberry Pi: [deploy/README.md](deploy/README.md).

## Echipa

Daria (backend), Stefan (algoritm), Paul (Arduino), Sebi (viziune), Ana (interfata).
