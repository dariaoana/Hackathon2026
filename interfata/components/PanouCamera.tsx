'use client';

import { useCasa } from '@/lib/casa';
import { culoareCamera, releuMontat, releuPornit } from '@/lib/stare';
import { NUME_CAMERA, RELEU, type CameraId } from '@/lib/tipuri';
import { Card, Pill, Sparkline, Toggle, btnSecundar } from './ui';

function timpRelativ(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 10) return 'acum';
  if (s < 60) return `acum ${s} s`;
  if (s < 3600) return `acum ${Math.round(s / 60)} min`;
  return `acum ${Math.round(s / 3600)} h`;
}

function Valoare({ eticheta, valoare, unitate }: { eticheta: string; valoare?: number | string; unitate?: string }) {
  return (
    <div className="rounded-xl bg-[#222831]/70 p-3">
      <span className="block text-[10px] uppercase tracking-wider text-[#EEEEEE]/40">{eticheta}</span>
      <span className="text-xl font-semibold tabular-nums">{valoare ?? '–'}</span>
      {valoare !== undefined && unitate && <span className="ml-0.5 text-xs text-[#EEEEEE]/45">{unitate}</span>}
    </div>
  );
}

export default function PanouCamera({ id, onInchide }: { id: CameraId; onInchide: () => void }) {
  const { stare, acum, sesiune, comanda } = useCasa();
  const c = stare.camere[id];
  const { relee, curent } = stare.sistem;
  const culoare = culoareCamera(c, acum);
  const veziValori = Boolean(sesiune);
  const persoane = Object.values(stare.persoane).filter((p) => p.camera === id);
  const temp = c.istoric.map((p) => p.temp).filter((v): v is number => v !== undefined);
  const gaz = c.istoric.map((p) => p.gaz).filter((v): v is number => v !== undefined);

  const comuta = (nr: number) => comanda(`RELEU:${nr}:${releuPornit(relee, nr) ? 'OFF' : 'ON'}`);

  return (
    <Card key={id} className="anim-fade-up flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#EEEEEE]/40">Cameră</span>
          <h3 className="text-lg font-semibold tracking-tight">{NUME_CAMERA[id]}</h3>
        </div>
        <div className="flex items-center gap-1">
          {culoare === 'rosu' && <Pill ton="alerta">● Alertă</Pill>}
          {culoare === 'galben' && <Pill ton="galben">Atenție</Pill>}
          {culoare === 'gri' && <Pill ton="gri">{c.eroare ? `Senzor defect: ${c.eroare}` : 'Fără date'}</Pill>}
          {culoare === 'verde' && (persoane.length ? <Pill ton="ok">● {persoane.map((p) => p.nume).join(', ')}</Pill> : <Pill>Liber</Pill>)}
          <button type="button" onClick={onInchide} aria-label="Închide detaliile" className="grid h-10 w-10 place-items-center rounded-lg text-[#EEEEEE]/50 hover:bg-[#EEEEEE]/[.06]">✕</button>
        </div>
      </div>

      {!veziValori ? (
        <p className="mt-5 rounded-xl bg-[#222831]/70 p-4 text-sm text-[#EEEEEE]/55">
          Deblocați ecranul ca să vedeți valorile senzorilor și comenzile.
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Valoare eticheta="Temperatură" valoare={c.t?.toFixed(1)} unitate="°C" />
            {curent && <Valoare eticheta="Umiditate" valoare={c.h !== undefined ? Math.round(c.h) : undefined} unitate="%" />}
            {c.gaz !== undefined && <Valoare eticheta="Gaz (MQ-2)" valoare={c.gaz} />}
            {c.co !== undefined && <Valoare eticheta="CO (MQ-7)" valoare={c.co} />}
            {c.aer !== undefined && curent && <Valoare eticheta="Calitatea aerului" valoare={c.aer} />}
            {c.apa !== undefined && <Valoare eticheta="Apă" valoare={c.apa ? 'DA' : 'nu'} />}
          </div>

          <div className="mt-3 space-y-2 rounded-xl bg-[#222831]/70 p-3">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#EEEEEE]/40">
              <span>Ultima oră</span>
              <span className="flex gap-3 normal-case tracking-normal">
                <span className="text-[#FFD369]">— temperatură</span>
                {gaz.length > 0 && <span className="text-sky-300">— gaz</span>}
              </span>
            </div>
            <Sparkline valori={temp} culoare="#FFD369" />
            {gaz.length > 0 && <Sparkline valori={gaz} culoare="#7dd3fc" />}
          </div>

          <p className="mt-3 text-xs text-[#EEEEEE]/50">
            Ultima mișcare: <span className="text-[#EEEEEE]/80">{c.ultimaMiscare ? timpRelativ(acum - c.ultimaMiscare) : 'nedetectată'}</span>
          </p>

          <ul className="mt-3 space-y-1 border-t border-[#EEEEEE]/[.07] pt-3">
            {releuMontat(relee, RELEU.lumini) && (
              <li className="flex items-center justify-between px-1">
                <span className="text-sm">Lumini</span>
                <Toggle pornit={releuPornit(relee, RELEU.lumini)} label="Lumini" dezactivat={!curent} onClick={() => comuta(RELEU.lumini)} />
              </li>
            )}
            {id === 'bucatarie' && releuMontat(relee, RELEU.ventilator) && (
              <li className="flex items-center justify-between px-1">
                <span className="text-sm">Ventilator</span>
                <Toggle pornit={releuPornit(relee, RELEU.ventilator)} label="Ventilator" onClick={() => comuta(RELEU.ventilator)} />
              </li>
            )}
          </ul>

          {id === 'hol' && sesiune && sesiune.rol !== 'vizitator' && (
            <button type="button" className={`${btnSecundar} mt-3`} onClick={() => comanda('USA:DESCHIDE')}>
              Deschide ușa
            </button>
          )}
        </>
      )}
    </Card>
  );
}
