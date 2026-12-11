'use client';

import { useRef, useState, type CSSProperties } from 'react';
import { culoareCamera } from '@/lib/stare';
import { DreptunghiPuls, PulsSvg } from './Puls';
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
  verde: { fill: mix('--c-ok', 6), stroke: 'var(--c-ok)', text: 'var(--c-ok)', eticheta: 'In regula' },
  galben: { fill: mix('--c-atentie', 24), stroke: 'var(--c-atentie)', text: 'var(--c-atentie-scris)', eticheta: 'Atentie' },
  rosu: { fill: mix('--c-accent', 22), stroke: 'var(--c-accent)', text: 'var(--c-accent)', eticheta: 'Alerta' },
  gri: { fill: 'url(#gri)', stroke: 'var(--c-estompat)', text: 'var(--c-estompat)', eticheta: 'Fara date' },
};
// Mobila, schitata subtire (doar contur, foarte estompat): planul nu mai pare gol, dar ramane
// usor de citit. Asezata in zonele libere ale camerelor: nu sub nume / valori (stanga sus), starea
// (stanga jos), etichetele persoanelor (dreapta sus) sau miscarea (dreapta jos).
const MOBILA: Partial<Record<CameraId, React.ReactNode>> = {
  living: (
    <>
      {/* canapea (spatarul jos), masuta, televizorul pe peretele din stanga, o planta */}
      <rect x="150" y="150" width="110" height="40" /><path d="M150 178H260M162 150V178M248 150V178M205 150V178" />
      <rect x="178" y="104" width="54" height="26" />
      <rect x="26" y="96" width="6" height="56" />
      <rect x="268" y="82" width="20" height="20" /><path d="M278 82V70M278 74l-7-6M278 74l7-6" />
    </>
  ),
  bucatarie: (
    <>
      {/* masa cu patru scaune, blatul cu aragazul */}
      <rect x="408" y="72" width="54" height="32" />
      <rect x="415" y="62" width="12" height="7" /><rect x="443" y="62" width="12" height="7" />
      <rect x="415" y="107" width="12" height="7" /><rect x="443" y="107" width="12" height="7" />
      <rect x="470" y="118" width="80" height="26" /><path d="M510 118V144" />
      <rect x="481" y="125" width="10" height="10" /><rect x="527" y="125" width="10" height="10" />
    </>
  ),
  dormitor: (
    <>
      {/* patul cu doua perne, noptiera, dulapul pe peretele din stanga */}
      <rect x="150" y="284" width="96" height="74" /><path d="M150 314H246" />
      <rect x="158" y="291" width="34" height="16" /><rect x="204" y="291" width="34" height="16" />
      <rect x="254" y="286" width="18" height="18" /><rect x="260" y="292" width="6" height="6" />
      <rect x="26" y="290" width="14" height="52" /><path d="M26 316H40" />
    </>
  ),
  baie: (
    <>
      {/* cada, chiuveta, toaleta */}
      <rect x="468" y="296" width="98" height="50" /><rect x="476" y="304" width="82" height="34" />
      <rect x="560" y="316" width="4" height="4" />
      <rect x="326" y="290" width="34" height="24" /><rect x="337" y="297" width="12" height="10" />
      <rect x="400" y="292" width="30" height="10" /><rect x="404" y="302" width="22" height="26" />
    </>
  ),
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
  onCameraUsa?: () => void;                     // atingere pe iconita camerei: imaginea live
  cameraLocatie?: CameraId;                     // unde e camera video (hol = la usa, altfel in incapere)
  onMutaCamera?: (camera: CameraId) => void;    // admin: iconita se trage in alta incapere
  usaDeschisa?: boolean;                        // usa de la intrare: rosie cat e deschisa
}

