'use client';

// Radioul din Divertisment: un singur <audio> pentru toata aplicatia, ca muzica sa nu se opreasca
// la schimbarea paginii. Pe ecranul casei sunetul iese din boxa Pi-ului; pe telefon, din telefon.
// SINCRONIZARE: postul si pornit/oprit sunt comune (POST /radio/stare -> WebSocket). Ce alegi pe
// telefon canta si pe ecranul casei. Un telefon nu porneste singur la comanda altcuiva (browserul
// nu-l lasa): arata "canta pe ecranul casei". Volumul ramane al fiecarui aparat.
// Posturile care emit doar pe http (Radio Romania) trec prin backend (GET /radio/{id}), altfel
// pagina de pe telefon (https, prin Tailscale) nu le-ar putea reda.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { adresaApi, peEcranulCasei, useCasa } from './casa';

export interface PostRadio { id: string; nume: string; scurt: string; culoare: string; url?: string }

export const POSTURI: PostRadio[] = [
  { id: 'actualitati', nume: 'Radio Romania Actualitati', scurt: 'RRA', culoare: '#c8553d' },
  { id: 'muzical', nume: 'Radio Romania Muzical', scurt: 'RRM', culoare: '#8a5a9e' },
  { id: 'cultural', nume: 'Radio Romania Cultural', scurt: 'RRC', culoare: '#3d7ea6' },
  { id: 'magic', nume: 'Magic FM', scurt: 'Magic', culoare: '#d4a017', url: 'https://live.magicfm.ro/magicfm.aacp' },
  { id: 'europa', nume: 'Europa FM', scurt: 'Europa', culoare: '#2a6fdb', url: 'https://astreaming.edi.ro:8443/EuropaFM_aac' },
  { id: 'digi', nume: 'Digi FM', scurt: 'Digi', culoare: '#1f8a70', url: 'https://edge76.rcs-rds.ro/digifm/digifm.mp3' },
  { id: 'pro', nume: 'Pro FM', scurt: 'Pro', culoare: '#e4572e', url: 'https://edge126.rcs-rds.ro/profm/profm.mp3' },
  { id: 'kiss', nume: 'Kiss FM', scurt: 'Kiss', culoare: '#d63384', url: 'https://live.kissfm.ro/kissfm.aacp' },
  { id: 'rock', nume: 'Rock FM', scurt: 'Rock', culoare: '#5c5c5c', url: 'https://live.rockfm.ro/rockfm.aacp' },
  { id: 'virgin', nume: 'Virgin Radio', scurt: 'Virgin', culoare: '#c1121f', url: 'https://astreaming.edi.ro:8443/VirginRadio_aac' },
];

const CHEIE = 'casa-radio';

interface Radio {
  post: PostRadio;
  index: number;
  ruleaza: boolean;      // radioul e pornit (aici sau pe ecranul casei)
  departe: boolean;      // canta pe ecranul casei, nu pe aparatul acesta
  seIncarca: boolean;    // pornit, dar sunetul inca nu a venit
  eroare: string | null;
  volum: number;         // 0..100
  porneste: () => void;
  opreste: () => void;
  schimba: (pas: 1 | -1) => void;
  seteazaVolum: (v: number) => void;
}

const Ctx = createContext<Radio | null>(null);

