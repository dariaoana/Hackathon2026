'use client';

import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

/** Fereastra peste tot ecranul (urgenta, sonerie, PIN, SOS, scanare). Fara blur: ieftin pe Pi.
 *  Pusa direct in <body> (portal): altfel o pagina cu animatie o tine sub bara de sus. */
export function Ecran({ children, className = 'bg-fond/95', eticheta }: { children: ReactNode; className?: string; eticheta: string }) {
  const fereastra = (
    // m-auto: centrat cand incape, iar pe ecranul mic (800x480) porneste de sus si se deruleaza
    <div role="dialog" aria-modal="true" aria-label={eticheta} className={`aparitie fixed inset-0 z-50 flex overflow-y-auto p-3 sm:p-4 ${className}`}>
      <div className="m-auto flex w-full justify-center">{children}</div>
    </div>
  );
  return typeof document === 'undefined' ? fereastra : createPortal(fereastra, document.body);
}
