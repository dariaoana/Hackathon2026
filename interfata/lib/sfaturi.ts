// Sfaturi pentru familie (pagina Persoane, doar locatar fara acces redus si admin): cum ajuti
// persoana, dupa categoriile din profil (CATEGORII). Sunt sfaturi generale, nu recomandari medicale.
export type FelSfat = 'miscare' | 'aer_liber' | 'siguranta' | 'grija' | 'comunicare';

export interface Sfat { fel: FelSfat; text: string }

export const SFATURI: Record<string, Sfat[]> = {
  varstnic: [
    { fel: 'aer_liber', text: 'O plimbare de 20-30 de minute pe zi, la lumina zilei, in ritmul lui.' },
    { fel: 'grija', text: 'Un pahar cu apa mereu la vedere: varstnicii nu simt setea si se deshidrateaza usor.' },
    { fel: 'comunicare', text: 'Sunati sau treceti zilnic pe la el: socializarea il tine activ si atent.' },
  ],
  imobilizat: [
    { fel: 'grija', text: 'Schimbati-i pozitia in pat la cel mult 2 ore, ca sa nu apara escare.' },
    { fel: 'miscare', text: 'Miscari usoare ale bratelor si picioarelor (le faceti dumneavoastra), 10 minute de doua ori pe zi.' },
    { fel: 'siguranta', text: 'Verificati zilnic pielea la calcaie, coate si spate: o zona rosie se trateaza din timp.' },
  ],
  copil: [
    { fel: 'siguranta', text: 'Prize protejate, detergentii si medicamentele sus, aragazul nesupravegheat oprit.' },
    { fel: 'aer_liber', text: 'Cel putin o ora de joaca afara in fiecare zi.' },
    { fel: 'grija', text: 'Program de somn la aceleasi ore; reminderele il pot ajuta.' },
  ],
  mobilitate_redusa: [
    { fel: 'miscare', text: 'Exercitii de echilibru: ridicari pe varfuri tinandu-se de spatarul unui scaun, 2 serii de 10 pe zi.' },
    { fel: 'aer_liber', text: 'Plimbari scurte afara, pe teren drept, cu baston sau cadru si cu cineva alaturi.' },
    { fel: 'siguranta', text: 'Scoateti covoarele care aluneca, puneti bare de sprijin in baie si lumina de noapte pe hol.' },
  ],
  astm: [
    { fel: 'grija', text: 'Inhalatorul de criza mereu la indemana; verificati data de expirare.' },
    { fel: 'siguranta', text: 'Aerisiti zilnic, fara fum de tigara sau parfumuri puternice in casa.' },
    { fel: 'aer_liber', text: 'Plimbari usoare, dar nu in zilele cu mult polen sau aer poluat.' },
  ],
  cardiac: [
    { fel: 'aer_liber', text: 'Mers usor 20-30 de minute pe zi, fara eforturi bruste sau urcat scari in graba.' },
    { fel: 'grija', text: 'Medicamentele la aceeasi ora in fiecare zi: puneti un reminder.' },
    { fel: 'siguranta', text: 'Durere in piept, sufocare sau ameteala puternica: sunati imediat la 112.' },
  ],
  hipertensiune: [
    { fel: 'miscare', text: 'Mers alert 30 de minute pe zi, 5 zile pe saptamana.' },
    { fel: 'grija', text: 'Mai putina sare; masurati tensiunea la aceeasi ora si notati valorile pentru medic.' },
    { fel: 'siguranta', text: 'Pastilele de tensiune nu se opresc brusc, chiar daca se simte bine.' },
  ],
  deficiente_auz: [
    { fel: 'comunicare', text: 'Vorbiti fata in fata, rar si clar, fara sa strigati; lumina sa va cada pe fata.' },
    { fel: 'siguranta', text: 'Alertele casei clipesc si luminile; verificati bateriile aparatului auditiv.' },
    { fel: 'comunicare', text: 'Lucrurile importante trimiteti-le si in scris, in Chat.' },
  ],
  dementa: [
    { fel: 'grija', text: 'Aceeasi rutina in fiecare zi (masa, plimbare, somn); reminderele il ajuta sa se orienteze.' },
    { fel: 'aer_liber', text: 'Plimbari insotite pe trasee cunoscute; activitati simple: muzica veche, fotografii de familie.' },
    { fel: 'siguranta', text: 'Lasati pornite alertele de gaz si de usa; etichete cu poze pe usile camerelor.' },
  ],
  orb: [
    { fel: 'siguranta', text: 'Nu mutati mobila sau obiectele fara sa-i spuneti; usile ori deschise de tot, ori inchise.' },
    { fel: 'comunicare', text: 'Spuneti cine sunteti cand intrati in camera; ghidati-l oferindu-i bratul.' },
    { fel: 'grija', text: 'Porniti citirea cu voce din Accesibilitate: alertele si mesajele i se citesc.' },
  ],
  scaun_rotile: [
    { fel: 'miscare', text: 'Exercitii pentru brate si umeri cu doua sticle de apa de 0,5 L, 10 minute pe zi.' },
    { fel: 'grija', text: 'Sa-si mute greutatea de pe sezut la 15-30 de minute; perna antiescara pe scaun.' },
    { fel: 'aer_liber', text: 'Iesiri in parc pe alei accesibile; verificati franele si presiunea rotilor.' },
  ],
  amputat: [
    { fel: 'miscare', text: 'Exercitiile de intindere si intarire aratate de kinetoterapeut, zilnic.' },
    { fel: 'grija', text: 'Verificati pielea bontului in fiecare seara si curatati mansonul protezei.' },
    { fel: 'aer_liber', text: 'Plimbari scurte cu proteza, cu distanta crescuta treptat de la o zi la alta.' },
  ],
};

export const NUME_FEL: Record<FelSfat, string> = {
  miscare: 'Exercitii', aer_liber: 'Aer liber', siguranta: 'Siguranta', grija: 'Ingrijire', comunicare: 'Comunicare',
};
