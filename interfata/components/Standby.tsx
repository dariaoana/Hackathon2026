'use client';

// PANA DE CURENT. Arduino doar semnaleaza ("curent": 0 si procentul bateriei) si comuta releul pe
// baterie; senzorii, luminile si Pi-ul merg mai departe ca de obicei. Interfata face restul:
//  - ecranul devine MINIMAL: casa sub domul Dome, care se micsoreaza pe masura ce scade bateria,
//    valorile senzorilor deasupra, procentul mare si de cat timp lipseste curentul;
//  - lumina display-ului scade (/__lumina, deploy/server_interfata.py) si revine cand vine curentul;
//  - o alarma ACTIVA (gaz, foc, CO chiar acum) are prioritate: ecranul minimal se ridica, lumina revine;
//    o alerta urgenta neconfirmata apare ca banda rosie pe ecranul minimal, cu lumina normala;
//  - o atingere duce la interfata completa (PAUZA_MS), apoi ecranul minimal revine singur.
// Pe telefon (prin Tailscale) se vede acelasi ecran; starea vine si fara PIN, din GET /health.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { adresaApi, peEcranulCasei, useCasa, useAcum } from '@/lib/casa';
import { culoareCamera } from '@/lib/stare';
import { CAMERE } from '@/lib/tipuri';

const PAUZA_MS = 10 * 60_000;
const ASTEPTARE_MS = 3_000;      // nu comutam la o clipire a curentului

const VERIFICARE_PUBLICA_MS = 10_000;

/** Pe telefon, datele live vin abia dupa PIN. Ca pana sa se vada si inainte, intrebam ruta
 *  publica GET /health ("curent": 0 = pe baterie; nu are date personale). */
function usePanaPublica(activ: boolean): boolean {
  const [pana, setPana] = useState(false);
  useEffect(() => {
    if (!activ) { setPana(false); return; }
    let anulat = false;
    const verifica = async () => {
      try {
        const r = await fetch(`${adresaApi()}/health`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
        const j = r.ok ? await r.json() : null;
        if (!anulat && j) setPana(j.curent === 0);
      } catch { /* fara retea: ramane ce stiam */ }
    };
    void verifica();
    const t = setInterval(verifica, VERIFICARE_PUBLICA_MS);
    return () => { anulat = true; clearInterval(t); };
  }, [activ]);
  return pana;
}

function lumina(mod: 'redus' | 'normal') {
  try {
    if (mod !== 'normal') sessionStorage.setItem('lumina-redusa', '1');
    else if (!sessionStorage.getItem('lumina-redusa')) return;   // n-am redus-o noi: n-o atingem
    else sessionStorage.removeItem('lumina-redusa');
  } catch { /* fara sessionStorage */ }
  void fetch('/__lumina', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mod }) })
    .catch(() => {});
}

function inPauza(): boolean {
  try {
    const t = Number(sessionStorage.getItem('standby-pauza'));
    return t > 0 && Date.now() - t < PAUZA_MS;
  } catch {
    return false;
  }
}
function pauza() {
  try { sessionStorage.setItem('standby-pauza', String(Date.now())); } catch { /* */ }
}


function durata(ms: number) {
  const min = Math.floor(ms / 60_000);
  return min < 1 ? 'chiar acum' : min < 60 ? `de ${min} min` : `de ${Math.floor(min / 60)} h ${min % 60} min`;
}

// Desenul: casa din pixeli pe pamant si domul de deasupra, din blocuri pe un arc. Raza domului
// urmeaza bateria: plina = un dom larg si inalt; cu cat scade, domul coboara spre acoperis.
const SOL = 214, CX = 200;
const R_MIN = 92, R_MAX = 186;     // raza domului la 0% si la 100% (unitati viewBox)

