# Pitch – Casa inteligenta sigura si privata

**Durata tinta: 4 minute** (+ demo live ~2 min). Repetati cu cronometrul (3.16).
Valorile marcate cu **[DE COMPLETAT]** au nevoie de o sursa oficiala verificata (INS, Eurostat, IGSU).
Nu inventati cifre: juriul poate intreba de unde sunt.

---

## Slide-uri (3.15)

| # | Slide | Ce apare pe ecran |
|---|---|---|
| 1 | **Problema** | Cate o cifra mare pe slide: persoane vulnerabile (cu dizabilitati, in recuperare sau in varsta) care locuiesc singure in Romania **[DE COMPLETAT: Eurostat/INS]**; intoxicatii cu CO pe an **[DE COMPLETAT: IGSU]**; „1 ora pe podea dupa o cadere = risc major” (BMJ 2008) |
| 2 | **Solutia intr-o fraza** | „O casa care stie cine locuieste in ea, ce o pune in pericol pe fiecare persoana, si care nu trimite nimic din casa.” |
| 3 | **Cum functioneaza** | Diagrama: Senzori → Arduino (reflex) → Raspberry Pi (creier) → display + telefon prin VPN |
| 4 | **Profiluri pentru persoane vulnerabile** | Tabelul cu 8 categorii, plus exemplul Ion: persoana in varsta + mobilitate redusa → baie 15 min, temperatura 20-27°C, pondere 1,35 |
| 5 | **Siguranta: redundanta si fail-safe** | Tabelul „Ce se intampla daca cade...” (sectiunea 9.7) |
| 6 | **Securitatea: datele stau acasa** | Criptare la nivel de camp, embedding-uri in loc de poze, RBAC, jurnal cu lant de hash-uri, Tailscale, zero porturi deschise |
| 7 | **DEMO LIVE** | (comutati pe display) |
| 8 | **Costul** | Lista de piese cu preturi **[DE COMPLETAT cu preturile reale]**, comparata cu un sistem comercial de teleasistenta cu abonament lunar |
| 9 | **Ce urmeaza** | Senzori certificati (EN 50291), mai multe camere si persoane, radar mmWave pentru caderi fara camera, integrare cu dispeceratul 112 / medicul de familie |

---

## Textul pitch-ului

**[0:00 – Problema, 40 s]**
> Bunicul Ion are 78 de ani si locuieste singur. Daca aluneca in baie, nimeni nu afla pana nu suna cineva si nu raspunde.
> Studiile arata ca o ora petrecuta pe podea dupa o cadere creste dramatic riscul de complicatii grave.
> Monoxidul de carbon nu are miros si omoara in fiecare iarna in Romania **[cifra IGSU]**.
> Solutiile de azi sunt fie butoane de panica, pe care persoana vulnerabila trebuie sa si-l aminteasca, fie camere care trimit totul in cloud.

**[0:40 – Solutia, 30 s]**
> Noi am construit o casa care intelege **cine** locuieste in ea si **ce inseamna pericol pentru fiecare**.
> Pentru un adult sanatos, 20 de minute in baie sunt normale. Pentru Ion, cu mobilitate redusa, dupa 15 minute fara miscare casa da alarma.
> Pentru un astmatic, pragul de gaz e cu 30% mai mic si ventilatorul porneste singur.
> Pentru o persoana cu deficiente de auz, luminile clipesc.

**[1:10 – Cum functioneaza, 40 s]**
> Arduino este sistemul nervos reflex. Alarma de gaz si de CO porneste din el direct, chiar daca restul sistemului e oprit.
> Raspberry Pi este creierul: recunoaste locatarii, stie in ce camera e fiecare si aplica profilul lui de risc.
> Fiecare regula incalcata da puncte, inmultite cu vulnerabilitatea persoanei. Din scor rezulta nivelul: info, atentie sau urgenta.
> O urgenta neconfirmata in 2 minute ajunge la contactul de urgenta.

**[1:50 – Siguranta, 30 s]**
> Am proiectat sistemul sa nu taca niciodata. Un senzor defect inseamna alerta si camera devine gri, nu verde.
> Daca pica Raspberry Pi-ul, Arduino continua singur. Daca pica curentul, trecem pe baterie si pastram un jurnal, ca un BIOS.

**[2:20 – Securitate si intimitate, 40 s]**
> Datele de sanatate si fetele sunt cele mai sensibile date posibile. La noi nu ies din casa.
> Nu pastram poze, ci doar o amprenta numerica a fetei, criptata. Accesul de pe telefon se face doar prin VPN, cu zero porturi deschise.
> Notificarea de pe telefon spune „Alerta in baie”, nu diagnosticul. Un vizitator nu vede datele medicale, iar fiecare acces intra intr-un jurnal care nu poate fi modificat fara sa se observe.

**[3:00 – Demo live]** (vezi scenariul de mai jos)

**[dupa demo – Incheiere, 20 s]**
> Totul cu piese de aproximativ **[X]** lei, fara abonament si fara cloud.
> Casa protejeaza persoana, iar datele ei raman ale ei. Va multumim!

---

## Demo live – ce spune prezentatorul la fiecare pas

| Pas | Actiune | Ce spunem |
|---|---|---|
| 1 | Ion suna la usa | „Casa il recunoaste pe Ion si deschide usa. Fata lui nu e salvata nicaieri.” |
| 2 | Avatarul se muta din camera in camera | „Stim unde e, ca sa aplicam regulile potrivite camerei.” |
| 3 | Ion „cade” in baie | „Pentru demo am comprimat 15 minute in 30 de secunde… urgenta, buzzer, telefon.” Apasam „Sunt OK”. |
| 4 | Bricheta NEAPRINSA langa MQ-2 | „Arduino a pornit alarma si ventilatorul singur, fara Raspberry Pi.” |
| 5 | Un strain incearca sa vada profilurile | „Refuzat, iar incercarea apare in jurnal.” |
| 6 | Scoatem alimentatorul | „Baterie, standby, doar senzorii vitali raman activi.” |
| 7 | Revine curentul | „Raportul pauzei de curent, citit din jurnalul Arduino.” |

**Planul B:** apasare lunga de 3 s pe logo porneste scenariul simulat (`demo_complet.json`); daca pica tot, rulam video-ul.
