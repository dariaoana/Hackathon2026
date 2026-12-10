// Sfaturi pentru familie (pagina Persoane, doar locatar fara acces redus si admin): cum ajuti
// persoana, dupa categoriile din profil (CATEGORII). Sunt sfaturi generale, nu recomandari medicale.
export type FelSfat =
  | 'miscare' | 'aer_liber' | 'siguranta' | 'grija' | 'comunicare'
  | 'alimentatie' | 'odihna' | 'minte' | 'casa' | 'sprijin';

export interface Sfat { fel: FelSfat; text: string }

export const SFATURI: Record<string, Sfat[]> = {
  varstnic: [
    { fel: 'aer_liber', text: 'O plimbare de 20-30 de minute pe zi, la lumina zilei, in ritmul lui.' },
    { fel: 'alimentatie', text: 'Un pahar cu apa mereu la vedere: la varsta inaintata setea se simte mai greu si deshidratarea vine usor.' },
    { fel: 'minte', text: 'Rebus, carti, sah sau jocurile din Divertisment: cateva minute pe zi tin mintea activa.' },
    { fel: 'odihna', text: 'Somn la ore fixe; o lumina slaba pe hol noaptea, pentru drumurile la baie.' },
    { fel: 'casa', text: 'Puneti remindere pentru pastile, masa si apa: ecranul il anunta la ora potrivita.' },
    { fel: 'sprijin', text: 'Sunati sau treceti zilnic pe la el si intrebati-l de amintiri: se simte ascultat si util.' },
  ],
  imobilizat: [
    { fel: 'grija', text: 'Schimbati-i pozitia in pat la cel mult 2 ore, ca sa nu apara escare.' },
    { fel: 'miscare', text: 'Miscari usoare ale bratelor si picioarelor (le faceti dumneavoastra), 10 minute de doua ori pe zi.' },
    { fel: 'siguranta', text: 'Verificati zilnic pielea la calcaie, coate si spate: o zona rosie se trateaza din timp.' },
    { fel: 'alimentatie', text: 'Mancare usor de inghitit si apa des, cu paiul; ridicati capul patului cand mananca.' },
    { fel: 'casa', text: 'Lasati butonul SOS si telefonul la indemana lui; senzorul de pat anunta daca ceva nu e in regula.' },
    { fel: 'sprijin', text: 'Aduceti lumea la el: vizite scurte, muzica preferata, fereastra deschisa spre gradina.' },
  ],
  copil: [
    { fel: 'siguranta', text: 'Prize protejate, detergentii si medicamentele sus, aragazul nesupravegheat oprit.' },
    { fel: 'aer_liber', text: 'Cel putin o ora de joaca afara in fiecare zi.' },
    { fel: 'odihna', text: 'Program de somn la aceleasi ore, fara ecrane cu o ora inainte de culcare.' },
    { fel: 'alimentatie', text: 'Fructe taiate la vedere in locul dulciurilor; apa in loc de suc.' },
    { fel: 'minte', text: 'Jocurile de memorie si culori din Divertisment, jucate impreuna, nu singur.' },
    { fel: 'comunicare', text: 'Invatati-l butonul SOS si numarul 112 si spuneti-i cand sa le foloseasca.' },
  ],
  mobilitate_redusa: [
    { fel: 'miscare', text: 'Exercitii de echilibru: ridicari pe varfuri tinandu-se de spatarul unui scaun, 2 serii de 10 pe zi.' },
    { fel: 'aer_liber', text: 'Plimbari scurte afara, pe teren drept, cu baston sau cadru si cu cineva alaturi.' },
    { fel: 'siguranta', text: 'Scoateti covoarele care aluneca, puneti bare de sprijin in baie si lumina de noapte pe hol.' },
    { fel: 'miscare', text: 'Ridicari de pe scaun fara maini (sau cu ajutor), de 5-10 ori: intaresc picioarele pentru mers.' },
    { fel: 'casa', text: 'Luminile si ventilatorul se pornesc din ecran sau de pe telefon, fara sa se ridice.' },
    { fel: 'grija', text: 'Pantofi inchisi cu talpa antiderapanta si scaun cu manere in dus.' },
  ],
  astm: [
    { fel: 'grija', text: 'Inhalatorul de criza mereu la indemana; verificati data de expirare.' },
    { fel: 'siguranta', text: 'Aerisiti zilnic, fara fum de tigara sau parfumuri puternice in casa.' },
    { fel: 'aer_liber', text: 'Plimbari usoare, dar nu in zilele cu mult polen sau aer poluat.' },
    { fel: 'casa', text: 'Senzorul de aer din casa arata cand e nevoie de aerisire: porniti ventilatorul din ecran.' },
    { fel: 'odihna', text: 'Lenjeria spalata saptamanal la 60 de grade, fara plusuri si covoare groase in dormitor.' },
    { fel: 'miscare', text: 'Exercitii de respiratie: inspira pe nas 4 secunde, expira prin buze stranse 6 secunde, 5 minute pe zi.' },
  ],
  cardiac: [
    { fel: 'aer_liber', text: 'Mers usor 20-30 de minute pe zi, fara eforturi bruste sau urcat scari in graba.' },
    { fel: 'grija', text: 'Medicamentele la aceeasi ora in fiecare zi: puneti un reminder.' },
    { fel: 'siguranta', text: 'Durere in piept, sufocare sau ameteala puternica: sunati imediat la 112.' },
    { fel: 'alimentatie', text: 'Mai putina sare si grasimi prajite; mai mult peste, legume si cereale integrale.' },
    { fel: 'odihna', text: 'Pauze scurte peste zi si somn de 7-8 ore; picioarele umflate seara se spun medicului.' },
    { fel: 'sprijin', text: 'Stresul il oboseste: o zi linistita, fara vesti proaste date in graba.' },
  ],
  hipertensiune: [
    { fel: 'miscare', text: 'Mers alert 30 de minute pe zi, 5 zile pe saptamana.' },
    { fel: 'alimentatie', text: 'Mai putina sare (si in paine, mezeluri, branza); mai multe legume si fructe.' },
    { fel: 'siguranta', text: 'Pastilele de tensiune nu se opresc brusc, chiar daca se simte bine.' },
    { fel: 'grija', text: 'Masurati tensiunea la aceeasi ora, dupa 5 minute de stat jos, si notati valorile pentru medic.' },
    { fel: 'odihna', text: 'Cafeaua dupa-amiaza si somnul putin ridica tensiunea: culcare la ore fixe.' },
    { fel: 'casa', text: 'Un reminder dimineata pentru pastila si unul seara pentru masurat tensiunea.' },
  ],
  deficiente_auz: [
    { fel: 'comunicare', text: 'Vorbiti fata in fata, rar si clar, fara sa strigati; lumina sa va cada pe fata.' },
    { fel: 'siguranta', text: 'Alertele casei clipesc si luminile; verificati bateriile aparatului auditiv.' },
    { fel: 'comunicare', text: 'Lucrurile importante trimiteti-le si in scris, in Chat.' },
    { fel: 'casa', text: 'Soneria de la usa apare si pe ecran, cu imaginea camerei: nu depinde de auz.' },
    { fel: 'sprijin', text: 'Nu vorbiti despre el de fata cu el; includeti-l in discutie, chiar daca dureaza mai mult.' },
    { fel: 'grija', text: 'Control la ORL o data pe an si curatarea aparatului auditiv cum arata medicul.' },
  ],
  dementa: [
    { fel: 'grija', text: 'Aceeasi rutina in fiecare zi (masa, plimbare, somn); reminderele il ajuta sa se orienteze.' },
    { fel: 'aer_liber', text: 'Plimbari insotite pe trasee cunoscute, la aceeasi ora.' },
    { fel: 'siguranta', text: 'Lasati pornite alertele de gaz si de usa; etichete cu poze pe usile camerelor.' },
    { fel: 'minte', text: 'Muzica din tinerete, albume cu fotografii de familie, sortat nasturi sau impaturit rufe.' },
    { fel: 'comunicare', text: 'Propozitii scurte, o singura intrebare odata; nu-l contraziceti, schimbati subiectul cu blandete.' },
    { fel: 'odihna', text: 'Seara lumina calda si liniste; agitatia de dupa-amiaza scade cu o activitate calma.' },
  ],
  autism: [
    { fel: 'grija', text: 'Program predictibil: aceleasi ore pentru masa si somn; anuntati din timp orice schimbare (reminderele ajuta).' },
    { fel: 'comunicare', text: 'Propozitii scurte, clare, cu o singura cerere odata; lasati timp de raspuns, fara a repeta intrebarea.' },
    { fel: 'casa', text: 'Reduceti zgomotul si luminile puternice; modul calm din Accesibilitate opreste clipirile si sunetele.' },
    { fel: 'sprijin', text: 'Panoul „Spune” cu imagini il ajuta sa ceara ce are nevoie fara a vorbi, daca asa e mai usor.' },
    { fel: 'minte', text: 'Un colt linistit si activitati preferate; evitati aglomeratia si surprizele.' },
  ],
  mut: [
    { fel: 'comunicare', text: 'Panoul „Spune” din aplicatie: apasa o imagine si telefonul rosteste fraza; invatati-l impreuna.' },
    { fel: 'siguranta', text: 'Aratati gestul cu mana ridicata: camera il vede si cheama ajutorul chiar daca nu poate striga.' },
    { fel: 'sprijin', text: 'Pastrati contactul vizual si dati-i timp sa se exprime; nu completati voi propozitiile.' },
    { fel: 'casa', text: 'Un cartonas cu pictograme (apa, baie, durere) langa pat, pentru cand telefonul nu e la indemana.' },
  ],
  orb: [
    { fel: 'siguranta', text: 'Nu mutati mobila sau obiectele fara sa-i spuneti; usile ori deschise de tot, ori inchise.' },
    { fel: 'comunicare', text: 'Spuneti cine sunteti cand intrati in camera; ghidati-l oferindu-i bratul.' },
    { fel: 'casa', text: 'Porniti citirea cu voce din Accesibilitate: alertele si mesajele i se citesc.' },
    { fel: 'alimentatie', text: 'Descrieti farfuria ca pe un ceas: "cartofii la ora 3, carnea la ora 9".' },
    { fel: 'aer_liber', text: 'Plimbari pe trasee cunoscute, cu bastonul alb; spuneti-i despre treptele si bordurile de pe drum.' },
    { fel: 'minte', text: 'Carti audio, radioul din Divertisment si emisiuni pe care le pot discuta impreuna.' },
  ],
  scaun_rotile: [
    { fel: 'miscare', text: 'Exercitii pentru brate si umeri cu doua sticle de apa de 0,5 L, 10 minute pe zi.' },
    { fel: 'grija', text: 'Sa-si mute greutatea de pe sezut la 15-30 de minute; perna antiescara pe scaun.' },
    { fel: 'aer_liber', text: 'Iesiri in parc pe alei accesibile; verificati franele si presiunea rotilor.' },
    { fel: 'siguranta', text: 'Lasati 90 cm liberi intre mobile, fara praguri; intrerupatoarele si lucrurile des folosite la inaltimea mainii.' },
    { fel: 'casa', text: 'Usa, luminile si ventilatorul se comanda din ecran, fara sa se ridice din scaun.' },
    { fel: 'sprijin', text: 'Vorbiti cu el la nivelul ochilor (asezati-va) si intrebati inainte sa-i impingeti scaunul.' },
  ],
  amputat: [
    { fel: 'miscare', text: 'Exercitiile de intindere si intarire aratate de kinetoterapeut, zilnic.' },
    { fel: 'grija', text: 'Verificati pielea bontului in fiecare seara si curatati mansonul protezei.' },
    { fel: 'aer_liber', text: 'Plimbari scurte cu proteza, cu distanta crescuta treptat de la o zi la alta.' },
    { fel: 'siguranta', text: 'Noaptea, carja sau scaunul langa pat si lumina aprinsa: proteza de obicei nu se poarta in somn.' },
    { fel: 'alimentatie', text: 'Greutatea constanta ajuta proteza sa se potriveasca: mese regulate, fara diete bruste.' },
    { fel: 'sprijin', text: 'Durerea "fantoma" e reala si se spune medicului; incurajati-l fara sa-l grabiti.' },
  ],
};

export const NUME_FEL: Record<FelSfat, string> = {
  miscare: 'Exercitii', aer_liber: 'Aer liber', siguranta: 'Siguranta', grija: 'Ingrijire', comunicare: 'Comunicare',
  alimentatie: 'Alimentatie', odihna: 'Odihna', minte: 'Minte activa', casa: 'Casa inteligenta', sprijin: 'Sprijin',
};
