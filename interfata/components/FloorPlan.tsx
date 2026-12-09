'use client';

import { culoareCamera } from '@/lib/stare';
import { CAMERE, NUME_CAMERA, type CameraId, type Culoare, type Persoana, type StareCamera } from '@/lib/tipuri';

// Pozițiile camerelor în planul SVG (viewBox 0 0 600 400). ID-urile sunt cele fixate la Pasul 0.
export const POZITII: Record<CameraId, { x: number; y: number; w: number; h: number }> = {
  living: { x: 20, y: 20, w: 290, h: 200 },
  bucatarie: { x: 310, y: 20, w: 270, h: 130 },
  hol: { x: 310, y: 150, w: 270, h: 70 },
  dormitor: { x: 20, y: 220, w: 290, h: 160 },
  baie: { x: 310, y: 220, w: 270, h: 160 },
};

const STIL: Record<Culoare, { fill: string; stroke: string; text: string; eticheta: string }> = {
  verde: { fill: 'rgba(52,211,153,.05)', stroke: '#34d399', text: '#6ee7b7', eticheta: 'În regulă' },
  galben: { fill: 'rgba(251,191,36,.14)', stroke: '#fbbf24', text: '#fcd34d', eticheta: 'Atenție' },
  rosu: { fill: 'rgba(248,113,113,.22)', stroke: '#f87171', text: '#fca5a5', eticheta: 'Alertă' },
  gri: { fill: 'url(#gri)', stroke: '#9ca3af', text: '#9ca3af', eticheta: 'Fără date' },
};

interface Props {
  camere: Record<CameraId, StareCamera>;
  persoane: Persoana[];
  acum: number;
  selectata?: CameraId | null;
  onSelect?: (id: CameraId) => void;
  arataValori: boolean;
  luminiAprinse: boolean;
}

export default function FloorPlan({ camere, persoane, acum, selectata, onSelect, arataValori, luminiAprinse }: Props) {
  return (
    <svg viewBox="0 0 600 400" className="h-full w-full select-none" role="group" aria-label="Planul casei">
      <defs>
        <pattern id="grila" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0H0V20" fill="none" stroke="#EEEEEE" strokeOpacity=".04" />
        </pattern>
        <pattern id="gri" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" fill="rgba(238,238,238,.03)" />
          <path d="M0 0V10" stroke="#EEEEEE" strokeOpacity=".07" strokeWidth="3" />
        </pattern>
        <radialGradient id="lumina" cx="50%" cy="50%" r="60%">
          <stop offset="0%" stopColor="#FFD369" stopOpacity=".22" />
          <stop offset="100%" stopColor="#FFD369" stopOpacity="0" />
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
            className="cursor-pointer outline-none transition-opacity duration-300 [&:focus-visible>rect.contur]:stroke-[#FFD369]"
            opacity={estompata ? 0.45 : 1}
          >
            <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={s.fill} className="transition-all duration-500" />
            {luminiAprinse && <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="url(#lumina)" pointerEvents="none" />}
            {culoare === 'rosu' && (
              <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="#f87171" className="animate-pulse" opacity=".12" pointerEvents="none" />
            )}
            <rect
              className="contur transition-all duration-300"
              x={p.x + 1.5} y={p.y + 1.5} width={p.w - 3} height={p.h - 3}
              fill="none"
              stroke={activa ? '#FFD369' : s.stroke}
              strokeOpacity={activa ? 1 : culoare === 'verde' ? 0.15 : 0.8}
              strokeWidth={activa ? 2 : 1.2}
              rx="6"
            />

            <text x={p.x + 14} y={p.y + 26} fill="#EEEEEE" fillOpacity=".92" fontSize="14" fontWeight="600">
              {NUME_CAMERA[id]}
            </text>
            {arataValori && c.t !== undefined && culoare !== 'gri' && (
              <text x={p.x + 14} y={p.y + 43} fill="#EEEEEE" fillOpacity=".5" fontSize="11" fontFamily="var(--font-geist-mono)">
                {c.t.toFixed(1)}°{c.h !== undefined ? ` · ${Math.round(c.h)}%` : ''}
              </text>
            )}

            {/* starea, jos-stânga */}
            <g transform={`translate(${p.x + 16}, ${p.y + p.h - 16})`}>
              <circle r="4" fill={s.stroke} />
              <text x="10" y="4" fill={s.text} fontSize="11" fontWeight="500">{eticheta}</text>
            </g>

            {miscareRecenta && (
              <g transform={`translate(${p.x + p.w - 16}, ${p.y + p.h - 16})`} pointerEvents="none">
                <circle r="9" fill="#38bdf8" opacity=".25" className="animate-ping origin-center [transform-box:fill-box]" />
                <circle r="4" fill="#38bdf8" />
              </g>
            )}
          </g>
        );
      })}

      {/* pereți exteriori + interiori (cu goluri pentru uși) */}
      <g fill="none" stroke="#EEEEEE" strokeOpacity=".55" strokeLinecap="round" pointerEvents="none">
        <rect x="20" y="20" width="560" height="360" rx="4" strokeWidth="4" />
        <path d="M310 20V160 M310 200V380 M310 150H400 M440 150H580 M20 220H120 M160 220H310 M310 220H480 M520 220H580" strokeWidth="2.5" />
      </g>
      <g fill="none" stroke="#EEEEEE" strokeOpacity=".25" strokeWidth="1" pointerEvents="none">
        <path d="M310 160A40 40 0 0 1 350 200" />
        <path d="M400 150A40 40 0 0 0 440 190" />
        <path d="M120 220A40 40 0 0 0 160 260" />
        <path d="M480 220A40 40 0 0 1 520 180" />
      </g>
      <g pointerEvents="none">
        <rect x="575" y="165" width="10" height="40" rx="2" fill="#222831" />
        <path d="M580 165A40 40 0 0 0 540 205" fill="none" stroke="#FFD369" strokeOpacity=".6" />
        <text x="592" y="185" fill="#FFD369" fillOpacity=".7" fontSize="8" fontFamily="var(--font-geist-mono)" transform="rotate(90 592 185)" textAnchor="middle">
          INTRARE
        </text>
      </g>

      {/* persoanele: eticheta „alunecă” dintr-o cameră în alta */}
      {persoane.filter((x) => x.camera).map((x, i, toate) => {
        const p = POZITII[x.camera!];
        const inCamera = toate.filter((y) => y.camera === x.camera);
        const k = inCamera.indexOf(x);
        const px = p.x + p.w - 62 - k * 70;
        const py = p.y + 12;
        return (
          <g key={x.id} style={{ transform: `translate(${px}px, ${py}px)`, transition: 'transform .9s cubic-bezier(.2,.7,.2,1)' }} pointerEvents="none">
            <rect width="54" height="22" rx="11" fill="#222831" stroke="#FFD369" strokeOpacity=".7" />
            <circle cx="11" cy="11" r="8" fill="#FFD369" />
            <text x="11" y="15" fill="#222831" fontSize="10" fontWeight="700" textAnchor="middle">{x.nume.slice(0, 1)}</text>
            <text x="23" y="15" fill="#EEEEEE" fontSize="10" fontWeight="600">{x.nume.length > 5 ? `${x.nume.slice(0, 4)}.` : x.nume}</text>
          </g>
        );
      })}
    </svg>
  );
}
