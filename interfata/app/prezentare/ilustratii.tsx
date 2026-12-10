// Ilustratiile SVG ale paginii de prezentare, desenate pe grila de pixeli a temei (colturi drepte,
// patrate, linii groase). Culorile vin din tema (fill-primar, stroke-secundar...), deci merg si pe
// tema deschisa si pe cea inchisa. Animatiile sunt in prezentare.css (oprite la "reduce motion").

/** Casa vazuta in sectiune: patru camere cu ferestre care se aprind, oameni care se misca, senzorul
 *  de pe acoperis care trimite unde, scutul datelor si telefonul legat prin VPN. */
export function CasaErou() {
  // acoperisul in trepte (pixeli): fiecare treapta e un dreptunghi
  const trepte = Array.from({ length: 7 }, (_, i) => ({ x: 120 + i * 12, y: 118 - i * 12, w: 160 - i * 24 }));
  return (
    <svg viewBox="0 0 420 340" className="h-auto w-full" role="img" aria-label="Casa Dome: senzori in fiecare camera, datele protejate, legatura cu telefonul">
      {/* stelute / pixeli in fundal */}
      {[[30, 40], [380, 30], [350, 110], [60, 150], [400, 200], [20, 250], [300, 20], [180, 14]].map(([x, y], i) => (
        <rect key={i} x={x} y={y} width="5" height="5" className="fill-primar sclipire" style={{ animationDelay: `${i * 0.37}s` }} />
      ))}

      {/* DOMUL: scutul din jurul casei si al oamenilor; telefonul ramane afara, legat prin VPN */}
      <path d="M36 294 A164 272 0 0 1 364 294 Z" className="fill-secundar dom-respira" opacity=".08" />
      <path d="M36 294 A164 272 0 0 1 364 294" className="fill-none stroke-secundar dom-contur" strokeWidth="3" strokeDasharray="7 5" />
      <path d="M36 294 A164 272 0 0 1 364 294" className="fill-none stroke-secundar" strokeOpacity=".25" strokeWidth="10" />
      {/* raza de scanare care trece peste dom */}
      <clipPath id="dom-forma"><path d="M36 294 A164 272 0 0 1 364 294 Z" /></clipPath>
      <g clipPath="url(#dom-forma)"><rect x="36" y="22" width="12" height="272" className="fill-secundar dom-scanare" opacity=".18" /></g>

      {/* undele senzorului de pe acoperis */}
      {[0, 1, 2].map((i) => (
        <circle key={i} cx="200" cy="34" r="14" className="fill-none stroke-secundar unda-senzor" strokeWidth="3" style={{ animationDelay: `${i * 0.9}s` }} />
      ))}
      <rect x="193" y="27" width="14" height="14" className="fill-secundar" />

      {/* acoperisul in trepte */}
      {trepte.map((t, i) => <rect key={i} x={t.x} y={t.y} width={t.w} height="12" className="fill-primar" opacity={1 - i * 0.06} />)}

      {/* corpul casei, cu patru camere */}
      <rect x="96" y="130" width="208" height="160" className="fill-panou stroke-scris" strokeOpacity=".25" strokeWidth="3" />
      <rect x="198" y="130" width="4" height="160" className="fill-scris" opacity=".18" />
      <rect x="96" y="208" width="208" height="4" className="fill-scris" opacity=".18" />

      {/* ferestrele care se aprind pe rand */}
      {[[118, 150], [222, 150], [118, 228], [222, 228]].map(([x, y], i) => (
        <g key={i}>
          <rect x={x} y={y} width="58" height="38" className="fill-fond" />
          <rect x={x} y={y} width="58" height="38" className="fill-atentie fereastra-aprinsa" style={{ animationDelay: `${i * 1.1}s` }} />
          <rect x={x + 27} y={y} width="4" height="38" className="fill-panou" />
        </g>
      ))}

      {/* oamenii (pixeli) care trec dintr-o camera in alta */}
      <g className="persoana-merge">
        <rect x="132" y="176" width="10" height="10" className="fill-secundar" />
        <rect x="129" y="186" width="16" height="18" className="fill-secundar" />
      </g>
      <g className="persoana-merge-2">
        <rect x="250" y="254" width="10" height="10" className="fill-primar" />
        <rect x="247" y="264" width="16" height="18" className="fill-primar" />
      </g>

      {/* usa */}
      <rect x="186" y="254" width="28" height="36" className="fill-primar" opacity=".85" />
      <rect x="206" y="270" width="4" height="4" className="fill-panou" />
      {/* pamantul din pixeli */}
      {Array.from({ length: 22 }, (_, i) => (
        <rect key={i} x={40 + i * 16} y="294" width="14" height="6" className="fill-scris" opacity={i % 3 === 0 ? 0.35 : 0.18} />
      ))}

      {/* legatura VPN casa -> telefon: linie punctata cu un pixel care circula */}
      <path id="drum-vpn" d="M304 170 C 340 150, 350 120, 352 96" className="fill-none stroke-secundar flux-vpn" strokeWidth="3" strokeDasharray="6 6" />
      <rect width="8" height="8" x="-4" y="-4" className="fill-secundar">
        <animateMotion dur="2.4s" repeatCount="indefinite" path="M304 170 C 340 150, 350 120, 352 96" />
      </rect>

      {/* telefonul, plutind */}
      <g className="plutire">
        <rect x="334" y="34" width="44" height="72" className="fill-scris" />
        <rect x="338" y="40" width="36" height="56" className="fill-primar" />
        <rect x="344" y="50" width="24" height="6" className="fill-panou" opacity=".9" />
        <rect x="344" y="62" width="16" height="6" className="fill-secundar" />
        <rect x="344" y="74" width="20" height="6" className="fill-panou" opacity=".6" />
        <rect x="352" y="99" width="8" height="3" className="fill-panou" />
      </g>

      {/* scutul cu lacat (datele raman acasa) */}
      <g className="puls-scut">
        <path d="M44 190 h44 v26 q0 24 -22 34 q-22 -10 -22 -34 z" className="fill-ok" />
        <rect x="58" y="210" width="16" height="13" className="fill-panou" />
        <path d="M61 210 v-5 a5 5 0 0 1 10 0 v5" className="fill-none stroke-panou" strokeWidth="3" />
      </g>
    </svg>
  );
}

