'use client';

// PANA DE CURENT. Pi-ul si display-ul raman pornite pe baterie pana la 50% (apoi Arduino le taie):
//  - ECRANUL CASEI trece pe MODUL PE BATERIE: doar planul casei cu senzorii care merg pe baterie
//    (gaz, CO, flacara, temperatura), pe fundal inchis, cu banda galbena a bateriei sus si lumina
//    display-ului redusa (/__lumina). Fara meniuri: se vede de la prima privire ca e pana.
//    Sub PRAG_OPRIRE_PCT (55%, ca OPRIRE_BATERIE_PCT din backend) display-ul se STINGE: Pi-ul se
//    opreste, ramane doar placa (interfata de urgenta ESP). O atingere il aprinde TREZIT_MS.
//  - TELEFONUL (prin Tailscale) arata acelasi mod si, daca placa raspunde, ofera dupa o numaratoare
//    interfata de urgenta a placii (/urgenta/), care merge si dupa ce Pi-ul se opreste.
// "Interfata completa" (atingere pe banda / "Raman aici") opreste comutarea PAUZA_MS.
import { useEffect, useRef, useState } from 'react';
import { adresaApi, peEcranulCasei, useCasa } from '@/lib/casa';
import { culoareCamera } from '@/lib/stare';
import { CAMERE } from '@/lib/tipuri';
import FloorPlan from './FloorPlan';
import { btnPrimar } from './ui';

const PAUZA_MS = 10 * 60_000;
const ASTEPTARE_MS = 3_000;      // nu comutam la o clipire a curentului
const NUMARATOARE_S = 8;
const PRAG_OPRIRE_PCT = 55;      // = OPRIRE_BATERIE_PCT (backend/.env): Pi-ul se opreste
const TREZIT_MS = 30_000;        // display-ul stins, atins: aprins atat

