'use client';

import MesajeRapide from './MesajeRapide';
// Ecranul "Acasa" din MODUL SIMPLU: o singura privire spune daca totul e bine, cel mult o
// alerta, trei valori (temperatura, gaz, CO₂), urmatorul reminder si doua butoane mari.
// Fara plan, fara grafice, fara meniuri.
import { useCasa, useAcum } from '@/lib/casa';
import { TITLU } from '@/lib/instructiuni';
import { facutAzi, momentAzi } from '@/lib/remindere';
import { culoareCamera, eAjutorDeschis } from '@/lib/stare';
import { CAMERE, NUME_CAMERA } from '@/lib/tipuri';
import { useSlide } from '@/lib/slide';

// Pragurile (algoritm/config.py): peste ele valoarea apare ca "ridicat"
const PRAG = { gaz: 300, aer: 350 };

/** Valorile de baza, mari si usor de inteles: temperatura (camera persoanei), gaz, CO, calitatea aerului.
 *  Fara grafice si fara detalii: doar numarul si "Normal" / "Ridicat". */
function ValoriDeBaza() {
  const { stare, asistentaAuto } = useCasa();
  const acum = useAcum();
  const vii = CAMERE.filter((c) => culoareCamera(stare.camere[c], acum) !== 'gri');
  const max = (k: 'gaz' | 'co' | 'aer') => {
    const v = vii.map((c) => stare.camere[c][k]).filter((n): n is number => n !== undefined);
    return v.length ? Math.max(...v) : undefined;
  };
  // temperatura din camera in care e persoana de acasa (altfel media casei)
  const unde = Object.values(stare.persoane).find((p) => p.camera && (!asistentaAuto || asistentaAuto.includes(p.nume)))?.camera ?? null;
  const tCam = unde && vii.includes(unde) ? stare.camere[unde].t : undefined;
  const cuT = vii.map((c) => stare.camere[c].t).filter((n): n is number => n !== undefined);
  const t = tCam ?? (cuT.length ? cuT.reduce((a, b) => a + b, 0) / cuT.length : undefined);
  const tOk = t === undefined || (t >= 18 && t <= 27);
  // persoana trece in alta camera: valorile temperaturii aluneca spre noua camera
  const slide = useSlide<string | null>(unde, [null, ...CAMERE]);

  const carduri: { cheie: string; eticheta: string; valoare: string; unitate: string; ok: boolean; detaliu: string }[] = [
    { cheie: 'temp', eticheta: unde ? `TEMP. ${NUME_CAMERA[unde].toUpperCase()}` : 'TEMPERATURA', valoare: t === undefined ? '–' : t.toFixed(1), unitate: '°C', ok: tOk, detaliu: tOk ? 'Normal' : 'Atentie' },
  ];
  // doar trei valori, ca sa ramana simplu: temperatura, gazul si CO₂ (senzorul de calitate a aerului).
  // CO-ul nu se afiseaza aici, dar alarma lui apare oricum mare, in cartonasul de stare de sus.
  for (const [k, nume, unit] of [['gaz', 'GAZ', ''], ['aer', 'CO2', '']] as const) {
    const v = max(k);
    if (v === undefined) continue;
    carduri.push({ cheie: k, eticheta: nume, valoare: String(Math.round(v)), unitate: unit, ok: v < PRAG[k], detaliu: v < PRAG[k] ? 'Normal' : 'Ridicat' });
  }
  return (
    <section aria-label="Valorile din casa" className="grid grid-cols-3 gap-3">
      {carduri.map((c) => (
        <div key={c.cheie} className={`colt-pixel border-2 bg-panou p-4 [@media(max-height:540px)]:p-2.5 ${c.ok ? 'border-scris/10' : 'border-accent'}`}>
          <div className="overflow-hidden"><div key={c.cheie === 'temp' ? unde ?? 'casa' : c.cheie} className={c.cheie === 'temp' ? slide : ''}>
          <span className="pixel block truncate text-[12px] text-estompat">{c.eticheta}</span>
          <p className="titlu mt-1 text-4xl font-bold leading-none [@media(max-height:540px)]:text-3xl">{c.valoare}<span className="ml-1 text-lg text-estompat">{c.unitate}</span></p>
          <p className={`mt-2 flex items-center gap-1.5 text-base font-semibold [@media(max-height:540px)]:mt-1 ${c.ok ? 'text-ok' : 'text-accent'}`}>
            <i className={`h-2.5 w-2.5 ${c.ok ? 'bg-ok' : 'animate-pulse bg-accent'}`} />{c.detaliu}
          </p>
          </div></div>
        </div>
      ))}
    </section>
  );
}

