// Logo-ul "Dome", in tema pixel: un dom de aparare (turcoaz) care acopera casa si pe toti cei din ea,
// pe un patrat mov. In casa, o fereastra calda aprinsa; in varful domului, pixelul senzorului care
// pulseaza. animat = intai pamantul si casa, apoi domul se ridica pixel cu pixel din ambele parti
// pana sus, apoi se aprinde fereastra (ecranul de pornire).
import { PulsSvg } from './Puls';

export const NUME_APLICATIE = 'Dome';
export const MOTO = 'Un scut pentru fiecare om din casa';

// Grila de 9 x 7 pixeli: D = domul, S = senzorul din varf, # = casa, L = fereastra aprinsa, _ = pamantul
const DESEN = [
  '..DDSDD..',
  '.D.....D.',
  'D...#...D',
  'D..###..D',
  'D..#L#..D',
  'D..###..D',
  '_________',
];
const PAS = 6;           // un pixel + spatiul dintre pixeli, in unitatile viewBox-ului (64)
const LATURA = 5;
const X0 = (64 - DESEN[0].length * PAS) / 2 + 0.5;
const Y0 = 12;

type Pixel = { x: number; y: number; fel: string; r: number; k: number };
const PIXELI: Pixel[] = DESEN.flatMap((rand, r) =>
  [...rand].flatMap((fel, k) => (fel === '.' || fel === 'S' ? [] : [{ x: X0 + k * PAS, y: Y0 + r * PAS, fel, r, k }])));
const CULOARE: Record<string, string> = { D: '#2dd4bf', '#': '#fff', L: '#ffd76a', _: '#fff' };

/** Cand apare fiecare pixel, in secunde (animat): pamantul, casa de jos in sus, domul din margini spre varf. */
function intarziere(p: Pixel): number {
  if (p.fel === '_') return 0.3 + Math.abs(p.k - 4) * 0.03;
  if (p.fel === '#') return 0.5 + (5 - p.r) * 0.08;
  if (p.fel === 'L') return 1.55;
  return 0.85 + (6 - p.r) * 0.09;     // domul se inchide de jos in sus
}

export default function Logo({ className = 'h-9 w-9', animat = false }: { className?: string; animat?: boolean }) {
  const apare = (t: number) =>
    animat ? { animation: `pixel-apare .28s ${t}s steps(3, end) both`, transformBox: 'fill-box' as const, transformOrigin: 'center' } : undefined;
  // senzorul: pixelul din varful domului
  const sx = X0 + 4 * PAS, sy = Y0;
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label={NUME_APLICATIE}>
      <rect x="2" y="2" width="60" height="60" style={{ fill: 'var(--c-logo, #7c3aed)', ...(animat ? { animation: 'ridica .5s cubic-bezier(.2,.8,.2,1) both' } : {}) }} />
      {/* un rand de pixeli mai inchisi jos: umbra dura, ca la butoane */}
      <rect x="2" y="58" width="60" height="4" fill="#000" opacity=".22" />
      {/* interiorul domului, abia colorat: spatiul protejat */}
      {/* transparenta sta pe <g>: animatia de aparitie (opacity 0 -> 1) ar suprascrie-o pe <rect> */}
      <g opacity=".16">
        <rect x={X0 + PAS} y={Y0 + PAS} width={PAS * 7 - 1} height={PAS * 5 - 1} fill="#2dd4bf" style={apare(1.3)} />
        <rect x={X0 + PAS * 2} y={Y0} width={PAS * 5 - 1} height={PAS} fill="#2dd4bf" style={apare(1.3)} />
      </g>
      {PIXELI.filter((p) => p.fel !== '_').map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={LATURA} height={LATURA} fill={CULOARE[p.fel]} style={apare(intarziere(p))} />
      ))}
      <g opacity=".6">
        {PIXELI.filter((p) => p.fel === '_').map((p, i) => (
          <rect key={i} x={p.x} y={p.y} width={LATURA} height="3" fill="#fff" style={apare(intarziere(p))} />
        ))}
      </g>
      <rect x={sx} y={sy} width={LATURA} height={LATURA} fill="#fff" style={apare(1.45)} />
      {/* pulsul: HTML in SVG, ca sa ramana pe placa video si cand interfata e marita/micsorata (components/Puls.tsx) */}
      <PulsSvg cx={sx + LATURA / 2} cy={sy + LATURA / 2} r={LATURA / 2} culoare="#2dd4bf" durata="2.2s" intarziere={animat ? '1.7s' : undefined} />
    </svg>
  );
}

/** Numele scris pixelat, cu un cursor care clipeste (stil terminal futurist). */
export function NumeLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`pixel inline-flex items-center font-bold uppercase leading-none tracking-[0.16em] ${className}`}>
      {NUME_APLICATIE}
      <i aria-hidden className="ml-[0.18em] inline-block h-[0.8em] w-[0.42em] bg-secundar" style={{ animation: 'pixel-clipeste 1.1s steps(1) infinite' }} />
    </span>
  );
}
