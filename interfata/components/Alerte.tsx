'use client';

import { useEffect, useRef, useState } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import { opresteAlarma, sunaAlarma } from '@/lib/alarma';
import { instructiuni, TITLU } from '@/lib/instructiuni';
import { eAjutorDeschis, poateConfirmaAjutor } from '@/lib/stare';
import { spune } from '@/lib/voce';
import { NUME_CAMERA, type Alerta, type Cartela, type CameraId, type Persoana } from '@/lib/tipuri';
import { Ecran } from './Ecran';

const REPETA_MS = 20_000;

function textVoce(a: Alerta) {
  const unde = a.camera ? ` in ${NUME_CAMERA[a.camera].toLowerCase()}` : '';
  return `Atentie! ${TITLU[a.regula] ?? 'Alerta'}${unde}. ${instructiuni(a.regula)[0]}`;
}

/** Anuntul de pe boxa casei: ce s-a intamplat, in ce camera si cine (daca alerta e a unei persoane). */
function anuntBoxa(a: Alerta, persoane: Record<number, Persoana>) {
  const p = a.locatarId != null ? persoane[a.locatarId] : undefined;
  const camera: CameraId | null = a.camera ?? p?.camera ?? null;
  const unde = camera ? `, in ${NUME_CAMERA[camera].toLowerCase()}` : '';
  const cine = p && !a.mesaj.includes(p.nume) ? ` Persoana: ${p.nume}.` : '';
  return `${a.nivel === 'urgenta' ? 'Alarma!' : 'Atentie!'} ${TITLU[a.regula] ?? 'Alerta'}${unde}. ${a.mesaj}${cine}`;
}

/** Pe ecranul casei: sirena pe boxa, apoi anuntul rostit (si cu naratorul oprit). Pe telefon: doar vocea, ca inainte. */
async function anunta(a: Alerta, persoane: Record<number, Persoana>, anulat: () => boolean) {
  if (!peEcranulCasei()) { spune(a.nivel === 'urgenta' ? textVoce(a) : `${TITLU[a.regula] ?? 'Atentie'}. ${a.mesaj}`); return; }
  // modul calm (autism) opreste sunetele obisnuite; urgenta suna oricum (foc, gaz, cerere de ajutor)
  if (a.nivel !== 'urgenta' && document.documentElement.hasAttribute('data-calm')) return;
  await sunaAlarma(a.nivel === 'urgenta' ? 'urgenta' : 'atentie');
  if (!anulat()) spune(anuntBoxa(a, persoane) + (a.nivel === 'urgenta' ? ` ${instructiuni(a.regula)[0]}` : ''), true);
}

/** Urgentele: ecran pe tot display-ul, pe rand, citite cu voce la 20 s pana la "Sunt bine". */
export function EcranUrgenta() {
  const { stare, confirma, ajutor, sesiune, deschide } = useCasa();
  const urgente = stare.alerte.filter((a) => a.nivel === 'urgenta' && !a.confirmata).sort((a, b) => a.timp - b.timp);
  const a = urgente[0];
  const [ajutorTrimis, setAjutor] = useState(false);

  useEffect(() => {
    if (!a) return;
    setAjutor(false);
    let gata = false;
    void anunta(a, stare.persoane, () => gata);
    // alerta pe mai multe simturi: pe telefon vibreaza (nu in modul calm); sub 3 Hz, deci sigur
    const vibreaza = () => {
      if (!document.documentElement.hasAttribute('data-calm')) navigator.vibrate?.([600, 300, 600]);
    };
    vibreaza();
    const t = setInterval(() => { void anunta(a, stare.persoane, () => gata); vibreaza(); }, REPETA_MS);
    return () => {
      gata = true; clearInterval(t); navigator.vibrate?.(0); opresteAlarma();
      if (peEcranulCasei()) window.speechSynthesis?.cancel();
    };
  }, [a?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a) return null;
  const numeAjutor = (id: number | null | undefined) => (id != null ? stare.persoane[id]?.nume : undefined) ?? 'persoana';
  // deficiente de auz: fundalul alterneaza portocaliu / crem; textul inchis ramane lizibil pe ambele
  const clipeste = stare.alerte.some((x) => x.vizual && !x.confirmata) && !document.documentElement.hasAttribute('data-calm');
  return (
    <Ecran eticheta="Alerta de urgenta" className={`ecran-urgenta bg-accent ${clipeste ? 'animate-[clipire_1s_steps(2)_infinite]' : ''}`}>
      <div className="flex w-full max-w-3xl flex-col gap-5 text-pe-atentie">
        <div className="flex items-center justify-between font-mono text-xs uppercase tracking-[0.2em] text-pe-atentie/70">
          <span>Urgenta{a.camera ? ` · ${NUME_CAMERA[a.camera]}` : ''}</span>
          {urgente.length > 1 && <span>1 din {urgente.length}</span>}
        </div>
        <h1 className="text-4xl font-bold leading-tight sm:text-5xl">{TITLU[a.regula] ?? 'Alerta'}</h1>
        <p className="text-lg">{a.mesaj}</p>
        <ol className="space-y-2 text-lg">
          {instructiuni(a.regula).map((p, i) => (
            <li key={p} className="flex gap-3"><span className="font-bold">{i + 1}.</span>{p}</li>
          ))}
        </ol>
        {eAjutorDeschis(a) ? (
          // cererea de ajutor: ecranul ramane blocat pana cand ALT locatar confirma, cu PIN-ul lui
          // (cine a cerut ajutorul nu o poate inchide singur; backend-ul refuza si el, cu 403)
          <div className="mt-2 space-y-3">
            <div role="status" className="rounded-2xl border-2 border-fond/70 bg-fond/15 p-4">
              <p className="text-xl font-bold">Ajutorul a fost chemat</p>
              <p className="mt-1 text-lg">
                Ecranul ramane blocat pana cand un alt locatar confirma ca {numeAjutor(a.locatarId)} este in siguranta.
              </p>
            </div>
            {poateConfirmaAjutor(sesiune, a) ? (
              <button type="button" onClick={() => confirma(a.id)} className="min-h-16 w-full rounded-2xl bg-fond px-4 text-xl font-bold text-scris active:scale-[.98]">
                {sesiune?.nume}: confirm ca {numeAjutor(a.locatarId)} este in siguranta
              </button>
            ) : (
              <button type="button" onClick={() => deschide('pin')} className="min-h-16 w-full rounded-2xl border-2 border-fond px-4 text-xl font-bold active:scale-[.98]">
                Sunt alt locatar: confirm cu PIN-ul meu
              </button>
            )}
          </div>
        ) : (
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => confirma(a.id)} className="min-h-16 rounded-2xl bg-fond text-xl font-bold text-scris active:scale-[.98]">
            Sunt bine
          </button>
          <button
            type="button" disabled={ajutorTrimis}
            onClick={() => { ajutor(); setAjutor(true); spune('Am anuntat persoana de contact.'); }}
            className="min-h-16 rounded-2xl border-2 border-fond text-xl font-bold disabled:opacity-60 active:scale-[.98]"
          >
            {ajutorTrimis ? 'Ajutorul a fost chemat' : 'Cheama ajutor'}
          </button>
        </div>
        )}
      </div>
    </Ecran>
  );
}

