'use client';

// Ferestrele peste tot ecranul: SOS, deblocare cu PIN, sonerie, reminder, raportul penei de curent, setari.
import { useEffect, useMemo, useState } from 'react';
import { useCasa } from '@/lib/casa';
import { SCENARII } from '@/lib/simulator';
import { setVoce, spune, voceActiva } from '@/lib/voce';
import { Card, Ecran, btnPericol, btnPrimar, btnSecundar } from './ui';

const BtnInchide = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label="Inchide" className="grid h-11 w-11 place-items-center rounded-lg text-piatra/60 hover:bg-crem/[.05]">✕</button>
);

export function Sos() {
  const { ajutor, deschide } = useCasa();
  const [ramas, setRamas] = useState(5);
  const [trimis, setTrimis] = useState(false);
  const inchide = () => deschide(null);

  const trimite = () => {
    if (trimis) return;
    setTrimis(true);
    ajutor(); // merge fara PIN
    spune('Am trimis cererea de ajutor persoanei de contact.');
  };

  useEffect(() => {
    if (trimis) return;
    if (ramas === 0) { trimite(); return; }
    const t = setTimeout(() => setRamas((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [ramas, trimis]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Ecran eticheta="SOS">
      <Card className="w-full max-w-md p-8 text-center">
        {trimis ? (
          <>
            <h2 className="text-2xl font-semibold text-salvie-deschis">Ajutorul a fost chemat</h2>
            <p className="mt-2 text-sm text-piatra/75">Persoana de contact a fost anuntata.</p>
            <button type="button" className={`${btnPrimar} mt-6 w-full`} onClick={inchide}>Inchide</button>
          </>
        ) : (
          <>
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-accent">SOS</span>
            <div className="mt-2 text-7xl font-bold tabular-nums text-accent">{ramas}</div>
            <p className="mt-2 text-sm text-piatra/75">Trimit cererea de ajutor catre persoana de contact...</p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button type="button" className={btnPericol} onClick={trimite}>Trimite acum</button>
              <button type="button" className={btnSecundar} onClick={inchide}>Anuleaza</button>
            </div>
          </>
        )}
      </Card>
    </Ecran>
  );
}

export function Deblocare() {
  const { deblocheaza, stare, deschide } = useCasa();
  const [pin, setPin] = useState('');
  const [eroare, setEroare] = useState<string | null>(null);
  const [verific, setVerific] = useState(false);
  const inchide = () => deschide(null);
  // cifrele isi schimba locul la fiecare afisare: urmele de deget nu tradeaza PIN-ul
  const taste = useMemo(() => {
    const c = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const r = new Uint32Array(c.length);
    crypto.getRandomValues(r);
    for (let i = c.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [c[i], c[j]] = [c[j], c[i]]; }
    return c;
  }, []);

  // PIN de 4-6 cifre: la 6 se verifica singur, mai scurt -> butonul OK
  const verifica = async (p: string) => {
    if (p.length < 4 || verific) return;
    setVerific(true);
    const r = await deblocheaza(p);
    setVerific(false);
    if (r === 'ok') { inchide(); return; }
    setPin('');
    setEroare({
      gresit: 'PIN gresit',
      blocat: 'Prea multe incercari. Asteptati cateva minute.',
      indisponibil: 'Sistemul nu raspunde. Verificati backend-ul sau folositi ?simulator.',
    }[r]);
  };
  const apasa = (d: string) => {
    if (pin.length >= 6 || verific) return;
    const nou = pin + d;
    setPin(nou);
    setEroare(null);
    if (nou.length === 6) void verifica(nou);
  };

  const tasta = 'min-h-14 rounded-xl bg-fond/80 text-xl font-semibold transition-colors active:bg-salvie active:text-fond';
  return (
    <Ecran eticheta="Deblocare">
      <Card className="w-full max-w-sm p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Introduceti PIN-ul</h2>
          <BtnInchide onClick={inchide} />
        </div>
        <div className="my-5 flex justify-center gap-3" aria-label={`${pin.length} cifre introduse`}>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={`h-3.5 w-3.5 rounded-full transition-colors ${i < pin.length ? 'bg-salvie' : 'bg-crem/15'}`} />
          ))}
        </div>
        {eroare && <p role="alert" className="mb-3 text-center text-sm text-accent">{eroare}</p>}
        <div className="grid grid-cols-3 gap-2">
          {taste.slice(0, 9).map((d) => (
            <button key={d} type="button" onClick={() => apasa(d)} className={tasta}>{d}</button>
          ))}
          <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} className="min-h-14 rounded-xl text-sm text-piatra/70">Sterge</button>
          <button type="button" onClick={() => apasa(taste[9])} className={tasta}>{taste[9]}</button>
          <button type="button" onClick={() => void verifica(pin)} disabled={pin.length < 4 || verific}
            className="min-h-14 rounded-xl bg-salvie-deschis text-sm font-semibold text-padure disabled:opacity-30">
            {verific ? '...' : 'OK'}
          </button>
        </div>
        {stare.sursa === 'simulator' && (
          <p className="mt-4 text-center text-[11px] text-piatra/50">Simulator: 123456 Ion · 000000 Maria (admin) · 111111 vizitator</p>
        )}
      </Card>
    </Ecran>
  );
}

