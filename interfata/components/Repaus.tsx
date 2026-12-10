'use client';

// Ecranul de repaus: ora, data si media temperaturii. Apare in doua cazuri:
//  1. la prima deschidere, imediat dupa ecranul de pornire (Pornire trimite EVENIMENT_PORNIRE):
//     se trage in sus cu degetul (slide up) si se intra pe Acasa; o simpla atingere doar arata gestul;
//  2. pe ecranul casei, dupa REPAUS_MS fara atingere: atingerea sau glisarea il ridica si aplicatia
//     e din nou acolo unde a ramas. Sesiunea ramane deschisa (lib/casa.tsx o inchide doar cand nu e
//     nimeni acasa).
// Nu apare peste alerte si peste ferestre (PIN, SOS, setari).
import { useEffect, useRef, useState, type PointerEvent as PE } from 'react';
import { useRouter } from 'next/navigation';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import { culoareCamera } from '@/lib/stare';
import { CAMERE } from '@/lib/tipuri';

export const EVENIMENT_PORNIRE = 'casa-pornire-gata';

const REPAUS_MS = 2 * 60_000;
const IESIRE_MS = 550;
const PRAG_GLISARE = 0.22;     // din inaltimea ecranului
const PRAG_VITEZA = 0.6;       // px/ms: o aruncare scurta si rapida ajunge
const ATINGERE_PX = 8;

