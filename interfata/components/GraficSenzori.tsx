'use client';

// Un singur grafic pentru toti senzorii camerei (ultima ora). Unitatile sunt diferite (°C, %, valori
// brute de la MQ), asa ca fiecare serie are domeniul ei fix: temperatura 10-35 °C, umiditatea 0-100 %,
// iar gazul, CO-ul si aerul de la 0 la 1,5 x pragul de alarma, deci pragul cade pe aceeasi linie
// ("PRAG", la 2/3 din inaltime). Asa inaltimea spune cat de aproape de pericol e fiecare senzor, iar
// zgomotul mic ramane mic. Fiecare serie e o linie in trepte, in stil pixel. Legenda de dedesubt arata valoarea de acum a fiecarui senzor si
// permite ascunderea unei serii. SVG cu viewBox fix: nu iese niciodata din chenar.
import { useState } from 'react';
import type { Punct } from '@/lib/tipuri';

export type CheieSerie = Exclude<keyof Punct, 't'>;
export interface Serie { cheie: CheieSerie; nume: string; culoare: string; unitate?: string; acum?: number | string }

/** Domeniul fiecarui senzor pe grafic. Pragurile (algoritm/config.py): gaz 300, CO 250, aer 350. */
const DOMENIU: Record<CheieSerie, [number, number]> = {
  temp: [10, 35], h: [0, 100], gaz: [0, 450], co: [0, 375], aer: [0, 525],
};
const PRAG_Y = 1 / 3;   // 1,5 x prag in varf -> pragul la o treime de sus

const L = 300, H = 96, SUS = 6, JOS = 6;     // unitati viewBox
const PUNCTE = 40;                           // cel mult atatea trepte pe ora (o treapta ~ 1,5 min)

/** Valorile seriei, mediate in cel mult PUNCTE grupe. */
function grupeaza(istoric: Punct[], k: CheieSerie): number[] {
  const v = istoric.map((p) => p[k]).filter((x): x is number => x !== undefined);
  if (v.length <= PUNCTE) return v;
  return Array.from({ length: PUNCTE }, (_, i) => {
    const b = v.slice(Math.floor((i * v.length) / PUNCTE), Math.floor(((i + 1) * v.length) / PUNCTE));
    return b.reduce((a, c) => a + c, 0) / b.length;
  });
}

/** Drumul in trepte: orizontal pe fiecare valoare, apoi vertical spre urmatoarea (ca pe un ecran cu pixeli). */
function drum(v: number[], k: CheieSerie): string {
  const [min, max] = DOMENIU[k];
  const y = (x: number) => SUS + (1 - Math.max(0, Math.min(1, (x - min) / (max - min)))) * (H - SUS - JOS);
  const pas = L / v.length;
  return v.map((x, i) => `${i === 0 ? `M0 ${y(x).toFixed(1)}` : `V${y(x).toFixed(1)}`} H${((i + 1) * pas).toFixed(1)}`).join(' ');
}

export default function GraficSenzori({ istoric, serii }: { istoric: Punct[]; serii: Serie[] }) {
  const [ascunse, setAscunse] = useState<Set<CheieSerie>>(new Set());
  const date = serii.map((s) => ({ ...s, v: grupeaza(istoric, s.cheie) }));
  const destule = date.some((s) => s.v.length >= 2);
  const comuta = (k: CheieSerie) => setAscunse((a) => { const n = new Set(a); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="bg-fond/70 p-3 ring-1 ring-scris/[.05]">
      <div className="flex items-center justify-between">
        <span className="pixel whitespace-nowrap text-[10px] text-estompat">ULTIMA ORA</span>
        <span className="pixel flex items-center gap-1.5 text-[10px] text-estompat/70"><i className="h-px w-3 border-t border-dashed border-accent" />PRAG</span>
      </div>
      <div className="relative mt-2 h-24 w-full overflow-hidden">
        {!destule ? (
          <p className="pixel grid h-full place-items-center text-[10px] text-estompat">SE ADUNA DATE...</p>
        ) : (
          <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none" className="h-full w-full" aria-label="Graficul senzorilor din ultima ora">
            {/* grila: patru linii orizontale, punctate */}
            {[0.5, 0.75].map((f) => (
              <line key={f} x1="0" x2={L} y1={H * f} y2={H * f} style={{ stroke: 'var(--c-scris)' }} strokeOpacity=".08" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
            ))}
            {/* pragul de alarma (gaz, CO, aer): aceeasi linie pentru toate */}
            {serii.some((s) => s.cheie === 'gaz' || s.cheie === 'co' || s.cheie === 'aer') && (
              <line x1="0" x2={L} y1={SUS + PRAG_Y * (H - SUS - JOS)} y2={SUS + PRAG_Y * (H - SUS - JOS)} style={{ stroke: 'var(--c-accent)' }} strokeOpacity=".5" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
            )}
            {date.filter((s) => s.v.length >= 2 && !ascunse.has(s.cheie)).map((s) => (
              <path key={s.cheie} d={drum(s.v, s.cheie)} fill="none" style={{ stroke: s.culoare }} strokeWidth="2" strokeLinejoin="miter" vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
        )}
      </div>
      {/* legenda: valoarea de acum; atingere = ascunde / arata seria */}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {serii.map((s) => {
          const ascunsa = ascunse.has(s.cheie);
          return (
            <button key={s.cheie} type="button" onClick={() => comuta(s.cheie)} aria-pressed={!ascunsa}
              className={`flex min-h-8 items-center gap-1.5 bg-panou px-2 text-[11px] ring-1 ring-scris/10 transition-opacity ${ascunsa ? 'opacity-40' : ''}`}>
              <i className="h-2.5 w-2.5 shrink-0" style={{ background: s.culoare }} />
              <span className="text-estompat">{s.nume}</span>
              <b className="cifre text-scris">{s.acum ?? '–'}{s.acum !== undefined && s.unitate ? s.unitate : ''}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}
