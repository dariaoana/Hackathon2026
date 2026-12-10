# Securitatea datelor: cheia fizică, criptarea, telefonul

> **Pentru:** toată echipa și prezentarea la juriu. Codul e în `backend/app/seif.py`, `backend/app/stick.py`,
> `backend/app/db.py` și `backend/app/main.py`. Contractul pentru interfață: `docs/api.md`.

## Pe scurt

1. **Toate datele personale sunt criptate pe Raspberry Pi**: nume, profiluri de risc, vârste, date medicale,
   contacte, fețe, citirile senzorilor, alertele, jurnalul de acces, penele de curent, reminderele (medicamente),
   modelul rutinei (la ce ore e cineva acasă, cât stă fiecare în baie), PIN-urile (o copie criptată, ca
   adminul să le poată vedea pe ecranul casei; la conectare se verifică hash-ul Argon2).
2. **Cheia de citire stă pe un stick USB** (cheia fizică). Fără stick, nimeni (nici backend-ul) nu poate citi datele.
3. **Fără stick, casa protejează mai departe**: alarmele de gaz / fum / CO, căderea, SOS-ul, luminile, ușa și
   PIN-ul merg. Ce se întâmplă se scrie criptat și se poate citi când revine stick-ul.
4. **Totul e local**: nicio cheie și nicio dată nu pleacă din casă. Nu există cloud.
5. **Telefonul vede doar starea casei și poate apăsa butoane** (lumini, ușă, ventilator, SOS). Datele personale
   se văd doar pe ecranul din casă.

## Cum funcționează cheia fizică

```
  Raspberry Pi (card SD)                     Stick USB
  ─────────────────────                      ─────────
  CHEIE_PUBLICA  (doar criptează)            casa-sigura.cheie
  SECRET_PI      (deschide fișierul stick)     = cheia PRIVATĂ a casei,
  casa.db        (tot criptat)                   criptată cu SECRET_PI
                                                 și legată de seria stick-ului
```

- Casa are o pereche de chei **X25519**. Cheia publică e pe Pi: cu ea backend-ul poate doar să **scrie**.
  Cheia privată e doar pe stick: fără ea nu se poate **citi**.
- Datele se criptează cu **AES-256-GCM**. Cheia de date e aleasă la întâmplare la fiecare pornire și la fiecare
  scoatere a stick-ului, și se păstrează în baza de date „învelită” cu cheia publică (ECIES: X25519 + HKDF-SHA256
  + AES-256-GCM).
- Fiecare valoare e legată de locul ei (`locatari.date_medicale`, `alerte.mesaj`...): o valoare criptată mutată
  în altă coloană nu se mai decriptează. Lanțul de hash-uri al jurnalului de acces se verifică peste textul în clar,
  deci o intrare copiată peste alta se vede.
- Fișierul de pe stick e criptat cu `SECRET_PI` (din `.env`-ul Pi-ului) și legat de **numărul de serie USB** al
  stick-ului. Deci:

| Cine are... | Poate citi datele? |
|---|---|
| doar cardul SD al Pi-ului (baza de date + `.env`) | ❌ lipsește cheia privată |
| doar stick-ul | ❌ lipsește `SECRET_PI` |
| fișierul copiat pe alt stick + cardul SD | ❌ altă serie |
| Pi-ul cu stick-ul original | ✅ |

- Backend-ul caută stick-ul la fiecare 2 secunde (Raspberry Pi OS îl montează în `/media/<utilizator>/<eticheta>/`).
  Stick scos → cheile de citire sunt șterse din memorie imediat, ecranul arată lacătul, recunoașterea facială se
  oprește (viziunea primește lista goală de fețe). Stick băgat → totul revine singur. Fiecare introducere,
  scoatere sau stick greșit apare în jurnalul de acces.
- Se mai păstrează în clar doar ce nu spune nimic despre persoană și trebuie căutat fără cheie: id-uri, timpi,
  rolul (pentru drepturi), numele camerei pentru citiri, nivelul alertei și hash-urile PIN-urilor (Argon2) și
  ale cartelelor (HMAC).
- SQLite are `secure_delete`: ce se șterge (dreptul de a fi uitat) e suprascris pe disc.

## Fără stick: ce merge și ce nu

