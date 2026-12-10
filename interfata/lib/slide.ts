'use client';

// Animatia de slide cand se schimba camera: spre dreapta daca noua camera e mai departe in lista,
// spre stanga daca e mai inainte. Doar transform/opacity (usor pe Pi); "Opreste animatiile" o opreste.
import { useState } from 'react';

export function useSlide<T>(cheie: T, ordine: readonly T[], initial = ''): string {
  const [s, setS] = useState({ cheie, cls: initial });
  if (s.cheie !== cheie) {
    const cls = ordine.indexOf(cheie) >= ordine.indexOf(s.cheie) ? 'intra-dreapta' : 'intra-stanga';
    setS({ cheie, cls });   // stare derivata, actualizata in timpul randarii (tipar React)
    return cls;
  }
  return s.cls;
}
