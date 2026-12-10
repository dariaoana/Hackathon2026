'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

// Tema pixel: colturi drepte (globals.css), suprafete plate cu margine fina, etichete pe grila de
// pixeli, un patrat de culoarea temei in coltul cartonaselor. Butoane de minimum 48 px inaltime
// (degetul pe ecranul tactil). Animatii doar transform/opacity.
const BAZA_BUTON =
  'inline-flex min-h-12 items-center justify-center gap-2 px-5 py-2 text-sm font-semibold tracking-[-0.01em] transition-[transform,filter,background-color,box-shadow] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-50';

// plin, in culoarea temei; la apasare coboara un pixel, iar umbra dura de dedesubt dispare
export const btnPrimar =
  `${BAZA_BUTON} bg-primar text-pe-primar shadow-[0_3px_0_0_color-mix(in_srgb,var(--c-primar)_55%,#000)] hover:brightness-110 active:shadow-none`;
export const btnSecundar =
  `${BAZA_BUTON} bg-panou text-scris shadow-[var(--umbra-pastila)] hover:shadow-[0_0_0_1px_var(--c-primar)]`;
export const btnPericol =
  `${BAZA_BUTON} bg-accent text-pe-primar shadow-[0_3px_0_0_color-mix(in_srgb,var(--c-accent)_55%,#000)] hover:brightness-110 active:shadow-none`;
export const camp =
  'min-h-12 w-full select-text border border-scris/15 bg-panou px-4 text-sm text-scris placeholder:text-estompat/80 outline-none transition-colors focus:border-primar focus:shadow-[0_0_0_1px_var(--c-primar)]';

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div style={style} className={`colt-pixel border border-scris/10 bg-panou shadow-[var(--umbra-card)] ${className}`}>
      {children}
    </div>
  );
}

/** Eticheta-pastila de deasupra titlurilor ("• Alerte"), ca in sectiunile Paymark. */
export function Eticheta({ children, ton = 'primar' }: { children: ReactNode; ton?: 'primar' | 'accent' | 'atentie' }) {
  const culoare = { primar: 'text-primar bg-primar', accent: 'text-accent bg-accent', atentie: 'text-atentie-scris bg-atentie' }[ton];
  return (
    <span className="pixel inline-flex items-center gap-2 bg-panou px-2.5 py-1 text-[11px] text-estompat shadow-[var(--umbra-pastila)]" suppressHydrationWarning>
      <i className={`h-2 w-2 ${culoare.split(' ')[1]}`} />
      <span className={culoare.split(' ')[0]}>{children}</span>
    </span>
  );
}

export function Titlu({ eticheta, titlu, dreapta }: { eticheta: string; titlu: string; dreapta?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <Eticheta>{eticheta}</Eticheta>
        <h1 className="titlu-pagina mt-2">{titlu}</h1>
      </div>
      {dreapta}
    </div>
  );
}

export type Ton = 'neutru' | 'ok' | 'alerta' | 'atentie' | 'gri';

const PUNCT: Record<Ton, string> = {
  alerta: 'bg-accent animate-pulse', ok: 'bg-ok', atentie: 'bg-atentie', gri: 'bg-estompat/40', neutru: 'bg-secundar',
};

const faraAnimatii = () =>
  typeof window === 'undefined' || document.documentElement.hasAttribute('data-fara-animatii') ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Numar care "urca" pana la valoare (CountUp din Paymark). Fara animatii: direct valoarea.
 *  In stare tinem textul afisat, nu numarul: React redeseneaza doar cand se schimba ce se vede
 *  (23,4 -> 23,5 = o data sau de doua ori), nu la fiecare cadru al animatiei (pe Pi: ~25 pe secunda,
 *  aproape continuu, pentru ca media temperaturii se misca la fiecare mesaj de la senzori). */
export function Numar({ valoare, zecimale = 0 }: { valoare: number; zecimale?: number }) {
  const [afisat, setAfisat] = useState(() => valoare.toFixed(zecimale));
  const anterior = useRef<number | null>(null);
  useEffect(() => {
    const de = anterior.current ?? 0;
    anterior.current = valoare;
    if (faraAnimatii() || de === valoare) { setAfisat(valoare.toFixed(zecimale)); return; }
    const start = performance.now(), durata = 900;
    let cadru = 0;
    const pas = (t: number) => {
      const p = Math.min(1, (t - start) / durata);
      setAfisat((de + (valoare - de) * (1 - Math.pow(1 - p, 3))).toFixed(zecimale));   // incetineste la final
      if (p < 1) cadru = requestAnimationFrame(pas);
    };
    cadru = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(cadru);
  }, [valoare, zecimale]);
  return <>{afisat}</>;
}

