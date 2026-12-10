// Ce reguli aplica sistemul pentru fiecare categorie (oglinda lui algoritm/profiluri.py).
// Folosit de butonul "?" din pagina Persoane. La o schimbare in algoritm, actualizati si aici.

export interface RegulaCategorie { categorie: string; reguli: string[] }

/** Valorile pentru orice persoana, inainte de categorii. */
export const PRAGURI_BAZA = [
  'Temperatura: 18–30 °C. Umiditatea: 30–70 %.',
  'Gaz, CO si flacara: alerta imediat; ventilatorul porneste singur.',
  'O urgenta neconfirmata (buton „Sunt bine”) ajunge la contactul de urgenta dupa 2 minute.',
];

export const PRAGURI_CATEGORII: RegulaCategorie[] = [
  { categorie: 'varstnic', reguli: ['Temperatura 20–27 °C', 'Fara miscare in casa ziua: 60 min', 'Iesire din casa noaptea: atentie'] },
  { categorie: 'imobilizat', reguli: ['Pat gol noaptea: urgenta', 'Fara miscare in pat ziua: 2 ore (repozitionare)'] },
  { categorie: 'copil', reguli: ['Singur in bucatarie: peste 1 min', 'Usa se deschide fara un adult acasa: urgenta'] },
  { categorie: 'mobilitate_redusa', reguli: ['Fara miscare in baie: 15 min'] },
  { categorie: 'astm', reguli: ['Praguri de gaz cu 30 % mai sensibile', 'Umiditate 40–60 %', 'Ventilatorul porneste la aer prost'] },
  { categorie: 'cardiac', reguli: ['Fara miscare ziua: 30 min', 'Fara miscare in baie: 20 min', 'Temperatura maxima 27 °C'] },
  { categorie: 'deficiente_auz', reguli: ['Alertele fac luminile sa clipeasca si ecranul sa palpaie'] },
  { categorie: 'dementa', reguli: ['Iesire din casa noaptea: urgenta', 'Usa deschisa peste 2 min: alerta'] },
  { categorie: 'orb', reguli: ['Praguri de gaz cu 20 % mai sensibile', 'Usa deschisa peste 5 min', 'Fara miscare in baie: 30 min', 'Iesire noaptea: atentie'] },
  { categorie: 'scaun_rotile', reguli: ['Fara miscare in baie: 10 min', 'Fara miscare ziua: 2 ore'] },
  { categorie: 'amputat', reguli: ['Fara miscare in baie: 10 min', 'Fara miscare ziua: 90 min', 'Iesire noaptea: atentie'] },
  { categorie: 'hipertensiune', reguli: ['Fara miscare in baie: 8 min (risc de lesin)', 'Fara miscare ziua: 45 min', 'Temperatura maxima 27 °C', 'Iesire noaptea: atentie'] },
];

export const PRAGURI_ADAPTIVE = [
  'Pragurile sunt valori de pornire. Dupa cel putin 10 observatii, sistemul invata cat sta de obicei fiecare persoana (baie, pauze de zi) si ajusteaza pragul.',
  'Pragul invatat ramane intre 0,5× si 1,5× valoarea din profil: siguranta nu dispare.',
  'Un episod care a dat alerta neconfirmata nu se invata (o cadere nu devine „normala”).',
  'Cand mai multe categorii se aplica aceleiasi persoane, castiga regula cea mai stricta.',
];

/** Pagina din site-ul prezentarii cu explicatia completa (NEXT_PUBLIC_URL_PRAGURI, fixat la build).
 *  Daca lipseste, butonul „?” arata doar explicatia din aplicatie, fara QR. */
export const URL_PRAGURI = process.env.NEXT_PUBLIC_URL_PRAGURI ?? '';
