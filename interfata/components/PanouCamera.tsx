'use client';

import { useCasa, useAcum } from '@/lib/casa';
import { culoareCamera, luminaMontata, luminaPornita, releuMontat, releuPornit } from '@/lib/stare';
import { NUME_CAMERA, RELEU, type CameraId, type Punct } from '@/lib/tipuri';
import { Card, Pill, Sparkline, Toggle, btnSecundar } from './ui';
import ToggleLumina from './ToggleLumina';

export function timpRelativ(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 10) return 'acum';
  if (s < 60) return `acum ${s} s`;
  if (s < 3600) return `acum ${Math.round(s / 60)} min`;
  return `acum ${Math.round(s / 3600)} h`;
}

function Valoare({ eticheta, valoare, unitate }: { eticheta: string; valoare?: number | string; unitate?: string }) {
  return (
    <div className="rounded-2xl bg-fond/70 p-3 ring-1 ring-scris/[.05]">
      <span className="block text-[10px] uppercase tracking-wider text-estompat">{eticheta}</span>
      <span className="cifre text-xl">{valoare ?? '–'}</span>
      {valoare !== undefined && unitate && <span className="ml-0.5 text-xs text-estompat">{unitate}</span>}
    </div>
  );
}

export default function PanouCamera({ id, onInchide }: { id: CameraId; onInchide: () => void }) {
  const { stare, sesiune, comanda, deschideCameraUsa } = useCasa();
  const acum = useAcum();
  const c = stare.camere[id];
  const { relee, curent } = stare.sistem;
  const culoare = culoareCamera(c, acum);
  const persoane = Object.values(stare.persoane).filter((p) => p.camera === id);
  // graficele ultimei ore: cate unul pentru fiecare senzor pe care il are camera
  const serie = (k: Exclude<keyof Punct, 't'>) => c.istoric.map((p) => p[k]).filter((v): v is number => v !== undefined);
  const grafice = ([
    ['temp', 'Temperatura', 'var(--c-secundar)', c.t !== undefined],
    ['h', 'Umiditate', 'var(--c-primar)', curent && c.h !== undefined],
    ['gaz', 'Gaz (MQ-2)', 'var(--c-accent)', c.gaz !== undefined],
    ['co', 'CO (MQ-7)', 'var(--c-atentie)', c.co !== undefined],
    ['aer', 'Calitatea aerului', 'var(--c-ok)', curent && c.aer !== undefined],
  ] as const).filter(([, , , are]) => are);
  const comuta = (nr: number) => comanda(`RELEU:${nr}:${releuPornit(relee, nr) ? 'OFF' : 'ON'}`);

  return (
    <Card key={id} className="aparitie flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-estompat">Camera</span>
          <h3 className="text-xl font-medium tracking-[-0.03em]">{NUME_CAMERA[id]}</h3>
        </div>
        <div className="flex items-center gap-1">
          {culoare === 'rosu' && <Pill ton="alerta">● Alerta</Pill>}
          {culoare === 'galben' && <Pill ton="atentie">Atentie</Pill>}
          {culoare === 'gri' && <Pill ton="gri">{c.eroare ? `Senzor defect: ${c.eroare}` : 'Fara date'}</Pill>}
          {culoare === 'verde' && (persoane.length ? <Pill ton="ok">● {persoane.map((p) => p.nume).join(', ')}</Pill> : <Pill>Liber</Pill>)}
          <button type="button" onClick={onInchide} aria-label="Inchide detaliile" className="grid h-10 w-10 place-items-center rounded-full bg-panou text-estompat shadow-[var(--umbra-pastila)]">✕</button>
        </div>
      </div>

      {!sesiune ? (
        <p className="mt-5 rounded-xl bg-fond/70 p-4 text-sm text-estompat">Deblocati ecranul ca sa vedeti valorile senzorilor si comenzile.</p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Valoare eticheta="Temperatura" valoare={c.t?.toFixed(1)} unitate="°C" />
            {curent && <Valoare eticheta="Umiditate" valoare={c.h !== undefined ? Math.round(c.h) : undefined} unitate="%" />}
            {c.gaz !== undefined && <Valoare eticheta="Gaz (MQ-2)" valoare={c.gaz} />}
            {c.co !== undefined && <Valoare eticheta="CO (MQ-7)" valoare={c.co} />}
            {c.aer !== undefined && curent && <Valoare eticheta="Calitatea aerului" valoare={c.aer} />}
            {c.apa !== undefined && <Valoare eticheta="Apa" valoare={c.apa ? 'DA' : 'nu'} />}
          </div>

          {grafice.length > 0 && (
            <div className="mt-3 space-y-2.5 bg-fond/70 p-3">
              <span className="block text-[10px] uppercase tracking-wider text-estompat">Ultima ora</span>
              {grafice.map(([k, nume, culoare]) => (
                <div key={k}>
                  <span className="mb-1 flex items-center gap-1.5 text-[11px] text-estompat"><i className="h-2 w-2" style={{ background: culoare }} />{nume}</span>
                  <Sparkline valori={serie(k)} culoare={culoare} inaltime={30} />
                </div>
              ))}
            </div>
          )}

          <p className="mt-3 text-xs text-estompat">
            Ultima miscare: <span className="text-scris">{c.ultimaMiscare ? timpRelativ(acum - c.ultimaMiscare) : 'nedetectata'}</span>
          </p>

          <ul className="mt-3 space-y-1 border-t border-scris/[.07] pt-3">
            {luminaMontata(stare.sistem, id) && (
              <li className="flex items-center justify-between px-1">
                <span className="text-sm">Lumina {NUME_CAMERA[id].toLowerCase()}{!curent && <span className="ml-2 text-xs text-estompat">oprita (baterie)</span>}</span>
                <ToggleLumina
                  lumina={id} pornit={luminaPornita(stare.sistem, id)} label={`Lumina ${NUME_CAMERA[id]}`} dezactivat={!curent}
                  onClick={() => comanda(`LUMINA:${id.toUpperCase()}:${luminaPornita(stare.sistem, id) ? 'OFF' : 'ON'}`)}
                />
              </li>
            )}
            {id === 'bucatarie' && releuMontat(relee, RELEU.ventilator) && (
              <li className="flex items-center justify-between px-1">
                <span className="text-sm">Ventilator</span>
                <Toggle pornit={releuPornit(relee, RELEU.ventilator)} label="Ventilator" onClick={() => comuta(RELEU.ventilator)} />
              </li>
            )}
          </ul>

          {id === 'hol' && sesiune.rol !== 'vizitator' && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className={btnSecundar} onClick={deschideCameraUsa}>Camera usa</button>
              <button type="button" className={btnSecundar} onClick={() => comanda('USA:DESCHIDE')}>Deschide usa</button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
