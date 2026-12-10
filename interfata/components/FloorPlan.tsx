'use client';

import type { CSSProperties } from 'react';
import { culoareCamera } from '@/lib/stare';
import { CAMERE, NUME_CAMERA, type CameraId, type Culoare, type Persoana, type StareCamera } from '@/lib/tipuri';

// Pozitiile camerelor in planul SVG (viewBox 0 0 600 400). ID-urile sunt cele fixate la Pasul 0.
export const POZITII: Record<CameraId, { x: number; y: number; w: number; h: number }> = {
  living: { x: 20, y: 20, w: 290, h: 200 },
  bucatarie: { x: 310, y: 20, w: 270, h: 130 },
  hol: { x: 310, y: 150, w: 270, h: 70 },
  dormitor: { x: 20, y: 220, w: 290, h: 160 },
  baie: { x: 310, y: 220, w: 270, h: 160 },
};

// Culorile vin din tema (variabile CSS): planul arata bine si pe luminos, si pe intunecat.
const mix = (c: string, p: number) => `color-mix(in srgb, var(${c}) ${p}%, var(--c-panou))`;
const STIL: Record<Culoare, { fill: string; stroke: string; text: string; eticheta: string }> = {
  verde: { fill: mix('--c-ok', 8), stroke: 'var(--c-ok)', text: 'var(--c-ok)', eticheta: 'In regula' },
  galben: { fill: mix('--c-atentie', 24), stroke: 'var(--c-atentie)', text: 'var(--c-atentie-scris)', eticheta: 'Atentie' },
  rosu: { fill: mix('--c-accent', 22), stroke: 'var(--c-accent)', text: 'var(--c-accent)', eticheta: 'Alerta' },
  gri: { fill: 'url(#gri)', stroke: 'var(--c-estompat)', text: 'var(--c-estompat)', eticheta: 'Fara date' },
};
const TRANZITIE: CSSProperties = { transition: 'fill .5s ease, stroke .5s ease, opacity .3s ease' };

interface Props {
  camere: Record<CameraId, StareCamera>;
  persoane: Persoana[];
  acum: number;
  selectata?: CameraId | null;
  onSelect?: (id: CameraId) => void;
  arataValori: boolean;
  lumini: Partial<Record<CameraId, boolean>>;   // lumina aprinsa, pe fiecare camera
  onCameraUsa?: () => void;                     // iconita camerei de la intrare
  usaDeschisa?: boolean;                        // usa de la intrare: rosie cat e deschisa
}

