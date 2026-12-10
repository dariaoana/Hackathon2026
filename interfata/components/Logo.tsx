// Logo-ul "Veghe", in tema pixel: o casa desenata din patrate albe pe un patrat mov, cu o fereastra
// calda aprinsa (cineva vegheaza) si, in coltul din dreapta sus, pixelul turcoaz al senzorului care
// pulseaza. animat = pixelii apar pe rand, de jos in sus, si apoi se aprinde fereastra (ecranul de pornire).
import { PulsSvg } from './Puls';

export const NUME_APLICATIE = 'Veghe';

// Casa pe o grila de 7 x 6 pixeli: # = perete / acoperis, L = fereastra aprinsa, . = gol (usa e golul de jos)
const CASA = [
  '...#...',
  '..###..',
  '.#####.',
  '.##L##.',
  '.#####.',
  '.##.##.',
];
const PAS = 6;           // un pixel + spatiul dintre pixeli, in unitatile viewBox-ului (64)
const LATURA = 5;
const X0 = (64 - CASA[0].length * PAS) / 2 + 0.5;
const Y0 = 17;

const PIXELI = CASA.flatMap((rand, r) =>
  [...rand].flatMap((c, k) => (c === '.' ? [] : [{ x: X0 + k * PAS, y: Y0 + r * PAS, lumina: c === 'L', r }])));

export default function Logo({ className = 'h-9 w-9', animat = false }: { className?: string; animat?: boolean }) {
  const apare = (intarziere: number) =>
    animat ? { animation: `pixel-apare .28s ${intarziere}s steps(3, end) both`, transformBox: 'fill-box' as const, transformOrigin: 'center' } : undefined;
  // senzorul: pixelul din dreapta sus, pe coloana a saptea, la inaltimea acoperisului
  const sx = X0 + 6 * PAS, sy = Y0;
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label={NUME_APLICATIE}>
      <rect x="2" y="2" width="60" height="60" style={{ fill: 'var(--c-logo, #7c3aed)', ...(animat ? { animation: 'ridica .5s cubic-bezier(.2,.8,.2,1) both' } : {}) }} />
      {/* un rand de pixeli mai inchisi jos: umbra dura, ca la butoane */}
      <rect x="2" y="58" width="60" height="4" fill="#000" opacity=".22" />
      {PIXELI.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={LATURA} height={LATURA}
          fill={p.lumina ? '#ffd76a' : '#fff'}
          style={apare(p.lumina ? 1.25 : 0.35 + (5 - p.r) * 0.1 + (i % 3) * 0.03)} />
      ))}
      <rect x={sx} y={sy} width={LATURA} height={LATURA} fill="#2dd4bf" style={apare(1.4)} />
      {/* pulsul: HTML in SVG, ca sa ramana pe placa video si cand interfata e marita/micsorata (components/Puls.tsx) */}
      <PulsSvg cx={sx + LATURA / 2} cy={sy + LATURA / 2} r={LATURA / 2} culoare="#2dd4bf" durata="2.2s" intarziere={animat ? '1.7s' : undefined} />
    </svg>
  );
}
