'use client';

// Starea aplicatiei: conexiunea la backend (WebSocket) sau simulatorul incorporat,
// sesiunea (deblocare), remindere, persoane, jurnalul de acces si actiunile utilizatorului.
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { eAjutorDeschis, poateConfirmaAjutor, reducer, stareInitiala, type Mesaj } from './stare';
import { Simulator, type Scenariu } from './simulator';
import { adaugaIntrare, verificaLant } from './jurnal';
import { deSunat, zi } from './remindere';
import { conecteazaCuAmprenta } from './amprenta';
import { luminaDinComanda, marcheazaComutare, pauzaRamasa } from './lumini';
import { CATALOG, type Parte } from './chat';
import { notificaLocal, textAlerta, textChat, textReminder } from './notificari';
import { CAMERE, nevoieDeAsistenta, type AlegereAsistenta, type CameraId, type CheckIn, type Fereastra, type IntrareJurnal, type Locatar, type Reminder, type Sesiune, type StareCasa } from './tipuri';

// Sursa datelor (NEXT_PUBLIC_WS_URL, fixata la build):
//   nesetat     -> `npm run dev`: simulator | `npm run build` (pe Pi): WebSocket-ul backend-ului, /ws pe aceeasi adresa
//   "simulator" -> mereu simulatorul (demo fara Arduino si fara Pi)
//   "wss://..." -> alt backend
// La rulare: ?simulator in adresa sau apasare lunga pe logo (planul B) -> simulator.
// PANA LA LEGAREA DE BACKEND (plan 5.1): implicit simulatorul, si in build-ul pentru Pi.
// Dupa integrare: build cu NEXT_PUBLIC_WS_URL=auto (WebSocket /ws pe aceeasi adresa).
const WS_CONFIG = process.env.NEXT_PUBLIC_WS_URL || 'simulator';
const SIMULATOR = WS_CONFIG === 'simulator';
// API-ul backend-ului: aceeasi adresa, sub /api (backend-ul serveste si interfata, deci fara CORS)
const API_CONFIG = process.env.NEXT_PUBLIC_API_URL ?? '/api';

// Ecranul Pi-ului deschide pagina pe localhost si vorbeste direct cu backend-ul (localhost:8000).
// Pe telefon (https prin Tailscale) "localhost" ar fi chiar telefonul: acolo folosim adresa paginii,
// iar Tailscale trimite /api si /ws mai departe la backend (deploy/README.md).
const eLocalhost = (u: string) => /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(u);
/** ?telefon in adresa (tinut minte in fila): pe localhost, interfata se poarta ca pe telefon (test). */
function testTelefon(): boolean {
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.has('telefon')) sessionStorage.setItem('casa-telefon', '1');
    else if (q.has('kiosk')) sessionStorage.removeItem('casa-telefon'); // inapoi la ecranul casei in aceeasi fila
    return sessionStorage.getItem('casa-telefon') === '1';
  } catch { return false; }
}
// jurnalul ramane salvat pe Pi (criptat, cu lant de hash-uri); pagina arata ultimele JURNAL_LIMITA intrari
const JURNAL_LIMITA = 1000;
// doar pe ecranul casei: backend-ul refuza jurnalul de pe telefon (403), iar refuzurile repetate le noteaza santinela
const vedeJurnalul = (s: Sesiune) => peEcranulCasei() && (s.rol === 'admin' || (s.rol === 'locatar' && !s.accesRedus && !s.minor));

export const peEcranulCasei = () =>
  typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname) && !testTelefon();

export function adresaApi(): string {
  return eLocalhost(API_CONFIG) && !peEcranulCasei() ? '/api' : API_CONFIG;
}

