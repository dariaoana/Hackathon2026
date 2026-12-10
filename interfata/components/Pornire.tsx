'use client';

// Ecranul de pornire: logo animat, numele aplicatiei, incarcare. Apare o data pe fereastra
// (la pornirea Raspberry Pi-ului), nu la fiecare reincarcare a paginii. Se inchide cand
// sistemul e conectat: minimum 3 s (sa se vada animatia), maximum 8 s.
import { useEffect, useState } from 'react';
import { useCasa } from '@/lib/casa';
import Logo from './Logo';
import { EVENIMENT_PORNIRE } from './Repaus';

const MIN_MS = 4000;
const MAX_MS = 8000;
const PASI = ['Pornesc senzorii', 'Conectez camera de la usa', 'Incarc profilurile', 'Verific siguranta casei'];

export default function Pornire() {
  const { stare } = useCasa();
  const [vizibil, setVizibil] = useState(true);
  const [iese, setIese] = useState(false);
  const [pas, setPas] = useState(0);
  const [start] = useState(() => Date.now());

  // deja vazut in aceasta fereastra (scriptul din <head> a pus clasa "pornit"): nu-l mai aratam
  useEffect(() => {
    if (document.documentElement.classList.contains('pornit')) setVizibil(false);
  }, []);

  useEffect(() => {
    if (!vizibil) return;
    const t = setInterval(() => setPas((p) => Math.min(p + 1, PASI.length - 1)), 750);
    return () => clearInterval(t);
  }, [vizibil]);

  useEffect(() => {
    if (!vizibil || iese) return;
    const gata = () => {
      setIese(true);
      // prima deschidere: sub ecranul de pornire (care se stinge) apare repausul, de glisat in sus
      window.dispatchEvent(new Event(EVENIMENT_PORNIRE));
      try { sessionStorage.setItem('casa-pornit', '1'); } catch { /* fara stocare */ }
      // scoatem ?pornire din adresa: un refresh ulterior nu mai arata ecranul de pornire
      const u = new URL(window.location.href);
      if (u.searchParams.has('pornire')) { u.searchParams.delete('pornire'); window.history.replaceState(window.history.state, '', u); }
      setTimeout(() => setVizibil(false), 600);
    };
    const ramas = Math.max(0, MIN_MS - (Date.now() - start));
    const t = stare.conectat ? setTimeout(gata, ramas) : setTimeout(gata, Math.max(0, MAX_MS - (Date.now() - start)));
    return () => clearTimeout(t);
  }, [vizibil, iese, stare.conectat, start]);

  if (!vizibil) return null;
  return (
    <div
      className="ecran-pornire fixed inset-0 z-[60] grid place-items-center overflow-hidden text-white"
      style={{
        background: 'linear-gradient(150deg, #111614 0%, #1d4f4b 45%, #2a9d8f 100%)',
        opacity: iese ? 0 : 1, transform: iese ? 'scale(1.04)' : 'none',
        transition: 'opacity .6s ease, transform .6s ease',
      }}
      aria-busy="true" aria-label="Se incarca Veghe"
    >
      {/* forme de lumina care plutesc lent (gradienti, fara blur: ieftin pe Pi) */}
      <span aria-hidden className="absolute -left-[20%] -top-[25%] h-[75vmax] w-[75vmax] rounded-full"
        style={{ background: 'radial-gradient(circle, rgba(233,196,106,.35), transparent 62%)', animation: 'plutire-1 9s ease-in-out infinite' }} />
      <span aria-hidden className="absolute -bottom-[30%] -right-[20%] h-[80vmax] w-[80vmax] rounded-full"
        style={{ background: 'radial-gradient(circle, rgba(231,111,81,.30), transparent 60%)', animation: 'plutire-2 11s ease-in-out infinite' }} />
      <span aria-hidden className="absolute left-[30%] top-[40%] h-[45vmax] w-[45vmax] rounded-full"
        style={{ background: 'radial-gradient(circle, rgba(244,162,97,.22), transparent 60%)', animation: 'plutire-1 13s ease-in-out infinite reverse' }} />

      <div className="relative flex flex-col items-center px-6 text-center">
        <div className="relative grid place-items-center">
          {/* inel care se roteste in jurul logo-ului */}
          <svg viewBox="0 0 120 120" className="absolute h-44 w-44" aria-hidden style={{ animation: 'rotire 2.4s linear infinite' }}>
            <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="3" />
            <circle cx="60" cy="60" r="54" fill="none" stroke="#e9c46a" strokeWidth="3" strokeLinecap="round" strokeDasharray="70 270" />
          </svg>
          <Logo animat className="relative h-28 w-28 drop-shadow-[0_10px_30px_rgba(0,0,0,.35)]" />
        </div>

        <h1 className="mt-10 text-4xl font-extrabold tracking-tight sm:text-5xl" style={{ animation: 'ridica .7s .9s cubic-bezier(.2,.8,.2,1) both' }}>
          Veghe
        </h1>
        <p className="mt-2 text-base text-white/80" style={{ animation: 'ridica .7s 1.15s cubic-bezier(.2,.8,.2,1) both' }}>
          Grija pentru cei dragi, in fiecare camera
        </p>

        <div className="mt-8 w-64 max-w-[70vw]" style={{ animation: 'aparitie .5s 1.3s both' }}>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
            <div className="h-full origin-left rounded-full bg-gradient-to-r from-[#e9c46a] via-[#f4a261] to-[#e76f51]"
              style={{ animation: `umple ${MIN_MS - 1300}ms 1.3s cubic-bezier(.4,0,.2,1) both` }} />
          </div>
          <p key={pas} className="aparitie mt-3 font-mono text-xs tracking-wider text-white/70">{PASI[pas]}...</p>
        </div>
      </div>
    </div>
  );
}
