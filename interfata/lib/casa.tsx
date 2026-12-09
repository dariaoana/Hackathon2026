'use client';

// Starea casei pentru toată interfața: conexiunea la backend (WebSocket) sau
// simulatorul încorporat, sesiunea (deblocare) și acțiunile utilizatorului.
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { reducer, stareInitiala, type Mesaj } from './stare';
import { Simulator, type Scenariu } from './simulator';
import type { Sesiune, StareCasa } from './tipuri';

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? '';
const BLOCARE_MS = 2 * 60_000;

interface Context {
  stare: StareCasa;
  acum: number;
  sesiune: Sesiune | null;
  deblocheaza: (pin: string) => Promise<boolean>;
  blocheaza: () => void;
  comanda: (cmd: string) => Promise<boolean>;
  confirma: (id: number) => void;
  ajutor: () => void;
  scenariu: (s: Scenariu) => void;
  planB: () => void;
  inchideSonerie: () => void;
  inchideRaport: () => void;
}

const Ctx = createContext<Context | null>(null);

export function useCasa() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCasa în afara <CasaProvider>');
  return c;
}

async function post(cale: string, corp: unknown, token?: string) {
  const r = await fetch(`/api/${cale}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(corp ?? {}),
  });
  return r.ok ? r.json().catch(() => ({})) : null;
}

export function CasaProvider({ children }: { children: ReactNode }) {
  const [stare, dispatch] = useReducer(reducer, undefined, stareInitiala);
  const [acum, setAcum] = useState(() => Date.now());
  const [sesiune, setSesiune] = useState<Sesiune | null>(null); // DOAR în memorie
  const [simulat, setSimulat] = useState(!WS_URL);
  const sim = useRef<Simulator | null>(null);
  const sesRef = useRef(sesiune);
  sesRef.current = sesiune;

  const primeste = useCallback((m: Mesaj) => dispatch({ tip: 'mesaj', m, acum: Date.now() }), []);

  // ceasul interfeței: camerele devin gri dacă nu mai vin date
  useEffect(() => {
    const t = setInterval(() => setAcum(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // sursa datelor: simulator sau WebSocket cu reconectare automată
  useEffect(() => {
    if (simulat) {
      const s = new Simulator(primeste);
      sim.current = s;
      dispatch({ tip: 'conectat', conectat: true, sursa: 'simulator' });
      s.porneste();
      // ?test=gaz (sonerie, cadere, senzor, curent, complet): pornește direct un scenariu
      const test = new URLSearchParams(window.location.search).get('test');
      if (test) setTimeout(() => s.ruleaza(test as Scenariu), 300);
      return () => { s.opreste(); sim.current = null; };
    }
    let ws: WebSocket | null = null;
    let oprit = false;
    let pauza = 500;
    let timer: ReturnType<typeof setTimeout>;
    const conecteaza = () => {
      ws = new WebSocket(WS_URL);
      ws.onopen = () => { pauza = 500; dispatch({ tip: 'conectat', conectat: true, sursa: 'live' }); };
      ws.onmessage = (e) => {
        try {
          const d = JSON.parse(String(e.data));
          (Array.isArray(d) ? d : [d]).forEach(primeste);
        } catch { /* mesaj invalid: ignorat */ }
      };
      ws.onclose = () => {
        dispatch({ tip: 'conectat', conectat: false, sursa: 'live' });
        if (!oprit) timer = setTimeout(conecteaza, (pauza = Math.min(pauza * 2, 10_000)));
      };
    };
    conecteaza();
    return () => { oprit = true; clearTimeout(timer); ws?.close(); };
  }, [simulat, primeste]);

  // blocare automată după 2 minute fără atingere
  useEffect(() => {
    if (!sesiune) return;
    let t = setTimeout(() => setSesiune(null), BLOCARE_MS);
    const activ = () => { clearTimeout(t); t = setTimeout(() => setSesiune(null), BLOCARE_MS); };
    window.addEventListener('pointerdown', activ);
    window.addEventListener('keydown', activ);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', activ); window.removeEventListener('keydown', activ); };
  }, [sesiune]);

  const deblocheaza = useCallback(async (pin: string) => {
    if (sim.current) {
      // simulator: 123456 = Ion (locatar), 000000 = administrator, 111111 = vizitator
      const conturi: Record<string, Sesiune> = {
        '123456': { rol: 'locatar', nume: 'Ion' },
        '000000': { rol: 'admin', nume: 'Administrator' },
        '111111': { rol: 'vizitator', nume: 'Vizitator' },
      };
      const s = conturi[pin] ?? null;
      setSesiune(s);
      return Boolean(s);
    }
    const r = await post('auth/pin', { pin });
    if (r?.token) { setSesiune({ rol: r.rol, nume: r.nume, token: r.token }); return true; }
    return false;
  }, []);

  const comanda = useCallback(async (cmd: string) => {
    if (sim.current) { sim.current.comanda(cmd); return true; }
    return Boolean(await post('comenzi', { comanda: cmd }, sesRef.current?.token));
  }, []);

  const confirma = useCallback((id: number) => {
    if (sim.current) sim.current.confirma(id);
    else void post(`alerte/${id}/confirma`, {}, sesRef.current?.token);
  }, []);

  const ajutor = useCallback(() => {
    if (sim.current) sim.current.ajutor();
    else void post('ajutor', {}, sesRef.current?.token); // merge fără PIN
  }, []);

  const valoare = useMemo<Context>(() => ({
    stare, acum, sesiune, deblocheaza, comanda, confirma, ajutor,
    blocheaza: () => setSesiune(null),
    scenariu: (s) => sim.current?.ruleaza(s),
    planB: () => { setSimulat(true); setTimeout(() => sim.current?.ruleaza('complet'), 500); },
    inchideSonerie: () => dispatch({ tip: 'inchide_sonerie' }),
    inchideRaport: () => dispatch({ tip: 'inchide_raport' }),
  }), [stare, acum, sesiune, deblocheaza, comanda, confirma, ajutor]);

  return <Ctx.Provider value={valoare}>{children}</Ctx.Provider>;
}
