'use client';

// Tema (luminoasa / intunecata / automata), luminozitatea ecranului si marimea interfetei.
// Se tin pe dispozitiv (localStorage): sunt preferinte de afisare, nu date personale.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type Tema = 'luminoasa' | 'intunecata' | 'automata';

const CHEIE_TEMA = 'casa-tema-lumen';   // cheie noua la trecerea la tema Lumen: implicit intunecata
const CHEIE_LUMINOZITATE = 'casa-luminozitate';
export const LUMINOZITATE_MIN = 0.6;
export const LUMINOZITATE_MAX = 1.3;
const CHEIE_MARIME = 'casa-marime';
/** Treptele de marime a interfetei (1 = normal). Aceleasi limite si in SCRIPT_TEMA (lib/kiosk.ts). */
export const MARIMI = [0.8, 0.9, 1, 1.15, 1.3, 1.5];

const CHEIE_ACCES = 'casa-acces';

/** Optiunile din Accesibilitate. Fiecare cheie = atributul data-<cheie> de pe <html> (globals.css). */
export interface Acces {
  contrast: boolean;
  inversat: boolean;
  gri: boolean;
  daltonism: '' | 'rg' | 'ag';
  font: boolean;
  'fara-animatii': boolean;
  /** Folosire cu o mana: interfata se aduna spre partea aleasa, unde ajunge degetul mare. */
  mana: '' | 'stanga' | 'dreapta';
  /** Anti-tremor: un buton se apasa doar daca il tii apasat ~0,45 s (atingerile intamplatoare nu fac nimic). */
  tremor: boolean;
  /** Mod calm: fara clipiri, animatii, sunete si vibratii; culori mai blande. */
  calm: boolean;
  /** Spatiere larga intre litere, cuvinte si randuri (dislexie). */
  spatiat: boolean;
  /** Scanare: evidentiaza pe rand butoanele; un singur buton / pedala / Space alege. */
  scanare: boolean;
}
export const ACCES_IMPLICIT: Acces = {
  contrast: false, inversat: false, gri: false, daltonism: '', font: false, 'fara-animatii': false, mana: '',
  tremor: false, calm: false, spatiat: false, scanare: false,
};

function aplicaAcces(a: Acces) {
  for (const [cheie, v] of Object.entries(a)) {
    if (v) document.documentElement.setAttribute(`data-${cheie}`, v === true ? '' : v);
    else document.documentElement.removeAttribute(`data-${cheie}`);
  }
}

function accesValid(x: string): Acces | null {
  try {
    const o = JSON.parse(x) ?? {};
    return {
      contrast: o.contrast === true, inversat: o.inversat === true, gri: o.gri === true,
      daltonism: o.daltonism === 'rg' || o.daltonism === 'ag' ? o.daltonism : '',
      font: o.font === true, 'fara-animatii': o['fara-animatii'] === true,
      mana: o.mana === 'stanga' || o.mana === 'dreapta' ? o.mana : '',
      tremor: o.tremor === true, calm: o.calm === true, spatiat: o.spatiat === true, scanare: o.scanare === true,
    };
  } catch {
    return null;
  }
}

/** Automata: intunecata intre 20:00 si 07:00 (ecranul din casa nu orbeste noaptea). */
export const eNoapte = (d = new Date()) => d.getHours() >= 20 || d.getHours() < 7;

function aplica(tema: Tema, luminozitate: number) {
  const intunecat = tema === 'intunecata' || (tema === 'automata' && eNoapte());
  const html = document.documentElement;
  html.classList.toggle('dark', intunecat);
  if (Math.abs(luminozitate - 1) < 0.01) html.style.removeProperty('--luminozitate');
  else html.style.setProperty('--luminozitate', String(luminozitate));
  // sub 100%: strat negru (ieftin); peste 100%: filtru (globals.css)
  html.toggleAttribute('data-luminos', luminozitate > 1.01);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', intunecat ? '#140d26' : '#e3f6f4');
}

// zoom (nu font-size): mareste tot, si textele in px, si butoanele, si planul casei
function aplicaMarime(marime: number) {
  const html = document.documentElement;
  // data-marit: pentru regulile din globals.css (media query-urile nu stiu de zoom)
  html.toggleAttribute('data-marit', marime > 1);
  if (marime === 1) html.style.removeProperty('--marime');
  else html.style.setProperty('--marime', String(marime));
}

