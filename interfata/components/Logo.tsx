// Logo-ul "Casa Sigura": un scut (siguranta) cu o casa in interior si un punct care pulseaza
// (senzorul care "asculta"). animat = liniile se deseneaza (ecranul de pornire).
export default function Logo({ className = 'h-9 w-9', animat = false }: { className?: string; animat?: boolean }) {
  const linie = (lungime: number, intarziere: number) =>
    animat
      ? { strokeDasharray: lungime, ['--lungime' as string]: lungime, animation: `deseneaza 1s ${intarziere}s cubic-bezier(.6,0,.2,1) both` }
      : undefined;
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Casa Sigura">
      <defs>
        <linearGradient id="logo-scut" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2a9d8f" />
          <stop offset="100%" stopColor="#264653" />
        </linearGradient>
      </defs>
      {/* scutul */}
      <path
        d="M32 4 L54 12 V30 C54 44 44.5 54.5 32 60 C19.5 54.5 10 44 10 30 V12 Z"
        fill="url(#logo-scut)" stroke="#2a9d8f" strokeWidth="2" strokeLinejoin="round"
        style={animat ? { animation: 'ridica .6s cubic-bezier(.2,.8,.2,1) both' } : undefined}
      />
      {/* casa */}
      <path d="M21 32 L32 22.5 L43 32" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" style={linie(34, 0.35)} />
      <path d="M24.5 30 V44 H39.5 V30" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" style={linie(44, 0.7)} />
      {/* usa */}
      <path d="M29.5 44 V37.5 H34.5 V44" fill="none" stroke="#e9c46a" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={linie(16, 1.05)} />
      {/* senzorul: punct corai care pulseaza */}
      <circle cx="44.5" cy="19.5" r="4.2" fill="#e76f51" stroke="#fff" strokeWidth="1.6"
        style={animat ? { animation: 'ridica .4s 1.3s both' } : undefined} />
      <circle cx="44.5" cy="19.5" r="4.2" fill="#e76f51"
        style={{ animation: 'puls-inel 2.2s ease-out infinite', transformBox: 'fill-box', transformOrigin: 'center', ...(animat ? { animationDelay: '1.6s' } : {}) }} />
    </svg>
  );
}
