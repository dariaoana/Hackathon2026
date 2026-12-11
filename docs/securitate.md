# Securitatea datelor: cheia fizica, criptarea, telefonul

> **Pentru:** toata echipa si prezentarea la juriu. Codul e in `backend/app/seif.py`, `backend/app/stick.py`,
> `backend/app/db.py` si `backend/app/main.py`. Contractul pentru interfata: `docs/api.md`.

## Pe scurt

1. **Toate datele personale sunt criptate pe Raspberry Pi**: nume, profiluri de risc, varste, date medicale,
   contacte, fete, citirile senzorilor, alertele, jurnalul de acces, penele de curent, reminderele (medicamente),
   modelul rutinei (la ce ore e cineva acasa, cat sta fiecare in baie), PIN-urile (o copie criptata, ca
   adminul sa le poata vedea pe ecranul casei; la conectare se verifica hash-ul Argon2).
2. **Cheia de citire sta pe un stick USB** (cheia fizica). Fara stick, nimeni (nici backend-ul) nu poate citi datele.
3. **Fara stick, casa protejeaza mai departe**: alarmele de gaz / fum / CO, caderea, SOS-ul, luminile, usa si
   PIN-ul merg. Ce se intampla se scrie criptat si se poate citi cand revine stick-ul.
4. **Totul e local**: nicio cheie si nicio data nu pleaca din casa. Nu exista cloud.
5. **Telefonul vede doar starea casei si poate apasa butoane** (lumini, usa, ventilator, SOS). Datele personale
   se vad doar pe ecranul din casa.

## Cum functioneaza cheia fizica

```
  Raspberry Pi (card SD)                     Stick USB
  ─────────────────────                      ─────────
  CHEIE_PUBLICA  (doar cripteaza)            dome.cheie
  SECRET_PI      (deschide fisierul stick)     = cheia PRIVATA a casei,
  casa.db        (tot criptat)                   criptata cu SECRET_PI
                                                 si legata de seria stick-ului
```

- Casa are o pereche de chei **X25519**. Cheia publica e pe Pi: cu ea backend-ul poate doar sa **scrie**.
  Cheia privata e doar pe stick: fara ea nu se poate **citi**.
- Datele se cripteaza cu **AES-256-GCM**. Cheia de date e aleasa la intamplare la fiecare pornire si la fiecare
  scoatere a stick-ului, si se pastreaza in baza de date „invelita” cu cheia publica (ECIES: X25519 + HKDF-SHA256
  + AES-256-GCM).
- Fiecare valoare e legata de locul ei (`locatari.date_medicale`, `alerte.mesaj`...): o valoare criptata mutata
  in alta coloana nu se mai decripteaza. Lantul de hash-uri al jurnalului de acces se verifica peste textul in clar,
  deci o intrare copiata peste alta se vede.
- Fisierul de pe stick e criptat cu `SECRET_PI` (din `.env`-ul Pi-ului) si legat de **numarul de serie USB** al
  stick-ului. Deci:

| Cine are... | Poate citi datele? |
|---|---|
| doar cardul SD al Pi-ului (baza de date + `.env`) | ❌ lipseste cheia privata |
| doar stick-ul | ❌ lipseste `SECRET_PI` |
| fisierul copiat pe alt stick + cardul SD | ❌ alta serie |
| Pi-ul cu stick-ul original | ✅ |

- Backend-ul cauta stick-ul la fiecare 2 secunde (Raspberry Pi OS il monteaza in `/media/<utilizator>/<eticheta>/`).
  Stick scos → cheile de citire sunt sterse din memorie imediat, ecranul arata lacatul, recunoasterea faciala se
  opreste (viziunea primeste lista goala de fete). Stick bagat → totul revine singur. Fiecare introducere,
  scoatere sau stick gresit apare in jurnalul de acces.
- Se mai pastreaza in clar doar ce nu spune nimic despre persoana si trebuie cautat fara cheie: id-uri, timpi,
  rolul (pentru drepturi), numele camerei pentru citiri, nivelul alertei si hash-urile PIN-urilor (Argon2) si
  ale cartelelor (HMAC).
- SQLite are `secure_delete`: ce se sterge (dreptul de a fi uitat) e suprascris pe disc.

## Fara stick: ce merge si ce nu

