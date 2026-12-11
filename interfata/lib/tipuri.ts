import type { MesajChat } from './chat';
// Tipurile comune. Formatul mesajelor e cel din:
//   docs/protocol_arduino_pi.md  (citirile Arduino, mesajul "sistem")
//   algoritm/README.md           (alerte, stare_camera, escaladare)
//   docs/protocol_viziune.md     (persoana, sonerie, identificare)

export const CAMERE = ['hol', 'living', 'bucatarie', 'baie', 'dormitor'] as const;
export type CameraId = (typeof CAMERE)[number];

export const NUME_CAMERA: Record<CameraId, string> = {
  hol: 'Hol',
  living: 'Living',
  bucatarie: 'Bucatarie',
  baie: 'Baie',
  dormitor: 'Dormitor',
};

export type Culoare = 'verde' | 'galben' | 'rosu' | 'gri';
export type Nivel = 'info' | 'atentie' | 'urgenta';
export type Rol = 'vizitator' | 'locatar' | 'admin';

/** Un punct din graficul ultimei ore al camerei (cate unul la 30 s), cu toti senzorii pe care ii are. */
export interface Punct { t: number; temp?: number; h?: number; gaz?: number; co?: number; aer?: number }

export interface StareCamera {
  id: CameraId;
  t?: number;
  h?: number;
  gaz?: number;
  co?: number;
  aer?: number;
  flacara?: number;
  apa?: number;
  pat?: number;
  alarma?: boolean;
  eroare?: string;
  economie?: boolean;
  ultimaMiscare?: number;   // ms
  usa?: boolean;            // doar holul: usa de la intrare deschisa (Arduino, "usa":1)
  actualizat?: number;      // ms, ultima citire de la Arduino
  culoareMotor: Culoare;    // din mesajul stare_camera al motorului
  scor: number;
  istoric: Punct[];         // ultima ora, pentru grafic
}

export interface Alerta {
  id: number;
  regula: string;
  nivel: Nivel;
  camera: CameraId | null;
  mesaj: string;
  timp: number;             // secunde (ca in motor)
  confirmata: boolean;
  vizual: boolean;
  canale: string[];
  locatarId?: number | null; // pentru cine e alerta (la cererea de ajutor: cine a cerut-o)
  rezolvata?: number;       // secunde; doar in istoric
}

/** redus: persoana are nevoie de modul de asistenta cand ramane singura (backend: `asistenta`, vezi nevoieDeAsistenta:
 *  varsta 65+, dizabilitate sau alegerea adminului); in simulator vine din `acces_redus`. */
/** „Sunt bine” zilnic: ora pana la care persoana confirma; fara confirmare, familia e anuntata. */
export interface CheckIn { locatar_id: number; ora: string; confirmat_azi: boolean }

export interface Persoana { id: number; nume: string; camera: CameraId | null; din: number; redus?: boolean }

/** O trecere printr-o usa, vazuta de camera de la usa (fata) si de senzorul usii (mesajul {"tip":"trecere"}).
 *  din / spre: o camera sau 'afara' (usa de la intrare). */
export interface Trecere { la: number; id: number; nume: string; din: CameraId | 'afara'; spre: CameraId | 'afara'; fata: boolean; senzor: boolean }

export interface Sistem {
  curent: boolean;
  baterie: number;          // -1 = necunoscut
  mod: 'normal' | 'standby' | 'critic';
  relee: string;            // "0-1-0": 1 ventilator, 2 lumini (toata casa), 3 Pi, 4 valva, 5 retea->baterie
  lumini: string;           // pe camere, in ordinea CAMERE: "01---" ('-' = lumina nemontata)
  alarma: string;
}

// Fereastra camerei de la usa: deschisa de sonerie, de senzorul de prezenta de afara sau manual
export type MotivCamera = 'sonerie' | 'prezenta' | 'manual';
export interface Sonerie { la: number; identificat: string | null; necunoscut: boolean; mesaj?: string; motiv: MotivCamera }

// Serviciul de viziune de pe Pi (camera de la usa), vazut prin puntea serverului interfetei
export interface Viziune { disponibil: boolean; model?: string; functioneaza?: boolean; ids: number[] }

// Cartela RFID citita la usa (mesajul backend-ului {"tip":"cartela"}): permis = usa s-a deschis
export interface Cartela { la: number; rezultat: 'permis' | 'refuzat' | 'blocat' | 'esuat'; nume: string | null }

/** accesRedus: locatar cu dizabilitati (backend: acces_redus) -> fara Jurnal si Persoane.
 *  minor: locatar sub 18 ani sau cu categoria „copil” (backend: minor) -> fara Alerte, Persoane si Jurnal. */
export interface Sesiune { rol: Rol; nume: string; id?: number; token?: string; accesRedus?: boolean; minor?: boolean }