| Merge | Nu merge (423 „Datele sunt criptate”) |
|---|---|
| alarma de gaz / fum / CO (Arduino, local, oricum) | datele medicale, contactele |
| alertele noi pe ecran și pe telefon, voce, ventilator | istoricul senzorilor |
| SOS, lumini, ușa, ventilatorul, PIN-ul, cartela | jurnalul de acces, reminderele |
| scrierea criptată a citirilor, alertelor, jurnalului | adăugarea / ștergerea persoanelor, înrolarea fețelor |
| | recunoașterea facială (fețele nu se pot decripta) |

Fără stick la pornire, motorul de reguli folosește **profilul general** pentru fiecare persoană (alarmele de
cameră și căderea merg); profilurile personale (vârstnic, astm...) se încarcă imediat ce e băgat stick-ul.

## Telefonul (prin Tailscale)

Tailscale e un VPN între telefon și Pi: nu există porturi deschise în router. Pe lângă asta, backend-ul tratează
orice cerere care nu vine direct de pe ecranul casei ca „telefon”, la fiecare cerere, indiferent de token:

- **vede**: planul casei, temperaturile, gazul, alertele, cine e acasă și în ce cameră, starea ușii;
- **poate**: aprinde / stinge lumini, deschide ușa, porni ventilatorul, confirma alerte, SOS;
- **nu poate**: vedea date medicale, profiluri, vârste, contacte, istoric, jurnal, remindere, poze, video;
  adăuga / șterge persoane; înrola fețe sau cartele;
- tot ce primește are `Cache-Control: no-store` (nimic nu rămâne salvat pe telefon), iar pe WebSocket îi ajung
  doar mesajele de stare (fără fețe, video, recunoaștere).

Am reparat și o problemă: prin `tailscale serve`, cererile telefonului ajung la backend de la 127.0.0.1, iar
`POST /auth/dispozitiv` (tokenul ecranului) verifica doar adresa. Acum verifică și antetele de proxy.

## Conectarea pe telefon: PIN sau amprentă

Pe telefon te poți conecta cu PIN-ul casei sau cu amprenta (butonul „Intra cu amprenta”, doar dacă telefonul
are senzor și pagina e deschisă pe adresa https Tailscale). Amprenta e verificată de server, nu doar de telefon:

- telefonul semnează o provocare unică a casei cu o cheie pe care o deblochează doar amprenta (WebAuthn);
  casa are doar cheia publică (înregistrată o dată, din QR-ul de pe ecranul casei);
- se cere verificarea biometrică (UV), nu doar „telefon deblocat”; pagina falsă (alt site), alt telefon,
  semnătura refolosită sau falsificată sunt refuzate; 5 eșecuri -> 2 minute blocat;
- după amprentă, sesiunea e exact ca la PIN: 15 minute, aceleași drepturi, aceleași reguli de telefon,
  în jurnalul de acces cu „LOGIN AMPRENTĂ (telefon)”;
- o amprentă folosită pentru conectare nu deschide ușa (și invers): provocările sunt separate.

Teste: `backend/tests/test_amprenta.py` (telefon simulat cu o cheie P-256).

## Instalarea pe Raspberry Pi

```bash
cd ~/casa/backend && source .venv/bin/activate
python scripts/genereaza_chei.py                         # adaugă SECRET_PI în .env (o singură dată)
lsblk                                                    # stick-ul: de ex. /media/fourtrace/CHEIE
python scripts/creeaza_stick.py /media/fourtrace/CHEIE   # cheia casei + CHEIE_PUBLICA în .env + PAROLA DE RECUPERARE
python scripts/creeaza_stick.py /media/fourtrace/REZERVA --rezerva   # cu ambele stick-uri introduse
sudo systemctl restart casa-backend
```

- Datele existente se criptează **singure** la prima pornire (nu trebuie stick-ul pentru asta). Datele vechi
  criptate cu Fernet se mută la noul format dacă `FERNET_KEY` e încă în `.env`; după prima pornire, rândul
  `FERNET_KEY` se poate șterge.
- `creeaza_stick.py` afișează **o singură dată** parola de recuperare (20 de semne, ex. `K7QM2-XRT9P-LDW4H-Z6NVB`).
  Se scrie pe hârtie și se ține în alt loc decât stick-ul. Fără stick, fără stick de rezervă și fără parolă,
  datele se pierd.
- Stick-ul de rezervă rămâne recomandat: parola e pentru urgențe, stick-ul e pentru fiecare zi.
- Pe laptop, fără stick adevărat: `python scripts/creeaza_stick.py data/stick_test --fara-serie` și în `.env`
  `STICK_CAUTA=data/stick_test/casa-sigura.cheie`.

