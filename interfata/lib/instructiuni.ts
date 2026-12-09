// Ce trebuie să facă oamenii, în funcție de pericol (ecranul de urgență).
const INSTRUCTIUNI: Record<string, string[]> = {
  gaz: ['Nu aprindeți lumina și nu folosiți foc.', 'Deschideți geamurile.', 'Ieșiți din casă și sunați la 112.'],
  co: ['Deschideți geamurile.', 'Ieșiți imediat din cameră.', 'Sunați la 112 dacă aveți amețeli sau dureri de cap.'],
  flacara: ['Ieșiți din casă.', 'Nu folosiți apă pe aparate electrice.', 'Sunați la 112.'],
  incendiu: ['Ieșiți din casă, aplecat, sub fum.', 'Închideți ușile în urma voastră.', 'Sunați la 112.'],
  apa: ['Închideți robinetul principal.', 'Nu atingeți prizele din zona udată.', 'Anunțați administratorul.'],
  cadere: ['Verificați persoana din cameră.', 'Nu o ridicați dacă acuză dureri.', 'Sunați la 112 dacă nu răspunde.'],
  ajutor: ['Persoana de contact a fost anunțată.', 'Rămâneți pe loc dacă puteți.', 'Sunați la 112 pentru urgențe medicale.'],
  senzor: ['Casa nu e monitorizată complet în această cameră.', 'Verificați cablul senzorului.', 'Anunțați administratorul.'],
};

const ALIAS: Record<string, string> = {
  inactivitate_baie: 'cadere', inactivitate: 'cadere', pat_gol_noapte: 'cadere', pat_fara_miscare: 'cadere',
  senzor_defect: 'senzor', camera_offline: 'senzor', senzori_offline: 'senzor',
};

export function instructiuni(regula: string): string[] {
  return INSTRUCTIUNI[ALIAS[regula] ?? regula] ?? ['Verificați camera semnalată.', 'Sunați la 112 dacă e nevoie.'];
}

export const TITLU: Record<string, string> = {
  gaz: 'Gaz detectat', co: 'Monoxid de carbon', flacara: 'Flacără detectată', incendiu: 'Incendiu',
  apa: 'Apă pe podea', inactivitate_baie: 'Posibilă cădere', inactivitate: 'Fără mișcare',
  pat_gol_noapte: 'Pat gol noaptea', ajutor: 'Cerere de ajutor', senzori_offline: 'Senzori offline',
  senzor_defect: 'Senzor defect', pana_curent: 'Pană de curent', usa_fara_adult: 'Ușă deschisă',
  iesire_noapte: 'Ieșire din casă noaptea', copil_singur_bucatarie: 'Copil singur în bucătărie',
};