/** Casa sub dom: blocurile domului, umplerea lui care respira, casa cu fereastra aprinsa. */
function CasaSubDom({ pct }: { pct: number }) {
  const p = pct < 0 ? 1 : Math.max(0, Math.min(pct, 100)) / 100;
  const r = R_MIN + (R_MAX - R_MIN) * p;
  const culoare = pct < 0 ? 'var(--c-estompat)' : pct < 20 ? 'var(--c-accent)' : pct < 50 ? 'var(--c-atentie)' : 'var(--c-secundar)';
  const blocuri = Math.round((Math.PI * r) / 13);
  // acoperisul in trepte, de jos in sus
  const trepte = Array.from({ length: 5 }, (_, i) => ({ x: CX - 54 + i * 10, w: 108 - i * 20, y: 148 - i * 9 }));
  return (
    <svg viewBox="0 0 400 230" className="h-full w-auto max-w-full" aria-hidden>
      {/* interiorul domului: spatiul aparat */}
      {/* transparenta pe <g>: animate-pulse schimba opacity pe path si ar face umplerea opaca */}
      <g opacity=".12"><path d={`M${CX - r} ${SOL} A${r} ${r} 0 0 1 ${CX + r} ${SOL} Z`} style={{ fill: culoare }} className="animate-pulse" /></g>
      {/* domul: blocuri de pixeli pe arc */}
      {Array.from({ length: blocuri + 1 }, (_, i) => {
        const u = Math.PI - (i / blocuri) * Math.PI;
        return <rect key={i} x={CX + r * Math.cos(u) - 4.5} y={SOL - r * Math.sin(u) - 4.5} width="9" height="9" style={{ fill: culoare, transition: 'x .8s ease, y .8s ease' }} />;
      })}
      {/* senzorul din varful domului */}
      <rect x={CX - 6} y={SOL - r - 6} width="12" height="12" fill="#fff" style={{ transition: 'y .8s ease' }} />

      {/* casa */}
      {trepte.map((t, i) => <rect key={i} x={t.x} y={t.y} width={t.w} height="9" style={{ fill: 'var(--c-primar)' }} opacity={1 - i * 0.08} />)}
      <rect x={CX - 46} y="157" width="92" height={SOL - 157} style={{ fill: 'var(--c-panou)', stroke: 'var(--c-scris)' }} strokeOpacity=".3" strokeWidth="2" />
      <rect x={CX - 34} y="168" width="22" height="18" fill="#ffd76a" opacity=".9" />
      <rect x={CX + 12} y="168" width="22" height="18" style={{ fill: 'var(--c-fond)' }} />
      <rect x={CX - 9} y="190" width="18" height={SOL - 190} style={{ fill: 'var(--c-primar)' }} />
      {/* pamantul */}
      {Array.from({ length: 24 }, (_, i) => (
        <rect key={i} x={8 + i * 16} y={SOL + 2} width="13" height="5" style={{ fill: 'var(--c-scris)' }} opacity={i % 3 === 0 ? 0.3 : 0.15} />
      ))}
    </svg>
  );
}

/** Valorile de baza ale casei, deasupra desenului (pe baterie unii senzori sunt opriti: apar doar cei vii). */
function ValoriStandby() {
  const { stare } = useCasa();
  const acum = useAcum();
  const vii = CAMERE.filter((c) => culoareCamera(stare.camere[c], acum) !== 'gri' || stare.camere[c].economie);
  const lista = (k: 't' | 'gaz' | 'co' | 'aer') => vii.map((c) => stare.camere[c][k]).filter((n): n is number => n !== undefined);
  const t = lista('t'), gaz = lista('gaz'), co = lista('co'), aer = lista('aer');
  const valori = [
    t.length ? { e: 'TEMP', v: `${(t.reduce((a, b) => a + b, 0) / t.length).toFixed(1)}°`, ok: true } : null,
    gaz.length ? { e: 'GAZ', v: String(Math.max(...gaz)), ok: Math.max(...gaz) < 300 } : null,
    co.length ? { e: 'CO', v: String(Math.max(...co)), ok: Math.max(...co) < 250 } : null,
    aer.length ? { e: 'CO2', v: String(Math.max(...aer)), ok: Math.max(...aer) < 350 } : null,
  ].filter((x) => x !== null);
  if (!valori.length) return null;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {valori.map((x) => (
        <span key={x.e} className={`colt-pixel flex items-baseline gap-2.5 border-2 bg-panou px-4 py-2 ${x.ok ? 'border-scris/15' : 'border-accent'}`}>
          <span className="pixel text-[12px] text-estompat">{x.e}</span>
          <b className={`cifre text-[clamp(1.5rem,5vh,2.25rem)] leading-none ${x.ok ? 'text-scris' : 'text-accent'}`}>{x.v}</b>
        </span>
      ))}
    </div>
  );
}