export default function Repaus() {
  const { stare, fereastra, sesiune } = useCasa();
  const router = useRouter();
  const [ecran, setEcran] = useState(false);
  const [activ, setActiv] = useState(false);
  const [deschidere, setDeschidere] = useState(false);   // prima deschidere: doar glisare, apoi Acasa
  const [iese, setIese] = useState(false);
  const [dy, setDy] = useState(0);                       // cat a tras degetul in sus (<= 0)
  const [trage, setTrage] = useState(false);
  const [indiciu, setIndiciu] = useState(0);             // atingere fara glisare: animatia gestului
  const [acum, setAcum] = useState(() => new Date());
  const start = useRef<{ y: number; t: number; id: number } | null>(null);
  const urma = useRef<{ y: number; t: number }[]>([]);

  useEffect(() => setEcran(peEcranulCasei()), []);

  // dupa ecranul de pornire: direct in repaus, cu Acasa pregatita dedesubt (se vede cand e tras in sus)
  useEffect(() => {
    const porneste = () => { setDeschidere(true); setActiv(true); setIese(false); setDy(0); router.replace('/'); };
    window.addEventListener(EVENIMENT_PORNIRE, porneste);
    return () => window.removeEventListener(EVENIMENT_PORNIRE, porneste);
  }, [router]);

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
  // doar alertele adevarate (nu cele de informare, ex. umiditatea) ridica repausul
  const alerta = stare.alerte.some((a) => !a.confirmata && a.nivel !== 'info');
  useEffect(() => {
    if (activ && (alerta || fereastra)) { setActiv(false); setDeschidere(false); }
  }, [activ, alerta, fereastra]);

  useEffect(() => {
    if (!activ) return;
    setAcum(new Date());
    const t = setInterval(() => setAcum(new Date()), 1000);
    return () => clearInterval(t);
  }, [activ]);

  // Repausul acopera tot ecranul: pagina de dedesubt (antet, pagina, dock) nu se mai deseneaza
  // (globals.css, .sub-repaus). La atingere / glisare atributul dispare inainte ca pagina sa se vada.
  const acopera = activ && !alerta && !fereastra && !iese && !trage && dy === 0;
  useEffect(() => {
    const html = document.documentElement;
    if (!acopera) { html.removeAttribute('data-repaus'); return; }
    const t = setTimeout(() => html.setAttribute('data-repaus', ''), 900);   // dupa aparitie (.8 s)
    return () => { clearTimeout(t); html.removeAttribute('data-repaus'); };
  }, [acopera]);

  // tastatura (si cititoarele de ecran): sageata sus / Enter / spatiu = glisare
  useEffect(() => {
    if (!activ) return;
    const tasta = (e: KeyboardEvent) => {
      if (['ArrowUp', 'Enter', ' ', 'PageUp'].includes(e.key)) { e.preventDefault(); trezeste(); }
    };
    window.addEventListener('keydown', tasta);
    return () => window.removeEventListener('keydown', tasta);
  });

  if (!activ || alerta || fereastra) return null;

  function trezeste() {
    if (iese) return;
    setIese(true);
    setTrage(false);
    setTimeout(() => { setActiv(false); setIese(false); setDy(0); setDeschidere(false); }, IESIRE_MS);
  }

  const jos = (e: PE<HTMLDivElement>) => {
    if (iese) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { y: e.clientY, t: e.timeStamp, id: e.pointerId };
    urma.current = [{ y: e.clientY, t: e.timeStamp }];
    setTrage(true);
  };
  const misca = (e: PE<HTMLDivElement>) => {
    if (!start.current || start.current.id !== e.pointerId) return;
    setDy(Math.min(0, e.clientY - start.current.y));
    urma.current.push({ y: e.clientY, t: e.timeStamp });
    if (urma.current.length > 6) urma.current.shift();
  };
  const sus = (e: PE<HTMLDivElement>) => {
    const s = start.current;
    start.current = null;
    if (!s || s.id !== e.pointerId) return;
    const tras = s.y - e.clientY;
    const prima = urma.current[0];
    const viteza = prima && e.timeStamp > prima.t ? (prima.y - e.clientY) / (e.timeStamp - prima.t) : 0;
    setTrage(false);
    if (tras > window.innerHeight * PRAG_GLISARE || (tras > 40 && viteza > PRAG_VITEZA)) { trezeste(); return; }
    setDy(0);                                             // revine la loc (cu tranzitie)
    if (Math.abs(tras) < ATINGERE_PX) {
      if (deschidere) setIndiciu((n) => n + 1);          // la deschidere trebuie glisat: aratam gestul
      else trezeste();                                    // repaus obisnuit: ajunge o atingere
    }
  };

  const ms = acum.getTime();
  const cuT = CAMERE.map((c) => stare.camere[c]).filter((c) => c.t !== undefined && culoareCamera(c, ms) !== 'gri');
  const tMedie = cuT.length ? cuT.reduce((s, c) => s + c.t!, 0) / cuT.length : undefined;
  const ora = acum.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  const data = acum.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });
  const inalt = typeof window !== 'undefined' ? window.innerHeight : 480;
  const progres = Math.min(1, -dy / (inalt * 0.6));
  const text = deschidere ? 'Glisati in sus ca sa intrati' : 'Atingeti sau glisati in sus ca sa reveniti';

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Ecran de repaus: ${text}`}
      onPointerDown={jos}
      onPointerMove={misca}
      onPointerUp={sus}
      onPointerCancel={sus}
      className="ecran-repaus fixed inset-0 z-[34] flex touch-none bg-fond cursor-grab select-none flex-col items-center justify-center overflow-hidden text-scris active:cursor-grabbing"
      style={{
        transform: iese ? 'translateY(-100%)' : `translateY(${dy}px)`,
        transition: trage ? 'none' : `transform ${IESIRE_MS}ms cubic-bezier(.7,0,.25,1)`,
        animation: iese || dy ? undefined : 'aparitie .8s ease both',
        boxShadow: dy || iese ? '0 24px 60px -10px rgb(0 0 0 / .45)' : undefined,
        borderBottomLeftRadius: dy ? Math.min(28, -dy / 6) : undefined,
        borderBottomRightRadius: dy ? Math.min(28, -dy / 6) : undefined,
      }}
    >
      <span aria-hidden className="absolute -left-[15%] -top-[25%] h-[70vmax] w-[70vmax] rounded-full"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--c-primar) 22%, transparent), transparent 62%)', animation: 'plutire-1 14s ease-in-out infinite' }} />
      <span aria-hidden className="absolute -bottom-[30%] -right-[15%] h-[75vmax] w-[75vmax] rounded-full"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--c-secundar) 18%, transparent), transparent 60%)', animation: 'plutire-2 17s ease-in-out infinite' }} />

      <span className="relative flex flex-col items-center" style={{ opacity: 1 - progres * 0.7, transform: `scale(${1 - progres * 0.06})` }}>
        <span className="cifre ceas text-[clamp(5rem,21vw,11rem)] leading-none">{ora}</span>
        <span className="mt-3 text-lg capitalize text-estompat">{data}</span>

        <span className="mt-8 flex items-center gap-3 rounded-full bg-panou/70 px-6 py-3 shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.06]">
          <svg viewBox="0 0 24 24" className="h-7 w-7 text-secundar" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0z" /><path d="M12 10v6" />
          </svg>
          <span className="cifre text-3xl">{tMedie !== undefined ? `${tMedie.toFixed(1)}°C` : '–'}</span>
          <span className="text-sm text-estompat">media in casa</span>
        </span>
      </span>

      <span key={indiciu} className="absolute bottom-5 flex flex-col items-center gap-1.5 text-sm text-estompat"
        style={{ opacity: 1 - progres, animation: indiciu ? 'indiciu-glisare .9s cubic-bezier(.3,.7,.3,1)' : undefined }}>
        <span className="animate-bounce" aria-hidden><svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 15 6-6 6 6" /></svg></span>
        {sesiune && !deschidere ? `${text} · ${sesiune.nume}` : text}
        <span aria-hidden className="mt-1 h-1.5 w-32 rounded-full bg-scris/25" />
      </span>
    </div>
  );
}
