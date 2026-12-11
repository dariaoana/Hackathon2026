'use client';

import { useState } from 'react';
import { useCasa, useAcum, peEcranulCasei } from '@/lib/casa';
import { culoareCamera, luminaPornita } from '@/lib/stare';
import { CAMERE, NUME_CAMERA, type CameraId } from '@/lib/tipuri';
import FloorPlan from '@/components/FloorPlan';
import PanouCamera from '@/components/PanouCamera';
import PanouLateral from '@/components/PanouLateral';
import Divertisment from '@/components/Divertisment';
import Jocuri from '@/components/Jocuri';
import { Card, StatCard } from '@/components/ui';
import AcasaSimpla from '@/components/AcasaSimpla';

export default function Acasa() {
  const { simplu } = useCasa();
  return simplu ? <AcasaSimpla /> : <AcasaCompleta />;
}

function AcasaCompleta() {
  const { stare, sesiune, deschideCameraUsa, mutaCamera } = useCasa();
  const acum = useAcum();
  const [selectata, setSelectata] = useState<CameraId | null>(null);

  const camere = CAMERE.map((c) => stare.camere[c]);
  const vii = camere.filter((c) => culoareCamera(c, acum) !== 'gri');
  const cuT = vii.filter((c) => c.t !== undefined);
  const cuH = vii.filter((c) => c.h !== undefined);
  const tMedie = cuT.length ? cuT.reduce((s, c) => s + c.t!, 0) / cuT.length : undefined;
  const hMedie = cuH.length ? cuH.reduce((s, c) => s + c.h!, 0) / cuH.length : undefined;
  const gazAlerta = stare.alerte.some((a) => ['gaz', 'co', 'incendiu'].includes(a.regula)) || stare.sistem.alarma !== '';
  const ok = camere.filter((c) => culoareCamera(c, acum) === 'verde').length;
  // senzorul de gaz (MQ-2) si cel de CO (MQ-7): valorile din camerele care le au (cea mai mare)
  const max = (v: (number | undefined)[]) => { const x = v.filter((n): n is number => n !== undefined); return x.length ? Math.max(...x) : undefined; };
  const gaz = max(vii.map((c) => c.gaz));
  const co = max(vii.map((c) => c.co));
  const valori = Boolean(sesiune);
  const persoane = Object.values(stare.persoane);

  // Prima pagina: planul casei, datele de la senzori si alertele; dedesubt, divertismentul.
  return (
    <div className="aparitie">
      <section className="coloana-marit grid grid-cols-1 gap-3 md:grid-cols-[1fr_300px] xl:grid-cols-[1fr_340px]">
        <Card className="p-2 sm:p-3 [@media(max-height:540px)]:p-1.5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 px-2 pt-1 [@media(max-height:540px)]:hidden">
            <h2 className="text-base font-medium tracking-[-0.02em]">Planul casei</h2>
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
              persoane={persoane}
              acum={acum}
              selectata={selectata}
              onSelect={(id) => setSelectata((s) => (s === id ? null : id))}
              arataValori={valori}
              lumini={Object.fromEntries(CAMERE.map((c) => [c, luminaPornita(stare.sistem, c)]))}
              onCameraUsa={deschideCameraUsa}
              cameraLocatie={stare.cameraLocatie}
              onMutaCamera={sesiune?.rol === 'admin' && peEcranulCasei() ? mutaCamera : undefined}
              usaDeschisa={stare.camere.hol.usa === true}
            />
          </div>
          <p className="px-2 pb-1 pt-1 text-[11px] text-estompat [@media(max-height:540px)]:hidden">
            {stare.cameraLocatie === 'hol'
              ? 'Camera e la intrare: recunoaste fetele la usa si suna soneria.'
              : `Camera e in ${NUME_CAMERA[stare.cameraLocatie].toLowerCase()}: urmareste persoanele si vede mana ridicata (cerere de ajutor). Usa nu se deschide de aici.`}
            {sesiune?.rol === 'admin' && peEcranulCasei() && ' Apasa camera gri dintr-o incapere ca s-o pornesti acolo (devine rosie); apasa-o a doua oara pentru imaginea live.'}
          </p>
        </Card>

        <div className="flex min-w-0 flex-col gap-3 [@media(max-height:540px)]:gap-2.5">
          {selectata ? <PanouCamera id={selectata} onInchide={() => setSelectata(null)} /> : (
            <>
              <div className="coloana-telefon-marit grid grid-cols-2 gap-3 [@media(max-height:540px)]:gap-2.5">
                <StatCard index={0} label="Temperatura" valoare={valori && tMedie !== undefined ? tMedie : '–'} zecimale={1} unitate="°C" detaliu={valori ? undefined : 'cu PIN'} />
                <StatCard index={1} label="Umiditate" valoare={hMedie !== undefined ? Math.round(hMedie) : '–'} unitate="%" />
                <StatCard index={2} label="Gaz / CO" ton={gazAlerta ? 'alerta' : 'ok'}
                  valoare={gaz !== undefined ? gaz : gazAlerta ? 'Alerta' : 'Normal'} unitate={gaz !== undefined ? 'gaz' : undefined}
                  detaliu={gaz !== undefined ? `${gazAlerta ? 'ALERTA' : 'Normal'} · prag 300${co !== undefined ? ` · CO ${co}` : ''}` : undefined} />
                <StatCard index={3} label="Camere OK" ton={ok === camere.length ? 'ok' : 'atentie'} valoare={ok} unitate={`/ ${camere.length}`} />
              </div>
              <PanouLateral onCamera={setSelectata} />
            </>
          )}
        </div>
      </section>

      {/* mai jos (cu derulare): muzica si jocuri */}
      <Divertisment />
      <Jocuri />
    </div>
  );
}
