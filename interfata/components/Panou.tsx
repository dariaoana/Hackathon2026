'use client';

import { useState } from 'react';
import { CasaProvider, useCasa } from '@/lib/casa';
import { culoareCamera, releuPornit } from '@/lib/stare';
import { CAMERE, RELEU, type CameraId } from '@/lib/tipuri';
import AppShell from './AppShell';
import FloorPlan from './FloorPlan';
import PanouCamera from './PanouCamera';
import PanouLateral from './PanouLateral';
import { EcranUrgenta, ToastAtentie } from './Alerte';
import { Deblocare, RaportCurent, Setari, SonerieEcran, Sos } from './Ecrane';
import { Card, StatCard } from './ui';

type Fereastra = 'sos' | 'pin' | 'setari' | null;

function Acasa() {
  const { stare, acum, sesiune } = useCasa();
  const [selectata, setSelectata] = useState<CameraId | null>(null);
  const [fereastra, setFereastra] = useState<Fereastra>(null);

  const camere = CAMERE.map((c) => stare.camere[c]);
  const vii = camere.filter((c) => culoareCamera(c, acum) !== 'gri');
  const cuT = vii.filter((c) => c.t !== undefined);
  const cuH = vii.filter((c) => c.h !== undefined);
  const tMedie = cuT.length ? cuT.reduce((s, c) => s + c.t!, 0) / cuT.length : undefined;
  const hMedie = cuH.length ? cuH.reduce((s, c) => s + c.h!, 0) / cuH.length : undefined;
  const gazAlerta = stare.alerte.some((a) => a.regula === 'gaz' || a.regula === 'co' || a.regula === 'incendiu') || stare.sistem.alarma !== '';
  const ok = camere.filter((c) => culoareCamera(c, acum) === 'verde').length;
  const valori = Boolean(sesiune);

  return (
    <AppShell onSos={() => setFereastra('sos')} onDeblocare={() => setFereastra('pin')} onSetari={() => setFereastra('setari')}>
      {/* pe display-ul de 7" (800×480) cartonașele nu încap: planul are prioritate */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4 [@media(max-height:540px)]:hidden">
        <StatCard index={0} label="Temperatură" valoare={valori && tMedie !== undefined ? tMedie.toFixed(1) : '–'} unitate="°C" detaliu={valori ? 'medie interior' : 'deblocați ca să vedeți'} />
        <StatCard index={1} label="Umiditate" valoare={valori && hMedie !== undefined ? Math.round(hMedie) : '–'} unitate="%" detaliu={stare.sistem.curent ? 'medie interior' : 'oprit pe baterie'} />
        <StatCard index={2} label="Gaz / CO" ton={gazAlerta ? 'alerta' : 'ok'} valoare={gazAlerta ? 'Alertă' : 'Normal'} detaliu={releuPornit(stare.sistem.relee, RELEU.ventilator) ? 'ventilator pornit' : 'senzori bucătărie, dormitor'} />
        <StatCard index={3} label="Camere" ton={ok === camere.length ? 'ok' : 'galben'} valoare={ok} unitate={`/ ${camere.length}`} detaliu="în regulă" />
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_280px] lg:grid-cols-[1fr_320px]">
        <Card className="anim-fade-up relative p-3 sm:p-4" style={{ animationDelay: '200ms' }}>
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold tracking-tight">Planul casei</h2>
            <div className="flex items-center gap-3 text-[10px] text-[#EEEEEE]/45">
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-400" />OK</span>
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-amber-400" />Atenție</span>
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-red-400" />Alertă</span>
              <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-gray-400" />Fără date</span>
            </div>
          </div>
          <div className="aspect-[3/2] [@media(max-height:540px)]:mx-auto [@media(max-height:540px)]:h-[calc(100vh-8rem)] [@media(max-height:540px)]:aspect-auto">
            <FloorPlan
              camere={stare.camere}
              persoane={Object.values(stare.persoane)}
              acum={acum}
              selectata={selectata}
              onSelect={(id) => setSelectata((s) => (s === id ? null : id))}
              arataValori={valori}
              luminiAprinse={releuPornit(stare.sistem.relee, RELEU.lumini)}
            />
          </div>
        </Card>

        {selectata ? <PanouCamera id={selectata} onInchide={() => setSelectata(null)} /> : <PanouLateral onCamera={setSelectata} />}
      </section>

      <ToastAtentie />
      <EcranUrgenta />
      <SonerieEcran />
      <RaportCurent />
      {fereastra === 'sos' && <Sos onInchide={() => setFereastra(null)} />}
      {fereastra === 'pin' && <Deblocare onInchide={() => setFereastra(null)} />}
      {fereastra === 'setari' && <Setari onInchide={() => setFereastra(null)} />}

      {stare.sursa === 'simulator' && (
        <button type="button" onClick={() => setFereastra('setari')} className="fixed bottom-3 right-3 z-20 min-h-11 rounded-xl border border-[#EEEEEE]/15 bg-[#393E46] px-4 text-sm text-[#EEEEEE]/80 shadow-lg">
          Test
        </button>
      )}
    </AppShell>
  );
}

export default function Panou() {
  return (
    <CasaProvider>
      <Acasa />
    </CasaProvider>
  );
}