const Bifa = () => (
  <svg viewBox="0 0 24 24" className="h-16 w-16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="12" r="10" /><path d="m7.5 12.5 3 3 6-7" /></svg>
);
const Atentie = () => (
  <svg viewBox="0 0 24 24" className="h-16 w-16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3 2 20h20z" /><path d="M12 10v5M12 18h.01" /></svg>
);

export default function AcasaSimpla() {
  const { stare, remindere, confirma, bifeaza, deschide } = useCasa();
  const acum = useAcum();

  const necon = stare.alerte.filter((a) => !a.confirmata);
  const grava = necon.find((a) => a.nivel === 'urgenta') ?? stare.alerte.find((a) => a.nivel === 'urgenta');
  const alerta = grava ?? necon[0] ?? stare.alerte[0];
  const ton = !alerta ? 'ok' : alerta.nivel === 'urgenta' ? 'alerta' : 'atentie';

  const urm = remindere
    .filter((r) => !facutAzi(r, acum) && momentAzi(r, acum) !== null)
    .sort((a, b) => (momentAzi(a, acum) ?? 0) - (momentAzi(b, acum) ?? 0))[0];

  const culoare = ton === 'ok' ? 'bg-ok/15 text-scris border-ok/40' : ton === 'alerta' ? 'bg-accent text-pe-primar border-accent' : 'bg-atentie/30 text-scris border-atentie';

  return (
    <div className="aparitie mx-auto max-w-3xl space-y-4 [@media(max-height:540px)]:space-y-2.5">
      <section role="status" aria-live="polite" className={`flex items-center gap-5 rounded-3xl border-2 p-6 [@media(max-height:540px)]:gap-3 [@media(max-height:540px)]:p-3 ${culoare}`}>
        <span className="shrink-0 [@media(max-height:540px)]:[&>svg]:h-10 [@media(max-height:540px)]:[&>svg]:w-10">{ton === 'ok' ? <Bifa /> : <Atentie />}</span>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-extrabold leading-tight [@media(max-height:540px)]:text-2xl">
            {!alerta ? 'Totul este in regula' : TITLU[alerta.regula] ?? 'Atentie'}
          </h1>
          {alerta && <p className="mt-1 text-lg font-medium">{alerta.mesaj}</p>}
        </div>
      </section>

      <ValoriDeBaza />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {alerta && !alerta.confirmata && eAjutorDeschis(alerta) ? (
          <div className="grid min-h-24 place-items-center rounded-3xl border-2 border-accent bg-panou/70 px-6 text-center text-lg font-bold text-accent">
            Ajutorul a fost chemat. Asteptam un alt locatar.
          </div>
        ) : alerta && !alerta.confirmata ? (
          <button type="button" onClick={() => confirma(alerta.id)}
            className="min-h-24 rounded-3xl bg-ok px-6 text-2xl font-extrabold text-pe-primar shadow-[0_8px_20px_-10px_var(--c-ok)] active:scale-[.97]">
            Sunt bine
          </button>
        ) : (
          <div className="grid min-h-24 place-items-center rounded-3xl border border-scris/10 bg-panou/70 px-6 text-center text-lg font-semibold text-estompat">
            Nicio alerta
          </div>
        )}
        <button type="button" onClick={() => deschide('sos')}
          className="min-h-24 rounded-3xl bg-accent px-6 text-2xl font-extrabold tracking-wide text-pe-primar shadow-[0_8px_20px_-10px_var(--c-accent)] active:scale-[.97]">
          Cheama ajutor
        </button>
      </div>

      <section className="rounded-3xl border border-scris/[.08] bg-panou/85 p-4"><MesajeRapide compact /></section>

      <section className="rounded-3xl border border-scris/[.08] bg-panou/85 p-5">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-estompat">Urmatorul reminder</h2>
        {urm ? (
          <div className="mt-2 flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-2xl font-bold">{urm.text}</p>
              <p className="text-lg text-estompat">la ora {urm.ora}</p>
            </div>
            <button type="button" onClick={() => bifeaza(urm.id, true)}
              className="min-h-16 shrink-0 rounded-2xl bg-primar px-6 text-lg font-bold text-pe-primar active:scale-95">
              Am facut
            </button>
          </div>
        ) : (
          <p className="mt-2 text-xl text-estompat">Nimic de facut acum.</p>
        )}
      </section>
    </div>
  );
}
