'use client';

// "Acces cu amprenta": pagina pentru telefonul locatarului (https prin Tailscale).
//   /usa/            -> buton mare "Deschide usa" -> amprenta pe telefon -> usa se deschide
//   /usa/?cod=XXXX   -> inregistrarea amprentei (codul vine din QR-ul de pe ecranul casei)
// Usa se deschide doar cand telefonul e pe Wi-Fi-ul casei (verificat pe server).
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { amprentaDisponibila, deschideCuAmprenta, inregistreazaAmprenta } from '@/lib/amprenta';
import { peEcranulCasei } from '@/lib/casa';
import { Card, btnPrimar } from '@/components/ui';

/** Pe ecranul casei nu exista senzor de amprenta: aratam un cod QR cu pagina, pentru telefon. */
function QrTelefon() {
  const [qr, setQr] = useState<{ svg: string; url: string } | null | 'fara'>(null);
  useEffect(() => {
    void (async () => {
      const r = await fetch('/acces/adresa').catch(() => null);
      const d = r?.ok ? await r.json().catch(() => null) : null;
      if (!d?.url) { setQr('fara'); return; }
      const url = `${d.url}/usa/`;
      setQr({ url, svg: await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#264653', light: '#ffffff' } }) });
    })();
  }, []);
  if (qr === null) return null;
  if (qr === 'fara') {
    return <Card className="p-4 text-sm text-scris">Tailscale nu e pornit pe Raspberry Pi: telefonul nu poate deschide inca pagina casei.</Card>;
  }
  return (
    <Card className="flex flex-col items-center gap-3 p-4 text-sm text-scris">
      <span className="font-semibold">Deschideti usa de pe telefon</span>
      <span className="h-40 w-40 overflow-hidden rounded-xl bg-white p-1 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr.svg }} />
      <span className="text-xs text-estompat">Scanati codul cu telefonul (pe Wi-Fi-ul casei) si puneti degetul pe senzor. Prima data: Persoane &rarr; Amprenta pe telefon.</span>
      <span className="break-all font-mono text-[10px] text-estompat">{qr.url}</span>
    </Card>
  );
}

const IconAmprenta = ({ className = 'h-16 w-16' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
    <path d="M12 11v3a8 8 0 0 1-1.2 4.2" /><path d="M8.5 12a3.5 3.5 0 0 1 7 0v1.5a12 12 0 0 1-.8 4.3" />
    <path d="M5.5 13.5V12a6.5 6.5 0 0 1 11.8-3.8" /><path d="M18.5 12v1a16 16 0 0 1-.5 4" />
    <path d="M3 10a9 9 0 0 1 2.6-5.4M8 3.6A9 9 0 0 1 20.4 8" /><path d="M8.3 19.6A10 10 0 0 0 9 16" />
  </svg>
);

type Stare = { tip: 'gata' } | { tip: 'lucru' } | { tip: 'ok' | 'eroare'; mesaj: string };

export default function Usa() {
  const [cod, setCod] = useState<string | null>(null);
  const [disponibil, setDisponibil] = useState<'verific' | 'da' | 'fara-https' | 'fara-senzor'>('verific');
  const [stare, setStare] = useState<Stare>({ tip: 'gata' });
  const [ecran, setEcran] = useState(false);

  useEffect(() => {
    setEcran(peEcranulCasei());
    setCod(new URLSearchParams(window.location.search).get('cod'));
    void amprentaDisponibila().then(setDisponibil);
  }, []);

  const actiune = async () => {
    setStare({ tip: 'lucru' });
    const r = cod ? await inregistreazaAmprenta(cod) : await deschideCuAmprenta();
    setStare({ tip: r.ok ? 'ok' : 'eroare', mesaj: r.mesaj });
    if (r.ok && cod) {   // dupa inregistrare: pagina devine cea de deschidere a usii
      window.history.replaceState(null, '', '/usa/');
      setCod(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-5 py-4 text-center">
      <div>
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-primar">Acces cu amprenta</span>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{cod ? 'Inregistreaza amprenta' : 'Usa de la intrare'}</h1>
        <p className="mt-1 text-sm text-estompat">
          {cod
            ? 'O singura data pe acest telefon. Amprenta ramane in telefon; casa pastreaza doar o cheie publica.'
            : 'Puneti degetul pe senzorul telefonului. Merge doar cand telefonul e pe Wi-Fi-ul casei.'}
        </p>
      </div>

      {ecran && disponibil !== 'verific' && disponibil !== 'da' && <QrTelefon />}
      {!ecran && disponibil === 'fara-https' && (
        <Card className="p-4 text-sm text-scris">
          Pagina trebuie deschisa pe adresa <b>https</b> a casei (Tailscale), nu pe adresa cu numere.
          Scanati codul QR de pe ecranul casei (Persoane &rarr; Amprenta pe telefon).
        </Card>
      )}
      {!ecran && disponibil === 'fara-senzor' && (
        <Card className="p-4 text-sm text-scris">Acest dispozitiv nu are amprenta sau blocare biometrica activata.</Card>
      )}

      {!(ecran && disponibil !== 'da') && <button
        type="button" onClick={actiune} disabled={disponibil !== 'da' || stare.tip === 'lucru'}
        className={`relative grid h-48 w-48 place-items-center rounded-full text-pe-primar transition-transform duration-200 active:scale-95 disabled:opacity-40 ${stare.tip === 'ok' ? 'bg-ok' : stare.tip === 'eroare' ? 'bg-accent' : 'bg-primar'} shadow-[0_18px_40px_-14px_var(--c-primar)]`}
        aria-label={cod ? 'Inregistreaza amprenta' : 'Deschide usa cu amprenta'}
      >
        {stare.tip === 'lucru' && <span className="absolute inset-0 rounded-full border-4 border-white/40 border-t-white" style={{ animation: 'rotire 1s linear infinite' }} />}
        <span className="flex flex-col items-center gap-2">
          <IconAmprenta />
          <span className="text-base font-bold">{cod ? 'Inregistreaza' : 'Deschide usa'}</span>
        </span>
      </button>}

      {(stare.tip === 'ok' || stare.tip === 'eroare') && (
        <p role="status" className={`ridica rounded-2xl px-4 py-3 text-sm font-semibold ${stare.tip === 'ok' ? 'bg-ok/15 text-primar' : 'bg-accent/15 text-accent'}`}>
          {stare.mesaj}
        </p>
      )}
      {stare.tip === 'ok' && !cod && (
        <button type="button" className={btnPrimar} onClick={() => setStare({ tip: 'gata' })}>Gata</button>
      )}
    </div>
  );
}