const Linie = ({ d }: { d: string }) => <path d={d} />;

/** Pictogramele, pe 24 x 24, cu colturi drepte. */
export const ICONITE = {
  senzor: <><Linie d="M12 12h.01" /><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" /></>,
  placa: <><rect x="5" y="5" width="14" height="14" /><path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" /></>,
  creier: <><path d="M12 4v16M8 4h4M4 8V6h4M4 8h3M4 12h4M4 16h3M4 16v2h4M8 20h4M12 4h4M20 8V6h-4M20 8h-3M20 12h-4M20 16h-3M20 16v2h-4M16 20h-4" /></>,
  telefon: <><rect x="7" y="2" width="10" height="20" /><path d="M11 18h2" /></>,
  flacara: <path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 2-7 2 1 3 3 3 5 0-3 0-6 0-9z" />,
  fata: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><path d="M9 10h.01M15 10h.01M9 15c2 1.5 4 1.5 6 0" /></>,
  cadere: <><rect x="15" y="3" width="4" height="4" /><path d="M16 9l-5 4-4-1M13 12l-2 6h-5M11 18l5 2M3 22h18" /></>,
  usa: <><path d="M5 21V3h11v18M3 21h18" /><path d="M13 12h.01" /><path d="M16 5l4 2v12l-4 2" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" /><path d="M3 10h18M8 3v4M16 3v4M7 14h3v3H7z" /></>,
  sos: <><path d="M12 2l10 18H2z" /><path d="M12 9v5M12 17h.01" /></>,
  ceas: <><rect x="3" y="3" width="18" height="18" /><path d="M12 7v5l3 3" /></>,
  inima: <path d="M12 21 3 12V7l3-3h3l3 3 3-3h3l3 3v5z" />,
  casa: <><path d="M3 11 12 3l9 8M5 9v12h14V9" /><path d="M10 21v-6h4v6" /></>,
  scut: <><path d="M12 2 4 5v7c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V5z" /><path d="M9 12l2 2 4-4" /></>,
  cheie: <><rect x="2" y="9" width="8" height="8" /><path d="M10 13h12M18 13v4M22 13v3" /></>,
  glob: <><rect x="3" y="3" width="18" height="18" /><path d="M3 12h18M12 3c-3 3-3 15 0 18M12 3c3 3 3 15 0 18" /></>,
  bec: <><path d="M9 18h6M10 22h4M12 2a6 6 0 0 0-4 10.5c1 1 1.5 2 1.5 3.5h5c0-1.5.5-2.5 1.5-3.5A6 6 0 0 0 12 2z" /></>,
  ventilator: <><rect x="10" y="10" width="4" height="4" /><path d="M12 10c0-4 1-7 4-7 2 0 2 3 0 5M14 12c4 0 7 1 7 4 0 2-3 2-5 0M12 14c0 4-1 7-4 7-2 0-2-3 0-5M10 12c-4 0-7-1-7-4 0-2 3-2 5 0" /></>,
  nota: <><path d="M9 18V5l11-2v13" /><rect x="5" y="15" width="4" height="4" /><rect x="16" y="13" width="4" height="4" /></>,
  chat: <><path d="M3 4h18v12H8l-5 4z" /><path d="M7 9h10M7 12h6" /></>,
  grafic: <path d="M3 21V3M3 21h18M6 16l4-5 4 3 6-8" />,
  rutina: <><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4" /><path d="M12 8v4l3 2" /></>,
  persoana: <><rect x="9" y="2" width="6" height="6" /><path d="M6 22v-8l6-3 6 3v8M9 22v-5h6v5" /></>,
  ochi: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><rect x="10" y="10" width="4" height="4" /></>,
  ureche: <path d="M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-6 0M10 9a2 2 0 0 1 4 0" />,
  acces: <><rect x="10" y="2" width="4" height="4" /><path d="M5 8h14M12 8v6M12 14l-4 8M12 14l4 8" /></>,
  aparinator: <><rect x="4" y="3" width="5" height="5" /><rect x="15" y="3" width="5" height="5" /><path d="M2 21v-7l4.5-3 4.5 3M13 21v-7l4.5-3 4.5 3" /></>,
  baterie: <><rect x="2" y="7" width="18" height="10" /><path d="M22 10v4M5 10h4v4H5z" /></>,
} as const;
export type NumeIconita = keyof typeof ICONITE;