| Merge | Nu merge (423 „Datele sunt criptate”) |
|---|---|
| alarma de gaz / fum / CO (Arduino, local, oricum) | datele medicale, contactele |
| alertele noi pe ecran si pe telefon, voce, ventilator | istoricul senzorilor |
| SOS, lumini, usa, ventilatorul, PIN-ul, cartela | jurnalul de acces, reminderele |
| scrierea criptata a citirilor, alertelor, jurnalului | adaugarea / stergerea persoanelor, inrolarea fetelor |
| | recunoasterea faciala (fetele nu se pot decripta) |

Fara stick la pornire, motorul de reguli foloseste **profilul general** pentru fiecare persoana (alarmele de
camera si caderea merg); profilurile personale (persoana in varsta, astm...) se incarca imediat ce e bagat stick-ul.

## Telefonul (prin Tailscale)

Tailscale e un VPN intre telefon si Pi: nu exista porturi deschise in router. Pe langa asta, backend-ul trateaza
orice cerere care nu vine direct de pe ecranul casei ca „telefon”, la fiecare cerere, indiferent de token:

- **vede**: planul casei, temperaturile, gazul, alertele, cine e acasa si in ce camera, starea usii;
- **poate**: aprinde / stinge lumini, deschide usa, porni ventilatorul, confirma alerte, SOS;
- **nu poate**: vedea date medicale, profiluri, varste, contacte, istoric, remindere, poze;
- **jurnalul de acces** il vad de pe telefon aceiasi oameni ca pe ecran (adminul si locatarii adulti, dupa PIN;
  nu vizitatorii, nu sub 18 ani); vizionarea apare in jurnal ca „JURNAL vazut (telefon)”, cel mult o data la 10 minute;
- **camera live** doar pentru adulti dupa PIN: backend-ul da un bilet de unica folosinta (60 s ca sa fie folosit),
  fluxul se opreste dupa 5 minute, fiecare deschidere apare in jurnal ca „CAMERA LIVE (telefon)”; minorii si
  vizitatorii nu primesc bilet; biletul nu apare in loguri;
  adauga / sterge persoane; inrola fete sau cartele;
- tot ce primeste are `Cache-Control: no-store` (nimic nu ramane salvat pe telefon), iar pe WebSocket ii ajung
  doar mesajele de stare (fara fete, video, recunoastere).

Am reparat si o problema: prin `tailscale serve`, cererile telefonului ajung la backend de la 127.0.0.1, iar
`POST /auth/dispozitiv` (tokenul ecranului) verifica doar adresa. Acum verifica si antetele de proxy.

## Conectarea pe telefon: PIN sau amprenta

Pe telefon te poti conecta cu PIN-ul casei sau cu amprenta (butonul „Intra cu amprenta”, doar daca telefonul
are senzor si pagina e deschisa pe adresa https Tailscale). Amprenta e verificata de server, nu doar de telefon:

- telefonul semneaza o provocare unica a casei cu o cheie pe care o deblocheaza doar amprenta (WebAuthn);
  casa are doar cheia publica (inregistrata o data, din QR-ul de pe ecranul casei);
- se cere verificarea biometrica (UV), nu doar „telefon deblocat”; pagina falsa (alt site), alt telefon,
  semnatura refolosita sau falsificata sunt refuzate; 5 esecuri -> 2 minute blocat;
- dupa amprenta, sesiunea e exact ca la PIN: 15 minute, aceleasi drepturi, aceleasi reguli de telefon,
  in jurnalul de acces cu „LOGIN AMPRENTA (telefon)”;
- o amprenta folosita pentru conectare nu deschide usa (si invers): provocarile sunt separate.

Teste: `backend/tests/test_amprenta.py` (telefon simulat cu o cheie P-256).

## Instalarea pe Raspberry Pi

```bash
cd ~/casa/backend && source .venv/bin/activate
python scripts/genereaza_chei.py                         # adauga SECRET_PI in .env (o singura data)
lsblk                                                    # stick-ul: de ex. /media/fourtrace/CHEIE
python scripts/creeaza_stick.py /media/fourtrace/CHEIE   # cheia casei + CHEIE_PUBLICA in .env + PAROLA DE RECUPERARE
python scripts/creeaza_stick.py /media/fourtrace/REZERVA --rezerva   # cu ambele stick-uri introduse
sudo systemctl restart casa-backend
```

