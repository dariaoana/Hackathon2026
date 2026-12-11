// Reducer-ul starii casei: transforma fiecare mesaj de pe WebSocket in starea afisata.
import { mesajChat } from './chat';
import { CAMERE, type Alerta, type CameraId, type Culoare, type Sesiune, type StareCamera, type StareCasa, type Viziune } from './tipuri';

export const FARA_DATE_MS = 10_000;     // o camera fara date 10 s devine gri
const ISTORIC_MS = 60 * 60_000;         // graficul: ultima ora
const ISTORIC_PAS_MS = 30_000;          // un punct la 30 s (120 de puncte)

export type Mesaj = Record<string, unknown> & { tip?: string };

export type Actiune =
  | { tip: 'mesaj'; m: Mesaj; acum: number }
  | { tip: 'mesaje'; lista: { m: Mesaj; acum: number }[] }   // mai multe deodata (lib/casa.tsx)
  | { tip: 'conectat'; conectat: boolean; sursa: 'live' | 'simulator' }
  | { tip: 'inchide_sonerie' }
  | { tip: 'camera_usa'; acum: number }
  | { tip: 'viziune'; v: Viziune }
  | { tip: 'inchide_raport' }
  | { tip: 'inchide_cartela' };

const esteCamera = (c: unknown): c is CameraId => typeof c === 'string' && (CAMERE as readonly string[]).includes(c);
const nr = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function cameraGoala(id: CameraId): StareCamera {
  return { id, culoareMotor: 'verde', scor: 0, istoric: [] };
}

export function stareInitiala(): StareCasa {
  const camere = Object.fromEntries(CAMERE.map((c) => [c, cameraGoala(c)])) as Record<CameraId, StareCamera>;
  return {
    camere,
    alerte: [],
    istoric: [],
    persoane: {},
    treceri: [],
    sistem: { curent: true, baterie: -1, mod: 'normal', relee: '-----', lumini: '-----', alarma: '' },
    conectat: false,
    sursa: 'simulator',
    cameraLocatie: 'hol',
    sonerie: null,
    radio: null,
    chat: [],
    viziune: { disponibil: false, ids: [] },
    raportCurent: null,
    cartela: null,
  };
}

/** Culoarea afisata: datele vechi si senzorii defecti au prioritate (gri). */
export function culoareCamera(c: StareCamera, acum: number): Culoare {
  if (!c.actualizat || acum - c.actualizat > FARA_DATE_MS) return 'gri';
  if (c.alarma) return 'rosu';
  if (c.eroare) return 'gri';
  return c.culoareMotor;
}

function citire(s: StareCasa, m: Mesaj, acum: number): StareCasa {
  const id = m.camera;
  if (!esteCamera(id)) return s;
  const v = s.camere[id];
  const n: StareCamera = {
    ...v,
    t: nr(m.t) ?? (m.economie ? v.t : undefined),
    h: nr(m.h) ?? (m.economie ? v.h : undefined),
    gaz: nr(m.gaz), co: nr(m.co), aer: nr(m.aer),
    flacara: nr(m.flacara), apa: nr(m.apa), pat: nr(m.pat),
    alarma: m.alarma === 1,
    eroare: typeof m.eroare === 'string' && m.eroare ? m.eroare : Array.isArray(m.eroare) ? m.eroare.join(',') : undefined,
    economie: m.economie === 1,
    ultimaMiscare: m.pir === 1 ? acum : v.ultimaMiscare,
    usa: m.usa === 1 ? true : m.usa === 0 ? false : v.usa,
    actualizat: acum,
  };
  // istoric pentru grafic: un punct la 30 s
  const ultim = v.istoric[v.istoric.length - 1];
  if (!ultim || acum - ultim.t >= ISTORIC_PAS_MS) {
    n.istoric = [...v.istoric.filter((p) => acum - p.t < ISTORIC_MS), { t: acum, temp: n.t, h: n.h, gaz: n.gaz, co: n.co, aer: n.aer }];
  }
  let sistem = s.sistem;
  if (m.curent === 0 || m.curent === 1) sistem = { ...sistem, curent: m.curent === 1 };
  return { ...s, sistem, camere: { ...s.camere, [id]: n } };
}

function alerta(m: Mesaj): Alerta {
  return {
    id: Number(m.id),
    regula: String(m.regula ?? ''),
    nivel: (m.nivel as Alerta['nivel']) ?? 'info',
    camera: esteCamera(m.camera) ? m.camera : null,
    mesaj: String(m.mesaj ?? ''),
    timp: Number(m.timp ?? Date.now() / 1000),
    confirmata: Boolean(m.confirmata),
    vizual: Boolean(m.vizual) || (Array.isArray(m.canale) && m.canale.includes('lumini_clipesc')),
    canale: Array.isArray(m.canale) ? (m.canale as string[]) : [],
    locatarId: m.locatar_id == null || !Number.isFinite(Number(m.locatar_id)) ? null : Number(m.locatar_id),
  };
}