/** Nivelul "atentie": un mesaj scurt jos pe ecran (fara sa blocheze). */
const CARTELA: Record<Cartela['rezultat'], { titlu: string; text: (nume: string | null) => string; culoare: string }> = {
  permis: { titlu: 'Usa deschisa', text: (n) => (n ? `Bun venit, ${n}!` : 'Bun venit!'), culoare: 'border-ok/60 text-primar' },
  refuzat: { titlu: 'Cartela nerecunoscuta', text: () => 'Usa ramane inchisa.', culoare: 'border-atentie/70 text-atentie-scris' },
  blocat: { titlu: 'Cititorul de cartele e blocat', text: () => 'Prea multe cartele gresite. Incercati peste 2 minute.', culoare: 'border-accent/50 text-accent' },
  esuat: { titlu: 'Usa nu a raspuns', text: () => 'Cartela e valida, dar usa nu s-a deschis.', culoare: 'border-accent/50 text-accent' },
};

/** Cartela RFID citita la usa: "Usa deschisa - Bun venit, Ion!" timp de 6 s. */
export function ToastCartela() {
  const { stare, inchideCartela } = useCasa();
  const c = stare.cartela;

  useEffect(() => {
    if (!c) return;
    const d = CARTELA[c.rezultat];
    spune(`${d.titlu}. ${d.text(c.nume)}`);
    const t = setTimeout(inchideCartela, 6000);
    return () => clearTimeout(t);
  }, [c?.la]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return null;
  const d = CARTELA[c.rezultat];
  return (
    <div role="status" className={`ridica fixed inset-x-3 top-20 z-40 mx-auto max-w-xl rounded-3xl border-2 bg-panou p-4 shadow-[0_14px_40px_-16px_rgb(var(--c-umbra)/0.55)] ${d.culoare}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="text-lg font-semibold">{d.titlu}</span>
          <p className="mt-0.5 text-scris">{d.text(c.nume)}</p>
        </div>
        <button type="button" onClick={inchideCartela} aria-label="Inchide" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-estompat">✕</button>
      </div>
    </div>
  );
}

export function ToastAtentie() {
  const { stare } = useCasa();
  const vazute = useRef(new Set<number>());
  const [toast, setToast] = useState<Alerta | null>(null);

  useEffect(() => {
    const noua = stare.alerte.find((a) => a.nivel === 'atentie' && !vazute.current.has(a.id));
    if (!noua) return;
    vazute.current.add(noua.id);
    setToast(noua);
    void anunta(noua, stare.persoane, () => false);
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [stare.alerte]);

  if (!toast) return null;
  return (
    <div role="status" className="aparitie fixed inset-x-3 bottom-3 z-40 mx-auto max-w-xl rounded-2xl border border-atentie/40 bg-panou p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="text-sm font-semibold text-atentie-scris">{TITLU[toast.regula] ?? 'Atentie'}</span>
          <p className="mt-0.5 text-sm text-scris">{toast.mesaj}</p>
        </div>
        <button type="button" onClick={() => setToast(null)} aria-label="Inchide" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-estompat">✕</button>
      </div>
    </div>
  );
}
