'use client';

import { useState } from 'react';
import { useCasa } from '@/lib/casa';
import { culoareCamera, luminaPornita, releuPornit } from '@/lib/stare';
import { CAMERE, RELEU, type CameraId } from '@/lib/tipuri';
import FloorPlan from '@/components/FloorPlan';
import PanouCamera from '@/components/PanouCamera';
import PanouLateral from '@/components/PanouLateral';
import { Card, StatCard } from '@/components/ui';
import AcasaSimpla from '@/components/AcasaSimpla';

export default function Acasa() {
  const { simplu } = useCasa();
  return simplu ? <AcasaSimpla /> : <AcasaCompleta />;
}

function AcasaCompleta() {
  const { stare, acum, sesiune, deschideCameraUsa } = useCasa();
  const [selectata, setSelectata] = useState<CameraId | null>(null);

  const camere = CAMERE.map((c) => stare.camere[c]);
  const vii = camere.filter((c) => culoareCamera(c, acum) !== 'gri');
  const cuT = vii.filter((c) => c.t !== undefined);
  const cuH = vii.filter((c) => c.h !== undefined);
  const tMedie = cuT.length ? cuT.reduce((s, c) => s + c.t!, 0) / cuT.length : undefined;
  const hMedie = cuH.length ? cuH.reduce((s, c) => s + c.h!, 0) / cuH.length : undefined;
  const gazAlerta = stare.alerte.some((a) => ['gaz', 'co', 'incendiu'].includes(a.regula)) || stare.sistem.alarma !== '';
  const ok = camere.filter((c) => culoareCamera(c, acum) === 'verde').length;
  const valori = Boolean(sesiune);

  return (
    <div className="aparitie space-y-4">
      {/* pe display-ul de 7" (800x480) cartonasele nu incap: planul are prioritate */}
      <section className="coloana-telefon-marit grid grid-cols-2 gap-3 md:grid-cols-4 [@media(max-height:540px)]:hidden">
        <StatCard index={0} label="Temperatura" valoare={valori && tMedie !== undefined ? tMedie.toFixed(1) : '–'} unitate="°C" detaliu={valori ? 'medie interior' : 'deblocati ca sa vedeti'} />
        <StatCard index={1} label="Umiditate" valoare={valori && hMedie !== undefined ? Math.round(hMedie) : '–'} unitate="%" detaliu={stare.sistem.curent ? 'medie interior' : 'oprit pe baterie'} />
        <StatCard index={2} label="Gaz / CO" ton={gazAlerta ? 'alerta' : 'ok'} valoare={gazAlerta ? 'Alerta' : 'Normal'} detaliu={releuPornit(stare.sistem.relee, RELEU.ventilator) ? 'ventilator pornit' : 'senzori bucatarie, dormitor'} />
        <StatCard index={3} label="Camere" ton={ok === camere.length ? 'ok' : 'atentie'} valoare={ok} unitate={`/ ${camere.length}`} detaliu="in regula" />
      </section>

      <section className="coloana-marit grid grid-cols-1 gap-3 md:grid-cols-[1fr_220px] lg:grid-cols-[1fr_280px] xl:grid-cols-[1fr_320px]">
        <Card className="p-2 sm:p-3 [@media(max-height:540px)]:p-1.5">
          <div className="mb-1 flex items-center justify-between px-1 [@media(max-height:540px)]:hidden">
            <h2 className="text-sm font-semibold tracking-tight">Planul casei</h2>
            <div className="flex items-center gap-3 text-[10px] text-estompat">
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-ok" />OK</span>
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-atentie" />Atentie</span>
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-accent" />Alerta</span>
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-estompat/50" />Fara date</span>
            </div>
          </div>
          <div className="aspect-[3/2] [@media(max-height:540px)]:mx-auto [@media(max-height:540px)]:aspect-auto [@media(max-height:540px)]:h-[max(calc(100vh/var(--marime,1)-11.5rem),15rem)]">
            <FloorPlan
              camere={stare.camere}
              persoane={Object.values(stare.persoane)}
              acum={acum}
              selectata={selectata}
              onSelect={(id) => setSelectata((s) => (s === id ? null : id))}
              arataValori={valori}
              lumini={Object.fromEntries(CAMERE.map((c) => [c, luminaPornita(stare.sistem, c)]))}
              onCameraUsa={deschideCameraUsa}
              usaDeschisa={stare.camere.hol.usa === true}
            />
          </div>
        </Card>

        {selectata ? <PanouCamera id={selectata} onInchide={() => setSelectata(null)} /> : <PanouLateral onCamera={setSelectata} />}
      </section>
    </div>
  );
}