export interface StareCasa {
  camere: Record<CameraId, StareCamera>;
  alerte: Alerta[];
  istoric: Alerta[];        // alertele rezolvate (ultimele 50), doar in memorie
  persoane: Record<number, Persoana>;
  treceri: Trecere[];       // ultimele treceri prin usi (cine a intrat / iesit din ce camera), doar in memorie
  sistem: Sistem;
  conectat: boolean;
  sursa: 'live' | 'simulator';
  /** Incaperea in care e camera video: hol = usa (recunoastere + sonerie), altfel urmarire + gest de ajutor. */
  cameraLocatie: CameraId;
  sonerie: Sonerie | null;
  viziune: Viziune;
  raportCurent: string | null;
  cartela: Cartela | null;
  radio: RadioComun | null;   // postul ales pe orice ecran (mesajul {"tip":"radio"})
  chat: MesajChat[];          // chat-ul cu persoana de acasa (ultimele 60, doar in memorie)
}

export interface RadioComun { post: string; ruleaza: boolean; de: string }

// Releele de pe Arduino (arduino/casa_arduino/config.h)
// 5 = comutatorul retea -> baterie: il comanda doar Arduino, interfata doar il afiseaza
export const RELEU = { ventilator: 1, lumini: 2, valva: 4, baterie: 5 } as const;

// ------------------------------------------------------------ remindere / to-do
export type Repetare = 'o_data' | 'zilnic';

export interface Reminder {
  id: string;
  text: string;
  ora: string | null;       // "HH:MM"; null = sarcina fara ora (to-do simplu)
  data: string;             // "YYYY-MM-DD", ziua primei aparitii
  repetare: Repetare;
  pentru: string;           // numele persoanei
  discret: boolean;         // pe ecranul blocat apare doar "Aveti un reminder"
  facutLa: number | null;   // ms; pentru "zilnic" se reseteaza in ziua urmatoare
  amanatPana: number | null;
  durata?: number | null;   // minute (doar cu ora); lipsa = 30 de minute pe calendar
  alarma?: boolean;         // false = fara alarma (doar in calendar); lipsa = cu alarma (ca reminderele vechi)
}

// ------------------------------------------------------------ persoane (profiluri)
export const CATEGORII: Record<string, string> = {
  varstnic: 'Persoana in varsta',
  imobilizat: 'Imobilizat la pat',
  copil: 'Copil',
  mobilitate_redusa: 'Mobilitate redusa',
  astm: 'Astm',
  cardiac: 'Boli cardiace',
  deficiente_auz: 'Deficiente de auz',
  dementa: 'Dementa / Alzheimer',
  orb: 'Nevazator',
  scaun_rotile: 'Scaun cu rotile',
  amputat: 'Amputare / proteza',
  hipertensiune: 'Hipertensiune',
  autism: 'Autism',
  mut: 'Nu vorbeste (mut)',
};

/** Categoriile care inseamna dizabilitate (backend/app/db.py DIZABILITATI): acces redus, usa cu fata. */
export const DIZABILITATI = ['imobilizat', 'mobilitate_redusa', 'deficiente_auz', 'dementa', 'orb', 'scaun_rotile', 'amputat'];

/** Modul de asistenta (interfata simpla pe ecranul casei cand persoana ramane singura acasa).
 *  Aceeasi regula ca backend-ul (backend/app/db.py are_nevoie_de_asistenta): de la PRAG_VARSTA_ASISTENTA ani
 *  porneste MEREU, indiferent de afectiuni sau de alegere; altfel alegerea adminului; altfel automat. */
export const PRAG_VARSTA_ASISTENTA = 65;
export const ASISTENTA_CATEGORII = [...DIZABILITATI, 'varstnic'];
export type AlegereAsistenta = boolean | null;   // true / false = alegerea adminului; null = automat
export function nevoieDeAsistenta(l: Pick<Locatar, 'categorii' | 'varsta' | 'asistenta_aleasa'>): boolean {
  if (l.varsta != null && l.varsta >= PRAG_VARSTA_ASISTENTA) return true;
  if (l.asistenta_aleasa != null) return l.asistenta_aleasa;
  return l.categorii.some((c) => ASISTENTA_CATEGORII.includes(c));
}

export interface Locatar {
  id: number;
  nume: string;
  varsta?: number;
  rol: Rol;
  categorii: string[];
  afectiuni?: string;       // date medicale: doar pentru persoana insasi si admin
  contact?: string;
  fata: boolean;
  usa_fata?: boolean;       // camera de la intrare ii deschide usa (doar cu dizabilitate, vezi DIZABILITATI)
  asistenta?: boolean;      // valoarea efectiva (backend); in simulator se calculeaza cu nevoieDeAsistenta
  asistenta_aleasa?: AlegereAsistenta;   // alegerea adminului la adaugare: da / nu / automat
  pin?: string;             // doar la adaugare (6 cifre); backend-ul pastreaza doar hash-ul
}

// ------------------------------------------------------------ jurnalul de acces
export interface IntrareJurnal {
  id: number;
  timp: number;             // ms
  cine: string;
  ce: string;
  rezultat: 'permis' | 'refuzat';
  prev: string;             // hash-ul intrarii anterioare
  hash: string;             // sha256(prev + id + timp + cine + ce + rezultat)
}

export type Fereastra = 'sos' | 'pin' | 'setari' | 'accesibilitate' | null;
