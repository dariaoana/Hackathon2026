// Remindere / to-do: starea fiecaruia si intelegerea textului dictat.
import type { Reminder, Repetare } from './tipuri';

export const zi = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

/** Momentul (ms) la care trebuie sa sune azi, sau null daca nu e pentru azi / nu are ora. */
export function momentAzi(r: Reminder, acum: number): number | null {
  if (!r.ora) return null;
  const azi = zi(acum);
  if (r.repetare === 'o_data' && r.data !== azi) return null;
  if (r.repetare === 'zilnic' && r.data > azi) return null;
  const [h, m] = r.ora.split(':').map(Number);
  const d = new Date(acum);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/** Bifat azi? (la "zilnic" bifa e valabila doar in ziua respectiva) */
export const facutAzi = (r: Reminder, acum: number) => r.facutLa !== null && zi(r.facutLa) === zi(acum);

/** Cu alarma (ecran mare + voce la ora stabilita)? Reminderele vechi, fara camp, au alarma. */
export const cuAlarma = (r: Reminder) => r.alarma !== false;
/** Durata pe calendar, in minute. */
export const durataMin = (r: Reminder) => (r.durata && r.durata > 0 ? r.durata : 30);
/** "08:00-08:30" (sau doar ora de inceput, fara ora: null). */
export function interval(r: Reminder): string | null {
  if (!r.ora) return null;
  const [h, m] = r.ora.split(':').map(Number);
  const sf = (h * 60 + m + durataMin(r)) % (24 * 60);
  return `${r.ora}-${hhmm(Math.floor(sf / 60), sf % 60)}`;
}
export const textDurata = (min: number) => (min < 60 ? `${min} min` : min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`);

/** Reminderele care trebuie afisate ACUM pe ecran mare (doar cele cu alarma). */
export function deSunat(lista: Reminder[], acum: number): Reminder[] {
  return lista.filter((r) => {
    if (!cuAlarma(r) || facutAzi(r, acum)) return false;
    if (r.amanatPana) return acum >= r.amanatPana;
    const t = momentAzi(r, acum);
    return t !== null && acum >= t && acum - t < 60 * 60_000; // cel mult o ora dupa
  });
}

export type StareReminder = { text: string; ton: 'ok' | 'atentie' | 'neutru' };

export function stareReminder(r: Reminder, acum: number): StareReminder {
  if (facutAzi(r, acum)) {
    const d = new Date(r.facutLa!);
    return { text: `Facut la ${hhmm(d.getHours(), d.getMinutes())}`, ton: 'ok' };
  }
  const t = momentAzi(r, acum);
  if (t === null) return { text: r.ora ? (r.data > zi(acum) ? 'Maine' : 'Programat') : 'De facut', ton: 'neutru' };
  return acum < t ? { text: 'Urmeaza', ton: 'neutru' } : { text: 'Nebifat', ton: 'atentie' };
}

/** Urmatorul reminder nebifat de azi (pentru panoul lateral si ecranul de veghe). */
export function urmatorul(lista: Reminder[], acum: number): Reminder | null {
  return lista
    .filter((r) => !facutAzi(r, acum) && (momentAzi(r, acum) ?? 0) >= acum)
    .sort((a, b) => (momentAzi(a, acum) ?? 0) - (momentAzi(b, acum) ?? 0))[0] ?? null;
}

// ------------------------------------------------------------ dictare
const NUMERE: Record<string, number> = {
  unu: 1, una: 1, doua: 2, doi: 2, trei: 3, patru: 4, cinci: 5, sase: 6, sapte: 7, opt: 8,
  noua: 9, zece: 10, unsprezece: 11, douasprezece: 12, doisprezece: 12,
};

export const faraDiacritice = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[ss]/g, 's').replace(/[tt]/g, 't');

export interface Dictat { text: string; ora: string | null; repetare: Repetare; data: string; pentru: string | null }

/**
 * "Aminteste-i lui Ion sa ia pastila la ora 8 seara in fiecare zi"
 *   -> { text: "Ia pastila", ora: "20:00", repetare: "zilnic", pentru: "Ion" }
 * Intelege: "la 8 si jumatate", "si un sfert", "fara un sfert", "maine", "peste 10 minute",
 * "la pranz", "dimineata", "seara", "dupa-amiaza", "in fiecare zi", "zilnic".
 */
export function intelegeDictare(brut: string, acum: number): Dictat {
  let s = ` ${faraDiacritice(brut.toLowerCase()).replace(/[.,!?]/g, ' ')} `.replace(/\s+/g, ' ');
  const scoate = (re: RegExp) => { const m = re.exec(s); if (m) s = s.replace(m[0], ' '); return m; };
  const nr = (x: string) => (/^\d+$/.test(x) ? Number(x) : NUMERE[x]);

  let data = zi(acum);
  let repetare: Repetare = 'o_data';
  if (scoate(/ (in fiecare zi|zilnic|in fiecare dimineata|in fiecare seara) /)) repetare = 'zilnic';
  if (scoate(/ maine /)) data = zi(acum + 86_400_000);

  let ora: string | null = null;
  const peste = scoate(/ peste (\d+|\w+) (minute|minut|ore|ora) /);
  if (peste) {
    const n = nr(peste[1]) ?? 0;
    const t = new Date(acum + n * (peste[2].startsWith('or') ? 3_600_000 : 60_000));
    ora = hhmm(t.getHours(), t.getMinutes());
    data = zi(t.getTime());
  } else if (scoate(/ (la )?pranz /)) {
    ora = '12:00';
  } else {
    const cuvinte = Object.keys(NUMERE).join('|');
    const m = scoate(new RegExp(` (la ora|la|ora) (\\d{1,2}|${cuvinte})(:(\\d{2}))?( si jumatate| si un sfert| fara un sfert)? `));
    const h0 = m ? nr(m[2]) : undefined;
    if (m && h0 !== undefined && h0 <= 24) {
      let h = h0, min = m[4] ? Number(m[4]) : 0;
      if (m[5] === ' si jumatate') min = 30;
      if (m[5] === ' si un sfert') min = 15;
      if (m[5] === ' fara un sfert') { h -= 1; min = 45; }
      if (scoate(/ (seara|dupa-amiaza|dupa amiaza|noaptea) /) && h < 12) h += 12;
      scoate(/ dimineata /);
      ora = hhmm((h + 24) % 24, min);
    }
  }
  if (!ora) {
    if (scoate(/ dimineata /)) ora = '08:00';
    else if (scoate(/ seara /)) ora = '20:00';
  }

  const p = scoate(/ (aminteste-i|aminteste i|adu-i aminte) (lui|Lui) (\w+) /) ?? scoate(/ lui (\w+) /);
  const pentru = p ? p[p.length - 1] : null;
  scoate(/ (aminteste-mi|aminteste-i|adu-mi aminte|aminteste) /);
  scoate(/ (sa|de sa) /);

  let text = s.trim().replace(/\s+/g, ' ');
  text = text.charAt(0).toUpperCase() + text.slice(1);
  return { text, ora, repetare, data, pentru: pentru ? pentru.charAt(0).toUpperCase() + pentru.slice(1) : null };
}
