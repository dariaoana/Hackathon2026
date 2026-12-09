'use client';

// Tema (luminoasa / intunecata / automata) si luminozitatea ecranului.
// Se tin pe dispozitiv (localStorage): sunt preferinte de afisare, nu date personale.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type Tema = 'luminoasa' | 'intunecata' | 'automata';

const CHEIE_TEMA = 'casa-tema';
const CHEIE_LUMINOZITATE = 'casa-luminozitate';
export const LUMINOZITATE_MIN = 0.6;
export const LUMINOZITATE_MAX = 1.3;

/** Automata: intunecata intre 20:00 si 07:00 (ecranul din casa nu orbeste noaptea). */
export const eNoapte = (d = new Date()) => d.getHours() >= 20 || d.getHours() < 7;

function aplica(tema: Tema, luminozitate: number) {
  const intunecat = tema === 'intunecata' || (tema === 'automata' && eNoapte());
  const html = document.documentElement;
  html.classList.toggle('dark', intunecat);
  if (Math.abs(luminozitate - 1) < 0.01) html.style.removeProperty('--luminozitate');
  else html.style.setProperty('--luminozitate', String(luminozitate));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', intunecat ? '#0d1b2a' : '#f7f3ea');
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
}

const Ctx = createContext<CtxTema | null>(null);
export const useTema = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTema in afara <TemaProvider>');
  return c;
};

export function TemaProvider({ children }: { children: ReactNode }) {
  const [tema, setT] = useState<Tema>('automata');
  const [luminozitate, setL] = useState(1);
  const [intunecat, setIntunecat] = useState(false);

  useEffect(() => {
    setT(citeste<Tema>(CHEIE_TEMA, 'automata', (x) => (['luminoasa', 'intunecata', 'automata'].includes(x) ? (x as Tema) : null)));
    setL(citeste(CHEIE_LUMINOZITATE, 1, (x) => {
      const n = Number(x);
      return Number.isFinite(n) && n >= LUMINOZITATE_MIN && n <= LUMINOZITATE_MAX ? n : null;
    }));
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

  return <Ctx.Provider value={{ tema, luminozitate, intunecat, setTema, setLuminozitate }}>{children}</Ctx.Provider>;
}