function adresaWs(): string {
  if (WS_CONFIG !== 'auto' && !(eLocalhost(WS_CONFIG) && !peEcranulCasei())) return WS_CONFIG;
  const { protocol, host } = window.location;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/ws`;
}

// Luminile si releele pe care placa nu le are ('-' de la Arduino) le tine backend-ul, nu ecranul:
// asa telefoanele (prin Tailscale) si display-ul casei vad mereu aceeasi stare.
// Pe telefon si pentru conturile cu acces redus backend-ul trimite doar numele si camera:
// campurile lipsa primesc valori goale, ca paginile sa nu cada.
const locatarSigur = (x: Locatar): Locatar => ({ ...x, categorii: Array.isArray(x.categorii) ? x.categorii : [], fata: Boolean(x.fata) });
const BLOCARE_MS = 2 * 60_000;          // telefonul: se blocheaza dupa 2 minute fara atingere
const CASA_GOALA_MS = 15 * 60_000;      // ecranul casei: se deconecteaza doar daca nu e nimeni acasa atat
const REINNOIRE_MS = 10 * 60_000;       // ecranul casei: token nou inainte sa expire (15 min pe backend)

/** E cineva acasa: o persoana vazuta intr-o camera sau miscare (PIR) in ultimele `fereastraMs`. */
export function cinevaAcasa(s: StareCasa, acum: number, fereastraMs = CASA_GOALA_MS): boolean {
  if (Object.values(s.persoane).some((p) => p.camera)) return true;
  return CAMERE.some((c) => {
    const m = s.camere[c].ultimaMiscare;
    return m !== undefined && acum - m < fereastraMs;
  });
}

export type RezultatPin = 'ok' | 'gresit' | 'blocat' | 'indisponibil';

// Ora curenta (se schimba in fiecare secunda) sta in contextul ei, separat: asa, la fiecare secunda
// se redeseneaza doar componentele care chiar arata ora sau timpul scurs (useAcum), nu toata aplicatia.
const AcumCtx = createContext<number>(0);
/** Timpul curent (ms), actualizat in fiecare secunda. */
export const useAcum = () => useContext(AcumCtx);

// Mesajele de la senzori vin des (cateva pe secunda); le aplicam impreuna, o data la LOT_MS, ca
// interfata sa se redeseneze o data pentru toate. Restul (alerte, sonerie, recunoastere, chat...) imediat.
const LOT_MS = 300;
const IN_LOT = new Set<string | undefined>([undefined, 'citire', 'senzori', 'sistem', 'stare_camera', 'persoana']);

interface Context {
  stare: StareCasa;
  /** Testul "pana de curent" din prezentare (doar pe ecran): placa nu stie de el. */
  panaTest: boolean;
  sesiune: Sesiune | null;
  /** Modul simplu e pornit de aparatinator (setare a casei, pastrata pe backend). */
  modSimplu: boolean;
  /** Interfata simpla se vede efectiv: modul e pornit (sau asistenta automata) si nu e un admin conectat (adminul vede tot). */
  simplu: boolean;
  /** Ecranul casei: acasa au ramas doar persoane cu dizabilitati (toti ceilalti au plecat) ->
   *  modul de asistenta porneste singur. Lista = numele lor, pentru banda de sus; null = nu e cazul. */
  asistentaAuto: string[] | null;
  seteazaModSimplu: (activ: boolean) => Promise<boolean>;
  fereastra: Fereastra;
  deschide: (f: Fereastra) => void;
  deblocheaza: (pin: string) => Promise<RezultatPin>;
  /** Telefon: conectare cu amprenta (in locul PIN-ului). */
  deblocheazaCuAmprenta: () => Promise<{ rezultat: RezultatPin; mesaj?: string }>;
  blocheaza: () => void;
  comanda: (cmd: string) => Promise<boolean>;
  confirma: (id: number) => void;
  ajutor: () => void;
  /** Admin: muta camera video intr-o alta incapere (hol = usa; altfel urmarire si gest de ajutor). */
  mutaCamera: (camera: CameraId) => void;
  scenariu: (s: Scenariu) => void;
  planB: () => void;
  inchideSonerie: () => void;
  inchideRaport: () => void;
  inchideCartela: () => void;
  // camera de la usa (serviciul de viziune de pe Pi)
  deschideCameraUsa: () => void;
  scaneazaFata: (id: number, nume: string) => Promise<{ ok: boolean; mesaj: string }>;
  stergeFata: (id: number) => Promise<boolean>;
  // remindere / to-do
  remindere: Reminder[];
  sunaAcum: Reminder[];
  adaugaReminder: (r: Omit<Reminder, 'id' | 'facutLa' | 'amanatPana'>) => void;
  bifeaza: (id: string, facut: boolean) => void;
  amana: (id: string, minute: number) => void;
  stergeReminder: (id: string) => void;
  // persoane si jurnal
  locatari: Locatar[];
  /** null = adaugat; altfel mesajul de eroare (ex. PIN deja folosit). */
  adaugaLocatar: (l: Omit<Locatar, 'id'>) => Promise<string | null>;
  stergeLocatar: (id: number) => void;
  /** Modul de asistenta al unei persoane: da / nu / automat (null). De la 65 de ani ramane pornit. Intoarce eroarea, daca e. */
  seteazaAsistenta: (id: number, valoare: AlegereAsistenta) => Promise<string | null>;
  /** „Sunt bine” zilnic: cine are ora aleasa si daca a confirmat azi. */
  checkin: CheckIn[];
  /** Persoana apasa „Sunt bine”. */
  confirmaCheckin: (id: number) => void;
  /** Adminul alege ora (HH:MM) sau opreste (null). Intoarce eroarea, daca e. */
  seteazaCheckin: (id: number, ora: string | null) => Promise<string | null>;
  jurnal: IntrareJurnal[];
  // null = lant intact; numar = prima intrare compromisa; undefined = nu s-a putut verifica
  verificaJurnal: () => Promise<number | null | undefined>;
  /** Ia din nou jurnalul de pe Pi (pagina Jurnal il cere la deschidere si la cateva secunde). */
  incarcaJurnal: () => void;
  /** Dupa ce datele s-au deblocat (Administratie > parola de recuperare): ia din nou persoanele etc. */
  reincarcaDate: () => void;
  /** Chat: un raspuns rapid (id) sau text propriu. null = trimis; altfel mesajul de eroare. */
  trimiteMesaj: (corp: { id?: string; text?: string }, parte: Parte) => Promise<string | null>;
}

const Ctx = createContext<Context | null>(null);

export function useCasa() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCasa in afara <CasaProvider>');
  return c;
}

export async function cerere(metoda: 'GET' | 'POST', cale: string, corp?: unknown, token?: string) {
  try {
    const r = await fetch(`${adresaApi()}/${cale}`, {
      method: metoda,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: metoda === 'POST' ? JSON.stringify(corp ?? {}) : undefined,
    });
    return r.ok ? r.json().catch(() => ({})) : null;
  } catch {
    return null;
  }
}

// Datele demo ale simulatorului (in varianta finala vin de la backend, criptate acolo)
const LOCATARI_DEMO: Locatar[] = [
  { id: 3, nume: 'Ion', varsta: 78, rol: 'locatar', categorii: ['varstnic', 'mobilitate_redusa'], afectiuni: 'Hipertensiune', contact: 'Maria (fiica) – 0722 000 000', fata: true },
  { id: 1, nume: 'Maria', varsta: 45, rol: 'admin', categorii: [], contact: 'Andrei – 0733 000 000', fata: true },
];
const CONTURI_DEMO: Record<string, Sesiune> = {
  '123456': { rol: 'locatar', nume: 'Ion', id: 3, accesRedus: true },   // mobilitate redusa
  '000000': { rol: 'admin', nume: 'Maria', id: 1 },
  '111111': { rol: 'vizitator', nume: 'Vizitator' },
  '121212': { rol: 'locatar', nume: 'Andrei', id: 4, minor: true },   // 12 ani
};

function remindereDemo(): Reminder[] {
  const azi = zi(Date.now());
  const r = (id: string, text: string, ora: string | null, pentru: string, discret = false): Reminder =>
    ({ id, text, ora, data: azi, repetare: ora ? 'zilnic' : 'o_data', pentru, discret, facutLa: null, amanatPana: null });
  return [
    { ...r('d1', 'Masoara tensiunea', '08:00', 'Ion'), durata: 15 },
    r('d2', 'Pastila de tensiune', '20:00', 'Ion', true),
    { ...r('d3', 'Plimbare scurta', '17:00', 'Ion'), durata: 60, alarma: false },
    r('d4', 'Cumpara paine', null, 'Maria'),
  ];
}

const idNou = () => Math.random().toString(36).slice(2, 10);

export function CasaProvider({ children }: { children: ReactNode }) {
  const [stareBruta, dispatch] = useReducer(reducer, undefined, stareInitiala);
  const [panaDemo, setPanaDemo] = useState(false);   // testul "pana de curent" in modul live (doar ecranul)
  const stare = useMemo(
    () => (panaDemo ? { ...stareBruta, sistem: { ...stareBruta.sistem, curent: false } } : stareBruta),
    [stareBruta, panaDemo],
  );
  const brutaRef = useRef(stareBruta);
  brutaRef.current = stareBruta;
  const panaRef = useRef(panaDemo);
  panaRef.current = panaDemo;
  const [acum, setAcum] = useState(() => Date.now());
  const [sesiune, setSesiune] = useState<Sesiune | null>(null); // DOAR in memorie
  // pe telefon (prin Tailscale) backend-ul cere token si pe WebSocket: ne conectam dupa PIN
  const tokenWs = peEcranulCasei() ? null : sesiune?.token ?? null;
  const [fereastra, deschide] = useState<Fereastra>(null);
  const [simulat, setSimulat] = useState(SIMULATOR);
  const [modSimplu, setModSimplu] = useState(false);   // live: citit de la backend; simulator: ?simplu in adresa
  const [remindere, setRemindere] = useState<Reminder[]>(() => (SIMULATOR ? remindereDemo() : []));
  const [checkin, setCheckin] = useState<CheckIn[]>([]);
  const [reincarcari, setReincarcari] = useState(0);   // +1 = cere din nou remindere, persoane, jurnal
  const [locatari, setLocatari] = useState<Locatar[]>(() => (SIMULATOR ? LOCATARI_DEMO : []));

  // Modul de asistenta automat (doar pe ecranul casei): camerele si senzorii de la usi stiu cine e in ce
  // camera; daca toti cei prezenti au dizabilitati (locatarii fara dizabilitati au plecat), interfata
  // trece singura pe modul simplu. „Au dizabilitati” inseamna aici nevoie de asistenta: varsta de 65+ de ani,
  // o dizabilitate (care poate incurca telefonul sau cartela RFID) sau alegerea adminului. Vine din mesajul
  // `persoana` (asistenta) sau, in simulator, din profilul persoanei.
  const [ecranCasa, setEcranCasa] = useState(false);
  useEffect(() => setEcranCasa(peEcranulCasei()), []);
  const asistentaAuto = useMemo(() => {
    if (!ecranCasa) return null;
    const prezenti = Object.values(stareBruta.persoane).filter((p) => p.camera);
    const redus = (id: number, r?: boolean) => {
      if (r !== undefined) return r;
      const l = locatari.find((x) => x.id === id);
      return l ? l.asistenta ?? nevoieDeAsistenta(l) : undefined;
    };
    return prezenti.length > 0 && prezenti.every((p) => redus(p.id, p.redus) === true) ? prezenti.map((p) => p.nume) : null;
  }, [ecranCasa, stareBruta.persoane, locatari]);
  const simplu = (modSimplu || asistentaAuto !== null) && sesiune?.rol !== 'admin';
  // Cand porneste asistenta automata, sesiunea de pe ecran a cuiva care a plecat (de obicei adminul,
  // care altfel vede tot) se inchide: pe ecran ramane interfata simpla, pentru cine e acasa.
  const cheieAsistenta = asistentaAuto?.join('|') ?? '';
  useEffect(() => {
    if (!asistentaAuto || !sesiune) return;
    if (!asistentaAuto.includes(sesiune.nume)) setSesiune(null);
    // doar cand se schimba cine a ramas acasa (nu la fiecare deblocare: Maria se poate conecta din nou)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cheieAsistenta]);
  const [jurnal, setJurnal] = useState<IntrareJurnal[]>([]);
  const sim = useRef<Simulator | null>(null);
  const sesRef = useRef(sesiune);
  sesRef.current = sesiune;
  const live = !simulat;

  const lot = useRef<{ m: Mesaj; acum: number }[]>([]);
  const lotTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const golesteLot = useCallback(() => {
    clearTimeout(lotTimer.current);
    lotTimer.current = undefined;
    const l = lot.current;
    lot.current = [];
    if (l.length) dispatch({ tip: 'mesaje', lista: l });
  }, []);
  const primeste = useCallback((m: Mesaj) => {
    // reminderele s-au schimbat (adaugate de pe un telefon): cerem lista din nou (cu PIN-ul acestui ecran)
    if (m.tip === 'remindere') { setReincarcari((n) => n + 1); return; }
    // „Sunt bine” zilnic confirmat (de pe un alt ecran sau cu vocea)
    if (m.tip === 'checkin') {
      setCheckin((v) => v.map((c) => (c.locatar_id === Number(m.id) ? { ...c, confirmat_azi: true } : c)));
      return;
    }
    // simulator: notificarile pe telefon le face chiar pagina (live le trimite Pi-ul, prin Web Push)
    if (sim.current) {
      if (m.tip === 'alerta' && !m.confirmata) {
        const n = textAlerta({ id: Number(m.id), regula: String(m.regula ?? ''), nivel: m.nivel as 'urgenta', camera: (m.camera ?? null) as CameraId | null });
        if (n) void notificaLocal(n);
      } else if (m.tip === 'mesaj_chat' && m.nume !== sesRef.current?.nume) {
        void notificaLocal(textChat(typeof m.nume === 'string' && m.nume ? m.nume : m.de === 'persoana' ? 'persoana din casa' : 'familie'));
      }
    }
    lot.current.push({ m, acum: Date.now() });   // fiecare mesaj cu ora la care a sosit
    if (!IN_LOT.has(m.tip)) golesteLot();        // urgent: impreuna cu ce astepta inainte (ordinea ramane)
    else if (lotTimer.current === undefined) lotTimer.current = setTimeout(golesteLot, LOT_MS);
  }, [golesteLot]);
  useEffect(() => () => clearTimeout(lotTimer.current), []);

  // jurnalul de acces: in simulator il tinem local (lant de hash-uri); live il tine backend-ul
  // (o coada de promisiuni: hash-ul e asincron, iar ordinea intrarilor trebuie pastrata)
  const lantRef = useRef<IntrareJurnal[]>([]);
  const coada = useRef(Promise.resolve());
  const scrieJurnal = useCallback((ce: string, rezultat: IntrareJurnal['rezultat'] = 'permis', cine?: string) => {
    if (!sim.current) return;
    const autor = cine ?? sesRef.current?.nume ?? 'neautentificat';
    coada.current = coada.current.then(async () => {
      const e = await adaugaIntrare(lantRef.current, autor, ce, rezultat);
      lantRef.current = [...lantRef.current, e];
      setJurnal(lantRef.current);
    }).catch((err) => console.error('jurnal: intrarea nu a putut fi scrisa', err)); // coada nu ramane blocata
  }, []);

  // Camera de la usa: serviciul de viziune de pe Pi, prin puntea serverului interfetei (/viziune/*).
  // Merge doar pe ecranul Pi-ului; pe laptop / telefon rutele lipsesc sau raspund 403.
  const actualizeazaViziune = useCallback(async () => {
    try {
      const [st, fe] = await Promise.all([fetch('/viziune/stare'), fetch('/viziune/fete')]);
      if (!st.ok) throw new Error('fara viziune');
      const s = await st.json();
      const f = fe.ok ? await fe.json() : { ids: [] };
      dispatch({ tip: 'viziune', v: { disponibil: true, model: s.model, functioneaza: s.functioneaza, ids: f.ids ?? [] } });
      return true;
    } catch {
      dispatch({ tip: 'viziune', v: { disponibil: false, ids: [] } });
      return false;
    }
  }, []);

  useEffect(() => {
    let es: EventSource | null = null;
    let oprit = false;
    const verifica = async () => {
      const ok = await actualizeazaViziune();
      if (ok && !es && !oprit) {
        es = new EventSource('/viziune/evenimente');
        es.onmessage = (e) => { try { primeste(JSON.parse(e.data)); } catch { /* ignorat */ } };
        es.onerror = () => { es?.close(); es = null; };   // se reconecteaza la urmatoarea verificare
      }
    };
    void verifica();
    const t = setInterval(verifica, 15_000);
    return () => { oprit = true; clearInterval(t); es?.close(); };
  }, [actualizeazaViziune, primeste]);

  // ?simulator in adresa: demo chiar si pe build-ul pentru Pi
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.has('simulator')) setSimulat(true);
    if (p.has('simplu')) setModSimplu(true);   // doar pentru dezvoltare / simulator
  }, []);

  // live: modul simplu e setarea casei (o schimba aparatinatorul); ecranul o reciteste des
  useEffect(() => {
    if (simulat) return;
    let oprit = false;
    const citeste = async () => {
      const r = await cerere('GET', 'setari/mod', undefined, sesRef.current?.token);
      if (!oprit && r && typeof r.mod_simplu === 'boolean') setModSimplu(r.mod_simplu);
    };
    void citeste();
    const t = setInterval(citeste, 15_000);
    return () => { oprit = true; clearInterval(t); };
  }, [simulat, sesiune]);

  useEffect(() => {
    const t = setInterval(() => setAcum(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // sursa datelor: simulator sau WebSocket cu reconectare automata
  useEffect(() => {
    if (simulat) {
      const s = new Simulator(primeste);
      sim.current = s;
      // trecut pe simulator la rulare (planul B): datele demo, daca nu exista altele
      setLocatari((l) => (l.length ? l : LOCATARI_DEMO));
      setRemindere((r) => (r.length ? r : remindereDemo()));
      dispatch({ tip: 'conectat', conectat: true, sursa: 'simulator' });
      s.porneste();
      const test = new URLSearchParams(window.location.search).get('test');
      if (test) setTimeout(() => s.ruleaza(test as Scenariu), 300);
      return () => { s.opreste(); sim.current = null; };
    }
    let ws: WebSocket | null = null;
    let oprit = false;
    let pauza = 500;
    let timer: ReturnType<typeof setTimeout>;
    const ecran = peEcranulCasei();
    if (!ecran && !tokenWs) {   // telefon, inca blocat: datele casei vin dupa PIN
      dispatch({ tip: 'conectat', conectat: false, sursa: 'live' });
      return;
    }
    const conecteaza = () => {
      try {
        ws = new WebSocket(adresaWs() + (tokenWs ? `?token=${encodeURIComponent(tokenWs)}` : ''));
      } catch {   // adresa refuzata de browser: reincercam, fara sa cada pagina
        dispatch({ tip: 'conectat', conectat: false, sursa: 'live' });
        timer = setTimeout(conecteaza, (pauza = Math.min(pauza * 2, 10_000)));
        return;
      }
      ws.onopen = () => { pauza = 500; dispatch({ tip: 'conectat', conectat: true, sursa: 'live' }); };
      ws.onmessage = (e) => {
        try {
          const d = JSON.parse(String(e.data));
          (Array.isArray(d) ? d : [d]).forEach(primeste);
        } catch { /* mesaj invalid: ignorat */ }
      };
      ws.onclose = () => {
        // conexiune inchisa de noi (ex. trecere pe simulator): nu raportam "deconectat"
        if (oprit) return;
        dispatch({ tip: 'conectat', conectat: false, sursa: 'live' });
        timer = setTimeout(conecteaza, (pauza = Math.min(pauza * 2, 10_000)));
      };
    };
    conecteaza();
    return () => {
      oprit = true;
      clearTimeout(timer);
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.close(); }
    };
  }, [simulat, primeste, tokenWs]);

  // live: dupa deblocare luam remindere, persoane si jurnal de la backend (reincarcari: mai sus)
  useEffect(() => {
    if (!live) return;
    // modul simplu: ecranul casei vede remindere fara PIN (backend-ul le da doar lui)
    const faraPin = simplu && peEcranulCasei();
    if (!sesiune?.token && !faraPin) return;
    const incarcaRemindere = () => cerere('GET', 'remindere', undefined, sesiune?.token).then((r) => Array.isArray(r) && setRemindere(r));
    void incarcaRemindere();
    const t = faraPin ? setInterval(incarcaRemindere, 30_000) : undefined;
    if (sesiune?.token) {
      void cerere('GET', 'locatari', undefined, sesiune.token).then((r) => Array.isArray(r) && setLocatari(r.map(locatarSigur)));
      if (vedeJurnalul(sesiune)) void cerere('GET', `jurnal?limita=${JURNAL_LIMITA}`, undefined, sesiune.token).then((r) => Array.isArray(r) && setJurnal(r));
    }
    return () => clearInterval(t);
  }, [live, sesiune, reincarcari, simplu]);

  // „Sunt bine” zilnic: lista se cere din nou la un minut (ecranul casei o vede si fara PIN)
  useEffect(() => {
    if (!live) return;
    const ia = () => cerere('GET', 'checkin', undefined, sesiune?.token).then((r) => Array.isArray(r) && setCheckin(r));
    void ia();
    const t = setInterval(ia, 60_000);
    return () => clearInterval(t);
  }, [live, sesiune?.token, reincarcari]);

  // TELEFONUL: blocare automata dupa 2 minute fara atingere.
  // ECRANUL CASEI: nu se blocheaza cat e cineva acasa (dupa 2 minute intra in repaus, components/Repaus.tsx);
  // se deconecteaza doar dupa CASA_GOALA_MS fara nicio persoana vazuta, fara miscare si fara atingere.
  const ultimaPrezenta = useRef(Date.now());
  useEffect(() => {
    if (cinevaAcasa(stare, acum)) ultimaPrezenta.current = Date.now();
  }, [stare, acum]);
  useEffect(() => {
    if (!sesiune || !peEcranulCasei()) return;
    ultimaPrezenta.current = Date.now();
    const atins = () => { ultimaPrezenta.current = Date.now(); };
    const t = setInterval(() => {
      if (Date.now() - ultimaPrezenta.current > CASA_GOALA_MS) setSesiune(null);
    }, 30_000);
    window.addEventListener('pointerdown', atins);
    window.addEventListener('keydown', atins);
    return () => { clearInterval(t); window.removeEventListener('pointerdown', atins); window.removeEventListener('keydown', atins); };
  }, [Boolean(sesiune), sesiune?.id, sesiune?.nume]);   // nu si la reinnoirea tokenului: altfel s-ar reseta numaratoarea

  // ecranul casei: tokenul (15 min) se reinnoieste cat timp sesiunea e deschisa
  const token = sesiune?.token;
  useEffect(() => {
    if (!token || !peEcranulCasei()) return;
    const t = setInterval(async () => {
      try {
        const r = await fetch(`${adresaApi()}/auth/reinnoieste`, { method: 'POST', headers: { Authorization: `Bearer ${sesRef.current?.token ?? ''}` } });
        if (r.status === 401 || r.status === 403) { setSesiune(null); return; }   // cont sters / rol schimbat
        const d = r.ok ? await r.json() : null;
        if (d?.token) setSesiune((s) => (s ? { ...s, token: String(d.token) } : s));
      } catch { /* backend-ul nu raspunde: incercam la urmatorul pas */ }
    }, REINNOIRE_MS);
    return () => clearInterval(t);
  }, [token === undefined]);   // un singur temporizator pe sesiune, nu unul nou la fiecare token

  useEffect(() => {
    if (!sesiune || peEcranulCasei()) return;
    let t = setTimeout(() => setSesiune(null), BLOCARE_MS);
    const activ = () => { clearTimeout(t); t = setTimeout(() => setSesiune(null), BLOCARE_MS); };
    window.addEventListener('pointerdown', activ);
    window.addEventListener('keydown', activ);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', activ); window.removeEventListener('keydown', activ); };
  }, [sesiune]);

  // la blocare, live: datele sensibile se sterg din memoria paginii
  useEffect(() => {
    if (sesiune || !live) return;
    setLocatari([]);
    setJurnal([]);
  }, [sesiune, live]);

  const deblocheaza = useCallback(async (pin: string) => {
    if (sim.current) {
      const s = CONTURI_DEMO[pin] ?? null;
      setSesiune(s);
      scrieJurnal('Deblocare cu PIN', s ? 'permis' : 'refuzat', s?.nume ?? 'necunoscut');
      return s ? 'ok' : 'gresit';
    }
    try {
      const r = await fetch(`${adresaApi()}/auth/pin`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }),
      });
      if (r.status === 401) return 'gresit';
      if (r.status === 423 || r.status === 429 || r.status === 403) return 'blocat';   // 403: adresa blocata de santinela
      if (!r.ok) return 'indisponibil';          // ex. 404: backend-ul nu are inca ruta
      const d = await r.json();
      if (!d?.token) return 'indisponibil';
      setSesiune({ rol: d.rol, nume: d.nume, id: d.id, token: d.token, accesRedus: d.acces_redus === true, minor: d.minor === true });
      return 'ok';
    } catch {
      return 'indisponibil';                     // backend-ul nu raspunde
    }
  }, [scrieJurnal]);

  const deblocheazaCuAmprenta = useCallback(async () => {
    const r = await conecteazaCuAmprenta();
    if (!r.ok) return { rezultat: (r.blocat ? 'blocat' : 'gresit') as RezultatPin, mesaj: r.mesaj };
    setSesiune({ rol: r.rol as Sesiune['rol'], nume: r.nume, id: r.id ?? undefined, token: r.token, accesRedus: r.accesRedus, minor: r.minor });
    return { rezultat: 'ok' as RezultatPin };
  }, []);

  // orice lumina care si-a schimbat starea (de pe orice ecran) porneste pauza de comutare (lib/lumini.ts)
  const luminiAnterioare = useRef<string | null>(null);
  useEffect(() => {
    const acum = stareBruta.sistem.lumini + stareBruta.sistem.relee[1];
    const vechi = luminiAnterioare.current;
    luminiAnterioare.current = acum;
    if (vechi === null) return;
    CAMERE.forEach((c, i) => { if (vechi[i] !== acum[i]) marcheazaComutare(c); });
    if (vechi[CAMERE.length] !== acum[CAMERE.length]) marcheazaComutare('toata');
  }, [stareBruta.sistem.lumini, stareBruta.sistem.relee]);

  const comanda = useCallback(async (cmd: string) => {
    // aceeasi lumina, comutata adineauri: nu trimitem (butonul arata secundele ramase)
    const lumina = luminaDinComanda(cmd);
    if (lumina) {
      if (pauzaRamasa(lumina) > 0) return false;
      marcheazaComutare(lumina);
    }
    if (sim.current) {
      sim.current.comanda(cmd);
      scrieJurnal(cmd === 'USA:DESCHIDE' ? 'Usa deschisa' : `Comanda ${cmd}`);
      return true;
    }
    // live: totul prin backend (montat -> Arduino, nemontat -> starea tinuta de backend),
    // iar starea noua vine inapoi pe WebSocket la toate ecranele
    if (panaRef.current && cmd.startsWith('LUMINA:')) return false;
    return Boolean(await cerere('POST', 'comenzi', { comanda: cmd }, sesRef.current?.token));
  }, [scrieJurnal]);

  const confirma = useCallback((id: number) => {
    // cererea de ajutor: doar alt locatar (in live o refuza si backend-ul, cu 403)
    const a = brutaRef.current.alerte.find((x) => x.id === id);
    if (a && eAjutorDeschis(a) && !poateConfirmaAjutor(sesRef.current, a)) return;
    if (sim.current) { sim.current.confirma(id); scrieJurnal(`Alerta ${id} confirmata`); }
    else void cerere('POST', `alerte/${id}/confirma`, {}, sesRef.current?.token);
  }, [scrieJurnal]);

  const trimiteMesaj = useCallback(async (corp: { id?: string; text?: string }, parte: Parte): Promise<string | null> => {
    if (sim.current) {
      const text = corp.text ?? CATALOG[parte].find((r) => r.id === corp.id)?.text ?? '';
      primeste({ tip: 'mesaj_chat', nr: Date.now(), de: parte, id: corp.id ?? 'liber', text, nume: sesRef.current?.nume ?? null, timp: Date.now() / 1000 });
      if ((corp.id === 'ajutor' || corp.id === 'doare') && !brutaRef.current.alerte.some(eAjutorDeschis)) sim.current.ajutor();
      return null;
    }
    try {
      const tok = sesRef.current?.token;
      const r = await fetch(`${adresaApi()}/mesaje`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
        body: JSON.stringify(corp),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return String(d?.detail ?? `Eroare ${r.status}`);
      if (d?.mesaj) primeste(d.mesaj);   // si daca WebSocket-ul e cazut, mesajul apare
      return null;
    } catch {
      return 'Sistemul nu raspunde.';
    }
  }, [primeste]);

  const ajutor = useCallback(() => {
    if (brutaRef.current.alerte.some(eAjutorDeschis)) return;   // ajutorul e deja chemat: fara cereri noi
    if (sim.current) { sim.current.ajutor(); scrieJurnal('SOS / cerere de ajutor'); }
    else void cerere('POST', 'ajutor', {}, sesRef.current?.token); // merge fara PIN
  }, [scrieJurnal]);

  const mutaCamera = useCallback((camera: CameraId) => {
    if (sim.current || !live) primeste({ tip: 'camera_locatie', camera });          // simulator: doar pe ecran
    else void cerere('POST', 'camera/locatie', { camera }, sesRef.current?.token)
      .then((r) => r && typeof r.camera === 'string' && primeste({ tip: 'camera_locatie', camera: r.camera }));
  }, [live, primeste]);

  // ------------------------------------------------ remindere
  const salveaza = useCallback((lista: Reminder[]) => {
    if (!sim.current) void cerere('POST', 'remindere', lista, sesRef.current?.token);
  }, []);
  const modifica = useCallback((f: (l: Reminder[]) => Reminder[]) => {
    setRemindere((l) => { const n = f(l); salveaza(n); return n; });
  }, [salveaza]);

  // aceeasi lista (aceeasi referinta) cat timp nu se schimba ce suna: fara redesenari in fiecare secunda
  const sunaRef = useRef<Reminder[]>([]);
  const sunaAcum = useMemo(() => {
    const n = deSunat(remindere, acum);
    const v = sunaRef.current;
    if (n.length === v.length && n.every((r, i) => r === v[i])) return v;
    return (sunaRef.current = n);
  }, [remindere, acum]);
  // simulator: reminderul care tocmai a inceput sa sune -> notificare (o data pe zi pentru fiecare)
  const notificateRef = useRef(new Set<string>());
  useEffect(() => {
    if (!sim.current) return;
    for (const r of sunaAcum) {
      const cheie = `${r.id}|${zi(Date.now())}`;
      if (notificateRef.current.has(cheie)) continue;
      notificateRef.current.add(cheie);
      void notificaLocal(textReminder(r));
    }
  }, [sunaAcum]);

  const incarcaJurnal = useCallback(() => {
    const s = sesRef.current;
    if (sim.current || !s?.token || !vedeJurnalul(s)) return;
    void cerere('GET', `jurnal?limita=${JURNAL_LIMITA}`, undefined, s.token).then((r) => Array.isArray(r) && setJurnal(r));
  }, []);

  const valoare = useMemo<Context>(() => ({
    stare, panaTest: panaDemo, sesiune, modSimplu, simplu, asistentaAuto, fereastra, deschide, deblocheaza, deblocheazaCuAmprenta, comanda, confirma, ajutor, mutaCamera,
    // live: lantul il verifica backend-ul (are formula lui de hash); simulator: local
    verificaJurnal: async () => {
      if (sim.current) return verificaLant(lantRef.current);
      const r = await cerere('GET', 'jurnal-acces?limita=1', undefined, sesRef.current?.token);
      if (!r || typeof r.lant_valid !== 'boolean') return undefined;
      return r.lant_valid ? null : Number(r.prima_intrare_compromisa);
    },
    incarcaJurnal,
    blocheaza: () => setSesiune(null),
    seteazaModSimplu: async (activ) => {
      if (sim.current) { setModSimplu(activ); return true; }
      const r = await cerere('POST', 'setari/mod', { mod_simplu: activ }, sesRef.current?.token);
      if (r && typeof r.mod_simplu === 'boolean') { setModSimplu(r.mod_simplu); return true; }
      return false;
    },
    scenariu: (s) => {
      if (s === 'reminder') {
        const d = new Date();
        const ora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        modifica((l) => [...l, { id: idNou(), text: 'Pastila de tensiune', ora, data: zi(Date.now()), repetare: 'o_data', pentru: 'Ion', discret: false, facutLa: null, amanatPana: null }]);
        return;
      }
      if ((s === 'usa' || (s === 'sonerie' && live)) && stare.viziune.disponibil) {
        // camera reala: simulam doar senzorul de prezenta / soneria (placeholdere pe Arduino)
        if (s === 'sonerie') primeste({ tip: 'sonerie', identificat: null });
        void fetch('/viziune/prezenta', { method: 'POST' });
        return;
      }
      if (!live) { sim.current?.ruleaza(s); return; }
      // live (prezentare): placa reala ramane neatinsa
      if (s === 'curent') {
        // placa simuleaza pana (bateria scade, Pi-ul se opreste la 55%); a doua apasare o opreste.
        // Fara simulare pe placa: doar pe ecran, 30 s.
        const porneste = brutaRef.current.sistem.curent;
        try { sessionStorage.removeItem('standby-pauza'); } catch { /* */ }
        void cerere('POST', 'demo/scenariu', { nume: porneste ? 'pana' : 'pana_stop' }, peEcranulCasei() ? undefined : sesRef.current?.token)
          .then((r) => {
            if (r || !porneste) return;
            setPanaDemo(true);
            setTimeout(() => setPanaDemo(false), 30_000);
          });
      } else if (s === 'cartela') {
        primeste({ tip: 'cartela', rezultat: 'permis', nume: 'Ion' });
      } else {
        // camerele simulate de backend joaca scenariul -> alertele vin de la motorul real
        const nume = ({ gaz: 'gaz', cadere: 'cadere', senzor: 'senzor', complet: 'demo', profile: 'profile' } as Record<string, string>)[s];
        if (nume) void cerere('POST', 'demo/scenariu', { nume }, peEcranulCasei() ? undefined : sesRef.current?.token);
      }
    },
    planB: () => { setSimulat(true); setTimeout(() => sim.current?.ruleaza('complet'), 500); },
    inchideSonerie: () => dispatch({ tip: 'inchide_sonerie' }),
    inchideRaport: () => dispatch({ tip: 'inchide_raport' }),
    inchideCartela: () => dispatch({ tip: 'inchide_cartela' }),
    deschideCameraUsa: () => dispatch({ tip: 'camera_usa', acum: Date.now() }),
    scaneazaFata: async (id, nume) => {
      try {
        const r = await fetch('/viziune/inrolare', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, nume, consimtamant: true }),
        });
        const d = await r.json().catch(() => ({}));
        await actualizeazaViziune();
        if (r.ok) {
          scrieJurnal(`Fata scanata: ${nume}`);
          return { ok: true, mesaj: `Fata lui ${nume} a fost salvata (${d.poze_folosite ?? 8} cadre), criptat, doar pe Raspberry Pi.` };
        }
        return { ok: false, mesaj: String(d.detail ?? 'Scanarea nu a reusit.') };
      } catch {
        return { ok: false, mesaj: 'Camera de la usa nu raspunde (merge doar pe ecranul casei).' };
      }
    },
    stergeFata: async (id) => {
      const r = await fetch(`/viziune/sterge/${id}`, { method: 'POST' }).catch(() => null);
      await actualizeazaViziune();
      if (r?.ok) scrieJurnal(`Fata stearsa: persoana ${id}`);
      return Boolean(r?.ok);
    },
    remindere, sunaAcum,
    adaugaReminder: (r) => modifica((l) => [...l, { ...r, id: idNou(), facutLa: null, amanatPana: null }]),
    bifeaza: (id, facut) => modifica((l) => l.map((r) => (r.id === id ? { ...r, facutLa: facut ? Date.now() : null, amanatPana: null } : r))),
    amana: (id, minute) => modifica((l) => l.map((r) => (r.id === id ? { ...r, amanatPana: Date.now() + minute * 60_000 } : r))),
    stergeReminder: (id) => modifica((l) => l.filter((r) => r.id !== id)),
    locatari,
    adaugaLocatar: async (l) => {
      const { pin: _pin, ...restul } = l;   // PIN-ul nu ramane in memoria interfetei
      const fara = { ...restul, asistenta: nevoieDeAsistenta(restul) };
      if (sim.current) {
        setLocatari((v) => [...v, { ...fara, id: Math.max(0, ...v.map((x) => x.id)) + 1 }]);
        scrieJurnal(`Persoana adaugata: ${l.nume}`);
        return null;
      }
      try {
        const r = await fetch(`${adresaApi()}/locatari`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sesRef.current?.token ?? ''}` },
          body: JSON.stringify({ ...l, asistenta: l.asistenta_aleasa ?? null }),   // null = automat; la 65+ ani porneste oricum
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) return String(d.detail ?? `Eroare ${r.status}`);
        setLocatari((v) => [...v, { ...fara, id: Number(d.id ?? Math.max(0, ...v.map((x) => x.id)) + 1) }]);
        return null;
      } catch {
        return 'Sistemul nu raspunde.';
      }
    },
    checkin,
    confirmaCheckin: (id) => {
      setCheckin((v) => v.map((c) => (c.locatar_id === id ? { ...c, confirmat_azi: true } : c)));
      if (!sim.current) void cerere('POST', `checkin/${id}`, undefined, sesRef.current?.token);
    },
    seteazaCheckin: async (id, ora) => {
      const aplica = () => setCheckin((v) => {
        const fara = v.filter((c) => c.locatar_id !== id);
        return ora ? [...fara, { locatar_id: id, ora, confirmat_azi: false }] : fara;
      });
      if (sim.current) { aplica(); return null; }
      const r = await cerere('POST', `locatari/${id}/checkin`, { ora }, sesRef.current?.token);
      if (!r) return 'Nu s-a putut schimba: doar adminul, de pe ecranul casei.';
      aplica();
      return null;
    },
    seteazaAsistenta: async (id, valoare) => {
      const aplica = (efectiv?: boolean) => setLocatari((v) => v.map((x) => {
        if (x.id !== id) return x;
        const nou = { ...x, asistenta_aleasa: valoare };
        return { ...nou, asistenta: efectiv ?? nevoieDeAsistenta(nou) };
      }));
      if (sim.current) {
        aplica();
        scrieJurnal(`Mod asistenta ${valoare === null ? 'automat' : valoare ? 'pornit' : 'oprit'}: persoana ${id}`);
        return null;
      }
      const r = await cerere('POST', `locatari/${id}/asistenta`, { valoare }, sesRef.current?.token);
      if (!r) return 'Nu s-a putut schimba: doar adminul, de pe ecranul casei.';
      aplica(typeof r.asistenta === 'boolean' ? r.asistenta : undefined);
      return null;
    },
    stergeLocatar: (id) => {
      setLocatari((v) => v.filter((x) => x.id !== id));
      // dreptul de a fi uitat: si fata (embedding-ul criptat de pe Pi)
      if (stare.viziune.disponibil) void fetch(`/viziune/sterge/${id}`, { method: 'POST' }).then(() => actualizeazaViziune());
      if (sim.current) scrieJurnal(`Date sterse (dreptul de a fi uitat): persoana ${id}`);
      else void cerere('POST', `locatari/${id}/sterge`, {}, sesRef.current?.token);
    },
    jurnal,
    reincarcaDate: () => setReincarcari((n) => n + 1),
    trimiteMesaj,
  }), [stare, panaDemo, sesiune, modSimplu, simplu, asistentaAuto, fereastra, deblocheaza, deblocheazaCuAmprenta, comanda, confirma, ajutor, mutaCamera, remindere, sunaAcum, modifica, locatari, jurnal, incarcaJurnal, scrieJurnal, actualizeazaViziune, live, primeste, trimiteMesaj]);

  return (
    <AcumCtx.Provider value={acum}>
      <Ctx.Provider value={valoare}>{children}</Ctx.Provider>
    </AcumCtx.Provider>
  );
}
