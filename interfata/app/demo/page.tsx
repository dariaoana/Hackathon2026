'use client';

// Demo-uri pentru prezentare: trei lucruri interactive, fara backend si fara camera reala.
//  1. Mana ridicata la camera = cerere de ajutor (pentru ORICE persoana din casa, nu doar cu dizabilitati)
//  2. Urmarirea pozitiei: camera recunoaste fata, senzorul de prezenta confirma
//  3. Pragul de asteptare la cadere in baie, care scade si creste dupa rutina persoanei
// Cu placa conectata (stare.sursa === 'live') fiecare demo arata si ce se intampla ACUM pe placa: camera, PIR-urile si
// pragurile reale (GET /demo/praguri). Fara placa raman simularile din browser.
// Se deschide din Setari → Test → „Demo-uri prezentare”. Textele sunt scrise fara diacritice (ca in restul interfetei).
import { useEffect, useRef, useState } from 'react';
import { Card, Titlu, btnPericol, btnPrimar, btnSecundar } from '@/components/ui';
import { cerere, peEcranulCasei, useAcum, useCasa } from '@/lib/casa';
import { CAMERE, NUME_CAMERA, type CameraId } from '@/lib/tipuri';

const eticheta = 'pixel text-[11px] text-estompat';

/** Chenarul „Pe placa”: apare doar cand ecranul e legat de placa reala. */
function PePlaca({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 border-l-4 border-ok bg-fond p-3"><p className={`${eticheta} text-ok`}>PE PLACA, ACUM</p>{children}</div>;
}

// ------------------------------------------------------------------ 1. mana ridicata

const TINUTA_S = 2;   // viziune/config.py: MANA_TINUTA_S

function GestReal() {
  const { stare } = useCasa();
  const a = stare.alerte.find((x) => x.regula === 'ajutor' && /mana ridicata/i.test(x.mesaj));
  return (
    <PePlaca>
      {a ? (
        <div role="alert" className="mt-2 bg-accent p-3 text-pe-atentie"><p className="font-bold">{a.mesaj}</p><p className="text-sm">Gestul a fost vazut de camera reala. Confirma alt locatar ca sa deblocheze ecranul.</p></div>
      ) : (
        <p className="mt-1 text-sm">Ridica mana in fata camerei de la intrare si tine-o sus 2 secunde. Alerta apare aici si pe ecranul casei.</p>
      )}
    </PePlaca>
  );
}

function DemoGest() {
  const { stare } = useCasa();
  const [progres, setProgres] = useState(0);        // 0..1
  const [sus, setSus] = useState(false);
  const [alarma, setAlarma] = useState(false);
  const start = useRef(0);

  useEffect(() => {
    if (!sus || alarma) return;
    start.current = performance.now();
    const t = setInterval(() => {
      const p = Math.min(1, (performance.now() - start.current) / (TINUTA_S * 1000));
      setProgres(p);
      if (p >= 1) { setAlarma(true); clearInterval(t); }
    }, 50);
    return () => clearInterval(t);
  }, [sus, alarma]);

  const lasa = () => { setSus(false); if (!alarma) setProgres(0); };
  const reset = () => { setSus(false); setAlarma(false); setProgres(0); };

  return (
    <Card className="p-4 sm:p-5">
      <p className={eticheta}>1 · MANA RIDICATA</p>
      <h2 className="mt-1 text-lg font-bold">Ridici mana in fata camerei si vine ajutor</h2>
      {stare.sursa === 'live' && <div className="mt-3"><GestReal /></div>}
      <p className={`${eticheta} ${stare.sursa === 'live' ? 'mt-1' : 'hidden'}`}>SIMULARE (FARA CAMERA)</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-[180px_1fr]">
        <svg viewBox="0 0 120 150" className="mx-auto h-40 w-32" role="img" aria-label={sus ? 'Persoana cu mana ridicata' : 'Persoana cu mana jos'}>
          <g stroke="currentColor" strokeWidth="5" strokeLinecap="round" fill="none">
            <circle cx="60" cy="28" r="14" />
            <path d="M60 42v52M60 94 42 140M60 94l18 46M60 56 38 76" />
            <path d={sus ? 'M60 56 82 30 82 6' : 'M60 56 82 76 82 96'} className={sus ? 'text-accent' : ''} />
          </g>
        </svg>
        <div>
          <div className="h-3 w-full bg-scris/10" role="progressbar" aria-valuemin={0} aria-valuemax={TINUTA_S} aria-valuenow={Math.round(progres * TINUTA_S * 10) / 10} aria-label="Cat timp ai tinut mana sus">
            <div className="h-full bg-accent" style={{ width: `${progres * 100}%` }} />
          </div>
          <p className="mt-1 text-sm text-estompat">{alarma ? 'Gest recunoscut' : sus ? `Tine mana sus… ${(progres * TINUTA_S).toFixed(1)} / ${TINUTA_S} s` : `Tine apasat butonul: mana trebuie sa stea sus ${TINUTA_S} secunde`}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btnPrimar} onPointerDown={() => !alarma && setSus(true)} onPointerUp={lasa} onPointerLeave={lasa} onPointerCancel={lasa}
              onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !alarma) setSus(true); }} onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') lasa(); }}>
              RIDICA MANA (tine apasat)
            </button>
            {alarma && <button type="button" className={btnSecundar} onClick={reset}>RESETEAZA</button>}
          </div>
          {alarma && (
            <div role="alert" className="mt-3 bg-accent p-3 text-pe-atentie">
              <p className="font-bold">URGENTA: Ion a cerut ajutor cu mana ridicata (hol)</p>
              <p className="text-sm">Ecranul se blocheaza pana confirma alt locatar. Familia primeste notificare pe telefon.</p>
            </div>
          )}
          <p className="mt-3 text-sm leading-relaxed text-estompat">
            Camera nu cauta o palma deschisa: cere o mana tinuta mai sus de umar 2 secunde, ca sa o poata face si cine are mobilitate redusa.
            Merge pentru <b>oricine</b> din casa, nu doar pentru persoanele cu dizabilitati. O mana ridicata scurt (salut, aranjat parul) nu face nimic.
          </p>
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ 2. urmarirea pozitiei

