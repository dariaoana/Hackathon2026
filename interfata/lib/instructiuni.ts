// Ce trebuie sa faca oamenii, in functie de pericol (ecranul de urgenta).
const INSTRUCTIUNI: Record<string, string[]> = {
  gaz: ['Nu aprindeti lumina si nu folositi foc.', 'Deschideti geamurile.', 'Iesiti din casa si sunati la 112.'],
  co: ['Deschideti geamurile.', 'Iesiti imediat din camera.', 'Sunati la 112 daca aveti ameteli sau dureri de cap.'],
  flacara: ['Iesiti din casa.', 'Nu folositi apa pe aparate electrice.', 'Sunati la 112.'],
  incendiu: ['Iesiti din casa, aplecat, sub fum.', 'Inchideti usile in urma voastra.', 'Sunati la 112.'],
  apa: ['Inchideti robinetul principal.', 'Nu atingeti prizele din zona udata.', 'Anuntati administratorul.'],
  cadere: ['Verificati persoana din camera.', 'Nu o ridicati daca acuza dureri.', 'Sunati la 112 daca nu raspunde.'],
  ajutor: ['Persoana de contact a fost anuntata.', 'Ramaneti pe loc daca puteti.', 'Sunati la 112 pentru urgente medicale.'],
  cartela_necunoscuta: ['Cineva a incercat sa deschida usa cu o cartela necunoscuta.', 'Verificati cine e la usa (camera sau vizor).', 'Apasati "Sunt bine" daca stiti cine e.'],
  cititor_blocat: ['Cititorul de cartele e blocat 2 minute dupa mai multe incercari.', 'Verificati cine e la usa.', 'Sunati la 112 daca va simtiti in pericol.'],
  senzor: ['Casa nu e monitorizata complet in aceasta camera.', 'Verificati cablul senzorului.', 'Anuntati administratorul.'],
};

const ALIAS: Record<string, string> = {
  inactivitate_baie: 'cadere', inactivitate: 'cadere', pat_gol_noapte: 'cadere', pat_fara_miscare: 'cadere',
  senzor_defect: 'senzor', camera_offline: 'senzor', senzori_offline: 'senzor',
};

export function instructiuni(regula: string): string[] {
  return INSTRUCTIUNI[ALIAS[regula] ?? regula] ?? ['Verificati camera semnalata.', 'Sunati la 112 daca e nevoie.'];
}

export const TITLU: Record<string, string> = {
  gaz: 'Gaz detectat', co: 'Monoxid de carbon', flacara: 'Flacara detectata', incendiu: 'Incendiu',
  apa: 'Apa pe podea', inactivitate_baie: 'Posibila cadere', inactivitate: 'Fara miscare',
  pat_gol_noapte: 'Pat gol noaptea', pat_fara_miscare: 'Fara miscare in pat', ajutor: 'Cerere de ajutor',
  senzori_offline: 'Senzori offline', senzor_defect: 'Senzor defect', camera_offline: 'Camera nu raporteaza',
  pana_curent: 'Pana de curent', baterie_critica: 'Baterie critica', usa_fara_adult: 'Usa deschisa',
  usa_deschisa: 'Usa deschisa', iesire_noapte: 'Iesire din casa noaptea', copil_singur_bucatarie: 'Copil singur in bucatarie',
  cartela_necunoscuta: 'Cartela necunoscuta la usa', cititor_blocat: 'Cititor de cartele blocat',
  temperatura: 'Temperatura', umiditate: 'Umiditate', aer: 'Calitatea aerului', rutina: 'Abatere de la rutina',
};
