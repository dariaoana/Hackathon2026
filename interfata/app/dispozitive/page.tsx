'use client';

import type { ReactNode } from 'react';
import { useCasa } from '@/lib/casa';
import { releuMontat, releuPornit } from '@/lib/stare';
import { RELEU } from '@/lib/tipuri';
import Blocat from '@/components/Blocat';
import { Card, Pill, Titlu, Toggle, btnPrimar } from '@/components/ui';

function Dispozitiv({ nume, detaliu, pornit, icon, children }: { nume: string; detaliu: string; pornit?: boolean; icon: ReactNode; children: ReactNode }) {
  return (
    <Card className={`flex items-center gap-4 p-4 transition-colors ${pornit ? 'border-salvie/30' : ''}`}>
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${pornit ? 'bg-salvie/20 text-salvie-deschis' : 'bg-fond/70 text-piatra/60'}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <span className="block font-semibold">{nume}</span>
        <span className="text-xs text-piatra/60">{detaliu}</span>
      </div>
      {children}
    </Card>
  );
}

const Ic = ({ d }: { d: ReactNode }) => <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;

export default function Dispozitive() {
  const { stare, sesiune, comanda } = useCasa();
  if (!sesiune) return <Blocat text="Comenzile sunt disponibile dupa deblocare (inclusiv pentru vizitatori)." />;

  const { relee, curent, alarma } = stare.sistem;
  const comuta = (nr: number) => comanda(`RELEU:${nr}:${releuPornit(relee, nr) ? 'OFF' : 'ON'}`);
  const montat = (nr: number) => releuMontat(relee, nr) || stare.sursa === 'simulator';
  const v = releuPornit(relee, RELEU.ventilator), l = releuPornit(relee, RELEU.lumini), a = releuPornit(relee, RELEU.valva);

  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Dispozitive" titlu="Comenzi" dreapta={!curent ? <Pill ton="atentie">Pe baterie: luminile si apa sunt oprite</Pill> : undefined} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {montat(RELEU.lumini) && (
          <Dispozitiv nume="Lumini" detaliu={l ? 'pornite' : 'oprite'} pornit={l} icon={<Ic d={<><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" /></>} />}>
            <Toggle pornit={l} label="Lumini" dezactivat={!curent} onClick={() => comuta(RELEU.lumini)} />
          </Dispozitiv>
        )}
        {montat(RELEU.ventilator) && (
          <Dispozitiv nume="Ventilator" detaliu={alarma ? 'pornit automat (alarma de gaz)' : v ? 'pornit' : 'oprit'} pornit={v} icon={<Ic d={<><circle cx="12" cy="12" r="2" /><path d="M12 10c0-4 1-7 4-7s2 5-2 7M14 12c4 0 7 1 7 4s-5 2-7-2M12 14c0 4-1 7-4 7s-2-5 2-7M10 12c-4 0-7-1-7-4s5-2 7 2" /></>} />}>
            <Toggle pornit={v} label="Ventilator" dezactivat={Boolean(alarma)} onClick={() => comuta(RELEU.ventilator)} />
          </Dispozitiv>
        )}
        {montat(RELEU.valva) && (
          <Dispozitiv nume="Apa (electrovalva)" detaliu={a ? 'deschisa' : 'inchisa'} pornit={a} icon={<Ic d={<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />} />}>
            <Toggle pornit={a} label="Apa" dezactivat={!curent} onClick={() => comuta(RELEU.valva)} />
          </Dispozitiv>
        )}
        <Dispozitiv nume="Usa de la intrare" detaliu="se inchide singura dupa 5 s" icon={<Ic d={<><path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17" /><path d="M3 21h18M15 12h.01" /></>} />}>
          {sesiune.rol !== 'vizitator'
            ? <button type="button" className={btnPrimar} onClick={() => comanda('USA:DESCHIDE')}>Deschide</button>
            : <Pill ton="gri">doar locatarii</Pill>}
        </Dispozitiv>
      </div>
      <p className="text-[11px] text-piatra/45">Arduino are ultimul cuvant: in timpul unei alarme de gaz ventilatorul nu poate fi oprit, iar pe baterie luminile si apa raman oprite.</p>
    </div>
  );
}
