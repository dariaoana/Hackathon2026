'use client';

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

const STIL: Record<Culoare, { fill: string; stroke: string; text: string; eticheta: string }> = {
  verde: { fill: 'rgba(164,172,134,.07)', stroke: '#a4ac86', text: '#c2c5aa', eticheta: 'In regula' },
  galben: { fill: 'rgba(166,138,100,.24)', stroke: '#a68a64', text: '#b6ad90', eticheta: 'Atentie' },
  rosu: { fill: 'rgba(235,94,40,.24)', stroke: '#eb5e28', text: '#eb5e28', eticheta: 'Alerta' },
  gri: { fill: 'url(#gri)', stroke: '#ccc5b9', text: '#ccc5b9', eticheta: 'Fara date' },
};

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
          <path d="M20 0H0V20" fill="none" stroke="#fffcf2" strokeOpacity=".035" />
        </pattern>
        <pattern id="gri" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" fill="rgba(255,252,242,.03)" />
          <path d="M0 0V10" stroke="#fffcf2" strokeOpacity=".06" strokeWidth="3" />
        </pattern>
        <radialGradient id="lumina" cx="50%" cy="50%" r="60%">
          <stop offset="0%" stopColor="#b6ad90" stopOpacity=".22" />
          <stop offset="100%" stopColor="#b6ad90" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="600" height="400" fill="url(#grila)" />

      {CAMERE.map((id) => {
        const c = camere[id];
        const p = POZITII[id];
        const culoare = culoareCamera(c, acum);
        const s = STIL[culoare];
        const activa = selectata === id;
        const eticheta = culoare === 'gri' && c.eroare ? 'Senzor defect' : s.eticheta;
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
            className="cursor-pointer outline-none transition-opacity duration-300 [&:focus-visible>rect.contur]:stroke-[#c2c5aa]"
            opacity={estompata ? 0.45 : 1}
          >
            <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={s.fill} className="transition-all duration-500" />
            {lumini[id] && <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="url(#lumina)" pointerEvents="none" />}
            {culoare === 'rosu' && (
              <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="#eb5e28" className="animate-pulse" opacity=".12" pointerEvents="none" />
            )}
            <rect
              className="contur transition-all duration-300"
              x={p.x + 1.5} y={p.y + 1.5} width={p.w - 3} height={p.h - 3}
              fill="none"
              stroke={activa ? '#c2c5aa' : s.stroke}
              strokeOpacity={activa ? 1 : culoare === 'verde' ? 0.15 : 0.8}
              strokeWidth={activa ? 2 : 1.2}
              rx="6"
            />

            <text x={p.x + 14} y={p.y + 30} fill="#fffcf2" fillOpacity=".95" fontSize="20" fontWeight="600">
              {NUME_CAMERA[id]}
            </text>
            {arataValori && c.t !== undefined && culoare !== 'gri' && (
              // camerele joase (holul): valorile pe acelasi rand cu numele, altfel se suprapun cu starea
              <text x={p.h < 100 ? p.x + 75 : p.x + 14} y={p.h < 100 ? p.y + 30 : p.y + 52} fill="#ccc5b9" fillOpacity=".85" fontSize="15" fontFamily="var(--font-geist-mono)">
                {c.t.toFixed(1)}°{c.h !== undefined ? ` · ${Math.round(c.h)}%` : ''}
              </text>
            )}

            {/* starea, jos-stanga */}
            <g transform={`translate(${p.x + 18}, ${p.y + p.h - 17})`}>
              <circle r="5.5" fill={s.stroke} />
              <text x="13" y="5" fill={s.text} fontSize="15" fontWeight="600">{eticheta}</text>
            </g>

            {miscareRecenta && (
              <g transform={`translate(${p.x + p.w - 16}, ${p.y + p.h - 16})`} pointerEvents="none">
                <circle r="8" fill="#fffcf2" opacity=".15" />
                <circle r="4" fill="#fffcf2" className="animate-pulse" />
              </g>
            )}
          </g>
        );
      })}

      {/* pereti exteriori + interiori (cu goluri pentru usi) */}
      <g fill="none" stroke="#ccc5b9" strokeOpacity=".55" strokeLinecap="round" pointerEvents="none">
        <rect x="20" y="20" width="560" height="360" rx="4" strokeWidth="4" />
        <path d="M310 20V160 M310 200V380 M310 150H400 M440 150H580 M20 220H120 M160 220H310 M310 220H480 M520 220H580" strokeWidth="2.5" />
      </g>
      <g fill="none" stroke="#ccc5b9" strokeOpacity=".25" strokeWidth="1" pointerEvents="none">
        <path d="M310 160A40 40 0 0 1 350 200" />
        <path d="M400 150A40 40 0 0 0 440 190" />
        <path d="M120 220A40 40 0 0 0 160 260" />
        <path d="M480 220A40 40 0 0 1 520 180" />
      </g>
      {/* usa de la intrare: rosie cat timp e deschisa (cartela, buton, recunoastere faciala) */}
      <g pointerEvents="none" aria-label={usaDeschisa ? 'Usa de la intrare: deschisa' : 'Usa de la intrare: inchisa'}>
        <rect x="575" y="165" width="10" height="40" rx="2" fill={usaDeschisa ? '#eb5e28' : '#252422'} className={usaDeschisa ? 'animate-pulse' : undefined} />
        <path d="M580 165A40 40 0 0 0 540 205" fill="none" stroke={usaDeschisa ? '#eb5e28' : '#a68a64'} strokeOpacity={usaDeschisa ? 1 : 0.6} strokeWidth={usaDeschisa ? 2.5 : 1} />
        <text x="592" y="185" fill={usaDeschisa ? '#eb5e28' : '#a68a64'} fillOpacity=".9" fontSize="8" fontWeight={usaDeschisa ? 700 : 400} fontFamily="var(--font-geist-mono)" transform="rotate(90 592 185)" textAnchor="middle">
          {usaDeschisa ? 'DESCHISA' : 'INTRARE'}
        </text>
      </g>

      {/* camera de la usa (sonerie): o atingere deschide imaginea live cu recunoasterea faciala */}
      {onCameraUsa && (
        <g
          role="button" tabIndex={0} aria-label="Camera de la usa" className="cursor-pointer outline-none"
          onClick={(e) => { e.stopPropagation(); onCameraUsa(); }}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onCameraUsa()}
          transform="translate(549, 166)"
        >
          <circle r="17" fill="#252422" stroke="#eb5e28" strokeWidth="2" />
          <rect x="-9" y="-6" width="13" height="12" rx="2" fill="none" stroke="#fffcf2" strokeWidth="2" />
          <path d="M4 -2 L10 -6 V6 L4 2 Z" fill="#fffcf2" />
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
          <g key={x.id} style={{ transform: `translate(${px}px, ${py}px)`, transition: 'transform .9s cubic-bezier(.2,.7,.2,1)' }} pointerEvents="none">
            <rect width="70" height="28" rx="14" fill="#252422" stroke="#b6ad90" strokeOpacity=".9" />
            <circle cx="14" cy="14" r="10" fill="#b6ad90" />
            <text x="14" y="19" fill="#252422" fontSize="13" fontWeight="700" textAnchor="middle">{x.nume.slice(0, 1)}</text>
            <text x="29" y="19" fill="#fffcf2" fontSize="13" fontWeight="600">{x.nume.length > 5 ? `${x.nume.slice(0, 4)}.` : x.nume}</text>
          </g>
        );
      })}
    </svg>
  );
}
