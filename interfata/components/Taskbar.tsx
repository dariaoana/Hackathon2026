'use client';

// Bara de sus: navigarea intre pagini + starea casei + SOS + deblocare.
// Animatii minime: doar culoarea fundalului si o linie (transform: scaleX) sub fila activa.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { useCasa } from '@/lib/casa';
import { facutAzi, momentAzi } from '@/lib/remindere';

const I = ({ d }: { d: ReactNode }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);

// TEMPORAR, pentru teste pe Raspberry Pi: o atingere pe logo inchide interfata (kiosk)
// si ramane desktop-ul. Serverul de pe Pi (deploy/server_interfata.py) face inchiderea.
// La final: puneti false.
const LOGO_IESE_IN_OS = true;

export const PAGINI = [
  { href: '/', nume: 'Acasa', icon: <I d={<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 12h18M12 3v18" /></>} /> },
  { href: '/remindere', nume: 'Remindere', icon: <I d={<><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M4 18h2" /></>} /> },
  { href: '/alerte', nume: 'Alerte', icon: <I d={<><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>} /> },
  { href: '/dispozitive', nume: 'Dispozitive', icon: <I d={<><path d="M12 3v9" /><path d="M6.3 7.5a8 8 0 1 0 11.4 0" /></>} /> },
  { href: '/persoane', nume: 'Persoane', icon: <I d={<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>} /> },
  { href: '/jurnal', nume: 'Jurnal', icon: <I d={<><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>} /> },
];

function Ceas() {
  const { acum } = useCasa();
  return (
    <span className="font-mono text-sm tabular-nums text-crem/85" suppressHydrationWarning>
      {new Date(acum).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' })}
    </span>
  );
}

export default function Taskbar() {
  const { stare, sesiune, blocheaza, planB, deschide, remindere, acum } = useCasa();
  const cale = usePathname();
  const apasare = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(apasare.current), []);

  // PLANUL B: apasare lunga (3 s) pe logo -> scenariul de demo cu date simulate
  const lunga = useRef(false);
  const start = () => { lunga.current = false; apasare.current = setTimeout(() => { lunga.current = true; planB(); }, 3000); };
  const stop = () => clearTimeout(apasare.current);
  const atingere = () => {
    if (lunga.current) { lunga.current = false; return; } // a fost apasare lunga (planul B)
    if (LOGO_IESE_IN_OS) void fetch('/__iesi', { method: 'POST' }).catch(() => {});
  };

  const insigne: Record<string, number> = {
    '/alerte': stare.alerte.filter((a) => !a.confirmata).length,
    '/remindere': remindere.filter((r) => !facutAzi(r, acum) && (momentAzi(r, acum) ?? Infinity) <= acum).length,
  };
  const alertaUrgenta = stare.alerte.some((a) => a.nivel === 'urgenta' && !a.confirmata);

  return (
    <header className="sticky top-0 z-30 border-b border-crem/[.06] bg-fond">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-1 px-2 sm:gap-2 sm:px-4">
        <button
          type="button" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onClick={atingere}
          className="flex min-h-12 shrink-0 items-center gap-2 px-1 select-none"
          aria-label={LOGO_IESE_IN_OS ? 'Iesire in desktop (apasare lunga: demo)' : 'Casa Sigura (apasare lunga: demo)'}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M3 10.5 12 3l9 7.5V21H3z" /><path d="M9 21v-6h6v6" />
          </svg>
          <span className="hidden text-sm font-semibold tracking-tight xl:inline">Casa Sigura</span>
        </button>

        {/* filele: doar iconite sub 1024 px (display-ul de 7"), iconita + nume peste */}
        <nav className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]" aria-label="Pagini">
          {PAGINI.map((p) => {
            const activa = p.href === '/' ? cale === '/' : cale.startsWith(p.href);
            const n = insigne[p.href] ?? 0;
            return (
              <Link
                key={p.href} href={p.href} aria-current={activa ? 'page' : undefined} title={p.nume}
                className={`group relative flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl px-2.5 text-sm transition-colors lg:px-3 ${activa ? 'bg-crem/[.08] text-crem' : 'text-piatra/65 hover:bg-crem/[.04] hover:text-crem'}`}
              >
                {p.icon}
                <span className="hidden lg:inline">{p.nume}</span>
                {n > 0 && (
                  <span className={`absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold text-fond lg:static lg:h-5 lg:min-w-5 ${p.href === '/alerte' ? 'bg-accent' : 'bg-tan'}`}>{n}</span>
                )}
                <span className={`absolute inset-x-3 bottom-0.5 h-0.5 origin-center rounded-full bg-salvie transition-transform duration-200 ${activa ? 'scale-x-100' : 'scale-x-0'}`} />
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span className="hidden items-center gap-1.5 font-mono text-[10px] text-piatra/60 md:flex" title={stare.conectat ? 'Conectat' : 'Deconectat'}>
            <i className={`h-1.5 w-1.5 rounded-full ${!stare.conectat ? 'bg-accent' : stare.sistem.curent ? 'bg-salvie' : 'bg-tan'}`} />
            {stare.sistem.curent ? 'RETEA' : `BATERIE${stare.sistem.baterie >= 0 ? ` ${stare.sistem.baterie}%` : ''}`}
          </span>
          <Ceas />
          <button
            type="button" onClick={() => deschide('sos')}
            className={`min-h-11 rounded-xl bg-accent px-3.5 text-sm font-bold tracking-wide text-fond active:scale-95 sm:px-4 ${alertaUrgenta ? 'animate-pulse' : ''}`}
          >
            SOS
          </button>
          <button type="button" onClick={() => deschide('setari')} aria-label="Setari" className="grid h-11 w-11 place-items-center rounded-xl text-piatra/75 hover:bg-crem/[.05]">
            <I d={<><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>} />
          </button>
          {sesiune ? (
            <button type="button" onClick={blocheaza} className="flex min-h-11 items-center gap-2 rounded-xl border border-crem/15 px-3 text-sm text-crem/85" title={`${sesiune.nume} (${sesiune.rol})`}>
              <span className="grid h-6 w-6 place-items-center rounded-full bg-nisip text-[11px] font-bold text-fond">{sesiune.nume.slice(0, 1)}</span>
              <span className="hidden sm:inline">Blocheaza</span>
            </button>
          ) : (
            <button type="button" onClick={() => deschide('pin')} className="min-h-11 rounded-xl bg-salvie-deschis px-3 text-sm font-semibold text-padure sm:px-4">
              Deblocheaza
            </button>
          )}
        </div>
      </div>

      {!stare.conectat && (
        <div role="status" className="bg-accent/15 px-4 py-1.5 text-center text-xs text-crem">
          Conexiunea cu sistemul s-a pierdut. Reincerc automat...
        </div>
      )}
      {!stare.sistem.curent && (
        <div role="status" className="bg-maro/40 px-4 py-1.5 text-center text-xs text-crem">
          Casa functioneaza pe baterie{stare.sistem.baterie >= 0 ? ` (${stare.sistem.baterie}%)` : ''}. Se vad doar gazul, CO-ul si temperatura; camera e oprita.
        </div>
      )}
    </header>
  );
}
