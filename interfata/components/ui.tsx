import type { CSSProperties, ReactNode } from 'react';

// Butoane de minimum 48 px inaltime (degetul pe ecranul tactil).
export const btnPrimar =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-salvie-deschis px-5 py-2 text-sm font-semibold text-padure transition-[filter,transform] hover:brightness-105 active:scale-[.97] disabled:opacity-50';
export const btnSecundar =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-crem/15 bg-fond/60 px-5 py-2 text-sm font-semibold text-crem/85 transition-colors hover:border-salvie/60 active:scale-[.97] disabled:opacity-50';
export const btnPericol =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2 text-sm font-semibold text-fond transition-transform active:scale-[.97]';
export const camp =
  'min-h-12 w-full select-text rounded-xl border border-crem/10 bg-fond/70 px-3 text-sm text-crem placeholder:text-piatra/40 outline-none focus:border-salvie';

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div style={style} className={`rounded-2xl border border-crem/[.06] bg-panou/55 ${className}`}>{children}</div>;
}

export function Titlu({ eticheta, titlu, dreapta }: { eticheta: string; titlu: string; dreapta?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-tan">{eticheta}</span>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{titlu}</h1>
      </div>
      {dreapta}
    </div>
  );
}

export type Ton = 'neutru' | 'ok' | 'alerta' | 'atentie' | 'gri';

const PUNCT: Record<Ton, string> = {
  alerta: 'bg-accent animate-pulse', ok: 'bg-salvie', atentie: 'bg-tan', gri: 'bg-piatra/30', neutru: 'bg-nisip',
};

export function StatCard({ label, valoare, unitate, detaliu, ton = 'neutru' }: {
  label: string; valoare: ReactNode; unitate?: string; detaliu?: ReactNode; ton?: Ton;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-piatra/55">{label}</span>
        <span className={`h-1.5 w-1.5 rounded-full ${PUNCT[ton]}`} />
      </div>
      <div className="mt-3 flex items-baseline gap-1">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">{valoare}</span>
        {unitate && <span className="text-sm text-piatra/55">{unitate}</span>}
      </div>
      {detaliu && <div className="mt-1 text-[11px] text-piatra/60">{detaliu}</div>}
    </Card>
  );
}

export function Pill({ children, ton = 'neutru' }: { children: ReactNode; ton?: Ton }) {
  const stil = {
    neutru: 'bg-crem/[.06] text-piatra',
    ok: 'bg-salvie/15 text-salvie-deschis',
    alerta: 'bg-accent/15 text-accent',
    atentie: 'bg-tan/20 text-nisip',
    gri: 'bg-crem/[.04] text-piatra/55',
  }[ton];
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium ${stil}`}>{children}</span>;
}

export function Toggle({ pornit, onClick, label, dezactivat }: { pornit: boolean; onClick?: () => void; label: string; dezactivat?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={pornit} aria-label={label} disabled={dezactivat} onClick={onClick}
      className="relative grid h-12 w-14 shrink-0 place-items-center disabled:opacity-40"
    >
      <span className={`relative h-6 w-11 rounded-full transition-colors ${pornit ? 'bg-salvie' : 'bg-crem/15'}`}>
        <span className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-fond transition-transform ${pornit ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  );
}

/** Fereastra peste tot ecranul (urgenta, sonerie, PIN, SOS). Fara blur: ieftin pe Pi. */
export function Ecran({ children, className = 'bg-fond/95', eticheta }: { children: ReactNode; className?: string; eticheta: string }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={eticheta} className={`aparitie fixed inset-0 z-50 flex items-center justify-center p-4 ${className}`}>
      {children}
    </div>
  );
}

export function Sparkline({ valori, culoare, inaltime = 36 }: { valori: number[]; culoare: string; inaltime?: number }) {
  if (valori.length < 2) return <div style={{ height: inaltime }} className="text-[10px] text-piatra/40">Se aduna date...</div>;
  const min = Math.min(...valori), max = Math.max(...valori), d = max - min || 1;
  const pts = valori.map((v, i) => `${(i / (valori.length - 1)) * 100},${inaltime - 2 - ((v - min) / d) * (inaltime - 4)}`).join(' ');
  return (
    <svg viewBox={`0 0 100 ${inaltime}`} preserveAspectRatio="none" className="w-full" style={{ height: inaltime }} aria-hidden>
      <polyline points={pts} fill="none" stroke={culoare} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
