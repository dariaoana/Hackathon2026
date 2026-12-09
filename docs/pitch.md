# Pitch – Casa inteligentă sigură și privată

**Durată țintă: 4 minute** (+ demo live ~2 min). Repetați cu cronometrul (3.16).
Valorile marcate cu **[DE COMPLETAT]** au nevoie de o sursă oficială verificată (INS, Eurostat, IGSU).
Nu inventați cifre: juriul poate întreba de unde sunt.

---

## Slide-uri (3.15)

| # | Slide | Ce apare pe ecran |
|---|---|---|
| 1 | **Problema** | Câte o cifră mare pe slide: vârstnici care locuiesc singuri în România **[DE COMPLETAT: Eurostat/INS]**; intoxicații cu CO pe an **[DE COMPLETAT: IGSU]**; „1 oră pe podea după o cădere = risc major” (BMJ 2008) |
| 2 | **Soluția într-o frază** | „O casă care știe cine locuiește în ea, ce o pune în pericol pe fiecare persoană, și care nu trimite nimic din casă.” |
| 3 | **Cum funcționează** | Diagrama: Senzori → Arduino (reflex) → Raspberry Pi (creier) → display + telefon prin VPN |
| 4 | **Profiluri pentru persoane vulnerabile** | Tabelul cu 8 categorii, plus exemplul Ion: vârstnic + mobilitate redusă → baie 15 min, temperatură 20-27°C, pondere 1,35 |
| 5 | **Siguranța: redundanță și fail-safe** | Tabelul „Ce se întâmplă dacă cade...” (secțiunea 9.7) |
| 6 | **Securitatea: datele stau acasă** | Criptare la nivel de câmp, embedding-uri în loc de poze, RBAC, jurnal cu lanț de hash-uri, Tailscale, zero porturi deschise |
| 7 | **DEMO LIVE** | (comutați pe display) |
| 8 | **Costul** | Lista de piese cu prețuri **[DE COMPLETAT cu prețurile reale]**, comparată cu un sistem comercial de teleasistență cu abonament lunar |
| 9 | **Ce urmează** | Senzori certificați (EN 50291), mai multe camere și persoane, radar mmWave pentru căderi fără cameră, integrare cu dispeceratul 112 / medicul de familie |

---

## Textul pitch-ului

**[0:00 – Problema, 40 s]**
> Bunicul Ion are 78 de ani și locuiește singur. Dacă alunecă în baie, nimeni nu află până nu sună cineva și nu răspunde.
> Studiile arată că o oră petrecută pe podea după o cădere crește dramatic riscul de complicații grave.
> Monoxidul de carbon nu are miros și omoară în fiecare iarnă în România **[cifra IGSU]**.
> Soluțiile de azi sunt fie butoane de panică, pe care vârstnicul trebuie să și-l amintească, fie camere care trimit totul în cloud.

**[0:40 – Soluția, 30 s]**
> Noi am construit o casă care înțelege **cine** locuiește în ea și **ce înseamnă pericol pentru fiecare**.
> Pentru un adult sănătos, 20 de minute în baie sunt normale. Pentru Ion, cu mobilitate redusă, după 15 minute fără mișcare casa dă alarma.
> Pentru un astmatic, pragul de gaz e cu 30% mai mic și ventilatorul pornește singur.
> Pentru o persoană cu deficiențe de auz, luminile clipesc.

**[1:10 – Cum funcționează, 40 s]**
> Arduino este sistemul nervos reflex. Alarma de gaz și de CO pornește din el direct, chiar dacă restul sistemului e oprit.
> Raspberry Pi este creierul: recunoaște locatarii, știe în ce cameră e fiecare și aplică profilul lui de risc.
> Fiecare regulă încălcată dă puncte, înmulțite cu vulnerabilitatea persoanei. Din scor rezultă nivelul: info, atenție sau urgență.
> O urgență neconfirmată în 2 minute ajunge la contactul de urgență.

**[1:50 – Siguranță, 30 s]**
> Am proiectat sistemul să nu tacă niciodată. Un senzor defect înseamnă alertă și camera devine gri, nu verde.
> Dacă pică Raspberry Pi-ul, Arduino continuă singur. Dacă pică curentul, trecem pe baterie și păstrăm un jurnal, ca un BIOS.

**[2:20 – Securitate și intimitate, 40 s]**
> Datele de sănătate și fețele sunt cele mai sensibile date posibile. La noi nu ies din casă.
> Nu păstrăm poze, ci doar o amprentă numerică a feței, criptată. Accesul de pe telefon se face doar prin VPN, cu zero porturi deschise.
> Notificarea de pe telefon spune „Alertă în baie”, nu diagnosticul. Un vizitator nu vede datele medicale, iar fiecare acces intră într-un jurnal care nu poate fi modificat fără să se observe.

**[3:00 – Demo live]** (vezi scenariul de mai jos)

**[după demo – Încheiere, 20 s]**
> Totul cu piese de aproximativ **[X]** lei, fără abonament și fără cloud.
> Casa protejează persoana, iar datele ei rămân ale ei. Vă mulțumim!

---

## Demo live – ce spune prezentatorul la fiecare pas

| Pas | Acțiune | Ce spunem |
|---|---|---|
| 1 | Ion sună la ușă | „Casa îl recunoaște pe Ion și deschide ușa. Fața lui nu e salvată nicăieri.” |
| 2 | Avatarul se mută din cameră în cameră | „Știm unde e, ca să aplicăm regulile potrivite camerei.” |
| 3 | Ion „cade” în baie | „Pentru demo am comprimat 15 minute în 30 de secunde… urgență, buzzer, telefon.” Apăsăm „Sunt OK”. |
| 4 | Bricheta NEAPRINSĂ lângă MQ-2 | „Arduino a pornit alarma și ventilatorul singur, fără Raspberry Pi.” |
| 5 | Un străin încearcă să vadă profilurile | „Refuzat, iar încercarea apare în jurnal.” |
| 6 | Scoatem alimentatorul | „Baterie, standby, doar senzorii vitali rămân activi.” |
| 7 | Revine curentul | „Raportul pauzei de curent, citit din jurnalul Arduino.” |

**Planul B:** apăsare lungă de 3 s pe logo pornește scenariul simulat (`demo_complet.json`); dacă pică tot, rulăm video-ul.
