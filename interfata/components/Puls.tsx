// Animatiile care se repeta la nesfarsit in interiorul unui <svg> (punctul care pulseaza din logo,
// miscarea si camera de la usa pe plan, camera in alerta, usa deschisa), desenate ca HTML in <foreignObject>.
//
// De ce: cand interfata nu e la 100% (Accesibilitate > Marime; display-ul casei e pe 80%, adica
// `zoom` pe pagina), Chromium ruleaza animatiile ELEMENTELOR SVG pe firul principal: stil, commit si
// redesenare la fiecare cadru. Masurat pe Raspberry Pi: ~70% din firul principal doar pentru
// punctul din logo si cele de pe plan. Acelasi punct, ca element HTML, e animat de compositor
// (placa video), fara nicio munca pe firul principal. Arata identic: aceleasi coordonate din planul SVG.
import type { CSSProperties } from 'react';

/** Un patrat (centrul cx, cy si jumatatea de latura r, in unitatile SVG-ului) care se mareste si se
 *  stinge (puls-inel). Patrat, nu cerc: tema pixel. */
export function PulsSvg({ cx, cy, r, culoare, durata, intarziere }: {
  cx: number; cy: number; r: number; culoare: string; durata: string; intarziere?: string;
}) {
  // loc pentru scale(1.6): cutia are 4r, patratul (2r) sta in mijloc
  return (
    <foreignObject x={cx - 2 * r} y={cy - 2 * r} width={4 * r} height={4 * r} aria-hidden>
      <div style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%' }}>
        <div style={{
          width: 2 * r, height: 2 * r, background: culoare,
          animation: `puls-inel ${durata} ease-out infinite`, animationDelay: intarziere,
        }} />
      </div>
    </foreignObject>
  );
}

/** Un dreptunghi care clipeste lin (animate-pulse), in coordonatele SVG-ului. */
export function DreptunghiPuls({ x, y, w, h, rx = 0, culoare, opacitate }: {
  x: number; y: number; w: number; h: number; rx?: number; culoare: string; opacitate?: number;
}) {
  const stil: CSSProperties = { width: '100%', height: '100%', borderRadius: rx, background: culoare, opacity: opacitate };
  return (
    <foreignObject x={x} y={y} width={w} height={h} pointerEvents="none" aria-hidden>
      <div className="animate-pulse" style={stil} />
    </foreignObject>
  );
}
