# Întrebări probabile ale juriului – răspunsuri pregătite (3.17)

Regula: răspunde cine a lucrat la partea respectivă. Limitările se spun onest.

---

**„Ce se întâmplă dacă pică Raspberry Pi-ul?”** *(Persoana 1)*
Alarmele de gaz, CO și flacără rulează direct pe Arduino: buzzer, LED roșu și ventilator, fără Pi.
Dacă Pi-ul nu mai trimite HEARTBEAT 15 s, Arduino aprinde LED-ul galben și rămâne în modul autonom.
Pi-ul are watchdog hardware și servicii systemd care repornesc automat. Dacă pică Arduino-ul, Pi-ul observă
în 10 s și dă alerta „SENZORI OFFLINE” (urgență), iar toate camerele devin gri. Nu există un punct unic de eșec pentru siguranța fizică.

**„Cum protejați datele?”** *(Persoana 2)*
Totul rămâne local. Datele medicale, contactele și embedding-urile fețelor sunt criptate la nivel de câmp (Fernet/AES).
Cheia stă separat de date: dacă se fură cardul SD, datele sensibile sunt ilizibile. Folosim HTTPS/WSS local,
acces remote doar prin Tailscale (WireGuard) și zero porturi deschise. PIN-ul e stocat ca hash Argon2.
Avem roluri (admin/locatar/vizitator) și un jurnal de acces cu lanț de hash-uri.
Motorul de reguli nici nu vede diagnosticul, ci doar categoria („astm”), iar notificarea de pe telefon nu conține nume sau diagnostic.

**„Ce se întâmplă cu mai multe persoane în casă?”** *(Persoanele 3 și 4)*
Fiecare persoană are profilul ei. Într-o cameră cu mai multe persoane se aplică regula cea mai strictă dintre ele.
Pentru pericole (gaz, CO) se aplică profilul celui mai vulnerabil din casă, pentru că gazul se răspândește.
Limitarea: tracking-ul e precis cu o persoană. Cu mai multe depindem de recunoașterea facială la trecerea prin cameră,
iar fără ea motorul nu „ghicește” cine e unde. Soluția reală: o cameră sau un senzor mmWave în fiecare încăpere, ori brățări BLE.

**„Se poate păcăli recunoașterea cu o poză?”** *(Persoana 4)*
Cerem mișcarea capului între cadre (liveness simplu). Pentru datele medicale și administrare cerem față + PIN.
Recunoașterea singură nu deschide nimic sensibil. Onest: liveness-ul nostru e simplu. Un produs real ar folosi cameră de adâncime sau IR activ.

**„De unde vin pragurile? De ce 15 minute în baie?”** *(Persoana 3)*
Din ghiduri: OMS pentru temperatură și CO, studiul BMJ 2008 despre „long lie” la vârstnici,
ghidul EPUAP/NPIAP 2019 pentru repoziționarea persoanelor imobilizate, Alzheimer's Association pentru rătăcire.
Sunt în `docs/surse.txt`. Sunt valori prudente, configurabile per persoană, iar sistemul nu este un dispozitiv medical.

**„Cum evitați alarmele false?”** *(Persoana 3)*
O valoare trebuie să depășească pragul în 3 citiri consecutive (6 s) și se consideră rezolvată tot după 3 citiri normale,
ca să nu „pâlpâie”. Excepție: gazul, CO-ul și flacăra, care alertează imediat, pentru că acolo o alarmă falsă costă puțin, iar una ratată costă o viață.
Valorile imposibile (gaz 2000, 150°C) sunt tratate ca senzor defect, nu ca incendiu.
Noaptea, inactivitatea unui vârstnic nu e alarmă: doarme.

**„Ce face scorul de risc?”** *(Persoana 3)*
Fiecare regulă are puncte (gaz 80, cădere în baie 85, temperatură 25 etc.), înmulțite cu ponderea de vulnerabilitate a persoanei (1,0-1,5).
0-30 înseamnă info, 31-70 atenție, peste 70 urgență. E inspirat de scorurile de avertizare timpurie din spitale (NEWS2).
Același eveniment poate fi „atenție” pentru un adult sănătos și „urgență” pentru Ion.

**„Ce se întâmplă dacă un senzor se strică?”** *(Persoanele 1 și 3)*
Fail-safe: senzorul defect, deconectat sau „înghețat” dă alertă, iar camera devine gri pe hartă. Niciodată liniște.
Un senzor de gaz sau CO defect e tratat aproape ca o urgență, pentru că acea cameră nu mai e protejată.

**„Ce se întâmplă dacă cade internetul?”** *(Persoana 2)*
Totul merge local: buzzer, display, lumini. Doar notificarea pe telefon nu mai ajunge. Alertele nu depind de cloud.

**„Cât costă? Cum scalați?”** *(Persoana 3)*
Lista de piese e de aproximativ **[X]** lei, fără abonament. Pentru scalare: senzori certificați (EN 50291 pentru CO),
modul pe cameră (ESP32 cu senzori prin WiFi securizat), integrare cu un dispecerat de teleasistență, cu acordul persoanei.

**„Pot fi folosite datele împotriva persoanei / e supraveghere?”** *(Persoana 2)*
Nu există video continuu. Se păstrează doar un clip de 10 s la alertă, criptat și șters după 24 h.
Consimțământul explicit se dă la înregistrare. Butonul „Șterge toate datele mele” elimină profilul, embedding-ul
și starea din motorul de reguli (dreptul de a fi uitat, art. 17 GDPR).

**„Ce ați face diferit cu mai mult timp?”** *(oricine)*
Escaladarea automată a severității când situația se agravează, învățarea rutinei activată după o săptămână de date
(e implementată, dar are nevoie de 7 zile de observații), detecția căderii fără cameră (radar mmWave), senzori certificați.