export function StatCard({ label, valoare, zecimale, unitate, detaliu, ton = 'neutru', index = 0 }: {
  label: string; valoare: ReactNode; zecimale?: number; unitate?: string; detaliu?: ReactNode; ton?: Ton; index?: number;
}) {
  return (
    <Card className="ridica flex min-w-0 flex-col p-4 sm:p-5 [@media(max-height:540px)]:p-3" style={{ animationDelay: `${index * 70}ms` }}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-estompat">{label}</span>
        <span className={`h-2.5 w-2.5 shrink-0 ${PUNCT[ton]}`} />
      </div>
      <div className="mt-3 flex items-baseline gap-1 [@media(max-height:540px)]:mt-2">
        <span className="cifre text-[clamp(1.7rem,1.3rem+1.4vw,2.4rem)] leading-none [@media(max-height:540px)]:text-[1.65rem]">
          {typeof valoare === 'number' ? <Numar valoare={valoare} zecimale={zecimale} /> : valoare}
        </span>
        {unitate && <span className="text-sm text-estompat">{unitate}</span>}
      </div>
      {detaliu && <div className="mt-1.5 text-[11px] leading-snug text-estompat">{detaliu}</div>}
    </Card>
  );
}

export function Pill({ children, ton = 'neutru' }: { children: ReactNode; ton?: Ton }) {
  const stil = {
    neutru: 'bg-scris/[.07] text-estompat',
    ok: 'bg-ok/15 text-primar',
    alerta: 'bg-accent/15 text-accent',
    atentie: 'bg-atentie/25 text-atentie-scris',
    gri: 'bg-scris/[.05] text-estompat',
  }[ton];
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 text-[10.5px] font-semibold ${stil}`}>{children}</span>;
}

export function Toggle({ pornit, onClick, label, dezactivat }: { pornit: boolean; onClick?: () => void; label: string; dezactivat?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={pornit} aria-label={label} disabled={dezactivat} onClick={onClick}
      className="relative grid h-12 w-16 shrink-0 place-items-center disabled:opacity-40"
    >
      {/* pixel: pornit = sina mov cu patratul alb in dreapta; oprit = sina stinsa, patratul in stanga */}
      <span className={`relative h-7 w-12 transition-colors duration-200 ${pornit ? 'bg-primar' : 'bg-scris/15 shadow-[inset_0_0_0_1px_rgb(var(--c-grila)/.15)]'}`}>
        <span className={`absolute left-0 top-1 h-5 w-5 bg-white shadow-[0_1px_0_rgb(0_0_0/.25)] transition-transform duration-200 ease-[cubic-bezier(.3,1.4,.5,1)] ${pornit ? 'translate-x-[24px]' : 'translate-x-1'}`} />
      </span>
    </button>
  );
}

/** Banda care defileaza continuu (sirul de logo-uri din Paymark). Continutul se dubleaza ca sa nu se vada capatul. */
export function Defilare({ children, durata = 40, className = '' }: { children: ReactNode; durata?: number; className?: string }) {
  return (
    <div className={`defilare overflow-hidden ${className}`} style={{ '--durata': `${durata}s` } as CSSProperties} aria-hidden>
      <div className="flex w-max">
        <div className="flex shrink-0 items-center gap-3 pr-3">{children}</div>
        <div className="flex shrink-0 items-center gap-3 pr-3">{children}</div>
      </div>
    </div>
  );
}

/** Acordeon (FAQ-ul din Paymark) pe <details>: merge si fara JavaScript, si cu tastatura. */
export function Acordeon({ titlu, children, deschis }: { titlu: ReactNode; children: ReactNode; deschis?: boolean }) {
  return (
    <details className="acordeon group bg-fond/60 ring-1 ring-scris/[.08]" open={deschis}>
      <summary className="flex min-h-12 items-center justify-between gap-3 px-4 text-sm font-semibold">
        <span className="min-w-0">{titlu}</span>
        <span className="sageata grid h-7 w-7 shrink-0 place-items-center bg-primar text-base leading-none text-pe-primar">+</span>
      </summary>
      <div className="px-4 pb-4 text-sm text-estompat">{children}</div>
    </details>
  );
}

/** Cate bare are graficul mic: valorile se strang in atatea grupe (media fiecarei grupe). */
const BARE = 32;

/** Graficul mic din cartonase, in stil pixel: bare subtiri, fiecare cu un patrat plin in varf
 *  (ca graficele din tema). Elemente HTML simple, desenate o data: nimic animat. */
export function Sparkline({ valori, culoare, inaltime = 36 }: { valori: number[]; culoare: string; inaltime?: number }) {
  if (valori.length < 2) return <div style={{ height: inaltime }} className="pixel text-[10px] text-estompat">Se aduna date...</div>;
  const n = Math.min(BARE, valori.length);
  const grupe = Array.from({ length: n }, (_, i) => {
    const bucata = valori.slice(Math.floor((i * valori.length) / n), Math.floor(((i + 1) * valori.length) / n));
    return bucata.reduce((a, b) => a + b, 0) / bucata.length;
  });
  const min = Math.min(...grupe), max = Math.max(...grupe), d = max - min || 1;
  return (
    <div className="flex w-full items-end gap-[2px] overflow-hidden" style={{ height: inaltime }} aria-hidden>
      {grupe.map((v, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col" style={{ height: `${38 + ((v - min) / d) * 62}%` }}>
          <i className="block h-[3px] w-full shrink-0" style={{ background: culoare }} />
          <i className="mt-px block w-full flex-1" style={{ background: culoare, opacity: i === n - 1 ? 0.45 : 0.2 }} />
        </div>
      ))}
    </div>
  );
}