/** Cererea de ajutor neconfirmata: ecranul ramane blocat pana o confirma alt locatar. */
export const eAjutorDeschis = (a: Alerta) => a.regula === 'ajutor' && !a.confirmata;

/** Aceeasi regula ca backend-ul (poate_confirma_ajutor): adminul sau un locatar fara acces redus,
 *  cu contul lui, si nu chiar persoana care a cerut ajutorul. */
export function poateConfirmaAjutor(s: Sesiune | null | undefined, a: Alerta): boolean {
  if (!s || s.id === undefined) return false;
  if (!(s.rol === 'admin' || (s.rol === 'locatar' && !s.accesRedus && !s.minor))) return false;
  return a.locatarId == null || a.locatarId !== s.id;
}

export function reducer(s: StareCasa, a: Actiune): StareCasa {
  switch (a.tip) {
    case 'conectat':
      return { ...s, conectat: a.conectat, sursa: a.sursa };
    case 'inchide_sonerie':
      return { ...s, sonerie: null };
    case 'camera_usa':   // deschisa manual (harta / hol)
      return { ...s, sonerie: s.sonerie ?? { la: a.acum, identificat: null, necunoscut: false, motiv: 'manual' } };
    case 'viziune':
      return { ...s, viziune: a.v };
    case 'inchide_raport':
      return { ...s, raportCurent: null };
    case 'inchide_cartela':
      return { ...s, cartela: null };
    case 'mesaje':
      return a.lista.reduce((x, { m, acum }) => reducer(x, { tip: 'mesaj', m, acum }), s);
    case 'mesaj':
      break;
  }
  const { m, acum } = a;

  // mesajul de camera de la Arduino nu are "tip" (sau vine impachetat ca "citire")
  if (m.tip === undefined || m.tip === 'citire') return citire(s, m, acum);

  switch (m.tip) {
    case 'camera_locatie':   // camera video a fost mutata (hol = la usa, altfel in incapere)
      return esteCamera(m.camera) ? { ...s, cameraLocatie: m.camera } : s;
    case 'mesaj_chat': {
      const c = mesajChat(m);
      if (!c || s.chat.some((x) => x.nr === c.nr)) return s;
      return { ...s, chat: [...s.chat, c].slice(-60) };
    }
    case 'chat_istoric': {
      const lista = Array.isArray(m.mesaje) ? (m.mesaje as Record<string, unknown>[]).map(mesajChat).filter((x) => x !== null) : [];
      return { ...s, chat: lista.slice(-60) };
    }
    case 'radio':
      return { ...s, radio: { post: String(m.post), ruleaza: Boolean(m.ruleaza), de: String(m.de ?? '') } };
    case 'senzori':   // backend-ul: {"tip":"senzori","camera":"bucatarie","date":{...}}
      return citire(s, { camera: m.camera, ...(m.date as Mesaj | undefined) }, acum);
    case 'cartela': {
      const r = m.rezultat;
      if (r !== 'permis' && r !== 'refuzat' && r !== 'blocat' && r !== 'esuat') return s;
      return { ...s, cartela: { la: acum, rezultat: r, nume: typeof m.nume === 'string' ? m.nume : null } };
    }
    case 'sistem': {   // vine la 2 s, de obicei neschimbat: atunci aceeasi stare (fara redesenare)
      const curent = m.curent === undefined ? s.sistem.curent : m.curent === 1;
      const sistem = {
        curent,
        baterie: nr(m.baterie) ?? s.sistem.baterie,
        mod: (m.mod as StareCasa['sistem']['mod']) ?? s.sistem.mod,
        relee: typeof m.relee === 'string' ? m.relee : s.sistem.relee,
        lumini: typeof m.lumini === 'string' ? m.lumini : s.sistem.lumini,
        alarma: typeof m.alarma === 'string' ? m.alarma : s.sistem.alarma,
      };
      const v = s.sistem;
      if (sistem.curent === v.curent && sistem.baterie === v.baterie && sistem.mod === v.mod && sistem.relee === v.relee
        && sistem.lumini === v.lumini && sistem.alarma === v.alarma) return s;
      return { ...s, sistem };
    }
    case 'stare_camera': {
      if (!esteCamera(m.camera)) return s;
      const c = s.camere[m.camera];
      const culoareMotor = (m.culoare as Culoare) ?? 'verde', scor = nr(m.scor) ?? 0;
      if (c.culoareMotor === culoareMotor && c.scor === scor) return s;
      return { ...s, camere: { ...s.camere, [m.camera]: { ...c, culoareMotor, scor } } };
    }
    case 'alerta': {
      const n = alerta(m);
      return { ...s, alerte: [...s.alerte.filter((x) => x.id !== n.id), n] };
    }
    case 'alerta_rezolvata': {
      const a = s.alerte.find((x) => x.id === Number(m.id));
      const istoric = a ? [{ ...a, rezolvata: Number(m.timp ?? acum / 1000) }, ...s.istoric].slice(0, 50) : s.istoric;
      return { ...s, alerte: s.alerte.filter((x) => x.id !== Number(m.id)), istoric };
    }
    case 'alerta_confirmata':
      return { ...s, alerte: s.alerte.map((x) => (x.id === Number(m.id) ? { ...x, confirmata: true } : x)) };
    case 'persoana':
    case 'identificare': {
      const id = Number(m.id);
      if (!Number.isFinite(id)) return s;
      const camera = esteCamera(m.camera) ? m.camera : null;
      const vechi = s.persoane[id];
      if (m.camera === 'afara' || m.camera === null) {
        const { [id]: _, ...rest } = s.persoane;
        return { ...s, persoane: rest };
      }
      // `asistenta` (backend, regula din tipuri.ts nevoieDeAsistenta) are prioritate; `acces_redus` = simulator / forma veche
      const redus = typeof m.asistenta === 'boolean' ? m.asistenta : typeof m.acces_redus === 'boolean' ? m.acces_redus : vechi?.redus;
      const persoane = { ...s.persoane, [id]: { id, nume: String(m.nume ?? vechi?.nume ?? `Persoana ${id}`), camera, din: acum, redus } };
      // recunoscut la usa cat timp fereastra camerei e deschisa
      const sonerie = m.tip === 'identificare' && s.sonerie && !s.sonerie.identificat
        ? { ...s.sonerie, identificat: String(m.nume ?? ''), necunoscut: false } : s.sonerie;
      return { ...s, persoane, sonerie };
    }
    case 'trecere': {
      // camera de la usa a recunoscut fata, senzorul usii a vazut deschiderea: persoana trece din `din` in `spre`
      const id = Number(m.id);
      const loc = (x: unknown) => (x === 'afara' ? 'afara' as const : esteCamera(x) ? x : null);
      const din = loc(m.din), spre = loc(m.spre);
      if (!Number.isFinite(id) || !din || !spre) return s;
      const dupa = reducer(s, { tip: 'mesaj', acum, m: { tip: 'persoana', id, nume: m.nume, camera: spre, acces_redus: m.acces_redus, asistenta: m.asistenta } });
      const t = { la: acum, id, nume: String(m.nume ?? dupa.persoane[id]?.nume ?? `Persoana ${id}`), din, spre, fata: m.fata !== false, senzor: m.senzor !== false };
      return { ...dupa, treceri: [t, ...s.treceri].slice(0, 20) };
    }
    case 'sonerie':
    case 'prezenta_usa': {
      const motiv = m.tip === 'sonerie' ? 'sonerie' : 'prezenta';
      const identificat = (m.identificat as string) ?? s.sonerie?.identificat ?? null;
      // al doilea mesaj (cu numele recunoscut) actualizeaza aceeasi fereastra
      return { ...s, sonerie: { la: s.sonerie?.la ?? acum, identificat, necunoscut: false, motiv: s.sonerie?.motiv === 'sonerie' ? 'sonerie' : motiv } };
    }
    case 'necunoscut':
      return m.la_sonerie || s.sonerie
        ? { ...s, sonerie: { la: s.sonerie?.la ?? acum, identificat: null, necunoscut: true, motiv: s.sonerie?.motiv ?? 'sonerie' } } : s;
    case 'cere_miscare_cap':
      return s.sonerie ? { ...s, sonerie: { ...s.sonerie, mesaj: String(m.mesaj ?? '') } } : s;
    case 'raport_curent':
      return { ...s, raportCurent: String(m.mesaj ?? '') };
    default:
      return s;
  }
}

export const releuPornit = (relee: string, nr: number) => relee[nr - 1] === '1';

/** Fereastra mare a camerei de la usa: la sonerie, deschisa de mana, sau cand senzorul de prezenta
 *  a adus pe cineva in fata camerei (recunoscut, necunoscut, rugat sa miste capul). Doar miscare
 *  (senzorul din hol, la 20 s) = o banda mica sus, care nu acopera ecranul (components/Ecrane.tsx). */
export const sonerieMare = (s: StareCasa['sonerie']) =>
  !!s && (s.motiv !== 'prezenta' || !!s.identificat || s.necunoscut || !!s.mesaj);

// Luminile pe camere (mesajul "sistem", campul "lumini"). Fara curent de la retea: stinse.
export const luminaPornita = (s: StareCasa['sistem'], c: CameraId) => s.curent && s.lumini[CAMERE.indexOf(c)] === '1';
export const luminaMontata = (s: StareCasa['sistem'], c: CameraId) => {
  const x = s.lumini[CAMERE.indexOf(c)];
  return x === '0' || x === '1';
};
export const releuMontat = (relee: string, nr: number) => relee[nr - 1] === '0' || relee[nr - 1] === '1';
