'use client';

// Butonul de dictare de langa un camp de text (doar pe telefon) si avertismentul pentru dictarea prin nor.
import { useDictare } from '@/lib/dictare';

const ICON_MICROFON = (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3.5" />
  </svg>
);

/** `text` = ce e deja in camp (dictarea continua dupa el); `peText` primeste textul nou. */
export default function Microfon({ text, peText, className = '' }: { text: string; peText: (t: string) => void; className?: string }) {
  const d = useDictare(peText);
  if (d.mod === 'indisponibil') return null;
  const eticheta = d.ascult ? 'Opreste dictarea' : d.descarc ? 'Se descarca romana pe telefon...' : 'Dicteaza';
  return (
    <>
      <button type="button" onClick={() => void d.porneste(text)} disabled={d.descarc} aria-label={eticheta} aria-pressed={d.ascult}
        title={d.mod === 'local' ? 'Dicteaza (recunoasterea se face pe telefon)' : 'Dicteaza (prin serviciul telefonului)'}
        className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-full transition active:scale-90 disabled:opacity-50 ${d.ascult ? 'bg-accent text-pe-primar' : 'bg-scris/[.08] text-estompat hover:text-scris'} ${className}`}>
        {d.ascult && <span className="absolute inset-0 animate-ping rounded-full bg-accent/40" aria-hidden />}
        <span className="relative">{ICON_MICROFON}</span>
        {d.mod === 'local' && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-ok ring-2 ring-[var(--c-panou)]" aria-hidden />}
      </button>
      {(d.cereAcord || d.eroare || d.ascult || d.descarc) && (
        <div role={d.cereAcord || d.eroare ? 'alert' : 'status'} className="absolute inset-x-2 bottom-full mb-2 rounded-2xl bg-panou p-3 text-sm shadow-[var(--umbra-card)] ring-1 ring-scris/10">
          {d.cereAcord ? (
            <>
              <p className="font-semibold">Dictare prin serviciul telefonului</p>
              <p className="mt-1 text-xs text-estompat">
                Telefonul nu poate recunoaste romana singur, asa ca vocea va fi trimisa la serviciul lui
                (Google pe Android, Apple pe iPhone). Nu spuneti date medicale sau parole. Daca nu vreti, scrieti mesajul.
              </p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="min-h-10 flex-1 rounded-full bg-primar px-3 text-sm font-semibold text-pe-primar" onClick={() => d.raspundeAcord(true, text)}>Dictez</button>
                <button type="button" className="min-h-10 flex-1 rounded-full bg-scris/[.08] px-3 text-sm font-semibold" onClick={() => d.raspundeAcord(false, text)}>Scriu</button>
              </div>
            </>
          ) : d.eroare ? (
            <p className="text-accent">{d.eroare}</p>
          ) : d.descarc ? (
            <p className="text-estompat">Se descarca romana pe telefon (o singura data)...</p>
          ) : (
            <p className="flex items-center gap-2 text-estompat">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
              Va ascult... {d.mod === 'local' ? '(pe telefon)' : '(prin serviciul telefonului)'} Apasati din nou cand ati terminat.
            </p>
          )}
        </div>
      )}
    </>
  );
}