## Stick pierdut: parola de recuperare și pagina Administrație

Contul de admin vede în bara de jos fila **Administrație**. Ea merge **doar pe ecranul din casă**:
de pe telefon, chiar cu contul de admin, toate rutele `/admin/*` dau 403. Adminul intră cu PIN-ul și
fără stick, pentru că rolul și hash-ul PIN-ului nu sunt criptate.

1. **Stick pierdut**: Administrație → parola de recuperare → **Deschide datele**. Datele se deschid
   **pentru 30 de minute**, apoi se blochează singure.
2. **Cheie nouă**: se scrie `CHEIE NOUA` pentru confirmare. Casa primește o pereche nouă de chei. Toate
   cheile de date se reînvelesc cu ea într-o singură tranzacție, iar datele rămân. **Stick-ul pierdut și
   parola veche nu mai deschid nimic.** Pe ecran apare o parolă de recuperare nouă.
3. **Scrie cheia pe stick**: se introduce un stick nou. Pagina arată stick-urile montate (doar folderele
   în care caută paza, niciodată o cale aleasă de client). Cheia se scrie legată de seria stick-ului.
4. Tot pe această pagină: **Blochează datele acum** și **Parolă de recuperare nouă** (dacă a văzut-o altcineva).
   Blocate din buton, datele rămân blocate chiar dacă cheia stă mereu în Pi (pe cardul SD sau un stick lăsat
   acolo); se redeschid cu **Redeschide cu cheia**, cu stick-ul scos și pus la loc sau cu parola de recuperare.

Cum e făcută:
- Parola are 100 de biți (20 de semne din 32, fără `0/O/1/I`). Cheia privată stă în tabelul `meta`,
  criptată cu AES-256-GCM, cu o cheie derivată din parolă prin **Argon2id** (64 MB, 3 treceri, ~0,5 s
  pe Pi). Cu baza de date furată, ghicirea e imposibilă în practică. Parola nu se salvează nicăieri.
- Pe ecran: **5 parole greșite → 15 minute de blocare** pentru toată casa. Fiecare încercare apare în jurnal.
- După o „cheie nouă”, cheia publică actuală stă tot în `meta`, iar `.env` păstrează cheia veche.
  Ea e semnată cu HMAC (`JWT_SECRET`). Cine poate scrie în fișierul bazei nu își poate pune cheia lui
  ca să primească datele noi: backend-ul refuză să pornească.
- Rotirea golește jurnalul WAL (`wal_checkpoint(TRUNCATE)`) și folosește `secure_delete`, deci învelirile
  vechi nu rămân în fișiere. **O copie de siguranță a bazei făcută înainte de rotire se poate citi însă
  cu stick-ul vechi.** Ștergeți copiile vechi după o „cheie nouă”.
- Toate acțiunile apar în jurnalul de acces: `PAROLA RECUPERARE`, `STICK RECUPERARE`, `STICK EXPIRAT`,
  `CHEIE NOUA`, `SCRIE CHEIA PE STICK`, `BLOCHEAZA DATELE`.
- Pe laptop, fără stick adevărat: `STICK_FARA_SERIE=1` în `.env` permite scrierea într-un folder obișnuit.

## Testul de intruziune (10 decembrie 2026)

Am atacat o copie a casei pornită local (backend, Arduino fals, puntea :3000, stick de test), în 42 de
scenarii. Prima rundă a găsit 9 probleme. Toate sunt reparate, iar runda a doua: **0 din 42**.
Atacurile reparate au teste în `backend/tests/test_api.py` (secțiunea „atacuri găsite la testul de intruziune”).

