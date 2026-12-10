'use client';

// Ecranul de pornire: apare o data pe fereastra (la pornirea Raspberry Pi-ului), nu la fiecare
// reincarcare a paginii. In tema aplicatiei: acelasi fundal ca paginile (culoarea temei si
// luminile din colturi), asa ca la sfarsit se stinge lin direct in interfata.
// Animatia: logo-ul se deseneaza, in jurul lui pornesc "undele de veghe" (culorile liniei de sus:
// turcoaz, galben, corai) si o lumina calda care respira. Doar transform/opacity pe elemente HTML:
// le face placa video, fara munca pe procesorul Pi-ului.
// Pasii de jos sunt cei reali (conectarea, primele date de la senzori, camera de la usa). Se inchide
// cand casa e conectata (dupa minimum MIN_MS, sa se vada animatia; datele senzorilor le mai asteptam
// cel mult ASTEPT_SENZORI_MS), sau dupa MAX_MS daca nu se conecteaza.
import { useEffect, useState } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import Logo from './Logo';
import { EVENIMENT_PORNIRE } from './Repaus';

const MIN_MS = 3200;
const MAX_MS = 8000;
const ASTEPT_SENZORI_MS = 1500;
const UNDE = ['var(--c-primar)', 'var(--c-atentie)', 'var(--c-accent)'];

type StarePas = 'astept' | 'gata' | 'lipsa';

function Pas({ text, stare, intarziere }: { text: string; stare: StarePas; intarziere: number }) {
  return (
    <li className="flex items-center gap-2.5" style={{ animation: `ridica .5s ${intarziere}s cubic-bezier(.2,.8,.2,1) both` }}>
      <span className="grid h-5 w-5 shrink-0 place-items-center">
        {stare === 'gata' ? (
          <svg key="gata" viewBox="0 0 20 20" className="aparitie h-5 w-5 text-ok" aria-hidden>
            <circle cx="10" cy="10" r="9" fill="currentColor" opacity=".18" />
            <path d="m6 10.3 2.6 2.6L14 7.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : stare === 'lipsa' ? (
          <span className="h-2 w-2 rounded-full bg-estompat/50" />
        ) : (
          <span className="h-2 w-2 animate-pulse rounded-full bg-primar" />
        )}
      </span>
      <span className={stare === 'astept' ? 'text-scris' : 'text-estompat'}>{text}</span>
    </li>
  );
}

