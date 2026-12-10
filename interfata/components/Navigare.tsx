'use client';

// Bara de sus (logo, stare, ceas, SOS, setari, deblocare) si dock-ul de jos cu paginile.
// Dock-ul: indicatorul aluneca sub fila activa; animatii doar transform/opacity (usor pe Pi).
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import { facutAzi, momentAzi } from '@/lib/remindere';
import { useTema } from '@/lib/tema';
import Logo from './Logo';

const I = ({ d }: { d: ReactNode }) => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);

export const PAGINI = [
  { href: '/', nume: 'Acasa', icon: <I d={<><path d="M3 10.5 12 3l9 7.5V21H3z" /><path d="M9 21v-6h6v6" /></>} /> },
  { href: '/remindere', nume: 'Remindere', icon: <I d={<><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M4 18h2" /></>} /> },
  { href: '/alerte', nume: 'Alerte', icon: <I d={<><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>} /> },
  { href: '/dispozitive', nume: 'Dispozitive', icon: <I d={<><path d="M12 3v9" /><path d="M6.3 7.5a8 8 0 1 0 11.4 0" /></>} /> },
  { href: '/persoane', nume: 'Persoane', icon: <I d={<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>} /> },
  { href: '/jurnal', nume: 'Jurnal', icon: <I d={<><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>} /> },
];

/** Doar pentru contul de admin: cheia casei, parola de recuperare, stick nou. */
export const PAGINA_ADMIN = {
  href: '/administratie', nume: 'Administratie',
  icon: <I d={<><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z" /><circle cx="12" cy="11" r="2" /><path d="M12 13v3" /></>} />,
};

export type Pagina = (typeof PAGINI)[number];

/** Modul simplu: doar aceste patru pagini (primele din PAGINI). */
export const PAGINI_SIMPLE: Pagina[] = PAGINI.slice(0, 4);

export function paginiPentru(rol: string | undefined, simplu = false): Pagina[] {
  if (simplu) return PAGINI_SIMPLE;
  return rol === 'admin' ? [...PAGINI, PAGINA_ADMIN] : PAGINI;
}

/** Indexul paginii curente in dock (-1 = pagina care nu e in dock, ex. /usa). */
export function indexPagina(cale: string, pagini: Pagina[] = PAGINI): number {
  const c = cale.replace(/\/$/, '') || '/';
  return pagini.findIndex((p) => (p.href === '/' ? c === '/' : c.startsWith(p.href)));
}

// TEMPORAR, pentru teste pe Raspberry Pi: o atingere pe logo inchide interfata (kiosk)
// si ramane desktop-ul. Serverul de pe Pi (deploy/server_interfata.py) face inchiderea.
// La final: puneti false.
const LOGO_IESE_IN_OS = true;

function Ceas() {
  const { acum } = useCasa();
  const d = new Date(acum);
  return (
    <span className="font-mono text-lg font-semibold tabular-nums text-scris" suppressHydrationWarning>
      {d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' })}
    </span>
  );
}

const ICON_SETARI = <I d={<><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>} />;

// omul in cerc, alb pe albastru = simbolul universal de accesibilitate (aceeasi culoare in orice tema)
const ICON_ACCESIBILITATE = <I d={<><circle cx="12" cy="12" r="10.2" /><circle cx="12" cy="6.8" r="1.2" fill="currentColor" /><path d="M7 9.8l5 1 5-1M12 10.8v3.4m0 0-2.4 4.4M12 14.2l2.4 4.4" /></>} />;

export function Antet() {
  const { stare, sesiune, blocheaza, planB, deschide } = useCasa();
  const apasare = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lunga = useRef(false);
  useEffect(() => () => clearTimeout(apasare.current), []);

  // PLANUL B: apasare lunga (3 s) pe logo -> scenariul de demo cu date simulate
  const start = () => { lunga.current = false; apasare.current = setTimeout(() => { lunga.current = true; planB(); }, 3000); };
  const stop = () => clearTimeout(apasare.current);
  const atingere = () => {
    if (lunga.current) { lunga.current = false; return; }
    if (LOGO_IESE_IN_OS) void fetch('/__iesi', { method: 'POST' }).catch(() => {});
  };
  const urgenta = stare.alerte.some((a) => a.nivel === 'urgenta' && !a.confirmata);

  return (
    <header className="sticky top-0 z-30 px-3 pt-2 sm:px-4">
      <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center gap-2 py-1 rounded-3xl border border-scris/[.07] bg-panou/90 px-2 shadow-[0_8px_24px_-16px_rgb(var(--c-umbra)/0.5)] sm:px-3">
        <button
          type="button" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onClick={atingere}
          className="flex min-h-12 shrink-0 items-center gap-2 rounded-2xl px-1 select-none active:scale-95"
          aria-label={LOGO_IESE_IN_OS ? 'Iesire in desktop (apasare lunga: demo)' : 'Casa Sigura (apasare lunga: demo)'}
        >
          <Logo className="h-9 w-9" />
          <span className="ascunde-marit hidden text-base font-bold tracking-tight sm:inline">Casa Sigura</span>
        </button>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          <span className="ascunde-marit hidden items-center gap-1.5 rounded-full bg-scris/[.06] px-2.5 py-1 font-mono text-[10px] font-semibold text-estompat md:flex" title={stare.conectat ? 'Conectat' : 'Deconectat'}>
            <i className={`h-2 w-2 rounded-full ${!stare.conectat ? 'bg-accent' : stare.sistem.curent ? 'bg-ok' : 'bg-atentie'}`} />
            {stare.sistem.curent ? 'RETEA' : `BATERIE${stare.sistem.baterie >= 0 ? ` ${stare.sistem.baterie}%` : ''}`}
          </span>
          <Ceas />
          <button
            type="button" onClick={() => deschide('sos')}
            className={`min-h-11 rounded-2xl bg-accent px-4 text-sm font-extrabold tracking-wider text-pe-primar shadow-[0_6px_16px_-6px_var(--c-accent)] transition-transform active:scale-95 ${urgenta ? 'animate-pulse' : ''}`}
          >
            SOS
          </button>
          <button type="button" onClick={() => deschide('accesibilitate')} aria-label="Accesibilitate" title="Accesibilitate" className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-2xl bg-[#1d4ed8] px-2 text-sm font-bold text-white ring-2 ring-white shadow-[0_6px_16px_-6px_#1d4ed8] transition-transform active:scale-95">
            {ICON_ACCESIBILITATE}
            <span className="ascunde-marit hidden lg:inline">Accesibilitate</span>
          </button>
          <button type="button" onClick={() => deschide('setari')} aria-label="Setari" className="grid h-11 w-11 place-items-center rounded-2xl text-estompat transition-colors hover:bg-scris/[.06] active:scale-95">
            {ICON_SETARI}
          </button>
          {sesiune ? (
            <button type="button" onClick={blocheaza} className="flex min-h-11 items-center gap-2 rounded-2xl border border-scris/15 px-2.5 text-sm font-semibold text-scris active:scale-95" title={`${sesiune.nume} (${sesiune.rol})`}>
              <span className="grid h-7 w-7 place-items-center rounded-full bg-secundar text-xs font-bold text-pe-primar">{sesiune.nume.slice(0, 1)}</span>
              <span className="hidden sm:inline">Blocheaza</span>
            </button>
          ) : (
            <button type="button" onClick={() => deschide('pin')} className="min-h-11 rounded-2xl bg-primar px-4 text-sm font-semibold text-pe-primar shadow-[0_6px_16px_-8px_var(--c-primar)] active:scale-95">
              Deblocheaza
            </button>
          )}
        </div>
      </div>

      {!stare.conectat && (stare.sursa === 'live' && !sesiune && !peEcranulCasei() ? (
        <div role="status" className="aparitie mx-auto mt-2 max-w-7xl rounded-2xl bg-primar/15 px-4 py-1.5 text-center text-xs font-medium text-primar">
          Apasati Deblocheaza si introduceti PIN-ul ca sa vedeti casa in timp real.
        </div>
      ) : (
        <div role="status" className="aparitie mx-auto mt-2 max-w-7xl rounded-2xl bg-accent/15 px-4 py-1.5 text-center text-xs font-medium text-accent">
          Conexiunea cu sistemul s-a pierdut. Reincerc automat...
        </div>
      ))}
      {!stare.sistem.curent && (
        <div role="status" className="aparitie mx-auto mt-2 max-w-7xl rounded-2xl bg-atentie/30 px-4 py-1.5 text-center text-xs font-medium text-scris">
          Casa functioneaza pe baterie{stare.sistem.baterie >= 0 ? ` (${stare.sistem.baterie}%)` : ''}. Se vad doar gazul, CO-ul si temperatura; camera e oprita.
        </div>
      )}
    </header>
  );
}

export function Dock() {
  const { stare, remindere, acum, sesiune, simplu } = useCasa();
  const cale = usePathname();
  const pagini = paginiPentru(sesiune?.rol, simplu);
  const activ = indexPagina(cale, pagini);
  const refs = useRef<(HTMLAnchorElement | null)[]>([]);
  const { marime } = useTema();
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);

  // indicatorul aluneca sub fila activa (si la redimensionarea ecranului)
  useLayoutEffect(() => {
    const masoara = () => {
      const el = refs.current[activ];
      setInd(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    masoara();
    window.addEventListener('resize', masoara);
    return () => window.removeEventListener('resize', masoara);
  }, [activ, pagini.length, marime]);

  const insigne: Record<string, number> = {
    '/alerte': stare.alerte.filter((a) => !a.confirmata).length,
    '/remindere': remindere.filter((r) => !facutAzi(r, acum) && (momentAzi(r, acum) ?? Infinity) <= acum).length,
  };

  return (
    <nav aria-label="Pagini" className="fixed inset-x-0 bottom-0 z-30 px-2 pb-2 sm:px-4 sm:pb-3">
      <div className="relative mx-auto flex max-w-3xl items-stretch gap-1 rounded-[28px] border border-scris/[.08] bg-panou/95 p-1.5 shadow-[0_-6px_30px_-12px_rgb(var(--c-umbra)/0.45)]">
        {ind && (
          <span
            aria-hidden
            className="absolute inset-y-1.5 left-0 rounded-[22px] bg-primar shadow-[0_6px_18px_-6px_var(--c-primar)]"
            style={{ width: ind.w, transform: `translateX(${ind.x}px)`, transition: 'transform .38s cubic-bezier(.3,1.3,.5,1), width .38s cubic-bezier(.3,1.3,.5,1)' }}
          />
        )}
        {pagini.map((p, i) => {
          const esteActiva = i === activ;
          const n = insigne[p.href] ?? 0;
          return (
            <Link
              key={p.href} href={p.href} ref={(el) => { refs.current[i] = el; }}
              aria-current={esteActiva ? 'page' : undefined}
              className={`relative z-10 flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[22px] px-1 transition-colors duration-200 active:scale-95 ${simplu ? 'min-h-20' : 'min-h-14'} ${esteActiva ? 'text-pe-primar' : 'text-estompat hover:text-scris'}`}
            >
              <span key={esteActiva ? 'activ' : 'inactiv'} className={esteActiva ? 'salt' : ''}>{p.icon}</span>
              <span className={simplu ? 'text-sm font-bold leading-none' : 'text-[11px] font-semibold leading-none max-[420px]:hidden'}>{p.nume}</span>
              {n > 0 && (
                <span className={`absolute right-[18%] top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold ${p.href === '/alerte' ? 'bg-accent text-pe-primar' : 'bg-atentie text-pe-atentie'}`}>{n}</span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
