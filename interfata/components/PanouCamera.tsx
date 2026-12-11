'use client';

import { useCasa, useAcum, peEcranulCasei } from '@/lib/casa';
import { culoareCamera, luminaMontata, luminaPornita, releuMontat, releuPornit } from '@/lib/stare';
import { CAMERE, NUME_CAMERA, RELEU, type CameraId } from '@/lib/tipuri';
import { useSlide } from '@/lib/slide';
import { Card, Pill, Toggle, btnSecundar } from './ui';
import GraficSenzori, { type Serie } from './GraficSenzori';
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

const IconCamera = ({ taiata = false }: { taiata?: boolean }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="7" width="13" height="10" rx="2" /><path d="m16 11 5-3v8l-5-3" />
    {taiata && <path d="M3 3l18 18" />}
  </svg>
);

/** Casuta „Camera video” din panoul fiecarei incaperi. Casa are O SINGURA camera, mutata dintr-o incapere
 *  in alta (cameraLocatie): in incaperea ei, imaginea live (doar locatarii; fluxul vine doar pe ecranul casei);
 *  in celelalte, unde e acum si „Muta camera aici” (adminul, pe ecranul casei: mutarea e a lui, pentru
 *  intimitate). In hol camera doar recunoaste fata la usa; in rest recunoaste fata si gestul de ajutor.
 *  Fluxul MJPEG se inchide singur cand panoul se inchide. */
function CasutaVideo({ id }: { id: CameraId }) {
  const { stare, sesiune, deschideCameraUsa, mutaCamera } = useCasa();
  if (stare.cameraLocatie !== id) {
    const poateMuta = sesiune?.rol === 'admin' && peEcranulCasei();
    return (
      <div className="mt-3 rounded-2xl bg-fond/70 p-3 text-estompat ring-1 ring-scris/[.05]">
        <div className="flex items-center gap-3">
          <IconCamera taiata />
          <span className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wider">Camera video</span>
            <span className="block text-sm">Camera casei e acum in {NUME_CAMERA[stare.cameraLocatie].toLowerCase()}</span>
          </span>
        </div>
        {poateMuta ? (
          <button type="button" className={`${btnSecundar} mt-2 w-full`} onClick={() => mutaCamera(id)}>Muta camera aici</button>
        ) : (
          <p className="mt-1.5 text-xs">Doar administratorul o poate muta aici, de pe ecranul casei.</p>
        )}
      </div>
    );
  }
  const poateVedea = Boolean(sesiune && sesiune.rol !== 'vizitator');
  return (
    <div className="mt-3 rounded-2xl bg-fond/70 p-3 ring-1 ring-scris/[.05]">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-estompat">
          <IconCamera /> Camera video
        </span>
        {stare.viziune.disponibil && poateVedea && (
          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
            <span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden /> Live
          </span>
        )}
      </div>
      <div className="relative mx-auto mt-2 grid aspect-[4/3] max-h-[calc(30vh/var(--marime,1))] max-w-full place-items-center overflow-hidden rounded-xl bg-fond text-center text-sm text-estompat">
        {!stare.viziune.disponibil ? (
          <span className="px-4">Imaginea camerei se vede doar pe ecranul casei.</span>
        ) : !poateVedea ? (
          <span className="px-4">Doar locatarii si administratorul vad camera.</span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/viziune/video" alt={`Camera din ${NUME_CAMERA[id].toLowerCase()}, imagine live`} className="h-full w-full object-contain" />
        )}
      </div>
      {id === 'hol' ? (
        <p className="mt-2 text-xs text-estompat">La usa: doar recunoasterea fetei.</p>
      ) : (
        // in incapere camera nu deschide usa: doar recunoaste fata si asteapta gestul de ajutor
        <p className="mt-2 flex items-center gap-2 text-xs text-estompat">
          <span aria-hidden className="text-base">✋</span> Mana tinuta sus 2 secunde = cerere de ajutor (SOS)
        </p>
      )}
      {stare.viziune.disponibil && poateVedea && (
        <button type="button" className={`${btnSecundar} mt-2 w-full`} onClick={deschideCameraUsa}>Ecran mare</button>
      )}
    </div>
  );
}

export default function PanouCamera({ id, onInchide }: { id: CameraId; onInchide: () => void }) {
  const { stare, sesiune, comanda, deschideCameraUsa } = useCasa();
  const acum = useAcum();
  const c = stare.camere[id];
  const { relee, curent } = stare.sistem;
  const culoare = culoareCamera(c, acum);
  // prima deschidere: apare; de la o camera la alta: aluneca in directia camerei noi
  const slide = useSlide(id, CAMERE, 'aparitie');
  const persoane = Object.values(stare.persoane).filter((p) => p.camera === id);
  // un singur grafic al ultimei ore, cu toti senzorii pe care ii are camera
  const serii: Serie[] = ([
    { cheie: 'temp', nume: 'Temp.', culoare: 'var(--c-secundar)', unitate: '°', acum: c.t?.toFixed(1), are: c.t !== undefined },
    { cheie: 'h', nume: 'Umid.', culoare: 'var(--c-primar)', unitate: '%', acum: c.h !== undefined ? Math.round(c.h) : undefined, are: curent && c.h !== undefined },
    { cheie: 'gaz', nume: 'Gaz', culoare: 'var(--c-accent)', acum: c.gaz, are: c.gaz !== undefined },
    { cheie: 'co', nume: 'CO', culoare: 'var(--c-atentie)', acum: c.co, are: c.co !== undefined },
    { cheie: 'aer', nume: 'Aer', culoare: 'var(--c-ok)', acum: c.aer, are: curent && c.aer !== undefined },
  ] satisfies (Serie & { are: boolean })[]).filter((s) => s.are);
  const comuta = (nr: number) => comanda(`RELEU:${nr}:${releuPornit(relee, nr) ? 'OFF' : 'ON'}`);

  return (
    <Card key={id} className={`${slide} flex flex-col p-5`}>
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

          <CasutaVideo id={id} />

          {serii.length > 0 && <div className="mt-3"><GraficSenzori istoric={c.istoric} serii={serii} /></div>}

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