async function placaRaspunde(): Promise<boolean> {
  try {
    const r = await fetch('/urgenta/stare.json', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return r.ok && (await r.json())?.urgenta === 1;
  } catch {
    return false;
  }
}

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

function lumina(mod: 'redus' | 'stins' | 'normal') {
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

function IconBaterie({ pct }: { pct: number }) {
  const culoare = pct < 0 ? 'bg-[#778da9]/50' : pct < 20 ? 'bg-accent' : pct < 50 ? 'bg-atentie' : 'bg-ok';
  return (
    <span aria-hidden className="relative mr-[.35em] inline-block h-[.95em] w-[1.9em] rounded-[.3em] border-2 border-current p-[2px] align-[-.12em]
      after:absolute after:-right-[.32em] after:top-1/4 after:h-1/2 after:w-[.18em] after:rounded-r-sm after:bg-current">
      <i className={`block h-full rounded-sm ${culoare}`} style={{ width: `${pct < 0 ? 100 : Math.min(pct, 100)}%` }} />
    </span>
  );
}

const ALARME: { nume: string; reguli: string[] }[] = [
  { nume: 'Gaz', reguli: ['gaz'] },
  { nume: 'CO', reguli: ['co'] },
  { nume: 'Foc', reguli: ['flacara', 'incendiu'] },
  { nume: 'Apa', reguli: ['apa'] },
];

function durata(ms: number) {
  const min = Math.floor(ms / 60_000);
  return min < 1 ? 'chiar acum' : min < 60 ? `de ${min} min` : `de ${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Modul pe baterie: banda bateriei, planul casei si senzorii esentiali. Nimic altceva. */
function ModBaterie({ inceput, iesi, telefon }: { inceput: number; iesi: () => void; telefon: boolean }) {
  const { stare, acum, sesiune, deschide } = useCasa();
  const date = stare.conectat;   // pe telefon: abia dupa PIN
  const b = date ? stare.sistem.baterie : -1;
  const scazuta = b >= 0 && b < 20;
  const locale = stare.sistem.alarma.split(',').filter(Boolean);
  const activ = (reguli: string[]) =>
    locale.some((x) => reguli.includes(x)) || stare.alerte.some((a) => reguli.includes(a.regula));
  const cuT = CAMERE.map((c) => stare.camere[c]).filter((c) => c.t !== undefined && culoareCamera(c, acum) !== 'gri');
  const tMedie = cuT.length ? cuT.reduce((s, c) => s + c.t!, 0) / cuT.length : undefined;
  const valori = Boolean(sesiune);

  return (
    <div role="region" aria-label="Mod pe baterie"
      className="mod-baterie aparitie fixed inset-0 z-[35] flex flex-col bg-[var(--c-fond)] text-scris">
      {/* banda bateriei: galbena (sub 20%: rosie), pe toata latimea */}
      <button type="button" onClick={iesi} aria-label="Interfata completa"
        className={`flex shrink-0 items-center gap-3 px-4 py-2.5 text-left sm:px-6 ${scazuta ? 'bg-accent text-white' : 'bg-atentie text-[#1d1a10]'}`}>
        <span className="text-[1.6rem] leading-none sm:text-[2rem]"><IconBaterie pct={b} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-[.18em] opacity-80">Mod pe baterie</span>
          <span className="block truncate text-base font-semibold sm:text-lg">Curentul lipseste {durata(acum - inceput)}</span>
        </span>
        {b >= 0 && (
          <span className="font-mono text-[2rem] font-semibold leading-none tabular-nums sm:text-[2.6rem]">{b}%</span>
        )}
      </button>

      {/* telefon: planul sus, senzorii dedesubt; ecranul de 7" si mai mare: senzorii in dreapta */}
      <div className="grid min-h-0 flex-1 content-center gap-2 p-2 sm:p-3 md:grid-cols-[1fr_160px] md:content-stretch">
        <div className="aspect-[3/2] min-h-0 rounded-2xl ring-1 ring-atentie/25 md:aspect-auto">
          <FloorPlan camere={stare.camere} persoane={[]} acum={acum} arataValori={valori} lumini={{}} />
        </div>

        {/* senzorii care raman porniti pe baterie */}
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-1 md:grid-rows-5 md:gap-1.5">
          {ALARME.map(({ nume, reguli }) => {
            const alerta = date && activ(reguli);
            return (
              <li key={nume} className={`flex min-h-0 flex-col justify-center rounded-xl px-3 py-1.5 ring-1 ${alerta ? 'animate-pulse bg-accent text-white ring-accent' : 'bg-panou ring-ok/30'}`}>
                <span className={`text-[11px] font-semibold uppercase tracking-wider ${alerta ? '' : 'text-estompat'}`}>{nume}</span>
                <span className={`text-lg font-semibold leading-tight ${alerta ? '' : date ? 'text-ok' : 'text-estompat'}`}>
                  {alerta ? 'ALERTA' : date ? 'Normal' : 'Fara date'}
                </span>
              </li>
            );
          })}
          <li className="flex min-h-0 flex-col justify-center rounded-xl bg-panou px-3 py-1.5 ring-1 ring-scris/10">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-estompat truncate">Temperatura</span>
            <span className="font-mono text-lg font-semibold leading-tight tabular-nums">
              {valori && tMedie !== undefined ? `${tMedie.toFixed(1)}°` : '–'}
            </span>
          </li>
        </ul>
      </div>
      {telefon && (
        <div className={`mx-2 mb-2 shrink-0 rounded-xl px-4 py-2.5 text-sm sm:mx-3 ${b >= 0 && b <= PRAG_OPRIRE_PCT ? 'bg-accent text-white' : 'bg-panou text-estompat ring-1 ring-scris/10'}`}>
          {b >= 0 && b <= PRAG_OPRIRE_PCT
            ? 'Sistemul principal se opreste ca sa pastreze bateria. Ramane interfata de urgenta a placii: '
            : 'Daca sistemul principal se opreste, ramane interfata de urgenta a placii: '}
          <a href="/urgenta/" className="font-semibold underline underline-offset-2">deschide-o aici</a>
          {' '}sau, pe Wi-Fi-ul casei, <span className="font-mono">casa-urgenta.local</span>
        </div>
      )}
      {!date && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 px-3 pb-2">
          <span className="text-sm text-estompat">Starea senzorilor se vede dupa deblocare.</span>
          <button type="button" className={btnPrimar} onClick={() => deschide('pin')}>Deblocheaza</button>
        </div>
      )}
      <p className="shrink-0 px-3 pb-1.5 text-center text-[11px] leading-tight text-estompat">
        Senzorii neesentiali sunt opriti ca sa economiseasca bateria · atingeti banda pentru interfata completa
      </p>
    </div>
  );
}

export default function ComutareStandby() {
  const { stare, panaTest } = useCasa();
  const live = stare.sursa === 'live' && !panaTest;   // placa reala stie de pana
  const [ecran, setEcran] = useState(true);
  const panaPublica = usePanaPublica(!ecran && stare.sursa === 'live');
  const pana = !stare.sistem.curent || panaPublica;
  // o alarma se vede pe interfata (ecranul de urgenta), cu lumina normala
  const alarma = !!stare.sistem.alarma || stare.alerte.some((a) => a.nivel === 'urgenta' && !a.confirmata);

  const [mod, setMod] = useState(false);                         // modul pe baterie
  const [numaratoare, setNumaratoare] = useState<number | null>(null);   // telefon
  const [trezit, setTrezit] = useState(false);                   // display stins, atins
  const inceput = useRef(0);
  const b = stare.conectat ? stare.sistem.baterie : -1;
  const stins = ecran && pana && mod && b >= 0 && b <= PRAG_OPRIRE_PCT && !alarma && !trezit;

  useEffect(() => {
    if (!trezit) return;
    const t = setTimeout(() => setTrezit(false), TREZIT_MS);
    return () => clearTimeout(t);
  }, [trezit]);

  useEffect(() => {
    setEcran(peEcranulCasei());
    // venit de pe placa ("Interfata completa"): nu comutam imediat inapoi
    if (new URLSearchParams(window.location.search).has('interfata')) pauza();
  }, []);

  // MODUL PE BATERIE, dupa ASTEPTARE_MS (nu comutam la o clipire a curentului)
  useEffect(() => {
    if (!pana) { setMod(false); inceput.current = 0; if (ecran) lumina('normal'); return; }
    if (!inceput.current) inceput.current = Date.now();
    if (mod) return;
    // dupa "interfata completa": revine singur la sfarsitul pauzei
    let t: ReturnType<typeof setTimeout>;
    const incearca = () => {
      if (inPauza()) { t = setTimeout(incearca, 15_000); return; }
      setMod(true);
    };
    t = setTimeout(incearca, ASTEPTARE_MS);
    return () => clearTimeout(t);
  }, [ecran, pana, mod]);

  // lumina display-ului: redusa pe baterie, normala cat dureaza o alarma
  useEffect(() => {
    if (ecran && pana && mod) lumina(alarma ? 'normal' : stins ? 'stins' : 'redus');
  }, [ecran, pana, mod, alarma, stins]);

  // TELEFONUL
  useEffect(() => {
    if (ecran || !pana || !live) { setNumaratoare(null); return; }
    let anulat = false;
    const t = setTimeout(async () => {
      if (!inPauza() && await placaRaspunde() && !anulat) setNumaratoare(NUMARATOARE_S);
    }, ASTEPTARE_MS);
    return () => { anulat = true; clearTimeout(t); };
  }, [ecran, pana, live]);

  useEffect(() => {
    if (numaratoare === null) return;
    if (numaratoare <= 0) { window.location.assign('/urgenta/'); return; }
    const t = setTimeout(() => setNumaratoare((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [numaratoare]);

  const vedere = pana && mod
    ? <ModBaterie inceput={inceput.current || Date.now()} telefon={!ecran} iesi={() => { pauza(); setMod(false); if (ecran) lumina('normal'); }} />
    : null;
  if (stins) {
    // lumina display-ului e 0: ecranul negru e doar plasa de siguranta (fara drepturi pe lumina)
    return (
      <button type="button" onClick={() => setTrezit(true)} aria-label="Aprinde ecranul"
        className="fixed inset-0 z-[36] grid cursor-pointer place-items-center bg-black text-[#2a3440]">
        <span className="text-sm">Ecran oprit pentru economisirea bateriei · {b}%</span>
      </button>
    );
  }
  if (numaratoare !== null && pana) {
    const b = stare.sistem.baterie;
    return (
      <>
      {vedere}
      <div role="alertdialog" aria-modal="true" aria-labelledby="standby-titlu"
        className="aparitie fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
        <div className="ridica w-full max-w-md rounded-[1.75rem] bg-panou p-6 text-center shadow-[var(--umbra-card)]">
          <span className="inline-flex items-center rounded-full bg-atentie/25 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-atentie-scris">
            Pana de curent
          </span>
          <h2 id="standby-titlu" className="mt-3 text-2xl font-medium tracking-tight">Casa e pe baterie{b >= 0 ? ` (${b}%)` : ''}</h2>
          <p className="mt-2 text-estompat">
            Trec pe interfata de urgenta a placii Arduino: ea merge si dupa ce sistemul principal se opreste,
            ca sa economiseasca bateria.
          </p>
          <div className="mt-5 grid gap-2">
            <a href="/urgenta/" className="inline-flex min-h-12 items-center justify-center rounded-full bg-gradient-to-b from-[#33b3a4] to-primar px-5 font-semibold text-pe-primar shadow-[var(--umbra-pastila)]">
              Treci acum ({numaratoare})
            </a>
            <button type="button" onClick={() => { pauza(); setNumaratoare(null); }}
              className="min-h-12 rounded-full bg-panou px-5 font-semibold shadow-[var(--umbra-pastila)] ring-1 ring-estompat/20">
              Raman aici
            </button>
          </div>
        </div>
      </div>
      </>
    );
  }
  return vedere;
}
