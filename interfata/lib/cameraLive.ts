'use client';

// Imaginea live a camerei (o singura camera, mutata intre incaperi).
//  - ecranul casei: fluxul MJPEG direct (/viziune/video), ca pana acum;
//  - telefonul (prin Tailscale): intai un bilet de unica folosinta, valabil 60 s, cerut la backend cu PIN-ul
//    (POST /api/camera/bilet: adminul si locatarii adulti); serverul interfetei il verifica si il consuma,
//    apoi da imaginea cel mult 5 minute. Fiecare vizionare de pe telefon ramane in jurnalul de acces.
import { useEffect, useState } from 'react';
import { cerere, peEcranulCasei, useCasa } from './casa';

export interface ImagineCamera { src: string | null; motiv: string | null }

/** `activ`: fereastra / casuta e deschisa (biletul se cere doar atunci). `cheie`: alta valoare = flux nou. */
export function useImagineCamera(activ: boolean, cheie: string | number = 0): ImagineCamera {
  const { stare, sesiune } = useCasa();
  const ecran = peEcranulCasei();
  const vedeEcran = !!sesiune && sesiune.rol !== 'vizitator';
  const vedeTelefon = vedeEcran && !sesiune?.minor && !!sesiune?.token;
  const [bilet, setBilet] = useState<{ pentru: string; src: string | null } | null>(null);
  const pentru = `${cheie}|${sesiune?.token ?? ''}`;

  useEffect(() => {
    if (!activ || ecran || !vedeTelefon) return;
    let anulat = false;
    void cerere('POST', 'camera/bilet', {}, sesiune?.token).then((r) => {
      if (anulat) return;
      const b = r && typeof r.bilet === 'string' ? r.bilet : null;
      setBilet({ pentru, src: b ? `/viziune/video?bilet=${encodeURIComponent(b)}` : null });
    });
    return () => { anulat = true; };
  }, [activ, ecran, vedeTelefon, pentru]); // eslint-disable-line react-hooks/exhaustive-deps

  if (ecran) {
    if (!vedeEcran) return { src: null, motiv: 'Deblocati (locatar sau administrator) ca sa vedeti imaginea.' };
    return stare.viziune.disponibil ? { src: `/viziune/video?t=${cheie}`, motiv: null } : { src: null, motiv: 'Camera nu raspunde.' };
  }
  if (!sesiune) return { src: null, motiv: 'Deblocati cu PIN-ul ca sa vedeti camera.' };
  if (!vedeTelefon) return { src: null, motiv: 'Camera nu e disponibila pentru acest cont.' };
  if (!bilet || bilet.pentru !== pentru) return { src: null, motiv: 'Se deschide camera...' };
  return bilet.src ? { src: bilet.src, motiv: null } : { src: null, motiv: 'Camera nu raspunde. Incercati din nou.' };
}