type Pas = { camera: CameraId; cine: 'Ion' | 'necunoscut'; fata: boolean; senzor: boolean };

const GRID: Record<CameraId, string> = {
  living: 'col-start-1 row-start-1', bucatarie: 'col-start-2 row-start-1',
  hol: 'col-start-3 row-start-1', dormitor: 'col-start-1 row-start-2', baie: 'col-start-2 row-start-2',
};

function UrmarireReala() {
  const { stare } = useCasa();
  const acum = useAcum();
  const persoane = Object.values(stare.persoane).filter((p) => p.camera);
  return (
    <PePlaca>
      {persoane.length === 0 && <p className="mt-1 text-sm">Nicio persoana urmarita acum. Intra in cadrul camerei de la intrare.</p>}
      <ul className="mt-1 space-y-1.5 text-sm">
        {persoane.map((p) => {
          const cam = p.camera as CameraId;
          const pir = stare.camere[cam]?.ultimaMiscare;
          const confirmat = !!pir && acum - pir < 15_000;
          return (
            <li key={p.id} className={`p-2 ${confirmat ? 'bg-ok/30' : 'bg-panou'}`}>
              <b>{p.nume}</b> · {NUME_CAMERA[cam]} · fata recunoscuta acum {Math.max(0, Math.round((acum - p.din) / 1000))} s ·{' '}
              {confirmat ? <b>senzorul PIR confirma ({Math.round((acum - pir!) / 1000)} s)</b> : 'senzorul PIR nu a vazut miscare de curand'}
            </li>
          );
        })}
      </ul>
    </PePlaca>
  );
}

