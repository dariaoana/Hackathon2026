'use client';

// Setari > Notificari pe telefon: porneste / opreste notificarile pe acest telefon si trimite una de
// proba. Doar pe telefon (ecranul casei arata alertele oricum) si doar cu contul unui locatar / admin.
import { useCallback, useEffect, useState } from 'react';
import { adresaApi, peEcranulCasei, useCasa } from '@/lib/casa';
import { activeaza, dezactiveaza, stareNotificari, testeaza, type StareNotificari } from '@/lib/notificari';
import { btnPrimar, btnSecundar } from './ui';

const EXPLICATII: Partial<Record<StareNotificari, string>> = {
  http: 'Notificarile merg doar pe adresa https a casei (cea din Tailscale, ...ts.net), nu pe adresa http din retea.',
  'ios-acasa': 'Pe iPhone: atingeti Partajare, apoi „Adauga pe ecranul principal”, deschideti Dome de acolo si reveniti aici (iOS 16.4 sau mai nou).',
  nesuportat: 'Acest browser nu poate primi notificari. Incercati Chrome (Android) sau Safari (iPhone).',
  blocat: 'Notificarile au fost refuzate pentru acest site. Le puteti permite din setarile browserului (lacatul de langa adresa).',
};

export default function NotificariTelefon() {
  const { sesiune, stare, deschide } = useCasa();
  const [ecran, setEcran] = useState(true);
  const [s, setS] = useState<StareNotificari>('necunoscut');
  const [lucrez, setLucrez] = useState(false);
  const [mesaj, setMesaj] = useState<{ ok: boolean; text: string } | null>(null);
  const simulator = stare.sursa === 'simulator';

  const reciteste = useCallback(() => { void stareNotificari(simulator).then(setS); }, [simulator]);
  useEffect(() => { setEcran(peEcranulCasei()); reciteste(); }, [reciteste]);

  if (ecran) return null;
  const cont = sesiune && (sesiune.rol === 'admin' || sesiune.rol === 'locatar');
  const fa = async (actiune: () => Promise<string | null | void>, ok?: string) => {
    setLucrez(true); setMesaj(null);
    const r = await actiune();
    setLucrez(false);
    if (typeof r === 'string') setMesaj({ ok: !!ok && r === ok, text: r });
    else if (ok) setMesaj({ ok: true, text: ok });
    reciteste();
  };

  return (
    <section className="mt-4 border-t border-scris/[.08] pt-3" aria-label="Notificari pe telefon">
      <div className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-medium">Notificari pe telefon</span>
          <span className="block text-[11px] text-estompat">Alerte, remindere si mesaje pe chat, si cu aplicatia inchisa.</span>
        </span>
        <span className={`pixel shrink-0 px-2 py-1 text-[10px] ${s === 'pornit' ? 'bg-ok/15 text-ok' : 'bg-scris/[.07] text-estompat'}`}>
          {s === 'pornit' ? 'PORNITE' : 'OPRITE'}
        </span>
      </div>

      {EXPLICATII[s] ? (
        <p className="mt-2 text-[13px] text-estompat">{EXPLICATII[s]}</p>
      ) : !cont ? (
        <div className="mt-2 space-y-2 text-[13px] text-estompat">
          <p>Se pornesc cu contul unui locatar sau al administratorului.</p>
          <button type="button" className={`${btnSecundar} w-full`} onClick={() => deschide('pin')}>Deblocheaza cu PIN-ul</button>
        </div>
      ) : s === 'pornit' ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className={btnPrimar} disabled={lucrez}
            onClick={() => void fa(async () => testeaza(simulator, adresaApi(), sesiune?.token))}>Trimite un test</button>
          <button type="button" className={btnSecundar} disabled={lucrez}
            onClick={() => void fa(async () => dezactiveaza(simulator, adresaApi(), sesiune?.token), 'Notificarile sunt oprite pe acest telefon.')}>Opreste</button>
        </div>
      ) : s === 'oprit' ? (
        <button type="button" className={`${btnPrimar} mt-2 w-full`} disabled={lucrez}
          onClick={() => void fa(async () => (await activeaza(simulator, adresaApi(), sesiune?.token)) ?? 'Notificarile sunt pornite pe acest telefon.', 'Notificarile sunt pornite pe acest telefon.')}>
          Activeaza notificarile
        </button>
      ) : null}

      {mesaj && <p role="status" className={`mt-2 px-3 py-2 text-[13px] ${mesaj.ok ? 'bg-ok/15 text-scris' : 'bg-scris/[.06] text-scris'}`}>{mesaj.text}</p>}
      {simulator && s === 'pornit' && (
        <p className="mt-2 text-[11px] text-estompat">Simulator: notificarea apare cand Dome nu e in fata (alta fila sau alta aplicatie).</p>
      )}
    </section>
  );
}
