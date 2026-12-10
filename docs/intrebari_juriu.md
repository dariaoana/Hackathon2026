# Intrebari probabile ale juriului – raspunsuri pregatite (3.17)

Regula: raspunde cine a lucrat la partea respectiva. Limitarile se spun onest.

---

**„Ce se intampla daca pica Raspberry Pi-ul?”** *(Persoana 1)*
Alarmele de gaz, CO si flacara ruleaza direct pe Arduino: buzzer, LED rosu si ventilator, fara Pi.
Daca Pi-ul nu mai trimite HEARTBEAT 15 s, Arduino aprinde LED-ul galben si ramane in modul autonom.
Pi-ul are watchdog hardware si servicii systemd care repornesc automat. Daca pica Arduino-ul, Pi-ul observa
in 10 s si da alerta „SENZORI OFFLINE” (urgenta), iar toate camerele devin gri. Nu exista un punct unic de esec pentru siguranta fizica.

**„Cum protejati datele?”** *(Persoana 2)*
Totul ramane local. Datele medicale, contactele si embedding-urile fetelor sunt criptate la nivel de camp (Fernet/AES).
Cheia sta separat de date: daca se fura cardul SD, datele sensibile sunt ilizibile. Folosim HTTPS/WSS local,
acces remote doar prin Tailscale (WireGuard) si zero porturi deschise. PIN-ul e stocat ca hash Argon2.
Avem roluri (admin/locatar/vizitator) si un jurnal de acces cu lant de hash-uri.
Motorul de reguli nici nu vede diagnosticul, ci doar categoria („astm”), iar notificarea de pe telefon nu contine nume sau diagnostic.

**„Ce se intampla cu mai multe persoane in casa?”** *(Persoanele 3 si 4)*
Fiecare persoana are profilul ei. Intr-o camera cu mai multe persoane se aplica regula cea mai stricta dintre ele.
Pentru pericole (gaz, CO) se aplica profilul celui mai vulnerabil din casa, pentru ca gazul se raspandeste.
Limitarea: tracking-ul e precis cu o persoana. Cu mai multe depindem de recunoasterea faciala la trecerea prin camera,
iar fara ea motorul nu „ghiceste” cine e unde. Solutia reala: o camera sau un senzor mmWave in fiecare incapere, ori bratari BLE.

**„Se poate pacali recunoasterea cu o poza?”** *(Persoana 4)*
Cerem miscarea capului intre cadre (liveness simplu). Pentru datele medicale si administrare cerem fata + PIN.
Recunoasterea singura nu deschide nimic sensibil. Onest: liveness-ul nostru e simplu. Un produs real ar folosi camera de adancime sau IR activ.

**„De unde vin pragurile? De ce 15 minute in baie?”** *(Persoana 3)*
Din ghiduri: OMS pentru temperatura si CO, studiul BMJ 2008 despre „long lie” la persoanele care nu se pot ridica singure dupa o cadere,
ghidul EPUAP/NPIAP 2019 pentru repozitionarea persoanelor imobilizate, Alzheimer's Association pentru ratacire.
Sunt in `docs/surse.txt`. Sunt valori prudente, configurabile per persoana, iar sistemul nu este un dispozitiv medical.

**„Cum evitati alarmele false?”** *(Persoana 3)*
O valoare trebuie sa depaseasca pragul in 3 citiri consecutive (6 s) si se considera rezolvata tot dupa 3 citiri normale,
ca sa nu „palpaie”. Exceptie: gazul, CO-ul si flacara, care alerteaza imediat, pentru ca acolo o alarma falsa costa putin, iar una ratata costa o viata.
Valorile imposibile (gaz 2000, 150°C) sunt tratate ca senzor defect, nu ca incendiu.
Noaptea, inactivitatea unei persoane vulnerabile nu e alarma: doarme.

**„Ce face scorul de risc?”** *(Persoana 3)*
Fiecare regula are puncte (gaz 80, cadere in baie 85, temperatura 25 etc.), inmultite cu ponderea de vulnerabilitate a persoanei (1,0-1,5).
0-30 inseamna info, 31-70 atentie, peste 70 urgenta. E inspirat de scorurile de avertizare timpurie din spitale (NEWS2).
Acelasi eveniment poate fi „atentie” pentru un adult sanatos si „urgenta” pentru Ion.

**„Ce se intampla daca un senzor se strica?”** *(Persoanele 1 si 3)*
Fail-safe: senzorul defect, deconectat sau „inghetat” da alerta, iar camera devine gri pe harta. Niciodata liniste.
Un senzor de gaz sau CO defect e tratat aproape ca o urgenta, pentru ca acea camera nu mai e protejata.

**„Ce se intampla daca cade internetul?”** *(Persoana 2)*
Totul merge local: buzzer, display, lumini. Doar notificarea pe telefon nu mai ajunge. Alertele nu depind de cloud.

**„Cat costa? Cum scalati?”** *(Persoana 3)*
Lista de piese e de aproximativ **[X]** lei, fara abonament. Pentru scalare: senzori certificati (EN 50291 pentru CO),
modul pe camera (ESP32 cu senzori prin WiFi securizat), integrare cu un dispecerat de teleasistenta, cu acordul persoanei.

**„Pot fi folosite datele impotriva persoanei / e supraveghere?”** *(Persoana 2)*
Nu exista video continuu. Se pastreaza doar un clip de 10 s la alerta, criptat si sters dupa 24 h.
Consimtamantul explicit se da la inregistrare. Butonul „Sterge toate datele mele” elimina profilul, embedding-ul
si starea din motorul de reguli (dreptul de a fi uitat, art. 17 GDPR).

**„Ce ati face diferit cu mai mult timp?”** *(oricine)*
Escaladarea automata a severitatii cand situatia se agraveaza, invatarea rutinei activata dupa o saptamana de date
(e implementata, dar are nevoie de 7 zile de observatii), detectia caderii fara camera (radar mmWave), senzori certificati.
