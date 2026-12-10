// Pauza dintre doua comutari ale aceleiasi lumini: aprinsul/stinsul repetat, foarte repede, arde
// becurile si releele. Aceeasi pauza o tine si backend-ul (PAUZA_LUMINA_S, raspunde 429) si
// simulatorul; aici e ca butonul sa se blocheze vizibil, cu secundele ramase, pe toate ecranele:
// orice schimbare venita pe WebSocket (de pe alt telefon, de pe ecranul casei) porneste pauza.
import type { CameraId } from './tipuri';

export const PAUZA_LUMINA_MS = 3000;

/** Lumina: o camera sau "toata" (releul 2, luminile intregii case). */
export type CheieLumina = CameraId | 'toata';

const ultima = new Map<CheieLumina, number>();

export function marcheazaComutare(c: CheieLumina, acum = Date.now()) {
  ultima.set(c, acum);
}

/** Cat mai trebuie asteptat (ms) pana se poate comuta din nou lumina; 0 = acum. */
export function pauzaRamasa(c: CheieLumina, acum = Date.now()): number {
  return Math.max(0, (ultima.get(c) ?? -Infinity) + PAUZA_LUMINA_MS - acum);
}

/** Cheia luminii dintr-o comanda (LUMINA:BAIE:ON -> baie, RELEU:2:ON -> toata), sau null. */
export function luminaDinComanda(cmd: string): CheieLumina | null {
  const l = /^LUMINA:([A-Z]+):(ON|OFF)$/.exec(cmd);
  if (l) return l[1].toLowerCase() as CameraId;
  return /^RELEU:2:/.test(cmd) ? 'toata' : null;
}