export default function FloorPlan({ camere, persoane, acum, selectata, onSelect, arataValori, lumini, onCameraUsa, usaDeschisa }: Props) {
  return (
    <svg viewBox="0 0 600 400" className="h-full w-full select-none" role="group" aria-label="Planul casei">
      <defs>
        <pattern id="grila" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0H0V20" fill="none" style={{ stroke: 'var(--c-scris)' }} strokeOpacity=".05" />
        </pattern>
        <pattern id="gri" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" style={{ fill: 'var(--c-panou)' }} />
          <path d="M0 0V10" style={{ stroke: 'var(--c-estompat)' }} strokeOpacity=".18" strokeWidth="3" />
        </pattern>
        <radialGradient id="lumina" cx="50%" cy="50%" r="60%">
          <stop offset="0%" style={{ stopColor: 'var(--c-atentie)' }} stopOpacity=".45" />
          <stop offset="100%" style={{ stopColor: 'var(--c-atentie)' }} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="600" height="400" fill="url(#grila)" rx="14" />

      {CAMERE.map((id) => {
        const c = camere[id];
        const p = POZITII[id];
        // pe baterie Arduino opreste senzorii neesentiali ("economie":1): gri, dar nu "defect"
        const economie = Boolean(c.economie) && culoareCamera(c, acum) !== 'rosu';
        const culoare = economie ? 'gri' : culoareCamera(c, acum);
        const s = STIL[culoare];
        const activa = selectata === id;
        const eticheta = economie ? 'Senzori opriti' : culoare === 'gri' && c.eroare ? 'Senzor defect' : s.eticheta;
        const miscareRecenta = c.ultimaMiscare !== undefined && acum - c.ultimaMiscare < 10_000;
        const estompata = selectata && !activa;
        return (
          <g
            key={id}
            role="button"
            tabIndex={0}
            aria-label={`${NUME_CAMERA[id]}: ${eticheta}`}
            aria-pressed={activa}
            onClick={() => onSelect?.(id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect?.(id)}
            className="cursor-pointer outline-none"
            style={{ ...TRANZITIE, opacity: estompata ? 0.45 : 1 }}
          >
            <rect x={p.x} y={p.y} width={p.w} height={p.h} style={{ ...TRANZITIE, fill: s.fill }} />
            {lumini[id] && <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="url(#lumina)" pointerEvents="none" className="aparitie" />}
            {culoare === 'rosu' && (
              <rect x={p.x} y={p.y} width={p.w} height={p.h} style={{ fill: 'var(--c-accent)' }} className="animate-pulse" opacity=".14" pointerEvents="none" />
            )}
            <rect
              x={p.x + 2} y={p.y + 2} width={p.w - 4} height={p.h - 4} rx="8" fill="none"
              style={{ ...TRANZITIE, stroke: activa ? 'var(--c-primar)' : s.stroke }}
              strokeOpacity={activa ? 1 : culoare === 'verde' ? 0.25 : 0.85}
              strokeWidth={activa ? 3 : 1.5}
            />

            <text x={p.x + 14} y={p.y + 30} style={{ fill: 'var(--c-scris)' }} fontSize="20" fontWeight="650">
              {NUME_CAMERA[id]}
            </text>
            {arataValori && c.t !== undefined && culoare !== 'gri' && (
              // camerele joase (holul): valorile pe acelasi rand cu numele, altfel se suprapun cu starea
              <text x={p.h < 100 ? p.x + 75 : p.x + 14} y={p.h < 100 ? p.y + 30 : p.y + 52} style={{ fill: 'var(--c-estompat)' }} fontSize="15" fontFamily="var(--font-geist-mono)">
                {c.t.toFixed(1)}°{c.h !== undefined ? ` · ${Math.round(c.h)}%` : ''}
              </text>
            )}

            {/* starea, jos-stanga */}
            <g transform={`translate(${p.x + 18}, ${p.y + p.h - 17})`}>
              <circle r="5.5" style={{ ...TRANZITIE, fill: s.stroke }} />
              <text x="13" y="5" style={{ ...TRANZITIE, fill: s.text }} fontSize="15" fontWeight="650">{eticheta}</text>
            </g>

            {miscareRecenta && (
              <g transform={`translate(${p.x + p.w - 18}, ${p.y + p.h - 18})`} pointerEvents="none">
                <circle r="7" style={{ fill: 'var(--c-primar)', animation: 'puls-inel 1.6s ease-out infinite', transformBox: 'fill-box', transformOrigin: 'center' }} />
                <circle r="5" style={{ fill: 'var(--c-primar)' }} />
              </g>
            )}
          </g>
        );
      })}

      {/* pereti exteriori + interiori (cu goluri pentru usi) */}
      <g fill="none" style={{ stroke: 'var(--c-scris)' }} strokeOpacity=".55" strokeLinecap="round" pointerEvents="none">
        <rect x="20" y="20" width="560" height="360" rx="6" strokeWidth="4" />
        <path d="M310 20V160 M310 200V380 M310 150H400 M440 150H580 M20 220H120 M160 220H310 M310 220H480 M520 220H580" strokeWidth="2.5" />
      </g>
      <g fill="none" style={{ stroke: 'var(--c-scris)' }} strokeOpacity=".25" strokeWidth="1" pointerEvents="none">
        <path d="M310 160A40 40 0 0 1 350 200" />
        <path d="M400 150A40 40 0 0 0 440 190" />
        <path d="M120 220A40 40 0 0 0 160 260" />
        <path d="M480 220A40 40 0 0 1 520 180" />
      </g>
      {/* usa de la intrare: ROSIE si mare cat timp e deschisa (cartela, buton, recunoastere faciala) */}
      <g pointerEvents="none" role="img" aria-label={usaDeschisa ? 'Usa de la intrare: deschisa' : 'Usa de la intrare: inchisa'}>
        {usaDeschisa && (
          <>
            {/* holul se coloreaza si el, ca ochiul sa prinda imediat ca usa e deschisa */}
            <rect x="312" y="152" width="266" height="66" rx="8" style={{ fill: 'var(--c-accent)', animation: 'puls-usa 1.4s ease-in-out infinite' }} />
            {/* aripa usii, rotita deschis: sectorul pe care il "matura" usa */}
            <path d="M580 165 L540 205 A40 40 0 0 1 580 205 Z" style={{ fill: 'var(--c-accent)' }} opacity=".25" className="aparitie" />
          </>
        )}
        <rect x="574" y="164" width="12" height="42" rx="3"
          style={{ fill: usaDeschisa ? 'var(--c-accent)' : 'var(--c-panou)', stroke: usaDeschisa ? 'var(--c-accent)' : 'var(--c-scris)', transition: 'fill .3s ease' }}
          strokeOpacity={usaDeschisa ? 1 : 0.5} strokeWidth="1.5" className={usaDeschisa ? 'animate-pulse' : undefined} />
        <path d="M580 165A40 40 0 0 0 540 205" fill="none" style={{ stroke: usaDeschisa ? 'var(--c-accent)' : 'var(--c-secundar)', transition: 'stroke .3s ease' }}
          strokeWidth={usaDeschisa ? 3.5 : 1.5} strokeLinecap="round" />
        {usaDeschisa && <path d="M580 165 L540 205" style={{ stroke: 'var(--c-accent)' }} strokeWidth="3.5" strokeLinecap="round" className="aparitie" />}
        <text x="593" y="185" style={{ fill: usaDeschisa ? 'var(--c-accent)' : 'var(--c-secundar)' }} fontSize={usaDeschisa ? 10 : 8} fontWeight="800"
          fontFamily="var(--font-geist-mono)" transform="rotate(90 593 185)" textAnchor="middle">
          {usaDeschisa ? 'DESCHISA' : 'INTRARE'}
        </text>
        {usaDeschisa && (
          // eticheta mare, in hol: se vede si de la distanta
          <g transform="translate(420 186)" className="aparitie">
            <rect width="112" height="26" rx="13" style={{ fill: 'var(--c-accent)' }} />
            <path d="M14 7 h7 v12 h-7 z M21 7 l4 2 v12 l-4 -2" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
            <text x="33" y="17.5" fill="#fff" fontSize="11.5" fontWeight="800" letterSpacing=".4">USA DESCHISA</text>
          </g>
        )}
      </g>

      {/* camera de la usa (sonerie): o atingere deschide imaginea live cu recunoasterea faciala */}
      {onCameraUsa && (
        <g
          role="button" tabIndex={0} aria-label="Camera de la usa" className="cursor-pointer outline-none"
          onClick={(e) => { e.stopPropagation(); onCameraUsa(); }}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onCameraUsa()}
          transform="translate(549, 166)"
        >
          <circle r="19" style={{ fill: 'var(--c-accent)', animation: 'puls-inel 2.4s ease-out infinite', transformBox: 'fill-box', transformOrigin: 'center' }} opacity=".35" />
          <circle r="17" style={{ fill: 'var(--c-accent)' }} />
          <rect x="-9" y="-6" width="13" height="12" rx="2" fill="none" stroke="#fff" strokeWidth="2" />
          <path d="M4 -2 L10 -6 V6 L4 2 Z" fill="#fff" />
        </g>
      )}

      {/* persoanele: eticheta aluneca dintr-o camera in alta */}
      {persoane.filter((x) => x.camera).map((x, _i, toate) => {
        const p = POZITII[x.camera!];
        const inCamera = toate.filter((y) => y.camera === x.camera);
        const k = inCamera.indexOf(x);
        const px = p.x + p.w - 80 - k * 86;
        const py = p.y + 12;
        return (
          <g key={x.id} style={{ transform: `translate(${px}px, ${py}px)`, transition: 'transform .9s cubic-bezier(.2,.8,.2,1)' }} pointerEvents="none">
            <rect width="70" height="28" rx="14" style={{ fill: 'var(--c-panou)', stroke: 'var(--c-secundar)' }} strokeWidth="1.5" />
            <circle cx="14" cy="14" r="10" style={{ fill: 'var(--c-secundar)' }} />
            <text x="14" y="19" fill="#fff" fontSize="13" fontWeight="700" textAnchor="middle">{x.nume.slice(0, 1)}</text>
            <text x="29" y="19" style={{ fill: 'var(--c-scris)' }} fontSize="13" fontWeight="650">{x.nume.length > 5 ? `${x.nume.slice(0, 4)}.` : x.nume}</text>
          </g>
        );
      })}
    </svg>
  );
}
