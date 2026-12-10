'use client';

// Butonul cu microfon (doar pe telefon, dupa PIN): comenzi vocale offline, recunoscute pe Pi cu Vosk.
import { useEffect, useState } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import { disponibilPeTelefon, useVoceTelefon } from '@/lib/voceTelefon';

export default function VoceTelefon() {
  const { sesiune, stare: casa, simplu } = useCasa();
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(disponibilPeTelefon() && !peEcranulCasei()), []);
  const v = useVoceTelefon(sesiune?.token);
  if (!ok || casa.sursa !== 'live' || !sesiune?.token || (sesiune.rol !== 'locatar' && sesiune.rol !== 'admin')) return null;
  const ascult = v.stare === 'ascult';
  return (
    <>
      {v.mesaj && (
        <p role="status" className="sub-repaus fixed inset-x-3 bottom-[11rem] z-30 mx-auto w-fit max-w-[80%] bg-scris px-4 py-2 text-center text-sm font-semibold text-fond shadow-lg">{v.mesaj}</p>
      )}
      <button type="button" onClick={() => (ascult ? v.opreste() : void v.porneste())} aria-pressed={ascult} disabled={v.stare === 'conectez'}
        aria-label={ascult ? 'Opreste comenzile vocale' : 'Comenzi vocale'} title='Comenzi vocale: spune „aprinde lumina”, „sunt bine”, „ajutor” de doua ori'
        className={`sub-repaus flotant-mana fixed right-3 z-30 grid h-14 w-14 place-items-center ${simplu ? 'bottom-[12.25rem]' : 'bottom-[9.5rem] sm:bottom-[10.5rem]'} ring-2 ring-white transition-transform active:translate-y-px sm:right-5 ${ascult ? 'bg-accent text-pe-primar' : 'bg-panou text-scris'} disabled:opacity-60`}>
        {ascult && <span className="absolute inset-0 animate-ping bg-accent/40" aria-hidden />}
        <svg viewBox="0 0 24 24" className="relative h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" />
        </svg>
      </button>
    </>
  );
}