- Datele existente se cripteaza **singure** la prima pornire (nu trebuie stick-ul pentru asta). Datele vechi
  criptate cu Fernet se muta la noul format daca `FERNET_KEY` e inca in `.env`; dupa prima pornire, randul
  `FERNET_KEY` se poate sterge.
- `creeaza_stick.py` afiseaza **o singura data** parola de recuperare (20 de semne, ex. `K7QM2-XRT9P-LDW4H-Z6NVB`).
  Se scrie pe hartie si se tine in alt loc decat stick-ul. Fara stick, fara stick de rezerva si fara parola,
  datele se pierd.
- Stick-ul de rezerva ramane recomandat: parola e pentru urgente, stick-ul e pentru fiecare zi.
- Pe laptop, fara stick adevarat: `python scripts/creeaza_stick.py data/stick_test --fara-serie` si in `.env`
  `STICK_CAUTA=data/stick_test/dome.cheie`.

## Stick pierdut: parola de recuperare si pagina Administratie

Contul de admin vede in bara de jos fila **Administratie**. Ea merge **doar pe ecranul din casa**:
de pe telefon, chiar cu contul de admin, toate rutele `/admin/*` dau 403. Adminul intra cu PIN-ul si
fara stick, pentru ca rolul si hash-ul PIN-ului nu sunt criptate.

1. **Stick pierdut**: Administratie → parola de recuperare → **Deschide datele**. Datele se deschid
   **pentru 30 de minute**, apoi se blocheaza singure.
2. **Cheie noua**: se scrie `CHEIE NOUA` pentru confirmare. Casa primeste o pereche noua de chei. Toate
   cheile de date se reinvelesc cu ea intr-o singura tranzactie, iar datele raman. **Stick-ul pierdut si
   parola veche nu mai deschid nimic.** Pe ecran apare o parola de recuperare noua.
3. **Scrie cheia pe stick**: se introduce un stick nou. Pagina arata stick-urile montate (doar folderele
   in care cauta paza, niciodata o cale aleasa de client). Cheia se scrie legata de seria stick-ului.
4. Tot pe aceasta pagina: **Blocheaza datele acum** si **Parola de recuperare noua** (daca a vazut-o altcineva).
   Blocate din buton, datele raman blocate chiar daca cheia sta mereu in Pi (pe cardul SD sau un stick lasat
   acolo); se redeschid cu **Redeschide cu cheia**, cu stick-ul scos si pus la loc sau cu parola de recuperare.

Cum e facuta:
- Parola are 100 de biti (20 de semne din 32, fara `0/O/1/I`). Cheia privata sta in tabelul `meta`,
  criptata cu AES-256-GCM, cu o cheie derivata din parola prin **Argon2id** (64 MB, 3 treceri, ~0,5 s
  pe Pi). Cu baza de date furata, ghicirea e imposibila in practica. Parola nu se salveaza nicaieri.
- Pe ecran: **5 parole gresite → 15 minute de blocare** pentru toata casa. Fiecare incercare apare in jurnal.
- Dupa o „cheie noua”, cheia publica actuala sta tot in `meta`, iar `.env` pastreaza cheia veche.
  Ea e semnata cu HMAC (`JWT_SECRET`). Cine poate scrie in fisierul bazei nu isi poate pune cheia lui
  ca sa primeasca datele noi: backend-ul refuza sa porneasca.
- Rotirea goleste jurnalul WAL (`wal_checkpoint(TRUNCATE)`) si foloseste `secure_delete`, deci invelirile
  vechi nu raman in fisiere. **O copie de siguranta a bazei facuta inainte de rotire se poate citi insa
  cu stick-ul vechi.** Stergeti copiile vechi dupa o „cheie noua”.
- Toate actiunile apar in jurnalul de acces: `PAROLA RECUPERARE`, `STICK RECUPERARE`, `STICK EXPIRAT`,
  `CHEIE NOUA`, `SCRIE CHEIA PE STICK`, `BLOCHEAZA DATELE`.
- Pe laptop, fara stick adevarat: `STICK_FARA_SERIE=1` in `.env` permite scrierea intr-un folder obisnuit.

