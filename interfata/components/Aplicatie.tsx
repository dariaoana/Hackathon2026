'use client';

// Scheletul comun tuturor paginilor: starea casei, taskbar-ul si ferestrele peste ecran.
// Ferestrele (urgenta, sonerie, reminder, SOS) apar pe ORICE pagina.
import { useEffect, useState, type ReactNode } from 'react';
import { CasaProvider, useCasa } from '@/lib/casa';
import { esteKiosk, useScrollCuDegetul } from '@/lib/scroll';
import Taskbar from './Taskbar';
import { EcranUrgenta, ToastAtentie, ToastCartela } from './Alerte';
import { Deblocare, RaportCurent, ReminderEcran, Setari, SonerieEcran, Sos } from './Ecrane';

function Schelet({ children }: { children: ReactNode }) {
  const { fereastra, stare, deschide } = useCasa();
  // ecranul Pi-ului (?kiosk, tinut minte si dupa reincarcare): scroll cu degetul, fara bare
  const [kiosk, setKiosk] = useState(false);
  useEffect(() => setKiosk(esteKiosk()), []);
  useScrollCuDegetul(kiosk);
  return (
    <div className={`min-h-screen ${stare.sistem.curent ? 'bg-fond' : 'bg-[#1b1a19]'}`}>
      <Taskbar />
      <main className="mx-auto max-w-7xl space-y-4 p-3 sm:p-5">{children}</main>

      <ToastAtentie />
      <ToastCartela />
      <ReminderEcran />
      <SonerieEcran />
      <RaportCurent />
      <EcranUrgenta />
      {fereastra === 'sos' && <Sos />}
      {fereastra === 'pin' && <Deblocare />}
      {fereastra === 'setari' && <Setari />}

      {stare.sursa === 'simulator' && (
        <button type="button" onClick={() => deschide('setari')} className="fixed bottom-3 right-3 z-20 min-h-11 rounded-xl border border-crem/15 bg-panou px-4 text-sm text-crem/85">
          Test
        </button>
      )}
    </div>
  );
}

export default function Aplicatie({ children }: { children: ReactNode }) {
  return (
    <CasaProvider>
      <Schelet>{children}</Schelet>
    </CasaProvider>
  );
}
