'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

// Stilul Paymark (pastile "neumorfice", carduri cu lumina sus, titluri stranse), in culorile temei.
// Butoane de minimum 48 px inaltime (degetul pe ecranul tactil). Animatii doar transform/opacity.
const BAZA_BUTON =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-semibold tracking-[-0.01em] transition-[transform,filter,box-shadow] duration-200 active:scale-[.97] disabled:pointer-events-none disabled:opacity-50';

// pastila colorata: degrade de lumina peste culoarea temei + umbra in aceeasi culoare
export const btnPrimar =
  `${BAZA_BUTON} bg-primar bg-[linear-gradient(180deg,rgb(255_255_255/.2),transparent_60%)] text-pe-primar shadow-[inset_0_1px_0_rgb(255_255_255/.35),inset_0_-2px_0_rgb(0_0_0/.12),0_1px_2px_rgb(0_0_0/.15),0_10px_24px_-10px_var(--c-primar)] hover:brightness-[1.06]`;
export const btnSecundar =
  `${BAZA_BUTON} bg-panou text-scris shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.07] hover:ring-primar/50`;
export const btnPericol =
  `${BAZA_BUTON} bg-accent bg-[linear-gradient(180deg,rgb(255_255_255/.2),transparent_60%)] text-pe-primar shadow-[inset_0_1px_0_rgb(255_255_255/.35),inset_0_-2px_0_rgb(0_0_0/.12),0_1px_2px_rgb(0_0_0/.15),0_10px_24px_-10px_var(--c-accent)] hover:brightness-[1.06]`;
export const camp =
  'min-h-12 w-full select-text rounded-2xl border border-scris/10 bg-panou px-4 text-sm text-scris shadow-[inset_0_2px_4px_rgb(var(--c-umbra)/.06)] placeholder:text-estompat/80 outline-none transition-colors focus:border-primar';

/** Culorile cardurilor care lumineaza (tema Lumen), din paleta casei. */
export type Glow = 'primar' | 'secundar' | 'accent' | 'atentie' | 'ardezie';

export function Card({ children, className = '', style, glow }: { children: ReactNode; className?: string; style?: CSSProperties; glow?: Glow }) {
  return (
    <div style={style} className={`rounded-[1.75rem] border border-scris/[.07] bg-panou/65 shadow-[var(--umbra-card)] ${glow ? `card-glow glow-${glow}` : ''} ${className}`}>
      {children}
    </div>
  );
}

/** Eticheta-pastila de deasupra titlurilor ("• Alerte"), ca in sectiunile Paymark. */
export function Eticheta({ children, ton = 'primar' }: { children: ReactNode; ton?: 'primar' | 'accent' | 'atentie' }) {
  const culoare = { primar: 'text-primar bg-primar', accent: 'text-accent bg-accent', atentie: 'text-atentie-scris bg-atentie' }[ton];
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-panou px-3 py-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-estompat shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.05]" suppressHydrationWarning>
      <i className={`h-1.5 w-1.5 rounded-full ${culoare.split(' ')[1]}`} />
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

/** Numar care "urca" pana la valoare (CountUp din Paymark). Fara animatii: direct valoarea. */
export function Numar({ valoare, zecimale = 0 }: { valoare: number; zecimale?: number }) {
  const [afisat, setAfisat] = useState(valoare);
  const anterior = useRef<number | null>(null);
  useEffect(() => {
    const de = anterior.current ?? 0;
    anterior.current = valoare;
    if (faraAnimatii() || de === valoare) { setAfisat(valoare); return; }
    const start = performance.now(), durata = 900;
    let cadru = 0;
    const pas = (t: number) => {
      const p = Math.min(1, (t - start) / durata);
      setAfisat(de + (valoare - de) * (1 - Math.pow(1 - p, 3)));   // incetineste la final
      if (p < 1) cadru = requestAnimationFrame(pas);
    };
    cadru = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(cadru);
  }, [valoare]);
  return <>{afisat.toFixed(zecimale)}</>;
}

/** Cadran cu liniute (tick dial, ca in Lumen): `parte` din 0..1 e aprinsa, restul stinse. */
export function Ticuri({ parte, n = 26, className = '' }: { parte: number; n?: number; className?: string }) {
  const p = Math.max(0, Math.min(1, parte));
  return (
    <svg viewBox="0 0 100 60" className={className} aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const u = Math.PI * (1 - i / (n - 1));          // semicerc, de la stanga la dreapta
        const x1 = 50 + Math.cos(u) * 40, y1 = 54 - Math.sin(u) * 40;
        const x2 = 50 + Math.cos(u) * 48, y2 = 54 - Math.sin(u) * 48;
        const aprins = i / (n - 1) <= p;
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth={aprins ? 3.2 : 2.4} strokeLinecap="round" opacity={aprins ? 1 : 0.28} />;
      })}
    </svg>
  );
}

