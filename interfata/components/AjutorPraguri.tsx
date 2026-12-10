'use client';

// Butonul „?” de langa „Adauga persoana”: explica pragurile folosite pentru fiecare categorie.
// Daca exista NEXT_PUBLIC_URL_PRAGURI (pagina din site-ul prezentarii), arata si un cod QR spre ea.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CATEGORII } from '@/lib/tipuri';
import { PRAGURI_ADAPTIVE, PRAGURI_BAZA, PRAGURI_CATEGORII, URL_PRAGURI } from '@/lib/praguri';
import { Ecran } from './Ecran';
import { Card, btnSecundar } from './ui';

function Fereastra({ onInchide }: { onInchide: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (!URL_PRAGURI) return;
    void QRCode.toString(URL_PRAGURI, { type: 'svg', margin: 1, color: { dark: '#264653', light: '#ffffff' } }).then(setQr);
  }, []);
  return (
    <Ecran eticheta="Pragurile folosite">
      <Card className="ridica w-full max-w-3xl space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Cum alege sistemul pragurile</h2>
            <p className="mt-1 text-sm text-estompat">Fiecare persoana primeste reguli dupa categoriile bifate. Alertele ajung intai la contactele de urgenta.</p>
          </div>
          <button type="button" onClick={onInchide} className={btnSecundar} aria-label="Inchide">Inchide</button>
        </div>

        <section>
          <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">Pentru oricine</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{PRAGURI_BAZA.map((r) => <li key={r}>{r}</li>)}</ul>
        </section>

        <section>
          <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">Pe categorii</h3>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PRAGURI_CATEGORII.map((c) => (
              <div key={c.categorie} className="rounded-2xl bg-fond/60 p-3">
                <span className="text-sm font-semibold">{CATEGORII[c.categorie] ?? c.categorie}</span>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-estompat">{c.reguli.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">Cum se adapteaza la fiecare persoana</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{PRAGURI_ADAPTIVE.map((r) => <li key={r}>{r}</li>)}</ul>
        </section>

        <p className="text-[11px] text-estompat">Pragurile sunt valori de pornire alese prudent, nu recomandari medicale validate clinic.</p>

        {qr && (
          <div className="flex items-center gap-4 border-t border-scris/[.08] pt-3">
            <div className="h-28 w-28 shrink-0 rounded-xl bg-white p-1.5 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
            <p className="text-sm">Scanati codul pentru explicatia completa, cu sursele, pe site-ul proiectului.<br /><span className="break-all text-xs text-estompat">{URL_PRAGURI}</span></p>
          </div>
        )}
      </Card>
    </Ecran>
  );
}

export default function AjutorPraguri() {
  const [deschis, setDeschis] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setDeschis(true)} aria-label="Cum sunt alese pragurile" title="Cum sunt alese pragurile"
        className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-scris/15 bg-panou/70 text-lg font-bold text-primar transition-transform active:scale-95">
        ?
      </button>
      {deschis && <Fereastra onInchide={() => setDeschis(false)} />}
    </>
  );
}