export function Iconita({ nume, className = 'h-6 w-6' }: { nume: NumeIconita; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" aria-hidden>
      {ICONITE[nume]}
    </svg>
  );
}

/** Fluxul: senzori -> Arduino -> Pi -> ecrane; pixelii de date circula pe conducte. */
export function Flux() {
  const noduri: { x: number; nume: NumeIconita; eticheta: string; clasa: string }[] = [
    { x: 60, nume: 'senzor', eticheta: 'SENZORI', clasa: 'fill-secundar' },
    { x: 220, nume: 'placa', eticheta: 'ARDUINO', clasa: 'fill-atentie' },
    { x: 380, nume: 'creier', eticheta: 'RASPBERRY PI', clasa: 'fill-primar' },
    { x: 540, nume: 'telefon', eticheta: 'ECRAN + TELEFON', clasa: 'fill-ok' },
  ];
  return (
    <svg viewBox="0 0 600 150" className="h-auto w-full" role="img" aria-label="Senzorii trimit la Arduino, Arduino la Raspberry Pi, Pi la ecran si telefon">
      {noduri.slice(0, -1).map((n, i) => {
        const d = `M${n.x + 38} 60 H${noduri[i + 1].x - 38}`;
        return (
          <g key={i}>
            <path d={d} className="stroke-scris" strokeOpacity=".2" strokeWidth="8" />
            <path d={d} className="stroke-primar flux-linie" strokeWidth="3" strokeDasharray="4 8" />
            {[0, 0.6, 1.2].map((intarziere) => (
              <rect key={intarziere} width="8" height="8" x="-4" y="-4" className={noduri[i + 1].clasa}>
                <animateMotion dur="1.8s" begin={`${intarziere}s`} repeatCount="indefinite" path={d} />
              </rect>
            ))}
          </g>
        );
      })}
      {noduri.map((n, i) => (
        <g key={n.nume} transform={`translate(${n.x - 34} 26)`}>
          {/* nodul: patrat cu colturile taiate in trepte */}
          <path d="M8 0h52v8h8v52h-8v8H8v-8H0V8h8z" className={`${n.clasa} nod-puls`} style={{ animationDelay: `${i * 0.45}s` }} />
          <svg x="18" y="18" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="square">{ICONITE[n.nume]}</svg>
          <text x="34" y="96" textAnchor="middle" className="fill-scris" style={{ fontFamily: 'var(--font-pixel)', fontSize: 11 }}>{n.eticheta}</text>
        </g>
      ))}
    </svg>
  );
}

