'use client';

// Dictare (speech to text) pe telefon, cu Web Speech API. Display-ul casei nu are microfon: acolo nu apare.
//
// Confidentialitate: intai recunoasterea PE TELEFON (Chrome 139+: SpeechRecognition.available/install cu
// processLocally, modelul romanesc descarcat o data). Daca telefonul nu o are, dictarea merge prin
// serviciul telefonului (Google pe Android, Apple pe iPhone): atunci aratam un avertisment, iar
// persoana alege daca o foloseste (alegerea se tine pe telefon, fara date personale).
import { useCallback, useEffect, useRef, useState } from 'react';
import { peEcranulCasei } from './casa';

const LIMBA = 'ro-RO';
const CHEIE_ACORD_NOR = 'casa-dictare-nor-ok';

/** pe telefon / in nor / indisponibil (fara API, fara HTTPS sau pe ecranul casei) */
export type ModDictare = 'local' | 'nor' | 'indisponibil';

interface Rezultat { 0: { transcript: string }; isFinal: boolean }
interface Recunoastere {
  lang: string; interimResults: boolean; continuous: boolean; processLocally?: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Rezultat> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type ClasaRecunoastere = (new () => Recunoastere) & {
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (o: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
};

/** Telefonul poate dicta (nu si display-ul casei, care nu are microfon). */
export const poateDicta = () => clasa() !== null && !peEcranulCasei();

function clasa(): ClasaRecunoastere | null {
  if (typeof window === 'undefined' || !window.isSecureContext) return null;   // microfonul cere HTTPS
  const w = window as unknown as Record<string, ClasaRecunoastere | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Pe telefon se poate recunoaste local? 'downloadable' = modelul se poate descarca o data. */
async function stareLocala(C: ClasaRecunoastere): Promise<'da' | 'descarcabil' | 'nu'> {
  if (!C.available) return 'nu';
  try {
    const s = await C.available({ langs: [LIMBA], processLocally: true });
    return s === 'available' ? 'da' : s === 'downloadable' || s === 'downloading' ? 'descarcabil' : 'nu';
  } catch { return 'nu'; }
}

const MESAJ_EROARE: Record<string, string> = {
  'not-allowed': 'Microfonul e blocat: permiteti-l din setarile browserului.',
  'service-not-allowed': 'Microfonul e blocat: permiteti-l din setarile browserului.',
  'no-speech': 'Nu s-a auzit nimic. Mai incercati o data.',
  'audio-capture': 'Telefonul nu gaseste microfonul.',
  network: 'Fara internet: dictarea prin serviciul telefonului nu merge acum.',
  'language-not-supported': 'Telefonul nu stie romana pentru dictare.',
};

/**
 * `porneste(baza)` asculta si da textul pe masura ce vorbesti: `peText(baza + ce s-a auzit)`.
 * `cereAcord` = true cand dictarea ar merge prin nor si persoana inca n-a fost intrebata.
 */
export function useDictare(peText: (text: string) => void) {
  const [mod, setMod] = useState<ModDictare>('indisponibil');
  const [ascult, setAscult] = useState(false);
  const [eroare, setEroare] = useState<string | null>(null);
  const [cereAcord, setCereAcord] = useState(false);
  const [descarc, setDescarc] = useState(false);
  const rec = useRef<Recunoastere | null>(null);
  const local = useRef<'da' | 'descarcabil' | 'nu'>('nu');
  const peTextRef = useRef(peText);
  peTextRef.current = peText;

  useEffect(() => {   // eroarea dispare singura
    if (!eroare) return;
    const t = setTimeout(() => setEroare(null), 5000);
    return () => clearTimeout(t);
  }, [eroare]);

  useEffect(() => {
    const C = clasa();
    if (!C || peEcranulCasei()) return;
    let viu = true;
    void stareLocala(C).then((s) => {
      if (!viu) return;
      local.current = s;
      setMod(s === 'da' ? 'local' : 'nor');
    });
    return () => { viu = false; rec.current?.abort(); };
  }, []);

  const asculta = useCallback((baza: string, peTelefon: boolean) => {
    const C = clasa();
    if (!C) return;
    const r = new C();
    r.lang = LIMBA;
    r.interimResults = true;
    r.continuous = false;
    if (peTelefon) r.processLocally = true;
    const inceput = baza && !/\s$/.test(baza) ? `${baza} ` : baza;
    let final = '';
    r.onresult = (e) => {
      let provizoriu = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t; else provizoriu += t;
      }
      peTextRef.current((inceput + final + provizoriu).trimStart());
    };
    r.onerror = (e) => { if (e.error !== 'aborted') setEroare(MESAJ_EROARE[e.error] ?? 'Dictarea nu a mers. Mai incercati o data.'); };
    r.onend = () => { setAscult(false); rec.current = null; };
    rec.current = r;
    setEroare(null);
    setAscult(true);
    try { r.start(); } catch { setAscult(false); }
  }, []);

  const porneste = useCallback(async (baza: string) => {
    if (rec.current) { rec.current.stop(); return; }        // a doua apasare = gata
    const C = clasa();
    if (!C) return;
    // modelul romanesc se poate descarca pe telefon: o data, apoi dictarea nu mai iese din telefon
    if (local.current === 'descarcabil' && C.install) {
      setDescarc(true);
      try {
        if (await C.install({ langs: [LIMBA], processLocally: true })) { local.current = 'da'; setMod('local'); }
        else local.current = 'nu';
      } catch { local.current = 'nu'; }
      setDescarc(false);
    }
    if (local.current === 'da') { asculta(baza, true); return; }
    let acord = false;
    try { acord = localStorage.getItem(CHEIE_ACORD_NOR) === '1'; } catch { /* fara stocare: intrebam de fiecare data */ }
    if (!acord) { setCereAcord(true); return; }
    asculta(baza, false);
  }, [asculta]);

  /** Raspunsul la avertisment: da = dictam prin serviciul telefonului (si nu mai intrebam). */
  const raspundeAcord = useCallback((da: boolean, baza: string) => {
    setCereAcord(false);
    if (!da) return;
    try { localStorage.setItem(CHEIE_ACORD_NOR, '1'); } catch { /* doar acum */ }
    asculta(baza, false);
  }, [asculta]);

  return { mod, ascult, eroare, cereAcord, descarc, porneste, raspundeAcord };
}
