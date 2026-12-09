// Tipurile comune. Formatul mesajelor e cel din:
//   docs/protocol_arduino_pi.md  (citirile Arduino, mesajul "sistem")
//   algoritm/README.md           (alerte, stare_camera, escaladare)
//   docs/protocol_viziune.md     (persoana, sonerie, identificare)

export const CAMERE = ['hol', 'living', 'bucatarie', 'baie', 'dormitor'] as const;
export type CameraId = (typeof CAMERE)[number];

export const NUME_CAMERA: Record<CameraId, string> = {
  hol: 'Hol',
  living: 'Living',
  bucatarie: 'Bucătărie',
  baie: 'Baie',
  dormitor: 'Dormitor',
};

export type Culoare = 'verde' | 'galben' | 'rosu' | 'gri';
export type Nivel = 'info' | 'atentie' | 'urgenta';
export type Rol = 'vizitator' | 'locatar' | 'admin';

export interface Punct { t: number; temp?: number; gaz?: number }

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
  actualizat?: number;      // ms, ultima citire de la Arduino
  culoareMotor: Culoare;    // din mesajul stare_camera al motorului
  scor: number;
  istoric: Punct[];         // ultima oră, pentru grafic
}

export interface Alerta {
  id: number;
  regula: string;
  nivel: Nivel;
  camera: CameraId | null;
  mesaj: string;
  timp: number;             // secunde (ca în motor)
  confirmata: boolean;
  vizual: boolean;
  canale: string[];
}

export interface Persoana { id: number; nume: string; camera: CameraId | null; din: number }

export interface Sistem {
  curent: boolean;
  baterie: number;          // -1 = necunoscut
  mod: 'normal' | 'standby' | 'critic';
  relee: string;            // "0-1-": 1 ventilator, 2 lumini, 3 Pi, 4 valvă
  alarma: string;
}

export interface Sonerie { la: number; identificat: string | null; necunoscut: boolean; mesaj?: string }

export interface Sesiune { rol: Rol; nume: string; token?: string }

export interface StareCasa {
  camere: Record<CameraId, StareCamera>;
  alerte: Alerta[];
  persoane: Record<number, Persoana>;
  sistem: Sistem;
  conectat: boolean;
  sursa: 'live' | 'simulator';
  sonerie: Sonerie | null;
  raportCurent: string | null;
}

// Releele de pe Arduino (arduino/casa_arduino/config.h)
export const RELEU = { ventilator: 1, lumini: 2, valva: 4 } as const;