/** Scutul securitatii: lacatul in centru, bitii criptati care se rotesc in jur. */
export function ScutOrbita() {
  return (
    <svg viewBox="0 0 220 220" className="h-auto w-full max-w-[240px]" role="img" aria-label="Datele criptate, pazite de un scut">
      <g className="rotire-lenta" style={{ transformOrigin: '110px 110px' }}>
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return <text key={i} x={110 + Math.cos(a) * 92} y={114 + Math.sin(a) * 92} textAnchor="middle" className={i % 3 ? 'fill-estompat' : 'fill-secundar'} style={{ fontFamily: 'var(--font-pixel)', fontSize: 12 }}>{i % 2 ? '1' : '0'}</text>;
        })}
      </g>
      <circle cx="110" cy="110" r="70" className="fill-none stroke-primar" strokeOpacity=".3" strokeWidth="2" strokeDasharray="3 7" />
      <g className="puls-scut" style={{ transformOrigin: '110px 110px' }}>
        <path d="M110 46 62 64v40c0 30 21 50 48 60 27-10 48-30 48-60V64z" className="fill-primar" />
        <rect x="92" y="100" width="36" height="28" className="fill-panou" />
        <path d="M98 100v-10a12 12 0 0 1 24 0v10" className="fill-none stroke-panou" strokeWidth="6" />
        <rect x="106" y="108" width="8" height="12" className="fill-primar" />
      </g>
    </svg>
  );
}

/** Linia de "puls" (electrocardiograma) pentru siguranta: sistemul nu tace niciodata. */
export function Puls() {
  return (
    <svg viewBox="0 0 400 60" className="h-12 w-full" preserveAspectRatio="none" aria-hidden>
      <path d="M0 30h120l10-20 12 40 12-50 12 50 10-20h224" className="fill-none stroke-accent puls-desen" strokeWidth="3" strokeLinejoin="miter" />
    </svg>
  );
}

/** Separatorul dintre sectiuni: o margine in trepte de pixeli. */
export function Trepte({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 16" preserveAspectRatio="none" className={`h-4 w-full ${className}`} aria-hidden>
      <path d="M0 16V8h40V0h40v8h40v8h40V8h40V0h40v8h40v8h40V8h40V0h40v16z" className="fill-primar" opacity=".14" />
    </svg>
  );
}
