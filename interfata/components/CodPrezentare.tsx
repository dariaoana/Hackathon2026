'use client';

// Codul QR mic de langa logo: duce la pagina de prezentare a proiectului (/prezentare/), servita
// de pe Raspberry Pi. Atingere -> codul se mareste peste un fundal intunecat, transparent; inca o
// atingere (oriunde) sau Escape il inchide.
//   Ecranul casei: adresa Tailscale a Pi-ului (/acces/adresa), ca telefonul sa o poata deschide
//   de oriunde; fara Tailscale, adresa din bara (merge doar pe aceeasi retea).
//   Telefon / laptop: adresa din bara, adica tot Pi-ul.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { peEcranulCasei } from '@/lib/casa';

async function adresaPrezentare(): Promise<string> {
  if (peEcranulCasei()) {
    const r = await fetch('/acces/adresa').catch(() => null);
    const d = r?.ok ? await r.json().catch(() => null) : null;
    if (d?.url) return `${d.url}/prezentare/`;
  }
  return `${window.location.origin}/prezentare/`;
}

export default function CodPrezentare() {
  const [qr, setQr] = useState<{ svg: string; url: string } | null>(null);
  const [mare, setMare] = useState(false);

  useEffect(() => {
    let viu = true;
    void (async () => {
      const url = await adresaPrezentare();
      // patrate pline, fara rotunjiri: se potriveste cu tema pixel
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#17122b', light: '#ffffff' } });
      if (viu) setQr({ svg, url });
    })().catch(() => {});
    return () => { viu = false; };
  }, []);

  useEffect(() => {
    if (!mare) return;
    const tasta = (e: KeyboardEvent) => e.key === 'Escape' && setMare(false);
    window.addEventListener('keydown', tasta);
    return () => window.removeEventListener('keydown', tasta);
  }, [mare]);

  if (!qr) return <span className="h-9 w-9 shrink-0" aria-hidden />;
  return (
    <>
      <button
        type="button" onClick={() => setMare(true)} aria-label="Cod QR: prezentarea proiectului" title="Prezentarea proiectului"
        className="grid h-10 w-10 shrink-0 place-items-center bg-white p-[3px] ring-1 ring-scris/15 transition-transform active:scale-95 [&>span>svg]:h-full [&>span>svg]:w-full"
      >
        <span className="block h-full w-full" dangerouslySetInnerHTML={{ __html: qr.svg }} />
      </button>

      {mare && createPortal(
        // fundal intunecat, transparent (fara blur: ieftin pe Pi); orice atingere inchide
        <div role="dialog" aria-modal="true" aria-label="Prezentarea proiectului" onClick={() => setMare(false)}
          className="aparitie fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-black/75 p-4">
          <div className="ridica flex w-full max-w-[min(26rem,calc(100dvh-7rem))] flex-col items-center gap-3 text-center">
            <span className="colt-pixel block w-full bg-white p-3 shadow-[0_0_0_4px_var(--c-primar)] [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <span className="pixel text-[13px] tracking-[0.12em] text-white">SCANATI: PREZENTAREA VEGHE</span>
            <span className="break-all font-mono text-[11px] text-white/70">{qr.url}</span>
            <span className="text-xs text-white/60">Atingeti oriunde pentru a inchide</span>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
