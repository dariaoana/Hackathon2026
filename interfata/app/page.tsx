'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useCasa } from '@/lib/casa';
import { culoareCamera, luminaPornita, releuPornit } from '@/lib/stare';
import { CAMERE, NUME_CAMERA, RELEU, type CameraId } from '@/lib/tipuri';
import FloorPlan from '@/components/FloorPlan';
import PanouCamera from '@/components/PanouCamera';
import PanouLateral from '@/components/PanouLateral';
import { Card, Defilare, Eticheta, StatCard, btnPrimar, btnSecundar } from '@/components/ui';

const PUNCT_CAMERA = { verde: 'bg-ok', galben: 'bg-atentie', rosu: 'bg-accent', gri: 'bg-estompat/50' } as const;
const STARE_CAMERA = { verde: 'In regula', galben: 'Atentie', rosu: 'Alerta', gri: 'Fara date' } as const;

export default function Acasa() {
  const { stare, acum, sesiune, deschide, deschideCameraUsa } = useCasa();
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
  const persoane = Object.values(stare.persoane);

  const urgente = stare.alerte.filter((a) => a.nivel === 'urgenta' && !a.confirmata).length;
  const [titlu, ton] = urgente ? ['Alerta activa in casa', 'text-accent']
    : stare.alerte.length ? ['Ceva cere atentie', 'text-atentie-scris']
      : ok === camere.length ? ['Totul e in regula acasa', 'text-scris'] : ['Unii senzori nu trimit date', 'text-scris'];
  const subtitlu = [
    `${ok} din ${camere.length} camere in regula`,
    persoane.length ? persoane.map((p) => `${p.nume}${p.camera ? ` in ${NUME_CAMERA[p.camera].toLowerCase()}` : ''}`).join(', ') : null,
    !stare.sistem.curent ? `pe baterie${stare.sistem.baterie >= 0 ? ` (${stare.sistem.baterie}%)` : ''}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="aparitie space-y-3 sm:space-y-4">
      {/* HERO (ca deschiderea Paymark): starea casei intr-un titlu mare si cifrele. Pe display-ul de 7"
          (800x480) e varianta compacta, pe doua coloane; planul casei vine imediat dedesubt. */}
      <section className="cascada coloana-marit grid grid-cols-1 gap-3 lg:grid-cols-[1.25fr_1fr] [@media(max-height:540px)]:grid-cols-[1.1fr_1fr] [@media(max-height:540px)]:gap-2.5">
        <Card className="relative flex flex-col justify-between gap-5 overflow-hidden p-5 sm:p-7 [@media(max-height:540px)]:gap-3 [@media(max-height:540px)]:p-4">
          {/* lumina colorata in colt (gradient static, ieftin) */}
          <span aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-60"
            style={{ background: `radial-gradient(circle, color-mix(in srgb, var(${urgente ? '--c-accent' : '--c-primar'}) 35%, transparent), transparent 65%)` }} />
          <div className="relative">
            <Eticheta ton={urgente ? 'accent' : 'primar'}>
              {new Date(acum).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' }).normalize('NFD').replace(/[̀-ͯ]/g, '')}
            </Eticheta>
            <h1 className={`titlu-mare mt-4 max-w-[15ch] [@media(max-height:540px)]:mt-2.5 [@media(max-height:540px)]:text-[1.9rem] ${ton}`}>{titlu}</h1>
            <p className="mt-3 max-w-prose text-sm text-estompat sm:text-base [@media(max-height:540px)]:mt-1.5 [@media(max-height:540px)]:text-xs">{subtitlu}</p>
          </div>
          <div className="relative flex flex-wrap gap-2">
            {stare.alerte.length > 0
              ? <Link href="/alerte" className={btnPrimar}>Vezi alertele ({stare.alerte.length})</Link>
              : sesiune
                ? <Link href="/dispozitive" className={btnPrimar}>Lumini si usa</Link>
                : <button type="button" className={btnPrimar} onClick={() => deschide('pin')}>Deblocheaza</button>}
            <Link href="/remindere" className={btnSecundar}>Remindere</Link>
          </div>
        </Card>

        <div className="coloana-telefon-marit grid grid-cols-2 gap-3 [@media(max-height:540px)]:gap-2.5">
          <StatCard index={0} label="Temperatura" valoare={valori && tMedie !== undefined ? tMedie : '–'} zecimale={1} unitate="°C" detaliu={valori ? 'medie interior' : 'deblocati ca sa vedeti'} />
          <StatCard index={1} label="Umiditate" valoare={valori && hMedie !== undefined ? Math.round(hMedie) : '–'} unitate="%" detaliu={stare.sistem.curent ? 'medie interior' : 'oprit pe baterie'} />
          <StatCard index={2} label="Gaz / CO" ton={gazAlerta ? 'alerta' : 'ok'} valoare={gazAlerta ? 'Alerta' : 'Normal'} detaliu={releuPornit(stare.sistem.relee, RELEU.ventilator) ? 'ventilator pornit' : 'senzori bucatarie, dormitor'} />
          <StatCard index={3} label="Camere" ton={ok === camere.length ? 'ok' : 'atentie'} valoare={ok} unitate={`/ ${camere.length}`} detaliu="in regula" />
        </div>
      </section>

      {/* banda cu camerele, care defileaza (sirul de logo-uri din Paymark) */}
      <Defilare durata={45} className="-mx-1 py-1">
        {CAMERE.map((id) => {
          const c = stare.camere[id];
          const cul = culoareCamera(c, acum);
          return (
            <span key={id} className="flex items-center gap-2 whitespace-nowrap rounded-full bg-panou/80 px-3.5 py-1.5 text-xs font-medium shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.05]">
              <i className={`h-2 w-2 rounded-full ${PUNCT_CAMERA[cul]}`} />
              {NUME_CAMERA[id]}
              <span className="text-estompat">{valori && c.t !== undefined ? `${c.t.toFixed(1)}°C · ` : ''}{STARE_CAMERA[cul]}</span>
            </span>
          );
        })}
      </Defilare>

      <section className="coloana-marit grid grid-cols-1 gap-3 md:grid-cols-[1fr_220px] lg:grid-cols-[1fr_280px] xl:grid-cols-[1fr_320px]">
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
              usaDeschisa={stare.camere.hol.usa === true}
            />
          </div>
        </Card>

        {selectata ? <PanouCamera id={selectata} onInchide={() => setSelectata(null)} /> : <PanouLateral onCamera={setSelectata} />}
      </section>
    </div>
  );
}