export default function FloorPlan({ camere, persoane, acum, selectata, onSelect, arataValori, lumini, onCameraUsa, usaDeschisa, cameraLocatie = 'hol', onMutaCamera }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [tras, setTras] = useState<{ x: number; y: number; sus: CameraId | null } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const laIntrare = cameraLocatie === 'hol';
  const ancora = laIntrare ? { x: 549, y: 166 } : { x: POZITII[cameraLocatie].x + POZITII[cameraLocatie].w - 28, y: POZITII[cameraLocatie].y + POZITII[cameraLocatie].h - 28 };

  /** Coordonatele atingerii in sistemul planului (viewBox 600x400). */
  const inPlan = (e: React.PointerEvent) => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const camera_la = (x: number, y: number): CameraId | null =>
    CAMERE.find((c) => { const r = POZITII[c]; return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }) ?? null;
  const urmatoarea = () => CAMERE[(CAMERE.indexOf(cameraLocatie) + 1) % CAMERE.length];

  return (
    <svg ref={svgRef} viewBox="0 0 600 400" className="h-full w-full select-none" role="group" aria-label="Planul casei">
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

      <rect width="600" height="400" fill="url(#grila)" />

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
            {MOBILA[id] && (
              <g pointerEvents="none" aria-hidden style={{ stroke: 'var(--c-scris)', fill: 'var(--c-scris)', fillOpacity: 0.035 }} strokeOpacity=".2" strokeWidth="1.5" strokeLinecap="square">
                {MOBILA[id]}
              </g>
            )}
            {culoare === 'rosu' && (
              <DreptunghiPuls x={p.x} y={p.y} w={p.w} h={p.h} culoare="var(--c-accent)" opacitate={0.14} />
            )}
            <rect
              x={p.x + 2} y={p.y + 2} width={p.w - 4} height={p.h - 4} fill="none"
              style={{ ...TRANZITIE, stroke: activa ? 'var(--c-primar)' : s.stroke }}
              strokeOpacity={activa ? 1 : culoare === 'verde' ? 0.25 : 0.85}
              strokeWidth={activa ? 3 : 1.5}
            />

            <text x={p.x + 14} y={p.y + 30} style={{ fill: 'var(--c-scris)', fontFamily: 'var(--font-titlu)' }} fontSize="20" fontWeight="600">
              {NUME_CAMERA[id]}
            </text>
            {arataValori && c.t !== undefined && culoare !== 'gri' && (
              // camerele joase (holul): valorile pe acelasi rand cu numele, altfel se suprapun cu starea
              <text x={p.h < 100 ? p.x + 75 : p.x + 14} y={p.h < 100 ? p.y + 30 : p.y + 52} style={{ fill: 'var(--c-estompat)', fontFamily: 'var(--font-titlu)' }} fontSize="15" fontWeight="500">
                {c.t.toFixed(1)}°{c.h !== undefined ? ` · ${Math.round(c.h)}%` : ''}
              </text>
            )}

            {/* starea, jos-stanga */}
            <g transform={`translate(${p.x + 18}, ${p.y + p.h - 17})`}>
              <rect x="-5.5" y="-5.5" width="11" height="11" style={{ ...TRANZITIE, fill: s.stroke }} />
              <text x="13" y="5" style={{ ...TRANZITIE, fill: s.text }} fontSize="15" fontWeight="650">{eticheta}</text>
            </g>

            {miscareRecenta && (
              <g pointerEvents="none">
                <PulsSvg cx={p.x + p.w - 18} cy={p.y + p.h - 18} r={7} culoare="var(--c-primar)" durata="1.6s" />
                <rect x={p.x + p.w - 23} y={p.y + p.h - 23} width="10" height="10" style={{ fill: 'var(--c-primar)' }} />
              </g>
            )}
          </g>
        );
      })}

      {/* pereti exteriori + interiori (cu goluri pentru usi) */}
      <g fill="none" style={{ stroke: 'var(--c-scris)' }} strokeOpacity=".55" strokeLinecap="square" pointerEvents="none">
        <rect x="20" y="20" width="560" height="360" strokeWidth="4" />
        <path d="M310 20V160 M310 200V380 M310 150H400 M440 150H580 M20 220H120 M160 220H310 M310 220H480 M520 220H580" strokeWidth="2.5" />
      </g>
      <g fill="none" style={{ stroke: 'var(--c-scris)' }} strokeOpacity=".25" strokeWidth="1" pointerEvents="none">
        <path d="M310 160A40 40 0 0 1 350 200" />
        <path d="M400 150A40 40 0 0 0 440 190" />
        <path d="M120 220A40 40 0 0 0 160 260" />
        <path d="M480 220A40 40 0 0 1 520 180" />
      </g>
      {/* usa de la intrare: AURIE cat timp e deschisa (cartela, buton, recunoastere faciala). Nu rosie:
          rosul inseamna pericol (gaz, foc); o usa deschisa e un lucru obisnuit, doar trebuie observat. */}
      <g pointerEvents="none" role="img" aria-label={usaDeschisa ? 'Usa de la intrare: deschisa' : 'Usa de la intrare: inchisa'}>
        {usaDeschisa && (
          <>
            {/* aripa usii, rotita deschis: sectorul pe care il "matura" usa */}
            <path d="M580 165 L540 205 A40 40 0 0 1 580 205 Z" style={{ fill: 'var(--c-atentie)' }} opacity=".25" className="aparitie" />
          </>
        )}
        <rect x="574" y="164" width="12" height="42"
          style={{ fill: usaDeschisa ? 'var(--c-atentie)' : 'var(--c-panou)', stroke: usaDeschisa ? 'var(--c-atentie)' : 'var(--c-scris)', transition: 'fill .3s ease' }}
          strokeOpacity={usaDeschisa ? 1 : 0.5} strokeWidth="1.5" opacity={usaDeschisa ? 0 : 1} />
        {/* deschisa: acelasi dreptunghi (cu tot cu contur), care clipeste lin (components/Puls.tsx) */}
        {usaDeschisa && <DreptunghiPuls x={573.25} y={163.25} w={13.5} h={43.5} culoare="var(--c-atentie)" />}
        <path d="M580 165A40 40 0 0 0 540 205" fill="none" style={{ stroke: usaDeschisa ? 'var(--c-atentie)' : 'var(--c-secundar)', transition: 'stroke .3s ease' }}
          strokeWidth={usaDeschisa ? 3.5 : 1.5} />
        {usaDeschisa && <path d="M580 165 L540 205" style={{ stroke: 'var(--c-atentie)' }} strokeWidth="3.5" className="aparitie" />}
        <text x="593" y="185" style={{ fill: usaDeschisa ? 'var(--c-atentie)' : 'var(--c-secundar)', fontFamily: 'var(--font-pixel)' }} fontSize={usaDeschisa ? 10 : 8}
          transform="rotate(90 593 185)" textAnchor="middle">
          {usaDeschisa ? 'DESCHISA' : 'INTRARE'}
        </text>
        {usaDeschisa && (
          // eticheta mare, in hol: se vede si de la distanta
          <g transform="translate(420 186)" className="aparitie">
            <rect width="112" height="26" style={{ fill: 'var(--c-atentie)' }} />
            <path d="M14 7 h7 v12 h-7 z M21 7 l4 2 v12 l-4 -2" fill="none" stroke="#3a2a05" strokeWidth="1.6" />
            <text x="33" y="17.5" fill="#3a2a05" fontSize="10.5" style={{ fontFamily: 'var(--font-pixel)' }}>USA DESCHISA</text>
          </g>
        )}
      </g>

      {/* camera de la usa (sonerie): o atingere deschide imaginea live cu recunoasterea faciala */}
      {tras?.sus && tras.sus !== cameraLocatie && (
        <rect x={POZITII[tras.sus].x + 3} y={POZITII[tras.sus].y + 3} width={POZITII[tras.sus].w - 6} height={POZITII[tras.sus].h - 6}
          fill="none" strokeWidth="3" strokeDasharray="8 6" style={{ stroke: 'var(--c-accent)' }} pointerEvents="none" />
      )}
      {onCameraUsa && (
        <g
          role="button" tabIndex={0}
          aria-label={laIntrare ? 'Camera de la usa: recunoastere faciala si sonerie' : `Camera din ${NUME_CAMERA[cameraLocatie]}: urmarire si gest de ajutor`}
          className={`outline-none ${onMutaCamera ? 'cursor-grab touch-none' : 'cursor-pointer'}`}
          onClick={(e) => { e.stopPropagation(); if (!start.current) onCameraUsa(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onCameraUsa();
            else if (onMutaCamera && (e.key === 'm' || e.key === 'M')) onMutaCamera(urmatoarea());   // tastatura: muta in camera urmatoare
          }}
          onPointerDown={(e) => {
            if (!onMutaCamera) return;
            const p = inPlan(e);
            if (!p) return;
            (e.currentTarget as SVGGElement).setPointerCapture(e.pointerId);
            start.current = p;
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const p = inPlan(e);
            if (!p) return;
            if (Math.hypot(p.x - start.current.x, p.y - start.current.y) > 8 || tras) setTras({ x: p.x, y: p.y, sus: camera_la(p.x, p.y) });
          }}
          onPointerUp={() => {
            const t = tras;
            setTras(null);
            if (t?.sus && t.sus !== cameraLocatie) onMutaCamera?.(t.sus);
            setTimeout(() => { start.current = null; }, 0);   // dupa onClick: tragerea nu deschide imaginea
          }}
          onPointerCancel={() => { setTras(null); start.current = null; }}
          transform={`translate(${tras ? tras.x : ancora.x}, ${tras ? tras.y : ancora.y})`}
        >
          <title>{onMutaCamera ? 'Trage in alta incapere' : ''}</title>
          <PulsSvg cx={0} cy={0} r={19} culoare={laIntrare ? 'var(--c-accent)' : 'var(--c-primar)'} durata="2.4s" />
          <rect x="-17" y="-17" width="34" height="34" style={{ fill: laIntrare ? 'var(--c-accent)' : 'var(--c-primar)' }} />
          <rect x="-9" y="-6" width="13" height="12" fill="none" stroke="#fff" strokeWidth="2" />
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
            <rect width="70" height="28" style={{ fill: 'var(--c-panou)', stroke: 'var(--c-secundar)' }} strokeWidth="1.5" />
            <rect x="4" y="4" width="20" height="20" style={{ fill: 'var(--c-secundar)' }} />
            <text x="14" y="19" fill="#fff" fontSize="13" fontWeight="700" textAnchor="middle">{x.nume.slice(0, 1)}</text>
            <text x="29" y="19" style={{ fill: 'var(--c-scris)' }} fontSize="13" fontWeight="650">{x.nume.length > 5 ? `${x.nume.slice(0, 4)}.` : x.nume}</text>
          </g>
        );
      })}
    </svg>
  );
}
