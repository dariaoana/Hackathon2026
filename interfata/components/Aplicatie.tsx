'use client';

// Scheletul comun tuturor paginilor: tema, ecranul de pornire, bara de sus, pagina cu
// animatie de slide, dock-ul de jos si ferestrele peste ecran (urgenta, sonerie, SOS...).
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CasaProvider, useCasa } from '@/lib/casa';
import { RadioProvider } from '@/lib/radio';
import { esteKiosk, useScrollCuDegetul } from '@/lib/scroll';
import { sonerieMare } from '@/lib/stare';
import { TemaProvider } from '@/lib/tema';
import { useProfilGhid } from '@/lib/ghid';
import { AccesibilitateFlotant, Antet, Dock, SubsolDespre, indexPagina, paginiPentru } from './Navigare';
import Pornire from './Pornire';
import { EcranUrgenta, ToastAtentie, ToastCartela } from './Alerte';
import ComutareStandby from './Standby';
import AjutorAcces from './AjutorAcces';
import VoceTelefon from './VoceTelefon';
import Repaus from './Repaus';
import { ToastChat } from './Chat';
import { Accesibilitate, Deblocare, RaportCurent, ReminderEcran, Setari, SonerieEcran, Sos } from './Ecrane';

const GLISARE_PX = 80;    // cat trebuie tras orizontal ca sa schimbe pagina
const GLISARE_MS = 700;

/** Glisare stanga/dreapta pe continut = pagina urmatoare/anterioara (ca pe telefon). */
function useGlisare(activ: boolean, schimba: (dir: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  useEffect(() => {
    if (!activ) return;
    const jos = (e: PointerEvent) => {
      const t = e.target as Element;
      if (t.closest('input, textarea, select, [role=dialog], [data-fara-glisare]')) { start.current = null; return; }
      start.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    };
    const sus = (e: PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.abs(dx) < GLISARE_PX || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - s.t > GLISARE_MS) return;
      // a fost glisare, nu atingere: anulam clicul care urmeaza
      const opreste = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', opreste, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', opreste, { capture: true }), 50);
      schimba(dx < 0 ? 1 : -1);
    };
    window.addEventListener('pointerdown', jos, { passive: true });
    window.addEventListener('pointerup', sus, { passive: true });
    return () => { window.removeEventListener('pointerdown', jos); window.removeEventListener('pointerup', sus); };
  }, [activ, schimba]);
}

function Schelet({ children }: { children: ReactNode }) {
  const { fereastra, stare, sesiune, simplu, asistentaAuto } = useCasa();
  const cale = usePathname();
  const router = useRouter();

  // ecranul Pi-ului (?kiosk, tinut minte si dupa reincarcare): scroll cu degetul, fara bare
  const [kiosk, setKiosk] = useState(false);
  useEffect(() => setKiosk(esteKiosk()), []);
  useScrollCuDegetul(kiosk);

  // directia slide-ului: spre dreapta daca pagina noua e mai la dreapta in dock
  const ghid = useProfilGhid();
  const pagini = paginiPentru(sesiune, simplu, ghid);
  const index = indexPagina(cale, pagini);
  // pagina „Despre” (prezentarea proiectului): fara bara de sus si dock, dar casa ramane conectata,
  // iar urgentele, soneria si reminderele apar si peste ea
  const prezentare = cale.replace(/\/$/, '') === '/prezentare';

  // modul simplu: text mai mare peste tot, iar paginile scoase din meniu nu se pot deschide nici din adresa
  useEffect(() => {
    document.documentElement.classList.toggle('mod-simplu', simplu);
    return () => document.documentElement.classList.remove('mod-simplu');
  }, [simplu]);
  useEffect(() => {
    if (simplu && index === -1 && !prezentare && cale.replace(/\/$/, '') !== '') router.replace('/');
  }, [simplu, index, prezentare, cale, router]);
  const anterior = useRef(index);
  const [directie, setDirectie] = useState<1 | -1>(1);
  useEffect(() => {
    if (index !== anterior.current) { setDirectie(index > anterior.current ? 1 : -1); anterior.current = index; }
  }, [index]);

  const schimbaRef = useRef<(d: 1 | -1) => void>(() => {});
  schimbaRef.current = (d) => {
    const urm = Math.max(index, 0) + d;
    if (urm >= 0 && urm < pagini.length) router.push(pagini[urm].href);
  };
  const [schimba] = useState(() => (d: 1 | -1) => schimbaRef.current(d));
  useGlisare(!fereastra && !sonerieMare(stare.sonerie) && !prezentare, schimba);

  // atingerea unei notificari cu aplicatia deschisa: service worker-ul cere pagina, o deschidem fara
  // reincarcare (sesiunea cu PIN ramane)
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const la = (e: MessageEvent) => {
      if (e.data?.tip === 'deschide' && typeof e.data.cale === 'string' && e.data.cale.startsWith('/')) router.push(e.data.cale);
    };
    navigator.serviceWorker.addEventListener('message', la);
    // la deschiderea aplicatiei: ia imediat sw.js nou (altfel telefonul ramane pe versiunea veche pana la o navigare)
    void navigator.serviceWorker.getRegistration('/').then((r) => r?.update()).catch(() => {});
    return () => navigator.serviceWorker.removeEventListener('message', la);
  }, [router]);

  if (prezentare) {
    return (
      <>
        {children}
        <ToastAtentie />
        <ToastCartela />
        <ReminderEcran />
        <SonerieEcran />
        <EcranUrgenta />
        {fereastra === 'pin' && <Deblocare />}
        {fereastra === 'sos' && <Sos />}
      </>
    );
  }

  return (
    <div className="min-h-screen">
      <Pornire />
      <Antet />
      {simplu && asistentaAuto && (
        // banda modului de asistenta pornit singur: spune de ce (cine a ramas acasa)
        <div className="sub-repaus mx-auto mt-2 max-w-7xl px-2 sm:px-4" role="status">
          <div className="colt-pixel flex items-center gap-3 border border-primar/40 bg-primar/15 px-3 py-2 text-[15px] font-semibold text-scris">
            <i className="h-3 w-3 shrink-0 animate-pulse bg-primar" />
            <span className="pixel text-[12px] text-primar">MOD ASISTENTA</span>
            <span className="min-w-0 truncate">Pornit automat: acasa {asistentaAuto.length === 1 ? 'a ramas doar' : 'au ramas doar'} {asistentaAuto.join(' si ')}</span>
          </div>
        </div>
      )}
      <main className={`sub-repaus mx-auto max-w-7xl overflow-x-clip px-3 pt-3 pb-44 sm:px-5 sm:pt-4`}>
        <div key={cale} className={directie > 0 ? 'intra-dreapta' : 'intra-stanga'}>{children}</div>
        <SubsolDespre />
      </main>
      <Dock />
      <AccesibilitateFlotant />
      <VoceTelefon />

      <ToastAtentie />
      <ToastCartela />
      <ToastChat />
      <ReminderEcran />
      <SonerieEcran />
      <RaportCurent />
      <EcranUrgenta />
      <Repaus />
      <ComutareStandby />
      {fereastra === 'sos' && <Sos />}
      {fereastra === 'pin' && <Deblocare />}
      {fereastra === 'setari' && <Setari />}
      {fereastra === 'accesibilitate' && <Accesibilitate />}
      <AjutorAcces />
    </div>
  );
}

export default function Aplicatie({ children }: { children: ReactNode }) {
  return (
    <TemaProvider>
      <CasaProvider>
        <RadioProvider>
          <Schelet>{children}</Schelet>
        </RadioProvider>
      </CasaProvider>
    </TemaProvider>
  );
}
