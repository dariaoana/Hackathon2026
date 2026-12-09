// Jurnalul de acces ca lant de hash-uri: fiecare intrare contine hash-ul celei anterioare,
// deci o intrare modificata sau stearsa strica tot lantul de dupa ea.
import type { IntrareJurnal } from './tipuri';

const GENEZA = '0'.repeat(64);

async function sha256(text: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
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