## Testul de intruziune (10 decembrie 2026)

Am atacat o copie a casei pornita local (backend, Arduino fals, puntea :3000, stick de test), in 42 de
scenarii. Prima runda a gasit 9 probleme. Toate sunt reparate, iar runda a doua: **0 din 42**.
Atacurile reparate au teste in `backend/tests/test_api.py` (sectiunea „atacuri gasite la testul de intruziune”).

| # | Atac | Gasit | Reparat |
|---|---|---|---|
| 1 | Token-ul video al puntii (`sub:"ecran"`, `rol:"admin"`, acelasi secret JWT) folosit pe backend | **admin complet**: citit jurnalul, creat cont de admin. Token-ul ajunge in URL-ul viziunii, deci in loguri | backend-ul accepta doar `sub` = id de locatar existent sau `afisaj` cu rolul `afisaj` |
| 2 | Backend-ul pe Pi pornit cu `--host 0.0.0.0` | API deschis pe Wi-Fi, HTTP necriptat: PIN-uri si token-uri interceptabile | serviciile asculta pe `127.0.0.1`; telefonul vine prin Tailscale (criptat) |
| 3 | Puntea :3000 pe `0.0.0.0` | pagina si `/acces/*` deschise oricui e pe Wi-Fi | asculta pe `127.0.0.1` (`ASCULTA` pentru altceva) |
| 4 | `X-Forwarded-For` falsificat la amprenta | blocarea dupa 5 esecuri si regula „usa doar de acasa” se ocoleau | se crede doar ultima adresa, pusa de proxy-ul local |
| 5 | Pagina straina deschisa in browserul Pi-ului | citea live WebSocket-ul casei, fara token (CSWSH) | drepturile ecranului cer si `Origin` al casei (localhost) |
| 6 | Token al unui cont sters | mergea pana la expirare (15 min) | la fiecare cerere: contul exista si are acelasi rol |
| 7 | `/docs`, `/openapi.json` de pe telefon | harta tuturor celor 30 de rute | doar pe ecranul casei |
| 8 | Electrovalva de gaz (releul 4) de pe telefon | se putea comanda de la distanta | doar de pe ecranul din casa |
| 9 | Pagina de amprenta cu numele criptate | inrolarea era stricata de criptare (bug) | puntea cere numele backend-ului (`GET /intern/locatari`, cu cheia interna) |
| - | Nume si mesaje de alerta in `journalctl` | `log.warning(... mesaj)` | logurile au doar id, nivel, camera, regula |

Au rezistat de la inceput: token `alg=none`, secret JWT ghicit, token expirat sau cu rolul modificat, IDOR
(datele medicale ale altcuiva), locatar care isi face cont de admin, toate rutele de date de pe telefon cu
trucuri de cale (`/API/`, `//`, `%31`, `/./`, `HEAD`...), token de display furat folosit pe telefon, WebSocket fara
token, SQL injection, injectie de comenzi pe serial (`\n`, `\r`, `;`, cifre Unicode), path traversal, forta bruta
pe PIN (5/minut, blocare pe fiecare telefon), SOS fals, evenimente false de la viziune, baza de date furata
(nimic in clar, nici in WAL), baza + `.env` fara stick, stick fara Pi, stick scos (423 in 2 s), CORS, antete.

**Ramane de stiut:**
- Cine are un telefon din contul Tailscale al casei SI un PIN poate apasa butoanele (inclusiv usa). PIN-ul de
  4 cifre rezista la ~1 400 de incercari pe zi pe telefon: pentru admin, PIN de 6 cifre.
- Viziunea scrie URL-urile cu token in log (Sebi): dupa repararea #1, token-ul nu mai e bun pe backend, dar
  deschide video-ul 10 minute. Mai bine: secret separat pentru viziune si fara `?token=` in log.

