'use client';

// Jocuri (in Acasa, sub Divertisment): doua jocuri linistite, pentru memorie, fara cronometru.
//  - Perechi: intorci cartonasele doua cate doua si cauti perechile.
//  - Culori: casa aprinde culorile pe rand; le apesi in aceeasi ordine; sirul creste cu una.
// Fiecare culoare are si o forma (pentru daltonism). Totul ruleaza local, nimic nu ajunge la backend.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Card, btnPrimar, btnSecundar } from './ui';

const CHEIE_RECORD = 'casa-jocuri';

/* ------------------------------------------------------------------ pictogramele cartonaselor */

interface Simbol { id: string; culoare: string; d: string; plin: boolean }
const SIMBOLURI: Simbol[] = [
  { id: 'inima', culoare: '#e76f51', plin: true, d: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z' },
  { id: 'stea', culoare: '#e9b949', plin: true, d: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z' },
  { id: 'soare', culoare: '#f4a261', plin: false, d: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8' },
  { id: 'luna', culoare: '#8a5a9e', plin: true, d: 'M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z' },
  { id: 'picatura', culoare: '#3d7ea6', plin: true, d: 'M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z' },
  { id: 'frunza', culoare: '#2a9d8f', plin: true, d: 'M4.5 19.5C4.5 10.5 10 4.5 20 4c-.5 10-6.5 15.5-15.5 15.5z' },
  { id: 'casa', culoare: '#c8553d', plin: true, d: 'M3.5 11.5 12 4.5l8.5 7V20h-5.5v-5h-6v5H3.5z' },
  { id: 'nota', culoare: '#d63384', plin: false, d: 'M9 18V5.5l10-2V16M9 18a2.8 2.8 0 1 1-5.6 0A2.8 2.8 0 0 1 9 18zm10-2a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z' },
];

const Pictograma = ({ s, className = 'h-10 w-10' }: { s: Simbol; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden fill={s.plin ? s.culoare : 'none'} stroke={s.culoare}
    strokeWidth={s.plin ? 1 : 2} strokeLinecap="round" strokeLinejoin="round"><path d={s.d} /></svg>
);

const amesteca = <T,>(v: T[]) => {
  const a = [...v];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

function citesteRecord(joc: string): number {
  try { return Number(JSON.parse(localStorage.getItem(CHEIE_RECORD) || '{}')[joc]) || 0; } catch { return 0; }
}
function scrieRecord(joc: string, v: number) {
  try {
    const d = JSON.parse(localStorage.getItem(CHEIE_RECORD) || '{}');
    localStorage.setItem(CHEIE_RECORD, JSON.stringify({ ...d, [joc]: v }));
  } catch { /* */ }
}

/* ------------------------------------------------------------------ sunete mici (WebAudio) */

let ctxAudio: AudioContext | null = null;
function ton(frecventa: number, durata = 0.35) {
  try {
    ctxAudio ??= new AudioContext();
    const o = ctxAudio.createOscillator();
    const g = ctxAudio.createGain();
    const t = ctxAudio.currentTime;
    o.type = 'sine';
    o.frequency.value = frecventa;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + durata);
    o.connect(g).connect(ctxAudio.destination);
    o.start(t);
    o.stop(t + durata + 0.05);
  } catch { /* fara sunet */ }
}

/* ------------------------------------------------------------------ Perechi */

const NIVELURI = [
  { id: 'usor', nume: 'Usor', perechi: 3, coloane: 3 },
  { id: 'mediu', nume: 'Mediu', perechi: 6, coloane: 4 },
  { id: 'greu', nume: 'Greu', perechi: 8, coloane: 4 },
] as const;

interface Carte { cheie: number; simbol: Simbol }

function Perechi() {
  const [nivel, setNivel] = useState<(typeof NIVELURI)[number]>(NIVELURI[0]);
  const [carti, setCarti] = useState<Carte[]>([]);
  const [intoarse, setIntoarse] = useState<number[]>([]);     // cel mult doua, cat se compara
  const [gasite, setGasite] = useState<Set<string>>(new Set());
  const [gresite, setGresite] = useState<number[]>([]);
  const [incercari, setIncercari] = useState(0);
  const blocat = useRef(false);

  const amestecaCarti = useCallback((n = nivel) => {
    const alese = amesteca(SIMBOLURI).slice(0, n.perechi);
    setCarti(amesteca([...alese, ...alese]).map((simbol, cheie) => ({ cheie, simbol })));
    setIntoarse([]); setGasite(new Set()); setGresite([]); setIncercari(0);
    blocat.current = false;
  }, [nivel]);
  useEffect(() => { amestecaCarti(); }, [amestecaCarti]);

  const gata = carti.length > 0 && gasite.size === carti.length / 2;

  const apasa = (i: number) => {
    if (blocat.current || intoarse.includes(i) || gasite.has(carti[i].simbol.id)) return;
    const noi = [...intoarse, i];
    setIntoarse(noi);
    ton(520, 0.12);
    if (noi.length < 2) return;
    setIncercari((x) => x + 1);
    const [a, b] = noi.map((k) => carti[k]);
    blocat.current = true;
    if (a.simbol.id === b.simbol.id) {
      setTimeout(() => {
        setGasite((g) => new Set(g).add(a.simbol.id));
        setIntoarse([]);
        blocat.current = false;
        ton(660, 0.2); setTimeout(() => ton(880, 0.3), 120);
      }, 450);
    } else {
      setTimeout(() => setGresite(noi), 500);
      setTimeout(() => { setIntoarse([]); setGresite([]); blocat.current = false; }, 1200);
    }
  };

  return (
    <div className="flex h-full flex-col items-center gap-3">
      <div className="flex w-full max-w-xl items-center justify-between gap-2">
        <div role="radiogroup" aria-label="Nivel" className="flex gap-1 rounded-full bg-scris/[.07] p-1">
          {NIVELURI.map((n) => (
            <button key={n.id} type="button" role="radio" aria-checked={nivel.id === n.id} onClick={() => setNivel(n)}
              className={`min-h-10 rounded-full px-4 text-sm font-semibold transition-colors duration-300 ${nivel.id === n.id ? 'bg-panou text-scris shadow-[var(--umbra-pastila)]' : 'text-estompat'}`}>
              {n.nume}
            </button>
          ))}
        </div>
        <span className="text-sm text-estompat">Incercari: <b className="font-mono text-scris">{incercari}</b></span>
      </div>

      {gata ? (
        <Final titlu="Bravo!" text={`Ai gasit toate perechile in ${incercari} incercari.`} onDinNou={() => amestecaCarti()} />
      ) : (
        <div className="grid w-full max-w-xl flex-1 content-center gap-2.5 sm:gap-3" style={{ gridTemplateColumns: `repeat(${nivel.coloane}, minmax(0, 1fr))` }}>
          {carti.map((c, i) => {
            const fata = intoarse.includes(i) || gasite.has(c.simbol.id);
            const gasita = gasite.has(c.simbol.id);
            return (
              <button key={`${nivel.id}-${c.cheie}`} type="button" onClick={() => apasa(i)}
                aria-label={fata ? c.simbol.id : 'Cartonas intors'}
                className={`carte-joc urca aspect-[4/3] max-h-28 w-full ${gresite.includes(i) ? 'clatina' : ''}`}
                style={{ animationDelay: `${i * 35}ms` }} data-intoarsa={fata ? '' : undefined}>
                <span className="fete relative block h-full w-full">
                  <span className="fata absolute inset-0 grid place-items-center rounded-2xl bg-primar/85 bg-[linear-gradient(150deg,rgb(255_255_255/.25),transparent_55%)] shadow-[var(--umbra-pastila)]">
                    <span className="h-5 w-5 rounded-full border-2 border-white/60" />
                  </span>
                  <span className={`fata fata-spate absolute inset-0 grid place-items-center rounded-2xl bg-panou shadow-[var(--umbra-pastila)] ring-2 transition-[box-shadow] ${gasita ? 'ring-ok/60' : 'ring-scris/[.06]'}`}>
                    <span className={gasita ? 'pop' : ''}><Pictograma s={c.simbol} /></span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Culori */

const CULORI = [
  { id: 'verde', nume: 'Verde', culoare: '#2a9d8f', frecventa: 330, forma: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z' },
  { id: 'galben', nume: 'Galben', culoare: '#e9b949', frecventa: 392, forma: 'M6.5 6.5h11v11h-11z' },
  { id: 'portocaliu', nume: 'Portocaliu', culoare: '#e76f51', frecventa: 440, forma: 'M12 5.5 19 18H5z' },
  { id: 'albastru', nume: 'Albastru', culoare: '#3d7ea6', frecventa: 523, forma: 'M12 4.5l7.5 7.5-7.5 7.5L4.5 12z' },
];
const PAS_ARATA_MS = 650;
const PAUZA_MS = 300;

type FazaCulori = 'start' | 'arata' | 'randul-tau' | 'bine' | 'gresit';

function Culori() {
  const [sir, setSir] = useState<number[]>([]);
  const [faza, setFaza] = useState<FazaCulori>('start');
  const [aprinsa, setAprinsa] = useState<number | null>(null);
  const [pas, setPas] = useState(0);
  const [record, setRecord] = useState(0);
  const temporizari = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => { setRecord(citesteRecord('culori')); }, []);
  useEffect(() => () => temporizari.current.forEach(clearTimeout), []);

  const dupa = (ms: number, f: () => void) => { temporizari.current.push(setTimeout(f, ms)); };

  const arata = useCallback((s: number[]) => {
    setFaza('arata');
    setPas(0);
    s.forEach((c, i) => {
      const t = 500 + i * (PAS_ARATA_MS + PAUZA_MS);
      dupa(t, () => { setAprinsa(c); ton(CULORI[c].frecventa); });
      dupa(t + PAS_ARATA_MS, () => setAprinsa(null));
    });
    dupa(500 + s.length * (PAS_ARATA_MS + PAUZA_MS), () => setFaza('randul-tau'));
  }, []);

  const incepe = () => {
    const s = [Math.floor(Math.random() * 4)];
    setSir(s);
    arata(s);
  };

  const apasa = (c: number) => {
    if (faza !== 'randul-tau') return;
    setAprinsa(c);
    ton(CULORI[c].frecventa, 0.25);
    dupa(220, () => setAprinsa(null));
    if (c !== sir[pas]) {
      setFaza('gresit');
      ton(196, 0.5);
      const realizat = sir.length - 1;
      if (realizat > record) { setRecord(realizat); scrieRecord('culori', realizat); }
      return;
    }
    if (pas + 1 < sir.length) { setPas(pas + 1); return; }
    setFaza('bine');
    const urm = [...sir, Math.floor(Math.random() * 4)];
    dupa(900, () => { setSir(urm); arata(urm); });
  };

  const mesaj = {
    start: 'Uitati-va la culori, apoi apasati-le in aceeasi ordine.',
    arata: 'Priviti...',
    'randul-tau': 'Randul dumneavoastra',
    bine: 'Bine! Inca una...',
    gresit: `Ati ajuns la ${Math.max(0, sir.length - 1)} ${sir.length - 1 === 1 ? 'culoare' : 'culori'}.`,
  }[faza];

  return (
    <div className="flex h-full flex-col items-center gap-3">
      <div className="flex w-full max-w-md items-center justify-between text-sm">
        <span key={faza} className={`aparitie font-semibold ${faza === 'gresit' ? 'text-accent' : faza === 'bine' ? 'text-ok' : 'text-scris'}`}>{mesaj}</span>
        <span className="text-estompat">Record: <b className="font-mono text-scris">{record}</b></span>
      </div>
      <div className={`grid aspect-square w-full max-w-[min(22rem,58vh)] grid-cols-2 gap-3 ${faza === 'gresit' ? 'clatina' : ''}`}>
        {CULORI.map((c, i) => (
          <button key={c.id} type="button" aria-label={c.nume} onClick={() => apasa(i)} disabled={faza !== 'randul-tau'}
            className="grid place-items-center rounded-[1.75rem] text-white transition-[transform,opacity,filter] duration-200 active:scale-95"
            style={{
              background: `linear-gradient(150deg, rgb(255 255 255 / .25), transparent 55%), ${c.culoare}`,
              opacity: aprinsa === i ? 1 : faza === 'randul-tau' ? 0.82 : 0.45,
              transform: aprinsa === i ? 'scale(1.04)' : undefined,
              filter: aprinsa === i ? 'brightness(1.18)' : undefined,
              boxShadow: aprinsa === i ? `0 0 0 4px rgb(255 255 255 / .7), 0 14px 30px -10px ${c.culoare}` : 'var(--umbra-pastila)',
            }}>
            <svg viewBox="0 0 24 24" className="h-12 w-12" aria-hidden fill="rgb(255 255 255 / .85)"><path d={c.forma} /></svg>
          </button>
        ))}
      </div>
      {(faza === 'start' || faza === 'gresit') && (
        <button type="button" className={`${btnPrimar} ridica`} onClick={incepe}>{faza === 'start' ? 'Incepe' : 'Inca o data'}</button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ comune */

function Final({ titlu, text, onDinNou }: { titlu: string; text: string; onDinNou: () => void }) {
  return (
    <div className="ridica flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <div className="pop flex gap-2">{SIMBOLURI.slice(0, 3).map((s) => <Pictograma key={s.id} s={s} className="h-9 w-9" />)}</div>
      <p className="text-3xl font-extrabold tracking-tight">{titlu}</p>
      <p className="text-estompat">{text}</p>
      <button type="button" className={btnPrimar} onClick={onDinNou}>Inca o data</button>
    </div>
  );
}

const JOCURI = [
  { id: 'perechi', nume: 'Perechi', detaliu: 'Gasiti cartonasele la fel', culoare: '#2a9d8f', simbol: SIMBOLURI[0] },
  { id: 'culori', nume: 'Culori', detaliu: 'Repetati ordinea culorilor', culoare: '#e9b949', simbol: SIMBOLURI[1] },
] as const;
type IdJoc = (typeof JOCURI)[number]['id'];

function Fereastra({ titlu, onInchide, children }: { titlu: string; onInchide: () => void; children: ReactNode }) {
  const [iese, setIese] = useState(false);
  const inchide = () => { setIese(true); setTimeout(onInchide, 260); };
  // peste tot ecranul (portal: pagina din spate are animatii cu transform)
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={titlu} data-fara-glisare
      className="fixed inset-0 z-[33] flex flex-col bg-fond px-3 pb-3 pt-3 sm:px-6"
      style={{ transition: 'transform .26s ease-in, opacity .26s ease-in', ...(iese ? { transform: 'translateY(30px)', opacity: 0 } : {}) }}>
      <div className="urca mx-auto flex h-full w-full max-w-3xl flex-col">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-semibold tracking-[-0.02em]">{titlu}</h2>
          <button type="button" className={btnSecundar} onClick={inchide}>Inchide</button>
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export default function Jocuri() {
  const [deschis, setDeschis] = useState<IdJoc | null>(null);
  const joc = JOCURI.find((j) => j.id === deschis);
  return (
    <Card className="mt-3 p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 text-base font-medium tracking-[-0.02em]">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-atentie/20 text-atentie-scris">
          <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14.5 13h-5l-1.1 1.8A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4zM8 10.5v3M6.5 12h3M16 11h.01M17.5 12.5h.01" />
          </svg>
        </span>
        Jocuri
      </h2>
      <div className="grid grid-cols-2 gap-3">
        {JOCURI.map((j) => (
          <button key={j.id} type="button" onClick={() => setDeschis(j.id)}
            className="group flex min-h-20 items-center gap-3 rounded-2xl bg-panou p-3 text-left shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.06] transition-transform duration-200 active:scale-[.97]">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl transition-transform duration-300 group-hover:-rotate-6" style={{ background: `${j.culoare}22` }}>
              <Pictograma s={j.simbol} className="h-8 w-8" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{j.nume}</span>
              <span className="block text-xs text-estompat">{j.detaliu}</span>
            </span>
          </button>
        ))}
      </div>
      {joc && (
        <Fereastra titlu={joc.nume} onInchide={() => setDeschis(null)}>
          {joc.id === 'perechi' ? <Perechi /> : <Culori />}
        </Fereastra>
      )}
    </Card>
  );
}
