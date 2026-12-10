'use client';

// Cateva capturi din paginile importante ale aplicatiei (simulator, date fictive), cu butoane ca sa treci prin toate.
import { useRef, useState } from 'react';

const POZE = [
  { fisier: 'acasa', alt: 'acasa_simplu', titlu: 'Acasa', text: 'Planul casei, cine e in ce camera, temperatura, gazul si alertele, dintr-o privire.', textAlt: 'Modul de asistenta: ecran simplu, cu mesaj clar si un singur buton mare de ajutor. Porneste singur cand persoana ramane acasa.' },
  { fisier: 'remindere', titlu: 'Remindere', text: 'Calendarul cu medicamente si rutine, programate de pe telefon.' },
  { fisier: 'chat', titlu: 'Chat', text: 'Mesaje rapide intre locatari si familie.' },
  { fisier: 'ghid', titlu: 'Ghid', text: 'Ora, locul si ce urmeaza, pentru persoanele care au nevoie de orientare.' },
  { fisier: 'dispozitive', titlu: 'Dispozitive', text: 'Luminile, ventilatorul si apa, cu comutatoare mari.' },
  { fisier: 'persoane', titlu: 'Persoane', text: 'Profilurile, afectiunile si modul de asistenta, doar dupa PIN.' },
];

export default function Galerie() {
  const [i, setI] = useState(0);
  const [asistenta, setAsistenta] = useState(false);
  const start = useRef<number | null>(null);
  const p = POZE[i];
  const arataAlt = !!p.alt && asistenta;
  const fisier = arataAlt ? p.alt : p.fisier;
  // slide stanga/dreapta pe imagine: pagina Acasa trece in modul de asistenta si inapoi
  const sfarsit = (x: number) => {
    if (start.current !== null && p.alt && Math.abs(x - start.current) > 40) setAsistenta((a) => !a);
    start.current = null;
  };
  const mergi = (d: number) => { setAsistenta(false); setI((x) => (x + d + POZE.length) % POZE.length); };
  const buton = 'pixel bg-panou px-4 py-3 text-[12px] ring-1 ring-scris/15 transition-transform active:scale-95';
  return (
    <div className="apare bg-panou p-4 sm:p-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/prezentare/${fisier}.png`} alt={`Pagina ${p.titlu} a aplicatiei${arataAlt ? ', in modul de asistenta' : ''}`} width={1024} height={600} draggable={false}
        onPointerDown={(e) => { start.current = e.clientX; }} onPointerUp={(e) => sfarsit(e.clientX)} onPointerCancel={() => { start.current = null; }}
        className={`w-full select-none ring-1 ring-scris/15 ${p.alt ? 'cursor-grab touch-pan-y' : ''}`} />
      {p.alt && (
        <div className="mt-3 flex items-center gap-2">
          <button type="button" aria-pressed={asistenta} onClick={() => setAsistenta((a) => !a)} className={`pixel px-3 py-2 text-[11px] ${asistenta ? 'bg-primar text-pe-primar' : 'bg-fond'}`}>MOD DE ASISTENTA</button>
          <span className="text-sm text-estompat">{asistenta ? 'Slide inapoi sau apasa din nou' : 'Da slide pe imagine sau apasa'}</span>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div aria-live="polite">
          <p className="font-bold">{p.titlu} <span className="text-estompat">({i + 1}/{POZE.length})</span></p>
          <p className="text-sm text-estompat">{arataAlt ? p.textAlt : p.text}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={buton} onClick={() => mergi(-1)}>INAPOI</button>
          <button type="button" className={`${buton} !bg-primar !text-pe-primar`} onClick={() => mergi(1)}>INAINTE</button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {POZE.map((x, k) => <button key={x.fisier} type="button" aria-pressed={k === i} onClick={() => { setAsistenta(false); setI(k); }} className={`pixel px-3 py-2 text-[11px] ${k === i ? 'bg-primar text-pe-primar' : 'bg-fond'}`}>{x.titlu.toUpperCase()}</button>)}
      </div>
    </div>
  );
}