## Blocarea automata a atacatorilor
Santinela (`app/santinela.py`) nu doar vede atacurile, ci si raspunde:
- **Blocare pe loc**: o tentativa clara de atac blocheaza adresa din prima cerere: traversare de foldere (`../`), injectie, cai de scanare (`/.env`, `/wp-admin`), rute interne si scanare de porturi.
- **Puncte doar pentru semnale nesigure** (blocare la **10 puncte in 10 minute**): PIN-uri gresite dupa blocare si SSH esuat = 2, rafale de cereri si unelte tip curl/python-requests = 3.
- **Spam**: peste 40 de scrieri pe minut, aceeasi ruta de peste 20 de ori pe minut, 10 raspunsuri 429 pe minut sau 10 conexiuni WebSocket refuzate pe minut blocheaza adresa.
- **Durata creste la recidiva**: 15 minute, apoi 1 ora, apoi 24 de ore.
- **Ce inseamna „blocata”**: orice cerere primeste 403 inainte sa ajunga la aplicatie, iar WebSocket-ul se inchide (4403). Cu `BLOCARE_FIREWALL=1` adresa intra si in `ufw` (`sudo -n ufw insert 1 deny from <ip>`), deci nu mai ajunge nici la SSH sau la alte porturi. Adresa se valideaza inainte, iar in sudoers se permite doar `ufw`.
- **Ce NU se blocheaza**: Pi-ul si display-ul (adresa locala) si refuzurile obisnuite (token expirat, buton fara drept): un telefon cu sesiunea expirata trimite multe 401 si nu e un atac.
- **Alte aparari**: corp de cerere peste 1 MB de la retea e refuzat (413); adminul vede lista blocarilor in Administratie → Paza si poate deblocha o adresa; blocarea apare ca eveniment critic (si in jurnalul de alerte).
- **Limite**: blocarile stau in memorie (o repornire a serviciului le uita, dar firewall-ul le pastreaza daca e pornit); un atacator care schimba adresa IP o ia de la capat; DDoS-ul volumetric nu se opreste pe un Raspberry Pi (e treaba retelei).

## Comenzi vocale si Tailscale (raspunsuri pentru juriu)
- **Comenzile vocale** (optionale) folosesc microfonul **telefonului**: sunetul merge prin VPN-ul Tailscale pe WebSocket-ul `/voce` (doar dupa PIN) si e recunoscut cu Vosk pe Pi, local (model de ~45 MB, fara internet dupa descarcare). Nu se salveaza si nu ajunge la niciun serviciu extern. Gramatica e inchisa (doar cateva fraze), „ajutor” cere doua rostiri, iar usa si electrovalva de gaz nu se pot comanda cu vocea. Pi-ul nu are microfon.
- **Tailscale nu e „cloud” pentru date.** E o retea privata (WireGuard) intre telefon si Pi, criptata cap-la-cap. Serverele Tailscale doar ajuta cele doua dispozitive sa se gaseasca; datele casei nu trec prin ele. Formularea de folosit: „datele nu ies din casa; Tailscale doar leaga telefonul de Pi”.

## Limite (spuse onest)

- Cat timp stick-ul e bagat, cheia e in memoria Pi-ului: cine are control complet asupra Pi-ului pornit (root)
  poate citi datele. Stick-ul protejeaza Pi-ul oprit, furat sau cu cardul SD scos.
- Telefonul vede pe ecran ce ii aratam (starea casei); o captura de ecran nu se poate impiedica dintr-o pagina web.
- Serviciul de viziune (`viziune/`): cu `FETE_LOCAL=1` (cum ruleaza acum pe Pi, dupa `deploy/README.md`) tine
  fetele in `viziune/date/fete.enc`, cu o cheie de pe card, si ignora lista backend-ului, deci stick-ul **nu** le
  blocheaza. Cu `FETE_LOCAL=0`, fetele vin doar de la backend, stau doar in RAM si se blocheaza odata cu stick-ul.

## De facut in alte parti

| Cine | Ce |
|---|---|
| Ana (`interfata/`) | mesajul `securitate` pe WebSocket → lacat pe ecran; raspunsul 423 cu `cod: "date_blocate"` si 403 pe telefon → mesaj clar, nu pagina goala; pe telefon, ascunse paginile Persoane (detalii), Jurnal, Remindere, camera |
| Sebi (`viziune/`) | pe Pi `FETE_LOCAL=0` (fetele vin de la backend, doar in RAM) si stergerea `viziune/date/fete.enc`; inrolarea fetelor prin backend (`POST /locatari/{id}/fata`) |
| Paul (`arduino/`) | nimic obligatoriu: EEPROM-ul are doar jurnalul de curent (fara date personale); pagina ESP are parola |