export function StatCard({ label, valoare, zecimale, unitate, detaliu, ton = 'neutru', index = 0, glow, ticuri }: {
  label: string; valoare: ReactNode; zecimale?: number; unitate?: string; detaliu?: ReactNode; ton?: Ton; index?: number;
  /** tema Lumen: cardul lumineaza in culoarea asta */ glow?: Glow;
  /** cadranul cu liniute din colt (0..1), ex. temperatura sau umiditatea */ ticuri?: number;
}) {
  return (
    <Card glow={glow} className="ridica relative flex min-w-0 flex-col overflow-hidden p-4 sm:p-5 [@media(max-height:540px)]:p-3" style={{ animationDelay: `${index * 70}ms` }}>
      {ticuri !== undefined && <Ticuri parte={ticuri} className="pointer-events-none absolute -right-1 top-7 h-12 w-20 opacity-90 [@media(max-height:540px)]:top-6 [@media(max-height:540px)]:h-10" />}
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-estompat">{label}</span>
        <span className={`h-2 w-2 shrink-0 rounded-full ${glow ? 'bg-white shadow-[0_0_8px_white]' : PUNCT[ton]}`} />
      </div>
      <div className="mt-3 flex items-baseline gap-1 [@media(max-height:540px)]:mt-2">
        <span className={`text-[clamp(1.7rem,1.3rem+1.4vw,2.4rem)] leading-none tabular-nums [@media(max-height:540px)]:text-[1.65rem] ${typeof valoare === 'number' ? 'cifre' : 'font-semibold tracking-[-0.03em]'}`}>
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
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${stil}`}>{children}</span>;
}

export function Toggle({ pornit, onClick, label, dezactivat }: { pornit: boolean; onClick?: () => void; label: string; dezactivat?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={pornit} aria-label={label} disabled={dezactivat} onClick={onClick}
      className="relative grid h-12 w-16 shrink-0 place-items-center disabled:opacity-40"
    >
      {/* Lumen: pornit = pastila alba cu buton inchis; oprit = pastila stinsa */}
      <span className={`relative h-7 w-12 rounded-full shadow-[inset_0_2px_4px_rgb(0_0_0/.15)] transition-colors duration-200 ${pornit ? 'bg-white shadow-[0_0_14px_-2px_rgb(255_255_255/.55)] ring-2 ring-ok' : 'bg-scris/15'}`}>
        <span className={`absolute left-0 top-0.5 h-6 w-6 rounded-full shadow-[0_1px_2px_rgb(0_0_0/.25),0_4px_10px_-2px_rgb(0_0_0/.3)] transition-transform duration-200 ease-[cubic-bezier(.3,1.4,.5,1)] ${pornit ? 'translate-x-[22px] bg-[#111614]' : 'translate-x-0.5 bg-white/90'}`} />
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
    <details className="acordeon group rounded-2xl bg-fond/60 ring-1 ring-scris/[.05]" open={deschis}>
      <summary className="flex min-h-12 items-center justify-between gap-3 px-4 text-sm font-semibold">
        <span className="min-w-0">{titlu}</span>
        <span className="sageata grid h-7 w-7 shrink-0 place-items-center rounded-full bg-panou text-base leading-none text-primar shadow-[var(--umbra-pastila)]">+</span>
      </summary>
      <div className="px-4 pb-4 text-sm text-estompat">{children}</div>
    </details>
  );
}

export function Sparkline({ valori, culoare, inaltime = 36 }: { valori: number[]; culoare: string; inaltime?: number }) {
  if (valori.length < 2) return <div style={{ height: inaltime }} className="text-[10px] text-estompat">Se aduna date...</div>;
  const min = Math.min(...valori), max = Math.max(...valori), d = max - min || 1;
  const pts = valori.map((v, i) => `${(i / (valori.length - 1)) * 100},${inaltime - 2 - ((v - min) / d) * (inaltime - 4)}`).join(' ');
  return (
    <svg viewBox={`0 0 100 ${inaltime}`} preserveAspectRatio="none" className="w-full" style={{ height: inaltime }} aria-hidden>
      <polyline points={pts} fill="none" style={{ stroke: culoare }} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
