'use client';

import { useEffect, useRef, useState } from 'react';
import { useCasa } from '@/lib/casa';
import { instructiuni, TITLU } from '@/lib/instructiuni';
import { spune } from '@/lib/voce';
import { NUME_CAMERA, type Alerta } from '@/lib/tipuri';
import { Ecran } from './ui';

const REPETA_MS = 20_000;

function textVoce(a: Alerta) {
  const unde = a.camera ? ` în ${NUME_CAMERA[a.camera].toLowerCase()}` : '';
  return `Atenție! ${TITLU[a.regula] ?? 'Alertă'}${unde}. ${instructiuni(a.regula)[0]}`;
}

/** Urgențele: ecran roșu pe tot display-ul, pe rând, citite cu voce la 20 s până la „Sunt bine”. */
export function EcranUrgenta() {
  const { stare, confirma, ajutor } = useCasa();
  const urgente = stare.alerte.filter((a) => a.nivel === 'urgenta' && !a.confirmata).sort((a, b) => a.timp - b.timp);
  const a = urgente[0];
  const [ajutorTrimis, setAjutor] = useState(false);

  useEffect(() => {
    if (!a) return;
    setAjutor(false);
    spune(textVoce(a));
    const t = setInterval(() => spune(textVoce(a)), REPETA_MS);
    return () => clearInterval(t);
  }, [a?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a) return null;
  const clipeste = stare.alerte.some((x) => x.vizual && !x.confirmata);
  return (
    <Ecran eticheta="Alertă de urgență" className={`bg-red-700 ${clipeste ? 'animate-[clipire_1s_steps(2)_infinite]' : ''}`}>
      {/* fără animație de intrare: urgența trebuie să fie lizibilă din prima clipă */}
      <div className="flex w-full max-w-3xl flex-col gap-5 text-white">
        <div className="flex items-center justify-between text-xs font-mono uppercase tracking-[0.2em] text-white/70">
          <span>Urgență{a.camera ? ` · ${NUME_CAMERA[a.camera]}` : ''}</span>
          {urgente.length > 1 && <span>1 din {urgente.length}</span>}
        </div>
        <h1 className="text-4xl font-bold leading-tight sm:text-5xl">{TITLU[a.regula] ?? 'Alertă'}</h1>
        <p className="text-lg text-white/90">{a.mesaj}</p>
        <ol className="space-y-2 text-lg">
          {instructiuni(a.regula).map((p, i) => (
            <li key={p} className="flex gap-3"><span className="font-bold">{i + 1}.</span>{p}</li>
          ))}
        </ol>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => confirma(a.id)} className="min-h-16 rounded-2xl bg-white text-xl font-bold text-red-700 active:scale-[.98]">
            Sunt bine
          </button>
          <button
            type="button"
            disabled={ajutorTrimis}
            onClick={() => { ajutor(); setAjutor(true); spune('Am anunțat persoana de contact.'); }}
            className="min-h-16 rounded-2xl border-2 border-white text-xl font-bold disabled:opacity-60 active:scale-[.98]"
          >
            {ajutorTrimis ? 'Ajutorul a fost chemat' : 'Cheamă ajutor'}
          </button>
        </div>
      </div>
    </Ecran>
  );
}

/** Nivelul „atenție”: un mesaj scurt jos pe ecran (fără să blocheze). */
export function ToastAtentie() {
  const { stare } = useCasa();
  const vazute = useRef(new Set<number>());
  const [toast, setToast] = useState<Alerta | null>(null);

  useEffect(() => {
    const noua = stare.alerte.find((a) => a.nivel === 'atentie' && !vazute.current.has(a.id));
    if (!noua) return;
    vazute.current.add(noua.id);
    setToast(noua);
    spune(`${TITLU[noua.regula] ?? 'Atenție'}. ${noua.mesaj}`);
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [stare.alerte]);

  if (!toast) return null;
  return (
    <div role="status" className="anim-fade-up fixed inset-x-3 bottom-3 z-40 mx-auto max-w-xl rounded-2xl border border-amber-400/30 bg-[#2b2a22]/95 p-4 shadow-2xl backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="text-sm font-semibold text-amber-300">{TITLU[toast.regula] ?? 'Atenție'}</span>
          <p className="mt-0.5 text-sm text-[#EEEEEE]/80">{toast.mesaj}</p>
        </div>
        <button type="button" onClick={() => setToast(null)} aria-label="Închide" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[#EEEEEE]/50">✕</button>
      </div>
    </div>
  );
}
