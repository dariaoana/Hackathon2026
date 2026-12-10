// Jurnalul de acces ca lant de hash-uri: fiecare intrare contine hash-ul celei anterioare,
// deci o intrare modificata sau stearsa strica tot lantul de dupa ea.
import type { IntrareJurnal } from './tipuri';
import { sha256Js } from './sha256';

const GENEZA = '0'.repeat(64);

async function sha256(text: string): Promise<string> {
  const date = new TextEncoder().encode(text);
  // pe http simplu din retea (telefonul) crypto.subtle lipseste: acelasi SHA-256, calculat in JS
  const b = globalThis.crypto?.subtle ? new Uint8Array(await crypto.subtle.digest('SHA-256', date)) : sha256Js(date);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const continut = (e: Omit<IntrareJurnal, 'hash'>) => `${e.prev}|${e.id}|${e.timp}|${e.cine}|${e.ce}|${e.rezultat}`;

export async function adaugaIntrare(
  lant: IntrareJurnal[], cine: string, ce: string, rezultat: IntrareJurnal['rezultat'], timp = Date.now(),
): Promise<IntrareJurnal> {
  const ultima = lant[lant.length - 1];
  const e = { id: (ultima?.id ?? 0) + 1, timp, cine, ce, rezultat, prev: ultima?.hash ?? GENEZA };
  return { ...e, hash: await sha256(continut(e)) };
}

/** null = lant intact; altfel id-ul primei intrari compromise. */
export async function verificaLant(lant: IntrareJurnal[]): Promise<number | null> {
  let prev = GENEZA;
  for (const e of lant) {
    if (e.prev !== prev || e.hash !== (await sha256(continut(e)))) return e.id;
    prev = e.hash;
  }
  return null;
}
