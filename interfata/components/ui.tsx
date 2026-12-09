import type { CSSProperties, ReactNode } from 'react';

// Butoane de minimum 48 px inaltime (degetul pe ecranul tactil). Animatii doar transform/opacity.
export const btnPrimar =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primar px-5 py-2 text-sm font-semibold text-pe-primar shadow-[0_6px_16px_-8px_var(--c-primar)] transition-[transform,filter] duration-150 hover:brightness-105 active:scale-[.96] disabled:opacity-50 disabled:shadow-none';
export const btnSecundar =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-scris/15 bg-panou/70 px-5 py-2 text-sm font-semibold text-scris transition-[transform,border-color] duration-150 hover:border-primar/60 active:scale-[.96] disabled:opacity-50';
export const btnPericol =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-accent px-5 py-2 text-sm font-semibold text-pe-primar shadow-[0_6px_16px_-8px_var(--c-accent)] transition-transform duration-150 active:scale-[.96]';
export const camp =
  'min-h-12 w-full select-text rounded-2xl border border-scris/15 bg-panou/80 px-3 text-sm text-scris placeholder:text-estompat/80 outline-none transition-colors focus:border-primar';

// umbra moale, in culoarea temei (rgb din --c-umbra)
const UMBRA = 'shadow-[0_10px_30px_-18px_rgb(var(--c-umbra)/0.45)]';

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div style={style} className={`rounded-3xl border border-scris/[.07] bg-panou/85 ${UMBRA} ${className}`}>{children}</div>;
}

export function Titlu({ eticheta, titlu, dreapta }: { eticheta: string; titlu: string; dreapta?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-primar">{eticheta}</span>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{titlu}</h1>
      </div>
      {dreapta}
    </div>
  );
}

export type Ton = 'neutru' | 'ok' | 'alerta' | 'atentie' | 'gri';

const PUNCT: Record<Ton, string> = {
  alerta: 'bg-accent animate-pulse', ok: 'bg-ok', atentie: 'bg-atentie', gri: 'bg-estompat/40', neutru: 'bg-secundar',
};

export function StatCard({ label, valoare, unitate, detaliu, ton = 'neutru', index = 0 }: {
  label: string; valoare: ReactNode; unitate?: string; detaliu?: ReactNode; ton?: Ton; index?: number;
}) {
  return (
    <Card className="ridica p-4" style={{ animationDelay: `${index * 60}ms` }}>
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">{label}</span>
        <span className={`h-2 w-2 rounded-full ${PUNCT[ton]}`} />
      </div>
      <div className="mt-3 flex items-baseline gap-1">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">{valoare}</span>
        {unitate && <span className="text-sm text-estompat">{unitate}</span>}
      </div>
      {detaliu && <div className="mt-1 text-[11px] text-estompat">{detaliu}</div>}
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
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${stil}`}>{children}</span>;
}

export function Toggle({ pornit, onClick, label, dezactivat }: { pornit: boolean; onClick?: () => void; label: string; dezactivat?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={pornit} aria-label={label} disabled={dezactivat} onClick={onClick}
      className="relative grid h-12 w-16 shrink-0 place-items-center disabled:opacity-40"
    >
      <span className={`relative h-7 w-12 rounded-full transition-colors duration-200 ${pornit ? 'bg-ok' : 'bg-scris/15'}`}>
        <span className={`absolute left-0 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(.3,1.4,.5,1)] ${pornit ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
      </span>
    </button>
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
