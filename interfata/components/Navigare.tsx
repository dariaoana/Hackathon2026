'use client';

// Bara de sus (logo, stare, ceas, SOS, setari, deblocare) si dock-ul de jos cu paginile.
// Dock-ul: indicatorul aluneca sub fila activa; animatii doar transform/opacity (usor pe Pi).
import Retea from './Retea';
import { useNecitite } from './Chat';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { peEcranulCasei, useCasa, useAcum } from '@/lib/casa';
import { facutAzi, momentAzi } from '@/lib/remindere';
import { useTema } from '@/lib/tema';
import Logo from './Logo';
import { Ecran } from './Ecran';
import { btnPrimar, btnSecundar } from './ui';
import type { Sesiune } from '@/lib/tipuri';

const I = ({ d }: { d: ReactNode }) => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);

export const PAGINI = [
  { href: '/', nume: 'Acasa', icon: <I d={<><path d="M3 10.5 12 3l9 7.5V21H3z" /><path d="M9 21v-6h6v6" /></>} /> },
  { href: '/remindere', nume: 'Remindere', icon: <I d={<><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M4 18h2" /></>} /> },
  { href: '/alerte', nume: 'Alerte', icon: <I d={<><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>} /> },
  { href: '/chat', nume: 'Chat', icon: <I d={<><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-5 4v-4h.5A1.5 1.5 0 0 1 4 14.5z" /><path d="M8.5 9.5h.01M12 9.5h.01M15.5 9.5h.01" /></>} /> },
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

/** Persoane si Jurnal: doar adminul si locatarul fara dizabilitati. */
export function vedePersoaneSiJurnal(s: Pick<Sesiune, 'rol' | 'accesRedus'> | null | undefined): boolean {
  return s?.rol === 'admin' || (s?.rol === 'locatar' && !s.accesRedus);
}

/** Modul simplu: doar aceste cinci pagini (primele din PAGINI): Acasa, Remindere, Alerte, Chat, Dispozitive. */
export const PAGINI_SIMPLE: Pagina[] = PAGINI.slice(0, 5);

/** Taburile din dock pentru sesiunea curenta (fara PIN: toate, paginile cer PIN-ul). */
export function paginiPentru(s: Pick<Sesiune, 'rol' | 'accesRedus'> | null | undefined, simplu = false): Pagina[] {
  if (simplu) return PAGINI_SIMPLE;
  if (!s) return PAGINI;
  if (s.rol === 'admin') return [...PAGINI, PAGINA_ADMIN];
  if (vedePersoaneSiJurnal(s)) return PAGINI;
  return PAGINI.filter((p) => p.href !== '/persoane' && p.href !== '/jurnal');
}

/** Indexul paginii curente in dock (-1 = pagina care nu e in dock, ex. /usa). */
export function indexPagina(cale: string, pagini: Pagina[] = PAGINI): number {
  const c = cale.replace(/\/$/, '') || '/';
  return pagini.findIndex((p) => (p.href === '/' ? c === '/' : c.startsWith(p.href)));
}

// Iesirea in desktop-ul Raspberry Pi-ului e acum in Administratie (jos de tot, cu confirmare).
// O atingere pe logo o facea din greseala (interfata disparea de pe ecran). true = comportamentul vechi.
const LOGO_IESE_IN_OS = false;

function Ceas() {
  const acum = useAcum();
  const d = new Date(acum);
  return (
    <span className="cifre ceas hidden px-1 text-lg text-scris min-[420px]:inline sm:text-xl" suppressHydrationWarning>
      {d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' })}
    </span>
  );
}

const ICON_LACAT = <I d={<><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>} />;

const ICON_SETARI = <I d={<><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>} />;

// omul in cerc, alb pe albastru = simbolul universal de accesibilitate (aceeasi culoare in orice tema)
const ICON_ACCESIBILITATE = <I d={<><circle cx="12" cy="12" r="10.2" /><circle cx="12" cy="6.8" r="1.2" fill="currentColor" /><path d="M7 9.8l5 1 5-1M12 10.8v3.4m0 0-2.4 4.4M12 14.2l2.4 4.4" /></>} />;

export function Antet() {
  const { stare, sesiune, blocheaza, planB, deschide, panaTest } = useCasa();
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

  // deconectarea cere confirmare (o atingere din greseala pe ecran nu inchide sesiunea)
  const [confirma, setConfirma] = useState(false);
  useEffect(() => { if (!sesiune) setConfirma(false); }, [sesiune]);
  useEffect(() => {
    if (!confirma) return;
    const tasta = (e: KeyboardEvent) => e.key === 'Escape' && setConfirma(false);
    window.addEventListener('keydown', tasta);
    return () => window.removeEventListener('keydown', tasta);
  }, [confirma]);

  return (
    <header className="sub-repaus sticky top-0 z-30 px-2 pt-2 sm:px-4">
      {/* bara de sus: o pastila "de sticla" care pluteste (ca navigatia Paymark) */}
      <div className="sticla mx-auto flex min-h-14 max-w-7xl items-center gap-1 rounded-full border border-scris/[.07] py-1 pl-1.5 pr-1.5 shadow-[var(--umbra-card)] sm:gap-2 sm:pr-2 [@media(max-height:540px)]:min-h-12">
        {/* stanga sus: Wi-Fi si Bluetooth (doar pe ecranul casei) */}
        <Retea />
        <button
          type="button" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onClick={atingere}
          className="flex min-h-11 shrink-0 items-center gap-2 rounded-full pl-0.5 pr-1 select-none active:scale-95"
          aria-label={LOGO_IESE_IN_OS ? 'Iesire in desktop (apasare lunga: demo)' : 'Veghe (apasare lunga: demo)'}
        >
          <Logo className="h-9 w-9" />
          <span className="ascunde-marit hidden text-[17px] font-semibold tracking-[-0.03em] sm:inline">Veghe</span>
        </button>

        <div className="ml-auto flex min-w-0 items-center justify-end gap-1 sm:gap-2">
          <span className="ascunde-marit hidden items-center gap-1.5 rounded-full bg-fond/70 px-2.5 py-1 font-mono text-[10px] font-semibold text-estompat ring-1 ring-scris/[.06] md:flex" title={stare.conectat ? 'Conectat' : 'Deconectat'}>
            <i className={`h-2 w-2 rounded-full ${!stare.conectat ? 'bg-accent' : stare.sistem.curent ? 'bg-ok' : 'bg-atentie'}`} />
            {stare.sistem.curent ? 'RETEA' : `BATERIE${stare.sistem.baterie >= 0 ? ` ${stare.sistem.baterie}%` : ''}`}
          </span>
          <Ceas />
          <button
            type="button" onClick={() => deschide('sos')}
            className={`min-h-11 shrink-0 rounded-full bg-accent bg-[linear-gradient(180deg,rgb(255_255_255/.22),transparent_60%)] px-4 text-sm font-extrabold tracking-wider text-pe-primar shadow-[inset_0_1px_0_rgb(255_255_255/.35),inset_0_-2px_0_rgb(0_0_0/.12),0_8px_18px_-8px_var(--c-accent)] transition-transform active:scale-95 ${urgenta ? 'animate-pulse' : ''}`}
          >
            SOS
          </button>
          <button type="button" onClick={() => deschide('accesibilitate')} aria-label="Accesibilitate" title="Accesibilitate" className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#1d4ed8] px-2 text-sm font-bold text-white ring-2 ring-white shadow-[0_6px_16px_-6px_#1d4ed8] transition-transform active:scale-95">
            {ICON_ACCESIBILITATE}
            <span className="ascunde-marit hidden lg:inline">Accesibilitate</span>
          </button>
          <button type="button" onClick={() => deschide('setari')} aria-label="Setari" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-estompat transition-colors hover:bg-scris/[.06] active:scale-95">
            {ICON_SETARI}
          </button>
          {sesiune ? (
            <button type="button" onClick={() => setConfirma(true)} className="flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-panou pl-1.5 pr-1.5 text-sm font-semibold text-scris shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.07] active:scale-95 sm:pr-3.5" title={`${sesiune.nume} (${sesiune.rol})`} aria-label="Blocheaza">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-secundar text-xs font-bold text-pe-primar">{sesiune.nume.slice(0, 1)}</span>
              <span className="hidden sm:inline">Blocheaza</span>
            </button>
          ) : (
            <button type="button" onClick={() => deschide('pin')} aria-label="Deblocheaza" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primar bg-[linear-gradient(180deg,rgb(255_255_255/.2),transparent_60%)] px-2.5 text-sm font-semibold text-pe-primar shadow-[inset_0_1px_0_rgb(255_255_255/.35),inset_0_-2px_0_rgb(0_0_0/.12),0_8px_18px_-8px_var(--c-primar)] active:scale-95 sm:px-4">
              {ICON_LACAT}<span className="hidden sm:inline">Deblocheaza</span>
            </button>
          )}
        </div>
      </div>

      {confirma && sesiune && (
        <Ecran eticheta="Confirmati deconectarea" className="bg-black/60">
          <div className="ridica w-full max-w-sm rounded-[1.75rem] bg-panou p-6 text-center shadow-[var(--umbra-card)]">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-secundar text-lg font-bold text-pe-primar">
              {sesiune.nume.slice(0, 1)}
            </span>
            <h2 className="mt-3 text-2xl font-medium tracking-tight">Va deconectati?</h2>
            <p className="mt-2 text-estompat">
              {sesiune.nume}, ecranul se blocheaza. Pentru valori si comenzi va trebui sa introduceti din nou PIN-ul.
            </p>
            <div className="mt-5 grid gap-2">
              <button type="button" autoFocus className={btnPrimar} onClick={() => { setConfirma(false); blocheaza(); }}>
                Da, ma deconectez
              </button>
              <button type="button" className={btnSecundar} onClick={() => setConfirma(false)}>
                Nu, raman conectat
              </button>
            </div>
          </div>
        </Ecran>
      )}

      {!stare.conectat && (stare.sursa === 'live' && !sesiune && !peEcranulCasei() ? (
        <div role="status" className="aparitie mx-auto mt-2 max-w-7xl rounded-full bg-primar/15 px-4 py-1.5 text-center text-xs font-medium text-primar">
          Apasati Deblocheaza si introduceti PIN-ul ca sa vedeti casa in timp real.
        </div>
      ) : (
        <div role="status" className="aparitie mx-auto mt-2 max-w-7xl rounded-full bg-accent/15 px-4 py-1.5 text-center text-xs font-medium text-accent">
          Conexiunea cu sistemul s-a pierdut. Reincerc automat...
        </div>
      ))}
      {!stare.sistem.curent && (
        <div role="status" className="aparitie mx-auto mt-2 max-w-7xl rounded-full bg-atentie/30 px-4 py-1.5 text-center text-xs font-medium text-scris">
          Casa functioneaza pe baterie{stare.sistem.baterie >= 0 ? ` (${stare.sistem.baterie}%)` : ''}. Se vad doar gazul, CO-ul, flacara si temperatura; camera e oprita.
          {stare.sursa === 'live' && !panaTest && (
            <a href="/urgenta/" className="ml-1.5 font-semibold underline underline-offset-2">Interfata de urgenta</a>
          )}
        </div>
      )}
    </header>
  );
}

export function Dock() {
  const { stare, remindere, sesiune, simplu } = useCasa();
  const acum = useAcum();
  const cale = usePathname();
  const pagini = paginiPentru(sesiune, simplu);
  const necitite = useNecitite();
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
    '/chat': necitite,
    '/remindere': remindere.filter((r) => !facutAzi(r, acum) && (momentAzi(r, acum) ?? Infinity) <= acum).length,
  };

  return (
    <nav aria-label="Pagini" className="sub-repaus fixed inset-x-0 bottom-0 z-30 px-2 pb-2 sm:px-4 sm:pb-3">
      <div className="sticla relative mx-auto flex max-w-3xl items-stretch gap-0.5 rounded-full border border-scris/[.08] p-1.5 shadow-[var(--umbra-card)] sm:gap-1">
        {ind && (
          <span
            aria-hidden
            className="absolute inset-y-1.5 left-0 rounded-full bg-primar bg-[linear-gradient(180deg,rgb(255_255_255/.22),transparent_60%)] shadow-[inset_0_1px_0_rgb(255_255_255/.35),inset_0_-2px_0_rgb(0_0_0/.12),0_8px_18px_-8px_var(--c-primar)]"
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
              className={`relative z-10 flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 transition-colors duration-200 active:scale-95 ${simplu ? 'min-h-20' : 'min-h-14 [@media(max-height:540px)]:min-h-12'} ${esteActiva ? 'text-pe-primar' : 'text-estompat hover:text-scris'}`}
            >
              <span key={esteActiva ? 'activ' : 'inactiv'} className={esteActiva ? 'salt' : ''}>{p.icon}</span>
              <span className={simplu ? 'text-sm font-bold leading-none' : 'max-w-full truncate text-[11px] font-semibold leading-none tracking-[-0.01em] max-[480px]:hidden'}>{p.nume}</span>
              {n > 0 && (
                <span className={`absolute right-[18%] top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] font-bold ${p.href === '/alerte' || p.href === '/chat' ? 'bg-accent text-pe-primar' : 'bg-atentie text-pe-atentie'}`}>{n}</span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
