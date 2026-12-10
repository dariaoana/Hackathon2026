'use client';

// PANA DE CURENT. Arduino doar semnaleaza ("curent": 0 si procentul bateriei) si comuta releul pe
// baterie; senzorii, luminile si Pi-ul merg mai departe ca de obicei. Interfata face restul:
//  - ecranul devine MINIMAL: doar bateria (procentul mare) si de cat timp lipseste curentul;
//  - lumina display-ului scade (/__lumina, deploy/server_interfata.py) si revine cand vine curentul;
//  - o alarma ACTIVA (gaz, foc, CO chiar acum) are prioritate: ecranul minimal se ridica, lumina revine;
//    o alerta urgenta neconfirmata apare ca banda rosie pe ecranul minimal, cu lumina normala;
//  - o atingere duce la interfata completa (PAUZA_MS), apoi ecranul minimal revine singur.
// Pe telefon (prin Tailscale) se vede acelasi ecran; starea vine si fara PIN, din GET /health.
import { useEffect, useRef, useState } from 'react';
import { adresaApi, peEcranulCasei, useCasa, useAcum } from '@/lib/casa';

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

/** Bateria mare: conturul, umplerea (verde / galben / rosu) si varful. */
function Baterie({ pct }: { pct: number }) {
  const culoare = pct < 0 ? 'bg-estompat/40' : pct < 20 ? 'bg-accent' : pct < 50 ? 'bg-atentie' : 'bg-ok';
  return (
    <span aria-hidden className="relative block h-[clamp(4.5rem,16vh,7.5rem)] w-[clamp(9rem,32vh,15rem)] rounded-[1.4rem] border-[5px] border-scris/70 p-2
      after:absolute after:-right-[16px] after:top-1/2 after:h-[38%] after:w-[10px] after:-translate-y-1/2 after:rounded-r-md after:bg-scris/70">
      <i className={`block h-full rounded-[.8rem] transition-[width] duration-700 ${culoare} ${pct >= 0 && pct < 20 ? 'animate-pulse' : ''}`}
        style={{ width: `${pct < 0 ? 100 : Math.max(4, Math.min(pct, 100))}%` }} />
    </span>
  );
}

/** Ecranul minimal pe baterie: procentul si durata penei. Nimic altceva. */
function EcranBaterie({ inceput, iesi, urgente }: { inceput: number; iesi: () => void; urgente: number }) {
  const { stare } = useCasa();
  const acum = useAcum();
  const b = stare.conectat ? stare.sistem.baterie : -1;
  return (
    <button type="button" onClick={iesi} aria-label="Pana de curent. Atingeti pentru interfata completa"
      className="aparitie fixed inset-0 z-[35] flex cursor-pointer flex-col items-center justify-center gap-5 bg-[#050707] px-6 text-center text-scris">
      <Baterie pct={b} />
      {b >= 0
        ? <span className="cifre text-[clamp(4rem,19vh,8.5rem)] leading-none" aria-label={`Baterie ${b} la suta`}>{b}%</span>
        : <span className="text-xl text-estompat">Nivelul bateriei nu se poate masura</span>}
      <span className="text-lg text-estompat">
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