// Ecranul pe baterie are mereu culorile temei intunecate (si cand interfata e pe tema deschisa): se
// vede bine cu lumina display-ului redusa. Suprascriem si --color-* (Tailwind), nu doar --c-*: acelea
// sunt calculate o data, pe <html>, si n-ar urma schimbarea de aici.
const NOAPTE = Object.fromEntries(Object.entries({
  fond: '#140d26', panou: '#21173d', scris: '#f1ecff', estompat: '#b9b0d6', primar: '#8b5cf6',
  'pe-primar': '#ffffff', secundar: '#2dd4bf', ok: '#2dd4bf', atentie: '#fbbf24', accent: '#ff5d73',
}).flatMap(([k, v]) => [[`--c-${k}`, v], [`--color-${k}`, v]])) as CSSProperties;

/** Ecranul minimal pe baterie: valorile senzorilor, casa sub dom (domul scade cu bateria), procentul. */
function EcranBaterie({ inceput, iesi, urgente }: { inceput: number; iesi: () => void; urgente: number }) {
  const { stare } = useCasa();
  const acum = useAcum();
  const b = stare.conectat ? stare.sistem.baterie : -1;
  return (
    <button type="button" onClick={iesi} aria-label="Pana de curent. Atingeti pentru interfata completa"
      style={{ ...NOAPTE, background: 'radial-gradient(ellipse at 50% 55%, #2f1f57 0%, #1d1238 55%, #140d26 100%)' }}
      className="aparitie fixed inset-0 z-[35] flex cursor-pointer flex-col items-center justify-center gap-3 px-6 pb-8 pt-10 text-center text-scris">
      <ValoriStandby />
      <div className="flex min-h-0 w-full flex-1 justify-center"><CasaSubDom pct={b} /></div>
      {b >= 0
        ? <span className="flex items-baseline gap-3" aria-label={`Baterie ${b} la suta`}>
            <span className="pixel text-[13px] text-estompat">BATERIE</span>
            <span className="cifre text-[clamp(3rem,13vh,6rem)] leading-none">{b}%</span>
          </span>
        : <span className="text-xl text-estompat">Nivelul bateriei nu se poate masura</span>}
      <span className="text-base text-estompat">
        Pana de curent · casa e pe baterie <span className="whitespace-nowrap">{durata(acum - inceput)}</span>
      </span>
      {urgente > 0 && (
        <span role="alert" className="absolute inset-x-0 top-0 animate-pulse bg-accent px-4 py-2.5 text-base font-semibold text-white">
          {urgente === 1 ? 'O alerta urgenta neconfirmata · atingeti ca sa o vedeti' : `${urgente} alerte urgente neconfirmate · atingeti ca sa le vedeti`}
        </span>
      )}
      <span className="absolute inset-x-0 bottom-4 text-xs text-estompat/60">Atingeti pentru interfata completa</span>
    </button>
  );
}

export default function ComutareStandby() {
  const { stare } = useCasa();
  const [ecran, setEcran] = useState(true);
  const panaPublica = usePanaPublica(!ecran && stare.sursa === 'live');
  const pana = !stare.sistem.curent || panaPublica;
  // alarma locala ACTIVA (gaz, CO, foc): interfata obisnuita, cu lumina normala
  const alarma = !!stare.sistem.alarma;
  // alerte urgente neconfirmate (pot fi si vechi): banda rosie pe ecranul minimal, lumina normala
  const urgente = stare.alerte.filter((a) => a.nivel === 'urgenta' && !a.confirmata).length;
  const [mod, setMod] = useState(false);
  const inceput = useRef(0);

  useEffect(() => {
    setEcran(peEcranulCasei());
    if (new URLSearchParams(window.location.search).has('interfata')) pauza();
  }, []);

  // ECRANUL PE BATERIE, dupa ASTEPTARE_MS; dupa "interfata completa" revine singur la sfarsitul pauzei
  useEffect(() => {
    if (!pana) { setMod(false); inceput.current = 0; if (ecran) lumina('normal'); return; }
    if (!inceput.current) inceput.current = Date.now();
    if (mod) return;
    let t: ReturnType<typeof setTimeout>;
    const incearca = () => {
      if (inPauza()) { t = setTimeout(incearca, 15_000); return; }
      setMod(true);
    };
    t = setTimeout(incearca, ASTEPTARE_MS);
    return () => clearTimeout(t);
  }, [ecran, pana, mod]);

  // lumina display-ului: redusa cat e pe baterie, normala cat dureaza o alarma
  useEffect(() => {
    if (ecran && pana) lumina(alarma || urgente > 0 ? 'normal' : 'redus');
  }, [ecran, pana, alarma, urgente]);

  if (!pana || !mod || alarma) return null;
  return <EcranBaterie inceput={inceput.current || Date.now()} urgente={urgente} iesi={() => { pauza(); setMod(false); }} />;
}
