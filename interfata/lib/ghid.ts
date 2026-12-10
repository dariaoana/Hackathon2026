// Ghidul se adapteaza persoanei: nu arata nimanui ce nu e pentru el/ea (ca sa nu se simta dat deoparte).
//   dementa / Alzheimer  -> „Ghid”: cine sunt si unde sunt, ziua mea, „Sunt bine”, panoul „Spune” nu
//   autism, nu vorbeste  -> „Spune”: doar panoul de pictograme care vorbesc (fara restul)
//   doua sau mai multe   -> combinatia sectiunilor ambelor (titlul „Ghid”)
//   alte persoane        -> fara aceasta pagina in meniu
//   necunoscut (fara PIN / date blocate) -> varianta completa, ca sa nu lipseasca cand e nevoie
import { useMemo } from 'react';
import { useCasa } from './casa';

export interface ProfilGhid {
  /** Pagina apare in meniu. */
  vizibil: boolean;
  /** Eticheta din meniu si titlul paginii. */
  titlu: string;
  /** „Cine sunt si unde sunt”, „Ziua mea”, „Sunt bine”. */
  orientare: boolean;
  /** Panoul de pictograme care vorbesc. */
  spune: boolean;
  /** Autism fara a fi mut(a): propozitii scurte, fara surprize; se adauga comenzile vocale de mai jos. */
  vocale: boolean;
}

export const GHID_COMPLET: ProfilGhid = { vizibil: true, titlu: 'Ghid', orientare: true, spune: true, vocale: false };

/** `categorii` = null: nu stim (nu e conectat sau datele sunt blocate). */
export function profilGhid(categorii: string[] | null): ProfilGhid {
  if (categorii === null) return GHID_COMPLET;
  const dementa = categorii.includes('dementa');
  const mut = categorii.includes('mut');
  const autism = categorii.includes('autism');
  const comunicare = mut || autism;
  if (!dementa && !comunicare) return { vizibil: false, titlu: 'Ghid', orientare: false, spune: false, vocale: false };
  return {
    vizibil: true,
    titlu: dementa ? 'Ghid' : 'Spune',
    orientare: dementa,
    spune: comunicare,
    vocale: autism && !mut,
  };
}

export function useProfilGhid(): ProfilGhid {
  const { sesiune, locatari } = useCasa();
  return useMemo(() => {
    const eu = sesiune?.id != null ? locatari.find((l) => l.id === sesiune.id) : undefined;
    const blocat = eu && 'date_blocate' in eu;
    return profilGhid(eu && !blocat ? eu.categorii : null);
  }, [sesiune?.id, locatari]);
}
