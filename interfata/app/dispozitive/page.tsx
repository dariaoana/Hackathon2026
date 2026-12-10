'use client';

import type { ReactNode } from 'react';
import { useCasa } from '@/lib/casa';
import { luminaMontata, luminaPornita, releuMontat, releuPornit } from '@/lib/stare';
import { CAMERE, NUME_CAMERA, RELEU } from '@/lib/tipuri';
import Link from 'next/link';
import Blocat from '@/components/Blocat';
import ToggleLumina from '@/components/ToggleLumina';
import { Card, Pill, Titlu, Toggle, btnPrimar, btnSecundar } from '@/components/ui';

function Dispozitiv({ nume, detaliu, pornit, alerta, icon, children }: { nume: string; detaliu: string; pornit?: boolean; alerta?: boolean; icon: ReactNode; children: ReactNode }) {
  return (
    <Card className={`flex items-center gap-4 p-4 transition-colors ${alerta ? '' : pornit ? 'border-ok/30' : ''}`}
      // usa deschisa: chenar si fundal corai (stilul direct, ca sa nu-l acopere stilul cartonasului)
      style={alerta ? { border: '2px solid var(--c-accent)', background: 'color-mix(in srgb, var(--c-accent) 12%, var(--c-panou))' } : undefined}>
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full shadow-[var(--umbra-pastila)] ${alerta ? 'bg-accent text-pe-primar' : pornit ? 'bg-ok/20 text-primar' : 'bg-fond/70 text-estompat'}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <span className="block font-medium tracking-[-0.02em]">{nume}</span>
        <span className="text-xs text-estompat">{detaliu}</span>
      </div>
      {children}
    </Card>
  );
}

const Ic = ({ d }: { d: ReactNode }) => <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const BEC = <Ic d={<><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" /></>} />;

export default function Dispozitive() {
  const { stare, sesiune, comanda, simplu } = useCasa();
  if (!sesiune && !simplu) return <Blocat text="Comenzile sunt disponibile dupa deblocare (inclusiv pentru vizitatori)." />;

  const { relee, curent, alarma } = stare.sistem;
  const comuta = (nr: number) => comanda(`RELEU:${nr}:${releuPornit(relee, nr) ? 'OFF' : 'ON'}`);
  const v = releuPornit(relee, RELEU.ventilator);
  // pe baterie, Arduino opreste electrovalva: o aratam OFF indiferent de ultima stare primita
  const apa = curent && releuPornit(relee, RELEU.valva);
  const camereCuLumina = CAMERE.filter((c) => luminaMontata(stare.sistem, c));

  return (
    <div className="aparitie cascada space-y-4">
      <Titlu eticheta="Dispozitive" titlu="Comenzi" dreapta={!curent ? <Pill ton="atentie">Pana de curent: luminile si apa sunt oprite</Pill> : undefined} />

      {camereCuLumina.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-estompat">Lumini</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {camereCuLumina.map((c) => {
              const on = luminaPornita(stare.sistem, c);
              return (
                <Dispozitiv key={c} nume={NUME_CAMERA[c]} detaliu={!curent ? 'oprita (baterie)' : on ? 'aprinsa' : 'stinsa'} pornit={on} icon={BEC}>
                  <ToggleLumina lumina={c} pornit={on} label={`Lumina ${NUME_CAMERA[c]}`} dezactivat={!curent}
                    onClick={() => comanda(`LUMINA:${c.toUpperCase()}:${on ? 'OFF' : 'ON'}`)} />
                </Dispozitiv>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-estompat">Casa</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(releuMontat(relee, RELEU.ventilator) || stare.sursa === 'simulator') && (
            <Dispozitiv nume="Ventilator" detaliu={alarma ? 'pornit automat (alarma de gaz)' : v ? 'pornit' : 'oprit'} pornit={v} icon={<Ic d={<><circle cx="12" cy="12" r="2" /><path d="M12 10c0-4 1-7 4-7s2 5-2 7M14 12c4 0 7 1 7 4s-5 2-7-2M12 14c0 4-1 7-4 7s-2-5 2-7M10 12c-4 0-7-1-7-4s5-2 7 2" /></>} />}>
              <Toggle pornit={v} label="Ventilator" dezactivat={Boolean(alarma)} onClick={() => comuta(RELEU.ventilator)} />
            </Dispozitiv>
          )}
          {!simplu && (releuMontat(relee, RELEU.valva) || stare.sursa === 'simulator') && (
            <Dispozitiv nume="Apa (electrovalva)" detaliu={!curent ? 'inchisa (baterie)' : apa ? 'deschisa' : 'inchisa'} pornit={apa} icon={<Ic d={<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />} />}>
              <Toggle pornit={apa} label="Apa" dezactivat={!curent} onClick={() => comuta(RELEU.valva)} />
            </Dispozitiv>
          )}
          {!simplu && (releuMontat(relee, RELEU.baterie) || stare.sursa === 'simulator') && (
            <Dispozitiv
              nume="Alimentare" pornit={releuPornit(relee, RELEU.baterie)}
              detaliu={releuPornit(relee, RELEU.baterie) ? 'pe acumulator (releul a comutat singur)' : 'de la retea'}
              icon={<Ic d={<><rect x="3" y="7" width="16" height="10" rx="2" /><path d="M21 11v2M7 10v4M11 10v4" /></>} />}
            >
              <Pill ton={releuPornit(relee, RELEU.baterie) ? 'atentie' : 'ok'}>{releuPornit(relee, RELEU.baterie) ? 'BATERIE' : 'RETEA'}</Pill>
            </Dispozitiv>
          )}
          {!simplu && <Dispozitiv nume="Usa de la intrare" alerta={stare.camere.hol.usa === true}
            detaliu={stare.camere.hol.usa ? 'DESCHISA - se inchide singura in 5 s' : 'inchisa'} icon={<Ic d={<><path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17" /><path d="M3 21h18M15 12h.01" /></>} />}>
            <div className="flex flex-col gap-2 sm:flex-row">
              {sesiune?.rol !== 'vizitator'
                ? <button type="button" className={btnPrimar} onClick={() => comanda('USA:DESCHIDE')}>Deschide</button>
                : <Pill ton="gri">doar locatarii</Pill>}
              <Link href="/usa" className={btnSecundar} title="Deschide usa cu amprenta de pe telefon">Amprenta</Link>
            </div>
          </Dispozitiv>}
        </div>
      </section>
      {!simplu && <p className="text-[11px] text-estompat/80">
        Arduino are ultimul cuvant: in timpul unei alarme de gaz ventilatorul nu poate fi oprit; la pana de curent
        luminile si apa se opresc si luminile raman stinse cand revine curentul. Ventilatorul ramane activ (siguranta).
      </p>}
    </div>
  );
}