function citeste<T>(cheie: string, implicit: T, valid: (x: string) => T | null): T {
  try {
    const v = localStorage.getItem(cheie);
    return v === null ? implicit : (valid(v) ?? implicit);
  } catch {
    return implicit;
  }
}

interface CtxTema {
  tema: Tema;
  luminozitate: number;
  intunecat: boolean;
  setTema: (t: Tema) => void;
  setLuminozitate: (l: number) => void;
  marime: number;
  setMarime: (m: number) => void;
  acces: Acces;
  setAcces: (schimbare: Partial<Acces>) => void;
  /** Tema, luminozitatea, marimea si accesibilitatea inapoi la valorile initiale. */
  reseteaza: () => void;
}

const Ctx = createContext<CtxTema | null>(null);
export const useTema = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTema in afara <TemaProvider>');
  return c;
};

export function TemaProvider({ children }: { children: ReactNode }) {
  const [tema, setT] = useState<Tema>('intunecata');
  const [luminozitate, setL] = useState(1);
  const [intunecat, setIntunecat] = useState(false);
  const [marime, setM] = useState(1);
  const [acces, setA] = useState<Acces>(ACCES_IMPLICIT);

  useEffect(() => {
    setT(citeste<Tema>(CHEIE_TEMA, 'intunecata', (x) => (['luminoasa', 'intunecata', 'automata'].includes(x) ? (x as Tema) : null)));
    setL(citeste(CHEIE_LUMINOZITATE, 1, (x) => {
      const n = Number(x);
      return Number.isFinite(n) && n >= LUMINOZITATE_MIN && n <= LUMINOZITATE_MAX ? n : null;
    }));
    const salvata = citeste(CHEIE_MARIME, 1, (x) => (MARIMI.includes(Number(x)) ? Number(x) : null));
    setM(salvata);
    aplicaMarime(salvata);
    const a = citeste(CHEIE_ACCES, ACCES_IMPLICIT, accesValid);
    setA(a);
    aplicaAcces(a);
  }, []);

  // aplica acum si, la "automata", verifica ora o data pe minut
  useEffect(() => {
    const f = () => { aplica(tema, luminozitate); setIntunecat(document.documentElement.classList.contains('dark')); };
    f();
    if (tema !== 'automata') return;
    const t = setInterval(f, 60_000);
    return () => clearInterval(t);
  }, [tema, luminozitate]);

  const setTema = useCallback((t: Tema) => {
    setT(t);
    try { localStorage.setItem(CHEIE_TEMA, t); } catch { /* fara stocare: ramane pana la reincarcare */ }
  }, []);
  const setLuminozitate = useCallback((l: number) => {
    const v = Math.min(LUMINOZITATE_MAX, Math.max(LUMINOZITATE_MIN, Math.round(l * 100) / 100));
    setL(v);
    try { localStorage.setItem(CHEIE_LUMINOZITATE, String(v)); } catch { /* idem */ }
  }, []);

  const setMarime = useCallback((m: number) => {
    setM(m);
    aplicaMarime(m);
    try { localStorage.setItem(CHEIE_MARIME, String(m)); } catch { /* idem */ }
  }, []);

  const setAcces = useCallback((schimbare: Partial<Acces>) => {
    const nou = { ...acces, ...schimbare };
    setA(nou);
    aplicaAcces(nou);
    try { localStorage.setItem(CHEIE_ACCES, JSON.stringify(nou)); } catch { /* idem */ }
  }, [acces]);

  const reseteaza = useCallback(() => {
    setT('intunecata');
    setL(1);
    setM(1);
    setA(ACCES_IMPLICIT);
    aplicaMarime(1);
    aplicaAcces(ACCES_IMPLICIT);
    try { [CHEIE_TEMA, CHEIE_LUMINOZITATE, CHEIE_MARIME, CHEIE_ACCES].forEach((c) => localStorage.removeItem(c)); } catch { /* idem */ }
  }, []);

  return <Ctx.Provider value={{ tema, luminozitate, intunecat, setTema, setLuminozitate, marime, setMarime, acces, setAcces, reseteaza }}>{children}</Ctx.Provider>;
}
