// Chat intre persoana de acasa si apartinatori (docs/api.md, "Chat"). Catalogul e acelasi ca in
// backend/app/mesaje.py: backend-ul accepta doar aceste id-uri. Persoana de acasa (ecranul fara PIN,
// cont cu acces redus, modul simplu) are doar raspunsuri rapide; apartinatorii pot si scrie.
import type { Sesiune } from './tipuri';

export type Parte = 'persoana' | 'apartinator';

export interface MesajChat {
  nr: number;
  de: Parte;
  id: string;          // id din catalog sau "liber" (scris de mana)
  text: string;
  nume: string | null; // null = ecranul casei fara PIN
  timp: number;        // secunde Unix
}

export interface Raspuns { id: string; text: string; ton?: 'urgent' | 'bine' }

export const CATALOG: Record<Parte, Raspuns[]> = {
  persoana: [
    { id: 'ajutor', text: 'Am nevoie de ajutor', ton: 'urgent' },
    { id: 'doare', text: 'Ma doare', ton: 'urgent' },
    { id: 'bine', text: 'Sunt bine', ton: 'bine' },
    { id: 'vino', text: 'Vino la mine' },
    { id: 'suna', text: 'Suna-ma' },
    { id: 'mancare', text: 'Mi-e foame sau sete' },
    { id: 'baie', text: 'Trebuie sa merg la baie' },
    { id: 'da', text: 'Da' },
    { id: 'nu', text: 'Nu' },
    { id: 'multumesc', text: 'Multumesc' },
  ],
  apartinator: [
    { id: 'vin', text: 'Vin acum' },
    { id: 'te_sun', text: 'Te sun acum' },
    { id: 'stai', text: 'Ramai pe loc, vin imediat' },
    { id: '112', text: 'Am sunat la 112', ton: 'urgent' },
    { id: 'esti_bine', text: 'Esti bine?' },
    { id: 'medicamente', text: 'Ai luat medicamentele?' },
    { id: 'apa', text: 'Bea un pahar cu apa' },
    { id: 'respira', text: 'Respira adanc, esti in siguranta' },
    { id: 'ok', text: 'Am vazut, multumesc' },
  ],
};

export const MAX_TEXT = 300;
export const PICTOGRAME: Record<string, string> = {
  ajutor: '🆘', doare: '🤕', bine: '👍', vino: '🙋', suna: '📞', mancare: '🍽️', baie: '🚻', da: '✅', nu: '❌', multumesc: '🙏',
};

/** Partea din chat a celui care foloseste ecranul acum (null = telefon fara PIN sau vizitator). */
export function parteaMea(sesiune: Sesiune | null, peEcran: boolean, simplu: boolean): Parte | null {
  if (!sesiune) return peEcran ? 'persoana' : null;
  if (sesiune.rol === 'vizitator') return null;
  if (sesiune.accesRedus || (simplu && sesiune.rol !== 'admin')) return 'persoana';
  return 'apartinator';
}

export function mesajChat(m: Record<string, unknown>): MesajChat | null {
  if (typeof m.nr !== 'number' || typeof m.text !== 'string') return null;
  return {
    nr: m.nr, de: m.de === 'apartinator' ? 'apartinator' : 'persoana', id: String(m.id ?? 'liber'), text: m.text,
    nume: typeof m.nume === 'string' ? m.nume : null, timp: typeof m.timp === 'number' ? m.timp : Date.now() / 1000,
  };
}
