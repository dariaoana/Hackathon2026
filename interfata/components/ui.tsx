import type { CSSProperties, ReactNode } from 'react';

export const btnPrimar =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#FFD369] px-5 py-2 text-sm font-semibold text-[#222831] transition hover:brightness-110 active:scale-[.97]';
export const btnSecundar =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#EEEEEE]/15 bg-[#222831]/70 px-5 py-2 text-sm font-semibold text-[#EEEEEE]/80 transition hover:border-[#FFD369]/50 hover:text-[#EEEEEE] active:scale-[.97]';

export const delay = (i: number, pas = 50): CSSProperties => ({ animationDelay: `${i * pas}ms` });

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div style={style} className={`rounded-2xl border border-[#EEEEEE]/[.07] bg-[#393E46]/50 ${className}`}>
      {children}
    </div>
  );
}

export type Ton = 'neutru' | 'ok' | 'alerta' | 'galben' | 'gri';

export function StatCard({
  index, label, valoare, unitate, detaliu, ton = 'neutru',
}: {
  index: number;
  label: string;
  valoare: ReactNode;
  unitate?: string;
  detaliu?: ReactNode;
  ton?: Ton;
}) {
  const punct = { alerta: 'bg-red-400 animate-pulse', ok: 'bg-emerald-400', galben: 'bg-amber-400', gri: 'bg-[#EEEEEE]/30', neutru: 'bg-[#FFD369]' }[ton];
  return (
    <Card style={delay(index)} className="anim-fade-up p-4">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#EEEEEE]/45">{label}</span>
        <span className={`h-1.5 w-1.5 rounded-full ${punct}`} />
      </div>
      <div className="mt-3 flex items-baseline gap-1">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">{valoare}</span>
        {unitate && <span className="text-sm text-[#EEEEEE]/45">{unitate}</span>}
      </div>
      {detaliu && <div className="mt-1 text-[11px] text-[#EEEEEE]/55">{detaliu}</div>}
    </Card>
  );
}

export function Pill({ children, ton = 'neutru' }: { children: ReactNode; ton?: Ton }) {
  const stil = {
    neutru: 'bg-[#EEEEEE]/[.06] text-[#EEEEEE]/70',
    ok: 'bg-emerald-400/10 text-emerald-300',
    alerta: 'bg-red-400/10 text-red-300',
    galben: 'bg-[#FFD369]/10 text-[#FFD369]',
    gri: 'bg-[#EEEEEE]/[.04] text-[#EEEEEE]/45',
  }[ton];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${stil}`}>{children}</span>;
}

export function Toggle({ pornit, onClick, label, dezactivat }: { pornit: boolean; onClick?: () => void; label: string; dezactivat?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={pornit}
      aria-label={label}
      disabled={dezactivat}
      onClick={onClick}
      // zona de atingere de 48 px, comutatorul vizibil e mai mic
      className="relative grid h-12 w-14 shrink-0 place-items-center disabled:opacity-40"
    >
      <span className={`relative h-6 w-11 rounded-full transition-colors ${pornit ? 'bg-[#FFD369]' : 'bg-[#EEEEEE]/15'}`}>
        <span className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-[#222831] shadow transition-transform ${pornit ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  );
}

/** Fereastră peste tot ecranul (urgență, sonerie, PIN, SOS). */
export function Ecran({ children, className = '', eticheta }: { children: ReactNode; className?: string; eticheta: string }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={eticheta} className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${className}`}>
      {children}
    </div>
  );
}

export function Sparkline({ valori, culoare, inaltime = 36 }: { valori: number[]; culoare: string; inaltime?: number }) {
  if (valori.length < 2) return <div style={{ height: inaltime }} className="text-[10px] text-[#EEEEEE]/35">Se adună date…</div>;
  const min = Math.min(...valori), max = Math.max(...valori), d = max - min || 1;
  const pts = valori.map((v, i) => `${(i / (valori.length - 1)) * 100},${inaltime - 2 - ((v - min) / d) * (inaltime - 4)}`).join(' ');
  return (
    <svg viewBox={`0 0 100 ${inaltime}`} preserveAspectRatio="none" className="w-full" style={{ height: inaltime }} aria-hidden>
      <polyline points={pts} fill="none" stroke={culoare} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
