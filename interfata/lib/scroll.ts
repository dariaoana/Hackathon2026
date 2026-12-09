'use client';

// Scroll cu degetul pe ecranul Pi-ului (modul kiosk, ?kiosk in adresa).
// Pe unele ecrane tactile, desktop-ul (labwc) trimite atingerile ca mouse: Chromium le ia
// drept clic tinut apasat, nu drept scroll. Aici: tragerea muta zona derulabila de sub deget.
// Atingerile reale (pointerType "touch") sunt lasate browserului, care le deruleaza nativ.
import { useEffect } from 'react';

const PRAG_PX = 8; // sub atat e o atingere (clic), peste e tragere (scroll)

/** Modul kiosk se tine minte pe toata durata ferestrei (sessionStorage): o reincarcare a
 *  paginii (refresh, versiune noua a interfetei) pierde ?kiosk din adresa, dar nu si modul. */
export function esteKiosk(): boolean {
  const dinAdresa = new URLSearchParams(window.location.search).has('kiosk');
  try {
    if (dinAdresa) sessionStorage.setItem('kiosk', '1');
    return dinAdresa || sessionStorage.getItem('kiosk') === '1';
  } catch {
    return dinAdresa;   // sessionStorage blocat: ramane doar adresa
  }
}


function zonaDerulabila(el: Element | null): Element {
  for (let x = el; x && x !== document.body; x = x.parentElement) {
    const st = getComputedStyle(x);
    if (/(auto|scroll)/.test(st.overflowY) && x.scrollHeight > x.clientHeight + 1) return x;
  }
  return document.scrollingElement ?? document.documentElement;
}

export function useScrollCuDegetul(activ: boolean) {
  useEffect(() => {
    if (!activ) return;
    document.documentElement.classList.add('kiosk');
    let start: { y: number; sus: number; zona: Element } | null = null;
    let tras = false;

    const jos = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      if ((e.target as Element).closest('input, textarea, select')) return;
      const zona = zonaDerulabila(e.target as Element);
      start = { y: e.clientY, sus: zona.scrollTop, zona };
      tras = false;
    };
    const misca = (e: PointerEvent) => {
      if (!start) return;
      const dy = e.clientY - start.y;
      if (!tras && Math.abs(dy) < PRAG_PX) return;
      tras = true;
      start.zona.scrollTop = start.sus - dy;
    };
    const sus = () => {
      if (tras) {
        // a fost tragere, nu atingere: anulam clicul care urmeaza (sa nu apese un buton)
        const opreste = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
        window.addEventListener('click', opreste, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', opreste, { capture: true }), 50);
      }
      start = null;
    };

    window.addEventListener('pointerdown', jos, { passive: true });
    window.addEventListener('pointermove', misca, { passive: true });
    window.addEventListener('pointerup', sus, { passive: true });
    window.addEventListener('pointercancel', sus, { passive: true });
    return () => {
      document.documentElement.classList.remove('kiosk');
      window.removeEventListener('pointerdown', jos);
      window.removeEventListener('pointermove', misca);
      window.removeEventListener('pointerup', sus);
      window.removeEventListener('pointercancel', sus);
    };
  }, [activ]);
}