export default function Pornire() {
  const { stare } = useCasa();
  const [vizibil, setVizibil] = useState(true);
  const [iese, setIese] = useState(false);
  const [start] = useState(() => Date.now());
  const [ecran, setEcran] = useState(false);
  const [tarziu, setTarziu] = useState(false);   // dupa MAX_MS: ce n-a venit e "lipsa"

  // deja vazut in aceasta fereastra (scriptul din <head> a pus clasa "pornit"): nu-l mai aratam
  useEffect(() => {
    if (document.documentElement.classList.contains('pornit')) setVizibil(false);
    setEcran(peEcranulCasei());
  }, []);

  const conectat = stare.conectat;
  const senzori = Object.values(stare.camere).some((c) => c.actualizat !== undefined);
  const camera = stare.viziune.disponibil;
  const gata = conectat && senzori;
  const pasi: { text: string; stare: StarePas }[] = [
    { text: conectat ? 'Conectat la casa' : 'Ma conectez la casa', stare: conectat ? 'gata' : tarziu ? 'lipsa' : 'astept' },
    { text: senzori ? 'Senzorii trimit date' : 'Astept datele senzorilor', stare: senzori ? 'gata' : tarziu ? 'lipsa' : 'astept' },
    ...(ecran ? [{
      text: camera ? 'Camera de la usa pornita' : gata || tarziu ? 'Camera de la usa nu raspunde inca' : 'Pornesc camera de la usa',
      stare: (camera ? 'gata' : gata || tarziu ? 'lipsa' : 'astept') as StarePas,
    }] : []),
  ];
  const progres = (1 + pasi.filter((p) => p.stare !== 'astept').length) / (1 + pasi.length);

  useEffect(() => {
    if (!vizibil || iese) return;
    const inchide = () => {
      setIese(true);
      // prima deschidere: sub ecranul de pornire (care se stinge) apare repausul, de glisat in sus
      window.dispatchEvent(new Event(EVENIMENT_PORNIRE));
      try { sessionStorage.setItem('casa-pornit', '1'); } catch { /* fara stocare */ }
      // scoatem ?pornire din adresa: un refresh ulterior nu mai arata ecranul de pornire
      const u = new URL(window.location.href);
      if (u.searchParams.has('pornire')) { u.searchParams.delete('pornire'); window.history.replaceState(window.history.state, '', u); }
      setTimeout(() => setVizibil(false), 700);
    };
    const trecut = Date.now() - start;
    let t2: ReturnType<typeof setTimeout> | undefined;
    const t = gata
      ? setTimeout(inchide, Math.max(0, MIN_MS - trecut) + 450)   // + sa se vada si ultima bifa
      : setTimeout(() => { setTarziu(true); t2 = setTimeout(inchide, 700); },
        Math.max(0, (conectat ? MIN_MS + ASTEPT_SENZORI_MS : MAX_MS) - trecut));
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [vizibil, iese, gata, conectat, start]);

  if (!vizibil) return null;
  return (
    <div
      className="ecran-pornire fixed inset-0 z-[60] grid place-items-center overflow-hidden bg-fond text-scris"
      style={{ opacity: iese ? 0 : 1, transition: 'opacity .7s ease' }}
      aria-busy="true" aria-label="Se incarca Veghe"
    >
      {/* acelasi fundal ca paginile (globals.css, body::after): la sfarsit se vede doar continutul aparand */}
      <span aria-hidden className="absolute inset-0" style={{
        background: 'radial-gradient(70vmax 55vmax at -5% -10%, color-mix(in srgb, var(--c-primar) 20%, transparent), transparent 62%),'
          + 'radial-gradient(55vmax 45vmax at 108% 18%, color-mix(in srgb, var(--c-accent) 10%, transparent), transparent 60%),'
          + 'radial-gradient(60vmax 40vmax at 40% 120%, color-mix(in srgb, var(--c-secundar) 9%, transparent), transparent 62%)',
      }} />

      <div className="relative flex flex-col items-center px-6 text-center"
        style={{ transform: iese ? 'scale(.97)' : 'none', transition: 'transform .7s cubic-bezier(.2,.8,.2,1)' }}>
        <div className="relative grid h-44 w-44 place-items-center [@media(max-height:540px)]:h-36 [@media(max-height:540px)]:w-36">
          {/* undele de veghe: pornesc din logo si se sting, una dupa alta */}
          {UNDE.map((c, i) => (
            <span key={c} aria-hidden className="absolute inset-[22%] rounded-full border-2"
              style={{ borderColor: c, animation: `unda-veghe 3.6s ${0.9 + i * 1.2}s cubic-bezier(.2,.6,.35,1) infinite both` }} />
          ))}
          {/* lumina calda din spatele logo-ului, care respira */}
          <span aria-hidden className="absolute inset-[12%] rounded-full"
            style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--c-atentie) 30%, transparent), transparent 66%)', animation: 'respiratie 3.6s 1s ease-in-out infinite both' }} />
          <Logo animat className="relative h-24 w-24 drop-shadow-[0_14px_30px_rgb(0_0_0/.35)] [@media(max-height:540px)]:h-20 [@media(max-height:540px)]:w-20" />
        </div>

        <h1 className="titlu-mare mt-4" style={{ animation: 'ridica .7s .8s cubic-bezier(.2,.8,.2,1) both' }}>Veghe</h1>
        <p className="mt-1.5 text-base text-estompat" style={{ animation: 'ridica .7s 1s cubic-bezier(.2,.8,.2,1) both' }}>
          Grija pentru cei dragi, in fiecare camera
        </p>

        <div className="mt-7 w-72 max-w-[80vw] [@media(max-height:540px)]:mt-5" style={{ animation: 'aparitie .5s 1.2s both' }}>
          {/* bara: aceleasi culori ca linia de sus a aplicatiei; inainteaza cu pasii reali */}
          <div className="h-1.5 overflow-hidden rounded-full bg-scris/10">
            <div className="h-full origin-left rounded-full"
              style={{
                background: 'linear-gradient(90deg, var(--c-primar), var(--c-atentie) 55%, var(--c-accent))',
                transform: `scaleX(${progres})`, transition: 'transform .8s cubic-bezier(.4,0,.2,1)',
              }} />
          </div>
          <ul className="mx-auto mt-4 w-fit space-y-1.5 text-left text-sm" role="status" aria-live="polite">
            {pasi.map((p, i) => <Pas key={i} text={p.text} stare={p.stare} intarziere={1.3 + i * 0.12} />)}
          </ul>
        </div>
      </div>
    </div>
  );
}