export function SonerieEcran() {
  const { stare, sesiune, comanda, inchideSonerie } = useCasa();
  const s = stare.sonerie;
  const [deschisa, setDeschisa] = useState(false);

  useEffect(() => {
    if (!s) return;
    spune(s.identificat ? `Suna la usa. Este ${s.identificat}.` : 'Suna la usa.');
    setDeschisa(false);
    const t = setTimeout(inchideSonerie, 30_000);
    return () => clearTimeout(t);
  }, [s?.la, s?.identificat]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return null;
  const poateDeschide = sesiune && sesiune.rol !== 'vizitator';
  return (
    <Ecran eticheta="Sonerie">
      <Card className="w-full max-w-lg p-6">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-tan">Sonerie · Hol</span>
        <div className="mt-3 grid aspect-video place-items-center rounded-xl bg-fond text-sm text-piatra/50">
          {sesiune ? (stare.sursa === 'live' ? 'Imaginea de la usa (prin backend)' : 'Imaginea de la usa (simulator)') : 'Deblocati ca sa vedeti imaginea'}
        </div>
        <h2 className={`mt-4 text-2xl font-semibold ${s.necunoscut ? 'text-accent' : ''}`}>
          {s.identificat ?? (s.necunoscut ? 'Persoana necunoscuta' : 'Se verifica...')}
        </h2>
        {s.mesaj && !s.identificat && <p className="mt-1 text-sm text-piatra/75">{s.mesaj}</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          {poateDeschide ? (
            <button type="button" disabled={deschisa} className={btnPrimar} onClick={() => { comanda('USA:DESCHIDE'); setDeschisa(true); }}>
              {deschisa ? 'Usa se deschide (5 s)' : 'Deschide usa'}
            </button>
          ) : <span className="self-center text-xs text-piatra/55">Usa: doar locatarii</span>}
          <button type="button" className={btnSecundar} onClick={inchideSonerie}>Inchide</button>
        </div>
      </Card>
    </Ecran>
  );
}

/** La ora stabilita: ecran mare cu textul, citit cu voce. "Discret" pe ecran blocat = fara text. */
export function ReminderEcran() {
  const { sunaAcum, sesiune, bifeaza, amana, acum } = useCasa();
  const r = sunaAcum[0];

  useEffect(() => {
    if (!r) return;
    const d = new Date(acum);
    const text = r.discret && !sesiune ? 'Aveti un reminder.' : `${r.pentru}, este ora ${d.getHours()}${d.getMinutes() ? ` si ${d.getMinutes()} minute` : ''}. ${r.text}.`;
    spune(text);
  }, [r?.id, r?.amanatPana]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!r) return null;
  const ascuns = r.discret && !sesiune;
  return (
    <Ecran eticheta="Reminder">
      <Card className="w-full max-w-lg p-8 text-center">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-tan">Reminder · {r.ora ?? ''}</span>
        <h2 className="mt-3 text-4xl font-semibold leading-tight">{ascuns ? 'Aveti un reminder' : r.text}</h2>
        {!ascuns && <p className="mt-2 text-piatra/75">pentru {r.pentru}</p>}
        <div className="mt-8 grid grid-cols-2 gap-3">
          <button type="button" className={`${btnPrimar} min-h-16 text-lg`} onClick={() => bifeaza(r.id, true)}>Am facut</button>
          <button type="button" className={`${btnSecundar} min-h-16 text-lg`} onClick={() => amana(r.id, 10)}>Peste 10 minute</button>
        </div>
      </Card>
    </Ecran>
  );
}

export function RaportCurent() {
  const { stare, inchideRaport } = useCasa();
  if (!stare.raportCurent) return null;
  return (
    <Ecran eticheta="Raport pana de curent">
      <Card className="w-full max-w-md p-6">
        <h2 className="text-lg font-semibold text-salvie-deschis">Curentul a revenit</h2>
        <p className="mt-2 text-sm text-crem/85">{stare.raportCurent}</p>
        <button type="button" className={`${btnPrimar} mt-5 w-full`} onClick={inchideRaport}>Am inteles</button>
      </Card>
    </Ecran>
  );
}

export function Setari() {
  const { stare, scenariu, deschide } = useCasa();
  const [voce, setV] = useState(voceActiva());
  return (
    <Ecran eticheta="Setari">
      <Card className="w-full max-w-md p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Setari</h2>
          <BtnInchide onClick={() => deschide(null)} />
        </div>
        <label className="mt-4 flex min-h-12 items-center justify-between">
          <span className="text-sm">Citire cu voce</span>
          <input type="checkbox" className="h-6 w-6 accent-[#a4ac86]" checked={voce} onChange={(e) => { setVoce(e.target.checked); setV(e.target.checked); }} />
        </label>
        {stare.sursa === 'simulator' && (
          <>
            <h3 className="mt-4 font-mono text-[10px] uppercase tracking-[0.18em] text-piatra/55">Test (simulator)</h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {SCENARII.map((s) => (
                <button key={s.id} type="button" className={btnSecundar} onClick={() => { scenariu(s.id); deschide(null); }}>{s.nume}</button>
              ))}
            </div>
          </>
        )}
      </Card>
    </Ecran>
  );
}
