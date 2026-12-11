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
import { GHID_COMPLET, useProfilGhid, type ProfilGhid } from '@/lib/ghid';
import Logo, { NumeLogo } from './Logo';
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
  { href: '/ghid', nume: 'Ghid', icon: <I d={<><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>} /> },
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

/** Persoane si Jurnal: doar adminul si locatarul adult fara dizabilitati. */
export function vedePersoaneSiJurnal(s: Pick<Sesiune, 'rol' | 'accesRedus' | 'minor'> | null | undefined): boolean {
  return s?.rol === 'admin' || (s?.rol === 'locatar' && !s.accesRedus && !s.minor);
}

/** Pagina Alerte: nu pentru cei sub 18 ani (alarmele urgente apar oricum pe tot ecranul, pentru oricine). */
export const vedeAlerte = (s: Pick<Sesiune, 'minor'> | null | undefined) => !s?.minor;

/** Modul simplu: fara Persoane si Jurnal (raman Acasa, Remindere, Alerte, Chat, Ghid, Dispozitive). */
export const PAGINI_SIMPLE: Pagina[] = PAGINI.filter((p) => p.href !== '/persoane' && p.href !== '/jurnal');

/** Taburile din dock pentru sesiunea curenta (fara PIN: toate, paginile cer PIN-ul). */
export function paginiPentru(s: Pick<Sesiune, 'rol' | 'accesRedus' | 'minor'> | null | undefined, simplu = false,
                             ghid: Pick<ProfilGhid, 'vizibil' | 'titlu'> = GHID_COMPLET): Pagina[] {
  // „Ghid” se adapteaza persoanei (lib/ghid.ts): ascuns pentru cine nu are nevoie, „Spune” pentru autism / mut
  const cuGhid = (l: Pagina[]) => l.filter((p) => p.href !== '/ghid' || ghid.vizibil)
    .map((p) => (p.href === '/ghid' ? { ...p, nume: ghid.titlu } : p));
  // sub 18 ani: fara Alerte, Persoane si Jurnal (si in modul simplu)
  if (s?.minor) return cuGhid((simplu ? PAGINI_SIMPLE : PAGINI).filter((p) => !['/alerte', '/persoane', '/jurnal'].includes(p.href)));
  if (simplu) return cuGhid(PAGINI_SIMPLE);
  if (!s) return cuGhid(PAGINI);
  if (s.rol === 'admin') return cuGhid([...PAGINI, PAGINA_ADMIN]);
  if (vedePersoaneSiJurnal(s)) return cuGhid(PAGINI);
  return cuGhid(PAGINI.filter((p) => p.href !== '/persoane' && p.href !== '/jurnal'));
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

const ICON_DESPRE = <I d={<><rect x="3.5" y="3.5" width="17" height="17" /><path d="M12 11v6M12 7.5h.01" /></>} />;

/** „Despre”: prezentarea proiectului, in subsolul paginii (pe telefon si pe ecranul casei;
 *  pagina de prezentare are buton de intoarcere). */
export function SubsolDespre() {
  return (
    <footer className="mt-10 flex justify-center">
      <Link href="/prezentare" aria-label="Despre Dome" title="Despre Dome"
        className="flex min-h-11 items-center justify-center gap-2 px-4 text-estompat ring-1 ring-scris/10 transition-colors hover:bg-scris/[.06] active:scale-95">
        {ICON_DESPRE}
        <span className="text-sm font-semibold">Despre</span>
      </Link>
    </footer>
  );
}

/** Accesibilitate: butonul albastru deasupra dock-ului, in dreapta jos, pe orice pagina (pe telefon si pe
 *  ecranul casei). Aici sta cel mai usor de atins din greseala, iar o atingere gresita pe Accesibilitate
 *  nu face rau (spre deosebire de SOS, care e acum in bara de sus). In modul simplu dock-ul e mai inalt,
 *  deci butonul sta mai sus. */
export function AccesibilitateFlotant() {
  const { deschide, simplu } = useCasa();
  return (
    <button type="button" onClick={() => deschide('accesibilitate')} aria-label="Accesibilitate" title="Accesibilitate"
      className={`sub-repaus flotant-mana fixed right-3 z-30 grid h-14 w-14 place-items-center ${simplu ? 'bottom-[7.5rem] sm:bottom-[8rem]' : 'bottom-[5.75rem] sm:bottom-[6.5rem] [@media(max-height:540px)]:bottom-[5.25rem]'} bg-[#1d4ed8] text-white ring-2 ring-white shadow-[0_4px_0_0_#0b2a7a,0_10px_24px_-8px_#1d4ed8] transition-transform active:translate-y-px active:shadow-none sm:right-5`}>
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="10.2" /><circle cx="12" cy="6.8" r="1.2" fill="currentColor" /><path d="M7 9.8l5 1 5-1M12 10.8v3.4m0 0-2.4 4.4M12 14.2l2.4 4.4" />
      </svg>
    </button>
  );
}

const ICON_SETARI = <I d={<><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>} />;

export function Antet() {
  const { stare, sesiune, blocheaza, planB, deschide, panaTest } = useCasa();
  const apasare = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lunga = useRef(false);
  useEffect(() => () => clearTimeout(apasare.current), []);
  const [mobil, setMobil] = useState(false);
  useEffect(() => setMobil(!peEcranulCasei()), []);

  // PLANUL B: apasare lunga (3 s) pe logo -> scenariul de demo cu date simulate
  const start = () => { lunga.current = false; apasare.current = setTimeout(() => { lunga.current = true; planB(); }, 3000); };
  const stop = () => clearTimeout(apasare.current);
  const atingere = () => {
    if (lunga.current) { lunga.current = false; return; }
    if (LOGO_IESE_IN_OS) void fetch('/__iesi', { method: 'POST' }).catch(() => {});
  };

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
      {/* bara de sus: o bara plata cu margine fina si un pixel mov in colt (tema pixel) */}
      <div className="sticla colt-pixel mx-auto flex min-h-14 max-w-7xl items-center gap-2 border border-scris/10 py-1 pl-2 pr-2 shadow-[var(--umbra-card)] sm:gap-3 sm:pl-2.5 sm:pr-2.5 [@media(max-height:540px)]:min-h-12">
        {/* stanga sus: Wi-Fi si Bluetooth (doar pe ecranul casei) */}
        <span className="ascunde-mana contents"><Retea /></span>
        <button
          type="button" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onClick={atingere}
          className="flex min-h-11 shrink-0 items-center gap-2 rounded-full pl-0.5 pr-1 select-none active:scale-95"
          aria-label={LOGO_IESE_IN_OS ? 'Iesire in desktop (apasare lunga: demo)' : 'Dome (apasare lunga: demo)'}
        >
          <Logo className="h-9 w-9" />
          <span className="ascunde-marit ascunde-mana hidden sm:inline-flex"><NumeLogo className="text-[17px]" /></span>
        </button>
        {/* pe telefon / laptop (nu pe ecranul casei): o eticheta mica, ca sa stii ca esti pe interfata mobila */}
        {mobil && (
          <span className="pixel ascunde-mana flex shrink-0 items-center gap-1 bg-secundar/15 px-1.5 py-1 text-[10px] leading-none text-secundar ring-1 ring-secundar/40" title="Interfata de pe telefon">
            <svg viewBox="0 0 8 12" className="h-3 w-2" fill="currentColor" shapeRendering="crispEdges" aria-hidden>
              <path d="M1 0h6v1H1zM0 1h1v10H0zM7 1h1v10H7zM1 11h6v1H1zM3 9h2v1H3zM2 1h4v1H2z" />
            </svg>
            MOBIL
          </span>
        )}

        <div className="ml-auto flex min-w-0 items-center justify-end gap-2 sm:gap-2.5">
          <span className="pixel ascunde-marit ascunde-mana hidden items-center gap-1.5 bg-fond/70 px-2.5 py-1 text-[11px] text-estompat ring-1 ring-scris/10 md:flex" title={stare.conectat ? 'Conectat' : 'Deconectat'}>
            <i className={`h-2 w-2 ${!stare.conectat ? 'bg-accent' : stare.sistem.curent ? 'bg-ok' : 'bg-atentie'}`} />
            {stare.sistem.curent ? 'RETEA' : `BATERIE${stare.sistem.baterie >= 0 ? ` ${stare.sistem.baterie}%` : ''}`}
          </span>
          <Ceas />
          {/* SOS in bara de sus; Accesibilitate e butonul albastru de deasupra dock-ului (AccesibilitateFlotant) */}
          <button type="button" data-fara-tremor onClick={() => deschide('sos')} aria-label="SOS: cere ajutor" title="SOS: cere ajutor"
            className="titlu flex h-11 min-w-11 shrink-0 items-center justify-center bg-accent px-3 text-base font-bold tracking-[0.1em] text-pe-primar shadow-[0_3px_0_0_color-mix(in_srgb,var(--c-accent)_55%,#000)] transition-transform active:translate-y-px active:shadow-none">
            SOS
          </button>
          <button type="button" onClick={() => deschide('setari')} aria-label="Setari" className="grid h-11 w-11 shrink-0 place-items-center text-estompat ring-1 ring-scris/10 transition-colors hover:bg-scris/[.06] active:scale-95">
            {ICON_SETARI}
          </button>
          {sesiune ? (
            <button type="button" onClick={() => setConfirma(true)} className="flex min-h-11 shrink-0 items-center gap-2 bg-panou pl-1.5 pr-1.5 text-sm font-semibold text-scris shadow-[var(--umbra-pastila)] active:scale-95 sm:pr-3.5" title={`${sesiune.nume} (${sesiune.rol})`} aria-label="Blocheaza">
              <span className="titlu grid h-8 w-8 place-items-center bg-primar text-sm font-bold text-pe-primar">{sesiune.nume.slice(0, 1)}</span>
              <span className="hidden sm:inline">Blocheaza</span>
            </button>
          ) : (
            <button type="button" onClick={() => deschide('pin')} aria-label="Deblocheaza" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 bg-primar px-2.5 text-sm font-semibold text-pe-primar shadow-[0_3px_0_0_color-mix(in_srgb,var(--c-primar)_55%,#000)] active:translate-y-px active:shadow-none sm:px-4">
              {ICON_LACAT}<span className="hidden sm:inline">Deblocheaza</span>
            </button>
          )}
        </div>
      </div>

      {confirma && sesiune && (
        <Ecran eticheta="Confirmati deconectarea" className="bg-black/60">
          <div className="ridica colt-pixel w-full max-w-sm border border-scris/10 bg-panou p-6 text-center shadow-[var(--umbra-card)]">
            <span className="titlu mx-auto grid h-12 w-12 place-items-center bg-primar text-lg font-bold text-pe-primar">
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
  const ghid = useProfilGhid();
  const pagini = paginiPentru(sesiune, simplu, ghid);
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
      <div className="sticla colt-pixel relative mx-auto flex max-w-3xl items-stretch gap-0.5 border border-scris/10 p-1.5 shadow-[var(--umbra-card)] sm:gap-1">
        {ind && (
          <span
            aria-hidden
            className="absolute inset-y-1.5 left-0 bg-primar shadow-[0_3px_0_0_color-mix(in_srgb,var(--c-primar)_55%,#000)]"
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
                <span className={`pixel absolute right-[18%] top-1 grid h-5 min-w-5 place-items-center px-1 text-[11px] ${p.href === '/alerte' || p.href === '/chat' ? 'bg-accent text-pe-primar' : 'bg-atentie text-pe-atentie'}`}>{n}</span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
