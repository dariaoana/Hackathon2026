'use client';

// Ferestrele peste tot ecranul: SOS, deblocare cu PIN, sonerie, raportul penei de curent, setări.
import { useEffect, useMemo, useState } from 'react';
import { useCasa } from '@/lib/casa';
import { SCENARII } from '@/lib/simulator';
import { setVoce, spune, voceActiva } from '@/lib/voce';
import { Card, Ecran, btnPrimar, btnSecundar } from './ui';

export function Sos({ onInchide }: { onInchide: () => void }) {
  const { ajutor } = useCasa();
  const [ramas, setRamas] = useState(5);
  const [trimis, setTrimis] = useState(false);

  const trimite = () => {
    if (trimis) return;
    setTrimis(true);
    ajutor(); // merge fără PIN
    spune('Am trimis cererea de ajutor persoanei de contact.');
  };

  useEffect(() => {
    if (trimis) return;
    if (ramas === 0) { trimite(); return; }
    const t = setTimeout(() => setRamas((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [ramas, trimis]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Ecran eticheta="SOS" className="bg-black/80 backdrop-blur">
      <Card className="anim-scale-in w-full max-w-md p-8 text-center">
        {trimis ? (
          <>
            <h2 className="text-2xl font-semibold text-emerald-300">Ajutorul a fost chemat</h2>
            <p className="mt-2 text-sm text-[#EEEEEE]/60">Persoana de contact a fost anunțată.</p>
            <button type="button" className={`${btnPrimar} mt-6 w-full`} onClick={onInchide}>Închide</button>
          </>
        ) : (
          <>
            <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-red-300">SOS</span>
            <div className="mt-2 text-7xl font-bold tabular-nums text-red-400">{ramas}</div>
            <p className="mt-2 text-sm text-[#EEEEEE]/60">Trimit cererea de ajutor către persoana de contact…</p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button type="button" className="min-h-14 rounded-xl bg-red-500 font-bold text-white" onClick={trimite}>Trimite acum</button>
              <button type="button" className={btnSecundar} onClick={onInchide}>Anulează</button>
            </div>
          </>
        )}
      </Card>
    </Ecran>
  );
}

export function Deblocare({ onInchide }: { onInchide: () => void }) {
  const { deblocheaza, stare } = useCasa();
  const [pin, setPin] = useState('');
  const [eroare, setEroare] = useState(false);
  // cifrele își schimbă locul la fiecare afișare: urmele de deget nu trădează PIN-ul
  const taste = useMemo(() => {
    const c = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const r = new Uint32Array(c.length);
    crypto.getRandomValues(r);
    for (let i = c.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [c[i], c[j]] = [c[j], c[i]]; }
    return c;
  }, []);

  const apasa = async (d: string) => {
    if (pin.length >= 6) return;
    const nou = pin + d;
    setPin(nou);
    setEroare(false);
    if (nou.length === 6) {
      if (await deblocheaza(nou)) onInchide();
      else { setEroare(true); setPin(''); }
    }
  };

  return (
    <Ecran eticheta="Deblocare" className="bg-black/80 backdrop-blur">
      <Card className="anim-scale-in w-full max-w-sm p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Introduceți PIN-ul</h2>
          <button type="button" onClick={onInchide} aria-label="Închide" className="grid h-10 w-10 place-items-center rounded-lg text-[#EEEEEE]/50">✕</button>
        </div>
        <div className="my-5 flex justify-center gap-3" aria-label={`${pin.length} din 6 cifre`}>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={`h-3.5 w-3.5 rounded-full ${i < pin.length ? 'bg-[#FFD369]' : 'bg-[#EEEEEE]/15'}`} />
          ))}
        </div>
        {eroare && <p role="alert" className="mb-3 text-center text-sm text-red-300">PIN greșit</p>}
        <div className="grid grid-cols-3 gap-2">
          {taste.slice(0, 9).map((d) => (
            <button key={d} type="button" onClick={() => apasa(d)} className="min-h-14 rounded-xl bg-[#222831]/80 text-xl font-semibold active:bg-[#FFD369] active:text-[#222831]">{d}</button>
          ))}
          <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} className="min-h-14 rounded-xl text-sm text-[#EEEEEE]/60">Șterge</button>
          <button type="button" onClick={() => apasa(taste[9])} className="min-h-14 rounded-xl bg-[#222831]/80 text-xl font-semibold active:bg-[#FFD369] active:text-[#222831]">{taste[9]}</button>
          <span />
        </div>
        {stare.sursa === 'simulator' && (
          <p className="mt-4 text-center text-[11px] text-[#EEEEEE]/40">Simulator: 123456 Ion · 000000 admin · 111111 vizitator</p>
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
    spune(s.identificat ? `Sună la ușă. Este ${s.identificat}.` : 'Sună la ușă.');
    setDeschisa(false);
    const t = setTimeout(inchideSonerie, 30_000);
    return () => clearTimeout(t);
  }, [s?.la, s?.identificat]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return null;
  const poateDeschide = sesiune && sesiune.rol !== 'vizitator';
  return (
    <Ecran eticheta="Sonerie" className="bg-black/85 backdrop-blur">
      <Card className="anim-scale-in w-full max-w-lg p-6">
        <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#FFD369]">Sonerie · Hol</span>
        <div className="mt-3 grid aspect-video place-items-center rounded-xl bg-[#222831] text-sm text-[#EEEEEE]/40">
          {sesiune ? (stare.sursa === 'live' ? 'Imaginea de la ușă (prin backend)' : 'Imaginea de la ușă (simulator)') : 'Deblocați ca să vedeți imaginea'}
        </div>
        <h2 className={`mt-4 text-2xl font-semibold ${s.necunoscut ? 'text-red-300' : ''}`}>
          {s.identificat ?? (s.necunoscut ? 'Persoană necunoscută' : 'Se verifică…')}
        </h2>
        {s.mesaj && !s.identificat && <p className="mt-1 text-sm text-[#EEEEEE]/60">{s.mesaj}</p>}
        <div className="mt-5 grid grid-cols-2 gap-3">
          {poateDeschide ? (
            <button type="button" disabled={deschisa} className={btnPrimar} onClick={() => { comanda('USA:DESCHIDE'); setDeschisa(true); }}>
              {deschisa ? 'Ușa se deschide (5 s)' : 'Deschide ușa'}
            </button>
          ) : <span className="self-center text-xs text-[#EEEEEE]/45">Ușa: doar locatarii</span>}
          <button type="button" className={btnSecundar} onClick={inchideSonerie}>Închide</button>
        </div>
      </Card>
    </Ecran>
  );
}

export function RaportCurent() {
  const { stare, inchideRaport } = useCasa();
  if (!stare.raportCurent) return null;
  return (
    <Ecran eticheta="Raport pană de curent" className="bg-black/70 backdrop-blur">
      <Card className="anim-scale-in w-full max-w-md p-6">
        <h2 className="text-lg font-semibold text-emerald-300">Curentul a revenit</h2>
        <p className="mt-2 text-sm text-[#EEEEEE]/75">{stare.raportCurent}</p>
        <button type="button" className={`${btnPrimar} mt-5 w-full`} onClick={inchideRaport}>Am înțeles</button>
      </Card>
    </Ecran>
  );
}

export function Setari({ onInchide }: { onInchide: () => void }) {
  const { stare, scenariu } = useCasa();
  const [voce, setV] = useState(voceActiva());
  return (
    <Ecran eticheta="Setări" className="bg-black/70 backdrop-blur">
      <Card className="anim-scale-in w-full max-w-md p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Setări</h2>
          <button type="button" onClick={onInchide} aria-label="Închide" className="grid h-10 w-10 place-items-center rounded-lg text-[#EEEEEE]/50">✕</button>
        </div>
        <label className="mt-4 flex min-h-12 items-center justify-between">
          <span className="text-sm">Citire cu voce</span>
          <input type="checkbox" className="h-6 w-6 accent-[#FFD369]" checked={voce} onChange={(e) => { setVoce(e.target.checked); setV(e.target.checked); }} />
        </label>
        {stare.sursa === 'simulator' && (
          <>
            <h3 className="mt-4 text-[10px] font-mono uppercase tracking-[0.18em] text-[#EEEEEE]/45">Test (simulator)</h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {SCENARII.map((s) => (
                <button key={s.id} type="button" className={btnSecundar} onClick={() => { scenariu(s.id); onInchide(); }}>{s.nume}</button>
              ))}
            </div>
          </>
        )}
      </Card>
    </Ecran>
  );
}
