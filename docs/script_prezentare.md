# Prezentare: ce aborda fiecare

Nu e text de invatat. Fiecare vede in mare ce a facut si ce are de povestit, cu cuvintele lui.
Cam 30-40 de secunde pe persoana. Detaliile sunt in `docs/intrebari_juriu.md`, pentru intrebari.

Ordinea: Daria (deschidere) → Paul → Stefan → Sebi → Ana → Daria (backend si incheiere).

---

## Daria: deschidere
- Ce e proiectul: o casa inteligenta pentru persoane vulnerabile (varsta, dizabilitati, recuperare) care locuiesc singure.
- Ideea: casa stie cine locuieste in ea, ce e pericol pentru fiecare, si anunta familia.
- Nimic din casa nu pleaca in cloud.

## Paul: Arduino
- Senzorii: gaz, fum, CO, temperatura, miscare.
- Alarma locala pe Arduino: merge si daca pica Pi-ul sau curentul.
- Baterie si jurnal de evenimente.
- Comunicarea cu Pi-ul prin cablu serial.

## Stefan: algoritmul
- Profiluri de risc: fiecare persoana are alte limite.
- Reguli de alerta adaptate profilului (baie, temperatura, lipsa de miscare).
- Urmarirea persoanelor prin casa.

## Sebi: viziunea
- Camera de la intrare: recunoasterea fetei si soneria.
- Detectarea caderii si gestul de mana ridicata pentru ajutor.
- Confidentialitate: fara poze salvate, doar amprenta numerica criptata.

## Ana: interfata
- Ecranul de 7" din casa si aplicatia de pe telefon.
- Alerte greu de ratat, remindere, SOS.
- Accesibilitate: fiecare isi adapteaza ecranul.
- Pagina de prezentare cu cod QR.

## Daria: backend si incheiere
- Serverul de pe Pi, care leaga Arduino, camera, algoritmul, ecranul si telefonul.
- Securitate: date criptate, cheia pe stick USB, acces doar prin retea privata, blocare automata a atacurilor.
- Incheiere: o casa care vegheaza, intelege fiecare om si pastreaza totul acasa.