| # | Atac | Găsit | Reparat |
|---|---|---|---|
| 1 | Token-ul video al punții (`sub:"ecran"`, `rol:"admin"`, același secret JWT) folosit pe backend | **admin complet**: citit jurnalul, creat cont de admin. Token-ul ajunge în URL-ul viziunii, deci în loguri | backend-ul acceptă doar `sub` = id de locatar existent sau `afisaj` cu rolul `afisaj` |
| 2 | Backend-ul pe Pi pornit cu `--host 0.0.0.0` | API deschis pe Wi-Fi, HTTP necriptat: PIN-uri și token-uri interceptabile | serviciile ascultă pe `127.0.0.1`; telefonul vine prin Tailscale (criptat) |
| 3 | Puntea :3000 pe `0.0.0.0` | pagina și `/acces/*` deschise oricui e pe Wi-Fi | ascultă pe `127.0.0.1` (`ASCULTA` pentru altceva) |
| 4 | `X-Forwarded-For` falsificat la amprentă | blocarea după 5 eșecuri și regula „ușa doar de acasă” se ocoleau | se crede doar ultima adresă, pusă de proxy-ul local |
| 5 | Pagină străină deschisă în browserul Pi-ului | citea live WebSocket-ul casei, fără token (CSWSH) | drepturile ecranului cer și `Origin` al casei (localhost) |
| 6 | Token al unui cont șters | mergea până la expirare (15 min) | la fiecare cerere: contul există și are același rol |
| 7 | `/docs`, `/openapi.json` de pe telefon | harta tuturor celor 30 de rute | doar pe ecranul casei |
| 8 | Electrovalva de gaz (releul 4) de pe telefon | se putea comanda de la distanță | doar de pe ecranul din casă |
| 9 | Pagina de amprentă cu numele criptate | înrolarea era stricată de criptare (bug) | puntea cere numele backend-ului (`GET /intern/locatari`, cu cheia internă) |
| - | Nume și mesaje de alertă în `journalctl` | `log.warning(... mesaj)` | logurile au doar id, nivel, cameră, regulă |

Au rezistat de la început: token `alg=none`, secret JWT ghicit, token expirat sau cu rolul modificat, IDOR
(datele medicale ale altcuiva), locatar care își face cont de admin, toate rutele de date de pe telefon cu
trucuri de cale (`/API/`, `//`, `%31`, `/./`, `HEAD`...), token de display furat folosit pe telefon, WebSocket fără
token, SQL injection, injecție de comenzi pe serial (`\n`, `\r`, `;`, cifre Unicode), path traversal, forță brută
pe PIN (5/minut, blocare pe fiecare telefon), SOS fals, evenimente false de la viziune, baza de date furată
(nimic în clar, nici în WAL), baza + `.env` fără stick, stick fără Pi, stick scos (423 în 2 s), CORS, antete.

**Rămâne de știut:**
- Cine are un telefon din contul Tailscale al casei ȘI un PIN poate apăsa butoanele (inclusiv ușa). PIN-ul de
  4 cifre rezistă la ~1 400 de încercări pe zi pe telefon: pentru admin, PIN de 6 cifre.
- Viziunea scrie URL-urile cu token în log (Sebi): după repararea #1, token-ul nu mai e bun pe backend, dar
  deschide video-ul 10 minute. Mai bine: secret separat pentru viziune și fără `?token=` în log.

## Limite (spuse onest)

- Cât timp stick-ul e băgat, cheia e în memoria Pi-ului: cine are control complet asupra Pi-ului pornit (root)
  poate citi datele. Stick-ul protejează Pi-ul oprit, furat sau cu cardul SD scos.
- Telefonul vede pe ecran ce îi arătăm (starea casei); o captură de ecran nu se poate împiedica dintr-o pagină web.
- Serviciul de viziune (`viziune/`): cu `FETE_LOCAL=1` (cum rulează acum pe Pi, după `deploy/README.md`) ține
  fețele în `viziune/date/fete.enc`, cu o cheie de pe card, și ignoră lista backend-ului, deci stick-ul **nu** le
  blochează. Cu `FETE_LOCAL=0`, fețele vin doar de la backend, stau doar în RAM și se blochează odată cu stick-ul.

## De făcut în alte părți

| Cine | Ce |
|---|---|
| Ana (`interfata/`) | mesajul `securitate` pe WebSocket → lacăt pe ecran; răspunsul 423 cu `cod: "date_blocate"` și 403 pe telefon → mesaj clar, nu pagină goală; pe telefon, ascunse paginile Persoane (detalii), Jurnal, Remindere, camera |
| Sebi (`viziune/`) | pe Pi `FETE_LOCAL=0` (fețele vin de la backend, doar în RAM) și ștergerea `viziune/date/fete.enc`; înrolarea fețelor prin backend (`POST /locatari/{id}/fata`) |
| Paul (`arduino/`) | nimic obligatoriu: EEPROM-ul are doar jurnalul de curent (fără date personale); pagina ESP are parolă |