export function RadioProvider({ children }: { children: ReactNode }) {
  const { sesiune, stare } = useCasa();
  const [departe, setDeparte] = useState(false);
  const eu = useRef('');
  if (!eu.current) eu.current = Math.random().toString(36).slice(2, 10);
  const aici = useRef(false);   // sunetul porneste pe aparatul acesta
  const liveRef = useRef(false);
  liveRef.current = stare.sursa === 'live';
  const audio = useRef<HTMLAudioElement | null>(null);
  const [index, setIndex] = useState(0);
  const [ruleaza, setRuleaza] = useState(false);
  const [seIncarca, setSeIncarca] = useState(false);
  const [eroare, setEroare] = useState<string | null>(null);
  const [volum, setVolum] = useState(70);
  const tokenRef = useRef(sesiune?.token);
  tokenRef.current = sesiune?.token;

  // ultimul post si volumul raman dupa repornire
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(CHEIE) || '{}');
      const i = POSTURI.findIndex((p) => p.id === d.post);
      if (i >= 0) setIndex(i);
      if (typeof d.volum === 'number') setVolum(Math.max(0, Math.min(100, d.volum)));
    } catch { /* */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem(CHEIE, JSON.stringify({ post: POSTURI[index].id, volum })); } catch { /* */ }
  }, [index, volum]);

  const element = useCallback(() => {
    if (!audio.current) {
      const a = new Audio();
      a.preload = 'none';
      a.addEventListener('playing', () => { setSeIncarca(false); setEroare(null); });
      a.addEventListener('waiting', () => setSeIncarca(true));
      a.addEventListener('error', () => {
        if (!a.getAttribute('src')) return;
        aici.current = false;
        setSeIncarca(false);
        setRuleaza(false);
        setEroare('Postul nu raspunde acum. Incercati altul.');
      });
      audio.current = a;
    }
    return audio.current;
  }, []);

  const adresa = useCallback((p: PostRadio) => {
    if (p.url) return p.url;
    const t = !peEcranulCasei() && tokenRef.current ? `?token=${encodeURIComponent(tokenRef.current)}` : '';
    return `${adresaApi()}/radio/${p.id}${t}`;
  }, []);

  const reda = useCallback((i: number): boolean => {
    const p = POSTURI[i];
    if (!p.url && !peEcranulCasei() && !tokenRef.current) {
      setEroare('Pe telefon, postul acesta merge dupa PIN.');
      setRuleaza(false);
      return false;
    }
    const a = element();
    aici.current = true;
    setDeparte(false);
    a.src = adresa(p);
    setEroare(null);
    setSeIncarca(true);
    setRuleaza(true);
    void a.play().catch((e: unknown) => {
      // browserul nu lasa sunetul fara o atingere; restul erorilor vin pe evenimentul "error"
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) return;
      aici.current = false;
      setRuleaza(false);
      setSeIncarca(false);
      setEroare('Apasati butonul ca sa porneasca sunetul.');
    });
    return true;
  }, [adresa, element]);

  // spune casei ce s-a ales aici
  const anunta = useCallback((i: number, pornit: boolean) => {
    if (!liveRef.current) return;
    const ecran = peEcranulCasei();
    if (!ecran && !tokenRef.current) { setEroare('Pentru ecranul casei, introduceti PIN-ul.'); return; }
    void fetch(`${adresaApi()}/radio/stare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(ecran ? {} : { Authorization: `Bearer ${tokenRef.current}` }) },
      body: JSON.stringify({ post: POSTURI[i].id, ruleaza: pornit, de: eu.current }),
    }).catch(() => { /* casa nu raspunde: radioul de aici merge oricum */ });
  }, []);

  const taci = useCallback(() => {
    aici.current = false;
    setDeparte(false);
    const a = audio.current;
    if (a) { a.pause(); a.removeAttribute('src'); a.load(); }   // radio: oprit de tot, nu pauza
    setRuleaza(false);
    setSeIncarca(false);
  }, []);

  const opreste = useCallback(() => { taci(); anunta(index, false); }, [taci, anunta, index]);
  const porneste = useCallback(() => { if (reda(index)) anunta(index, true); }, [reda, anunta, index]);

  const schimba = useCallback((pas: 1 | -1) => {
    const i = (index + pas + POSTURI.length) % POSTURI.length;
    setIndex(i);
    setEroare(null);
    if (ruleaza && !departe) reda(i);
    anunta(i, ruleaza);
  }, [index, ruleaza, departe, reda, anunta]);

  // ce s-a ales pe alt aparat
  const comun = stare.radio;
  useEffect(() => {
    if (!comun || comun.de === eu.current) return;
    const i = POSTURI.findIndex((p) => p.id === comun.post);
    if (i < 0) return;
    setIndex(i);
    setEroare(null);
    if (!comun.ruleaza) taci();
    else if (peEcranulCasei() || aici.current) reda(i);
    else { setRuleaza(true); setSeIncarca(false); setDeparte(true); }
  }, [comun, reda, taci]);

  useEffect(() => { if (audio.current) audio.current.volume = volum / 100; }, [volum, ruleaza]);
  useEffect(() => () => { audio.current?.pause(); }, []);

  const valoare = useMemo<Radio>(() => ({
    post: POSTURI[index], index, ruleaza, departe, seIncarca, eroare, volum,
    porneste, opreste, schimba, seteazaVolum: (v) => setVolum(Math.max(0, Math.min(100, Math.round(v)))),
  }), [index, ruleaza, departe, seIncarca, eroare, volum, porneste, opreste, schimba]);

  return <Ctx.Provider value={valoare}>{children}</Ctx.Provider>;
}

export function useRadio(): Radio {
  const r = useContext(Ctx);
  if (!r) throw new Error('useRadio in afara RadioProvider');
  return r;
}
