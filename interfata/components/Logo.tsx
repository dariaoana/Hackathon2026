// Logo-ul "Veghe": o casa cu o lumina calda aprinsa inauntru (cineva vegheaza), pe o pastila
// turcoaz rotunjita, ca butoanele aplicatiei. Punctul corai din colt = senzorul care asculta.
// animat = casa se deseneaza si lumina se aprinde (ecranul de pornire).
import { PulsSvg } from './Puls';

export const NUME_APLICATIE = 'Veghe';

export default function Logo({ className = 'h-9 w-9', animat = false }: { className?: string; animat?: boolean }) {
  const linie = (lungime: number, intarziere: number) =>
    animat
      ? { strokeDasharray: lungime, ['--lungime' as string]: lungime, animation: `deseneaza 1s ${intarziere}s cubic-bezier(.6,0,.2,1) both` }
      : undefined;
  const aprinde = (intarziere: number) =>
    animat ? { animation: `ridica .6s ${intarziere}s cubic-bezier(.2,.8,.2,1) both` } : undefined;
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label={NUME_APLICATIE}>
      <defs>
        <linearGradient id="logo-fond" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3bb3a3" />
          <stop offset="100%" stopColor="#1d6b66" />
        </linearGradient>
        <linearGradient id="logo-luciu" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity=".28" />
          <stop offset="55%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="logo-lumina">
          <stop offset="0%" stopColor="#f6d98a" stopOpacity=".95" />
          <stop offset="100%" stopColor="#e9c46a" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* pastila */}
      <g style={animat ? { animation: 'ridica .6s cubic-bezier(.2,.8,.2,1) both' } : undefined}>
        <rect x="4" y="4" width="56" height="56" rx="17" fill="url(#logo-fond)" />
        <rect x="4" y="4" width="56" height="56" rx="17" fill="url(#logo-luciu)" />
      </g>
      {/* lumina din casa */}
      <circle cx="32" cy="38.5" r="11" fill="url(#logo-lumina)" style={aprinde(1.05)} />
      {/* casa: acoperis si pereti, linii rotunjite */}
      <path d="M17.5 32.5 L32 20 L46.5 32.5" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" style={linie(40, 0.35)} />
      <path d="M22 29.5 V44.5 Q22 47 24.5 47 H39.5 Q42 47 42 44.5 V29.5" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" style={linie(50, 0.7)} />
      <circle cx="32" cy="38.5" r="3.6" fill="#f6d98a" style={aprinde(1.15)} />
      {/* senzorul: punct corai care pulseaza */}
      <circle cx="47.5" cy="16.5" r="3.8" fill="#e76f51" stroke="#fff" strokeWidth="1.6"
        style={animat ? { animation: 'ridica .4s 1.3s both' } : undefined} />
      {/* pulsul: HTML in SVG, ca sa ramana pe placa video si cand interfata e marita/micsorata (components/Puls.tsx) */}
      <PulsSvg cx={47.5} cy={16.5} r={3.8} culoare="#e76f51" durata="2.2s" intarziere={animat ? '1.6s' : undefined} />
    </svg>
  );
}