function DemoUrmarire() {
  const { stare } = useCasa();
  const [loc, setLoc] = useState<CameraId>('living');
  const [pas, setPas] = useState<Pas | null>(null);
  const timere = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timere.current.forEach(clearTimeout), []);

  const intra = (camera: CameraId, cine: 'Ion' | 'necunoscut') => {
    timere.current.forEach(clearTimeout);
    setPas({ camera, cine, fata: false, senzor: false });
    timere.current = [
      setTimeout(() => setPas({ camera, cine, fata: true, senzor: false }), 700),
      setTimeout(() => { setPas({ camera, cine, fata: true, senzor: true }); if (cine === 'Ion') setLoc(camera); }, 1700),
    ];
  };
  const confirmat = pas?.fata && pas.senzor && pas.cine === 'Ion';
  const necunoscut = pas?.senzor && pas.cine === 'necunoscut';

  return (
    <Card className="p-4 sm:p-5">
      <p className={eticheta}>2 · URMARIRE IN TIMP REAL</p>
      <h2 className="mt-1 text-lg font-bold">Camera vede fata, senzorul confirma prezenta</h2>
      {stare.sursa === 'live' && <div className="mt-3"><UrmarireReala /></div>}
      <p className={`${eticheta} ${stare.sursa === 'live' ? 'mt-1' : 'hidden'}`}>SIMULARE (FARA CAMERA)</p>
      <div className="mt-3 grid gap-4 md:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="grid grid-cols-3 grid-rows-2 gap-2" role="img" aria-label={`Ion este in ${NUME_CAMERA[loc]}`}>
            {CAMERE.map((c) => (
              <div key={c} className={`${GRID[c]} flex min-h-20 flex-col justify-between p-2 ring-1 ${loc === c ? 'bg-primar/20 ring-primar' : 'bg-fond ring-scris/10'} ${pas?.camera === c && !confirmat ? 'outline outline-2 outline-atentie' : ''}`}>
                <span className="text-sm font-semibold">{NUME_CAMERA[c]}</span>
                {loc === c && <span className="self-start bg-primar px-2 py-0.5 text-xs font-bold text-pe-primar">Ion</span>}
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CAMERE.filter((c) => c !== loc).map((c) => <button key={c} type="button" className={btnSecundar} onClick={() => intra(c, 'Ion')}>ION INTRA IN {NUME_CAMERA[c].toUpperCase()}</button>)}
          </div>
          <button type="button" className={`${btnPericol} mt-2`} onClick={() => intra('hol', 'necunoscut')}>CINEVA NECUNOSCUT IN HOL</button>
        </div>
        <div>
          <p className={eticheta}>CE VAD SURSELE</p>
          <ol className="mt-2 space-y-2 text-sm">
            <li className={`p-3 ${pas?.fata ? (pas.cine === 'Ion' ? 'bg-ok/30' : 'bg-atentie/40') : 'bg-fond'}`}>
              <b>Camera (recunoastere faciala)</b><br />
              {!pas ? 'In asteptare' : !pas.fata ? 'Analizeaza imaginea…' : pas.cine === 'Ion' ? 'Fata recunoscuta: Ion' : 'Fata nerecunoscuta'}
            </li>
            <li className={`p-3 ${pas?.senzor ? 'bg-ok/30' : 'bg-fond'}`}>
              <b>Senzor de prezenta (PIR) · {pas ? NUME_CAMERA[pas.camera] : '–'}</b><br />
              {!pas ? 'In asteptare' : pas.senzor ? 'Miscare detectata: e cineva in camera' : 'Asteapta miscarea…'}
            </li>
            <li role="status" className={`p-3 font-semibold ${confirmat ? 'bg-ok text-pe-atentie' : necunoscut ? 'bg-accent text-pe-atentie' : 'bg-fond text-estompat'}`}>
              {confirmat ? `Pozitie confirmata: Ion e in ${NUME_CAMERA[pas!.camera]}` : necunoscut ? 'Persoana necunoscuta in casa: se anunta locatarii' : 'Nicio schimbare de pozitie'}
            </li>
          </ol>
          <p className="mt-3 text-sm leading-relaxed text-estompat">
            Doua surse independente: fata spune <b>cine</b> e, senzorul confirma ca <b>e cineva acolo</b>. Pozitia se actualizeaza doar cand se potrivesc,
            iar un om nerecunoscut nu e urmarit cu numele, ci semnalat.
          </p>
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ 3. pragul de cadere si rutina

/** Oglinda lui algoritm/praguri_adaptive.py (PraguriAdaptive.limita): cuantila 95% x 1,5, intre 0,5x si 1,5x pragul din profil,
 *  folosita treptat (pondere = vizite / 15), dupa cel putin 5 vizite. La o schimbare a algoritmului, actualizati si aici. */
function pragAdaptiv(baza: number, obisnuit: number, vizite: number): number {
  if (vizite < 5) return baza;
  const tinta = Math.max(0.5 * baza, Math.min(1.5 * baza, obisnuit * 1.5));
  const w = Math.min(1, vizite / 15);
  return baza + w * (tinta - baza);
}

const BAZA = 15;            // profil „mobilitate redusa”: 15 min in baie fara miscare
const SCARA = 30;           // axa, minute
const PERSOANE = [
  { nume: 'Fara istoric', obisnuit: 10, vizite: 0 },
  { nume: 'Mihai: sta ~5 min', obisnuit: 5, vizite: 15 },
  { nume: 'Vasile: sta ~13 min', obisnuit: 13, vizite: 15 },
];
const SEC_PE_MIN = 1;       // timp accelerat: 1 minut = 1 secunda

type PragReal = { id: number; nume: string; baza_min: number; prag_min: number; observatii: number; obisnuit_min: number | null; pondere: number };

function PragReal() {
  const { sesiune } = useCasa();
  const [lista, setLista] = useState<PragReal[] | null>(null);
  const token = peEcranulCasei() ? undefined : sesiune?.token;
  useEffect(() => {
    let oprit = false;
    const aduce = () => cerere('GET', 'demo/praguri', undefined, token).then((r) => { if (!oprit) setLista(Array.isArray(r) ? r : null); });
    void aduce();
    const t = setInterval(aduce, 5000);
    return () => { oprit = true; clearInterval(t); };
  }, [token]);
  return (
    <PePlaca>
      {lista === null && <p className="mt-1 text-sm">Pragurile reale se vad pe ecranul casei sau cu cont de admin.</p>}
      {lista !== null && lista.length === 0 && <p className="mt-1 text-sm">Nicio persoana cu prag de baie in profil.</p>}
      <ul className="mt-1 space-y-2 text-sm">
        {(lista ?? []).map((p) => (
          <li key={p.id} className="bg-panou p-2">
            <b>{p.nume}</b>: profil {p.baza_min} min → prag acum <b className="cifre">{p.prag_min} min</b>
            <span className="text-estompat"> · {p.observatii} vizite observate{p.obisnuit_min ? `, sta de obicei ~${p.obisnuit_min} min` : ''}{p.pondere ? `, invatat ${Math.round(p.pondere * 100)}%` : ', inca nu invata'}</span>
            <div className="relative mt-1 h-2 bg-scris/10" aria-hidden>
              <div className="absolute inset-y-0 bg-primar/30" style={{ left: '25%', width: '50%' }} />
              <div className="absolute -top-1 h-4 w-0.5 bg-scris/60" style={{ left: '50%' }} />
              <div className="absolute -top-1 h-4 w-1 bg-accent" style={{ left: `${Math.min(100, (p.prag_min / (p.baza_min * 2)) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-estompat">Bara: de la 0 la dublul pragului din profil; linia gri = profil, linia rosie = pragul invatat din rutina reala.</p>
    </PePlaca>
  );
}

function DemoPrag() {
  const { stare } = useCasa();
  const [obisnuit, setObisnuit] = useState(5);
  const [vizite, setVizite] = useState(15);
  const [minute, setMinute] = useState<number | null>(null);   // null = nu a cazut nimeni
  const prag = pragAdaptiv(BAZA, obisnuit, vizite);
  const alerta = minute !== null && minute >= prag;

  useEffect(() => {
    if (minute === null || alerta) return;
    const t = setInterval(() => setMinute((m) => (m === null ? m : m + 0.25)), (SEC_PE_MIN * 1000) / 4);
    return () => clearInterval(t);
  }, [minute, alerta]);

  const poz = (m: number) => `${Math.min(100, (m / SCARA) * 100)}%`;

  return (
    <Card className="p-4 sm:p-5">
      <p className={eticheta}>3 · PRAGUL DE CADERE IN BAIE</p>
      <h2 className="mt-1 text-lg font-bold">Pragul scade si creste dupa rutina persoanei</h2>
      {stare.sursa === 'live' && <div className="mt-3"><PragReal /></div>}
      <p className={`${eticheta} ${stare.sursa === 'live' ? 'mt-1' : 'hidden'}`}>SIMULARE (ISTORIC SIMULAT)</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {PERSOANE.map((p) => (
          <button key={p.nume} type="button" className={`${btnSecundar} ${p.obisnuit === obisnuit && p.vizite === vizite ? 'ring-2 ring-primar' : ''}`}
            onClick={() => { setObisnuit(p.obisnuit); setVizite(p.vizite); setMinute(null); }}>{p.nume.toUpperCase()}</button>
        ))}
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block text-sm"><span className="font-semibold">Cat sta de obicei in baie: {obisnuit} min</span>
            <input type="range" min={2} max={25} step={1} value={obisnuit} onChange={(e) => { setObisnuit(Number(e.target.value)); setMinute(null); }} className="mt-1 h-10 w-full cursor-pointer accent-[var(--c-primar)]" />
          </label>
          <label className="block text-sm"><span className="font-semibold">Vizite observate: {vizite}{vizite < 5 ? ' (prea putine: ramane pragul din profil)' : vizite >= 15 ? ' (istoric complet)' : ''}</span>
            <input type="range" min={0} max={15} step={1} value={vizite} onChange={(e) => { setVizite(Number(e.target.value)); setMinute(null); }} className="mt-1 h-10 w-full cursor-pointer accent-[var(--c-primar)]" />
          </label>
        </div>
        <div>
          <p className="text-3xl font-bold cifre">{prag.toFixed(1)} <span className="text-base font-normal text-estompat">min · pragul de alarma</span></p>
          <p className="text-sm text-estompat">Profilul spune {BAZA} min. Pragul invatat ramane intre {BAZA * 0.5} si {BAZA * 1.5} min, deci siguranta nu dispare.</p>
        </div>
      </div>

      <div className="relative mt-5 h-12" aria-hidden>
        <div className="absolute inset-x-0 top-5 h-2 bg-scris/10" />
        <div className="absolute top-5 h-2 bg-primar/30" style={{ left: poz(BAZA * 0.5), width: `calc(${poz(BAZA * 1.5)} - ${poz(BAZA * 0.5)})` }} />
        {minute !== null && <div className={`absolute top-5 h-2 ${alerta ? 'bg-accent' : 'bg-atentie'}`} style={{ left: 0, width: poz(Math.min(minute, SCARA)) }} />}
        <div className="absolute top-2 h-9 w-0.5 bg-scris/60" style={{ left: poz(BAZA) }}><span className="absolute -top-1 left-1 whitespace-nowrap text-[10px] text-estompat">profil {BAZA}</span></div>
        <div className="absolute top-0 h-12 w-1 bg-accent transition-[left] duration-300" style={{ left: poz(prag) }}><span className="absolute -top-0.5 left-2 whitespace-nowrap text-[11px] font-bold text-accent">prag {prag.toFixed(1)}</span></div>
      </div>
      <div className="flex justify-between text-[10px] text-estompat"><span>0</span><span>10</span><span>20</span><span>30 min</span></div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className={btnPericol} onClick={() => setMinute(0)}>ION CADE IN BAIE (1 min = 1 s)</button>
        {minute !== null && <button type="button" className={btnSecundar} onClick={() => setMinute(null)}>RESETEAZA</button>}
        {minute !== null && <span className="cifre text-sm" aria-live="off">fara miscare: {minute.toFixed(1)} min</span>}
      </div>
      {alerta && (
        <div role="alert" className="mt-3 bg-accent p-3 text-pe-atentie">
          <p className="font-bold">URGENTA: Ion nu s-a mai miscat in baie de {prag.toFixed(1)} min</p>
          <p className="text-sm">{prag < BAZA ? `Alarma vine mai devreme decat in profil (${BAZA} min): Ion sta de obicei putin in baie.` : prag > BAZA ? `Alarma vine mai tarziu decat in profil (${BAZA} min): fara alarme false pentru cine face dusuri lungi.` : `Alarma vine la pragul din profil: sistemul inca nu stie rutina.`}</p>
        </div>
      )}
      <p className="mt-3 text-sm leading-relaxed text-estompat">
        Sistemul invata cat sta fiecare persoana de obicei (cuantila 95% a vizitelor, ×1,5). Un episod care a dat alerta neconfirmata nu se invata,
        ca o cadere sa nu devina „normala”. Istoricul din demo e simulat; senzorii si logica sunt cele reale.
      </p>
    </Card>
  );
}

export default function Demo() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <Titlu eticheta="Demo" titlu="Demo-uri pentru prezentare" />
      <DemoGest />
      <DemoUrmarire />
      <DemoPrag />
    </div>
  );
}
