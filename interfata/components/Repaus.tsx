'use client';

// Ecranul de repaus al display-ului din casa: dupa REPAUS_MS fara atingere arata doar ora si media
// temperaturii. Sesiunea ramane deschisa (lib/casa.tsx o inchide doar cand nu e nimeni acasa).
// O atingere il ridica in sus (slide up) si aplicatia e din nou acolo unde a ramas.
// Nu apare peste alerte, peste ferestre (PIN, SOS, setari) si nici pe telefon.
import { useEffect, useState } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import { culoareCamera } from '@/lib/stare';
import { CAMERE } from '@/lib/tipuri';

const REPAUS_MS = 2 * 60_000;
const IESIRE_MS = 550;

export default function Repaus() {
  const { stare, fereastra, sesiune } = useCasa();
  const [ecran, setEcran] = useState(false);
  const [activ, setActiv] = useState(false);
  const [iese, setIese] = useState(false);
  const [acum, setAcum] = useState(() => new Date());

  useEffect(() => setEcran(peEcranulCasei()), []);

  // fara atingere REPAUS_MS -> repaus (numaratoarea reporneste la fiecare iesire din repaus)
  useEffect(() => {
    if (!ecran || activ) return;
    let t = setTimeout(() => setActiv(true), REPAUS_MS);
    const atins = () => { clearTimeout(t); t = setTimeout(() => setActiv(true), REPAUS_MS); };
    window.addEventListener('pointerdown', atins);
    window.addEventListener('keydown', atins);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', atins); window.removeEventListener('keydown', atins); };
  }, [ecran, activ]);

  // ceva cere atentie (alerta, fereastra deschisa): repausul se ridica singur
  const alerta = stare.alerte.some((a) => !a.confirmata);
  useEffect(() => {
    if (activ && (alerta || fereastra)) setActiv(false);
  }, [activ, alerta, fereastra]);

  useEffect(() => {
    if (!activ) return;
    setAcum(new Date());
    const t = setInterval(() => setAcum(new Date()), 1000);
    return () => clearInterval(t);
  }, [activ]);

  if (!activ || alerta || fereastra) return null;

  const trezeste = () => {
    if (iese) return;
    setIese(true);
    setTimeout(() => { setActiv(false); setIese(false); }, IESIRE_MS);
  };

  const ms = acum.getTime();
  const cuT = CAMERE.map((c) => stare.camere[c]).filter((c) => c.t !== undefined && culoareCamera(c, ms) !== 'gri');
  const tMedie = cuT.length ? cuT.reduce((s, c) => s + c.t!, 0) / cuT.length : undefined;
  const ora = acum.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  const data = acum.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <button
      type="button"
      aria-label="Ecran de repaus: atingeti ca sa reveniti"
      onClick={trezeste}
      className="ecran-repaus fixed inset-0 z-[34] flex bg-fond cursor-pointer select-none flex-col items-center justify-center overflow-hidden text-scris"
      style={{
        transform: iese ? 'translateY(-100%)' : 'none',
        transition: `transform ${IESIRE_MS}ms cubic-bezier(.7,0,.25,1)`,
        animation: iese ? undefined : 'aparitie .8s ease both',
      }}
    >
      <span aria-hidden className="absolute -left-[15%] -top-[25%] h-[70vmax] w-[70vmax] rounded-full"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--c-primar) 22%, transparent), transparent 62%)', animation: 'plutire-1 14s ease-in-out infinite' }} />
      <span aria-hidden className="absolute -bottom-[30%] -right-[15%] h-[75vmax] w-[75vmax] rounded-full"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--c-secundar) 18%, transparent), transparent 60%)', animation: 'plutire-2 17s ease-in-out infinite' }} />

      <span className="relative text-[clamp(5rem,21vw,11rem)] font-extralight leading-none tracking-[-0.05em] tabular-nums">{ora}</span>
      <span className="relative mt-3 text-lg capitalize text-estompat">{data}</span>

      <span className="relative mt-8 flex items-center gap-3 rounded-full bg-panou/70 px-6 py-3 shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.06]">
        <svg viewBox="0 0 24 24" className="h-7 w-7 text-secundar" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0z" /><path d="M12 10v6" />
        </svg>
        <span className="text-3xl font-semibold tabular-nums">{tMedie !== undefined ? `${tMedie.toFixed(1)}°C` : '–'}</span>
        <span className="text-sm text-estompat">media in casa</span>
      </span>

      <span className="absolute bottom-6 flex flex-col items-center gap-1 text-xs text-estompat">
        <svg viewBox="0 0 24 24" className="h-5 w-5 animate-bounce" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 15 6-6 6 6" /></svg>
        {sesiune ? `Atingeti ca sa reveniti · ${sesiune.nume}` : 'Atingeti ca sa reveniti'}
      </span>
    </button>
  );
}
