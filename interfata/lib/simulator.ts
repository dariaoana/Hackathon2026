// Simulatorul incorporat: produce EXACT mesajele pe care le-ar trimite backend-ul
// (citiri Arduino, "sistem", mesajele motorului de reguli, evenimentele de viziune),
// ca interfata sa mearga fara Arduino si fara Raspberry Pi.
//
// Prezenta pe camere: la fiecare usa (si cele dintre camere, nu doar la intrare) sunt o camera cu
// recunoastere faciala si un senzor de usa. Cand cineva trece, ele trimit {"tip":"trecere"} cu cine,
// din ce camera si in ce camera (sau 'afara'). Ion (mobilitate redusa) si Maria se plimba prin casa;
// scenariul "Maria pleaca" il lasa pe Ion singur -> interfata trece singura pe modul de asistenta.
import { CAMERE, NUME_CAMERA, type CameraId } from './tipuri';
import type { Mesaj } from './stare';

export type Scenariu = 'sonerie' | 'usa' | 'cartela' | 'cadere' | 'gaz' | 'senzor' | 'curent' | 'reminder' | 'pleaca' | 'revine' | 'complet' | 'profile';

export const SCENARII: { id: Scenariu; nume: string }[] = [
  { id: 'sonerie', nume: 'Sonerie' },
  { id: 'usa', nume: 'Cineva la usa' },
  { id: 'cartela', nume: 'Cartela la usa' },
  { id: 'cadere', nume: 'Cadere in baie' },
  { id: 'gaz', nume: 'Gaz in bucatarie' },
  { id: 'senzor', nume: 'Senzor defect' },
  { id: 'curent', nume: 'Pana de curent' },
  { id: 'reminder', nume: 'Reminder acum' },
  { id: 'pleaca', nume: 'Maria pleaca (Ion ramane singur)' },
  { id: 'revine', nume: 'Maria se intoarce acasa' },
  { id: 'complet', nume: 'Scenariu complet' },
  { id: 'profile', nume: 'Demo profile (3 persoane)' },
];

const ION = { id: 3, nume: 'Ion' };
const MARIA = { id: 1, nume: 'Maria' };
type Loc = CameraId | 'afara';
type Cine = { id: number; nume: string };
/** acces redus = dizabilitate (backend: acces_redus): Ion are mobilitate redusa, Maria nu. */
const REDUS: Record<number, boolean> = { [ION.id]: true, [MARIA.id]: false };
const BAZA: Record<CameraId, { t: number; h: number }> = {
  hol: { t: 21.2, h: 45 }, living: { t: 22.4, h: 44 }, bucatarie: { t: 23.1, h: 52 },
  baie: { t: 24.0, h: 63 }, dormitor: { t: 20.8, h: 47 },
};

export class Simulator {
  private timere: ReturnType<typeof setTimeout>[] = [];
  private bucla?: ReturnType<typeof setInterval>;
  private idAlerta = 100;
  private camera: CameraId = 'living';   // unde e Ion
  private maria: Loc = 'bucatarie';
  private nemiscat = false;            // cadere: Ion nu se mai misca
  private gaz = 165;
  private eroare: CameraId | null = null;
  private curent = true;
  private baterie = 100;               // pe baterie scade cu 2% la fiecare citire (demo: domul se micsoreaza)
  private relee = ['0', '0', '1', '1']; // ceruta: ventilator, lumini, Pi, valva
  private lumini: Record<CameraId, boolean> = { hol: false, living: false, bucatarie: false, baie: false, dormitor: false };
  private pas = 0;
  private active = new Map<string, number>(); // regula -> id alerta

  constructor(private emite: (m: Mesaj) => void) {}

  porneste() {
    this.emite({ tip: 'persoana', ...ION, camera: this.camera, acces_redus: REDUS[ION.id] });
    this.emite({ tip: 'persoana', ...MARIA, camera: this.maria, acces_redus: REDUS[MARIA.id] });
    this.trimiteSistem();
    this.citiri();
    this.bucla = setInterval(() => this.citiri(), 2000);
  }

  opreste() {
    clearInterval(this.bucla);
    this.timere.forEach(clearTimeout);
  }

  private dupa(ms: number, f: () => void) { this.timere.push(setTimeout(f, ms)); }

  private trimiteSistem() {
    this.emite({
      tip: 'sistem', curent: this.curent ? 1 : 0, baterie: this.curent ? -1 : this.baterie,
      mod: this.curent ? 'normal' : 'standby',
      // ca pe Arduino: pe baterie luminile si electrovalva sunt oprite (starea REALA a releelor)
      relee: this.relee.map((r, i) => (!this.curent && (i === 1 || i === 3) ? '0' : r)).join('') + (this.curent ? '0' : '1'),
      lumini: CAMERE.map((c) => (this.curent && this.lumini[c] ? '1' : '0')).join(''),
      alarma: this.gaz > 330 ? 'gaz' : '',
    });
  }

  private citiri() {
    this.pas++;
    if (!this.curent) this.baterie = Math.max(5, this.baterie - 2);
    // Ion se plimba prin casa la ~30 s (daca nu e "cazut"), Maria la ~44 s (daca e acasa)
    if (!this.nemiscat && this.curent && this.pas % 15 === 0) {
      const alte = CAMERE.filter((c) => c !== this.camera && c !== 'hol');
      this.treci(ION, alte[Math.floor(Math.random() * alte.length)]);
    }
    if (this.maria !== 'afara' && this.pas % 22 === 0) {
      const alte = CAMERE.filter((c) => c !== this.maria && c !== 'hol' && c !== 'baie');
      this.treci(MARIA, alte[Math.floor(Math.random() * alte.length)]);
    }
    for (const c of CAMERE) {
      const b = BAZA[c];
      const m: Mesaj = { camera: c, curent: this.curent ? 1 : 0 };
      if (c === this.eroare) m.eroare = 'dht';
      else {
        m.t = Math.round((b.t + Math.sin(this.pas / 20 + c.length) * 0.4) * 10) / 10;
        if (this.curent) m.h = Math.round(b.h + Math.cos(this.pas / 25) * 2);
      }
      if (c === 'bucatarie') {
        m.gaz = Math.round(this.gaz + Math.random() * 6);
        if (this.gaz > 330) m.alarma = 1;
      }
      if (c === 'living' && this.curent) m.aer = 180 + Math.round(Math.random() * 10);
      if (c === 'dormitor') m.co = 95 + Math.round(Math.random() * 5);
      if (this.curent && (c === 'hol' || c === 'baie' || c === 'living' || c === 'dormitor')) {
        m.pir = c === this.camera && !this.nemiscat && Math.random() < 0.7 ? 1 : 0;
      }
      this.emite(m);
    }
    this.trimiteSistem();
  }

  private unde(p: Cine): Loc { return p.id === ION.id ? this.camera : this.maria; }

  /** O trecere printr-o usa: camera de la usa recunoaste fata, senzorul usii vede deschiderea.
   *  Spre 'afara' sau dinspre 'afara' se trece doar prin hol, pe usa de la intrare (care se deschide). */
  private treci(p: Cine, spre: Loc) {
    const din = this.unde(p);
    if (din === spre) return;
    if ((spre === 'afara' && din !== 'hol') || (din === 'afara' && spre !== 'hol')) {
      // drumul trece prin hol: intai pana acolo, apoi mai departe
      this.treci(p, 'hol');
      this.dupa(3000, () => this.treci(p, spre));
      return;
    }
    if (p.id === ION.id) { if (spre !== 'afara') this.camera = spre; } else this.maria = spre;
    if (din === 'afara' || spre === 'afara') this.deschideUsa();
    this.emite({ tip: 'trecere', ...p, din, spre, fata: true, senzor: true, acces_redus: REDUS[p.id] });
  }

  private ridica(regula: string, nivel: 'info' | 'atentie' | 'urgenta', camera: CameraId | null, mesaj: string, scor: number) {
    const id = ++this.idAlerta;
    this.active.set(regula, id);
    const canale = nivel === 'urgenta' ? ['display', 'buzzer', 'telefon'] : nivel === 'atentie' ? ['display', 'buzzer_scurt'] : ['display'];
    this.emite({
      tip: 'alerta', id, regula, nivel, scor, camera, locatar_id: ION.id, mesaj, canale,
      mesaj_telefon: `${nivel === 'urgenta' ? 'URGENTA' : 'Alerta'}: ${camera ? NUME_CAMERA[camera] : 'casa'}.`,
      vizual: false, timp: Date.now() / 1000, confirmata: false, escaladata: false,
    });
    if (camera) this.emite({ tip: 'stare_camera', camera, scor, nivel, culoare: nivel === 'urgenta' ? 'rosu' : nivel === 'atentie' ? 'galben' : 'verde' });
  }

  private rezolva(regula: string, camera: CameraId | null) {
    const id = this.active.get(regula);
    if (id === undefined) return;
    this.active.delete(regula);
    this.emite({ tip: 'alerta_rezolvata', id, regula, camera, timp: Date.now() / 1000 });
    if (camera) this.emite({ tip: 'stare_camera', camera, scor: 0, nivel: 'info', culoare: 'verde' });
  }

  // --------------------------------------------------- actiunile din interfata
  comanda(cmd: string) {
    const r = /^RELEU:(\d):(ON|OFF|CLIPESTE)$/.exec(cmd);
    if (r) {
      const i = Number(r[1]) - 1;
      if (i === 0 && r[2] === 'OFF' && this.gaz > 330) return; // Arduino refuza: alarma locala activa
      if (i !== 2) this.relee[i] = r[2] === 'OFF' ? '0' : '1';
      this.trimiteSistem();
    }
    const l = /^LUMINA:([A-Z]+):(ON|OFF)$/.exec(cmd);
    if (l) {
      const c = l[1].toLowerCase() as CameraId;
      if (!CAMERE.includes(c) || (!this.curent && l[2] === 'ON')) return; // pe baterie: refuzat
      this.lumini[c] = l[2] === 'ON';
      this.trimiteSistem();
    }
    if (cmd === 'USA:DESCHIDE') this.deschideUsa();
  }

  // ca pe Arduino: usa sta deschisa 5 s (USA_DESCHISA_MS), apoi se inchide singura
  private deschideUsa() {
    this.emite({ camera: 'hol', usa: 1, curent: 1 });
    this.dupa(5000, () => this.emite({ camera: 'hol', usa: 0, curent: 1 }));
  }

  confirma(id: number) {
    this.emite({ tip: 'alerta_confirmata', id, utilizator: 'ion', timp: Date.now() / 1000 });
    if (id === this.active.get('inactivitate_baie')) {
      // "Sunt bine": Ion se ridica, iar miscarea rezolva alerta
      this.nemiscat = false;
      this.dupa(3000, () => this.rezolva('inactivitate_baie', 'baie'));
    }
  }

  ajutor() {
    this.ridica('ajutor', 'urgenta', this.camera, `${ION.nume} a cerut ajutor (${NUME_CAMERA[this.camera].toLowerCase()}).`, 100);
    this.dupa(1500, () => this.emite({
      tip: 'escaladare', alerta_id: this.idAlerta, catre: 'contact_urgenta', locatar_ids: [ION.id],
      mesaj: 'Cerere de ajutor trimisa persoanei de contact.', timp: Date.now() / 1000,
    }));
  }

  ruleaza(s: Scenariu) {
    switch (s) {
      case 'sonerie':
        this.emite({ tip: 'sonerie', stream: '/video/usa', identificat: null });
        this.dupa(1500, () => this.emite({ tip: 'cere_miscare_cap', mesaj: 'Intoarceti usor capul spre stanga.' }));
        this.dupa(4000, () => {
          this.emite({ tip: 'sonerie', stream: '/video/usa', identificat: ION.nume, id: ION.id });
          this.emite({ tip: 'persoana', ...ION, camera: 'hol' });
          this.camera = 'hol';
        });
        break;
      case 'usa':   // senzorul de prezenta de afara (placeholder pe Arduino): fara camera reala
        this.emite({ tip: 'prezenta_usa', camera: 'hol', stream: '/video/usa', identificat: null });
        this.dupa(1500, () => this.emite({ tip: 'cere_miscare_cap', mesaj: 'Intoarceti usor capul spre stanga.' }));
        this.dupa(4000, () => this.emite({ tip: 'prezenta_usa', camera: 'hol', identificat: ION.nume, id: ION.id }));
        break;
      case 'cartela':   // ca backend-ul: cartela lui Ion e valida -> USA:DESCHIDE
        this.emite({ tip: 'cartela', rezultat: 'permis', id: ION.id, nume: ION.nume });
        this.deschideUsa();
        break;
      case 'cadere':
        this.treci(ION, 'baie');
        this.dupa(2000, () => { this.nemiscat = true; });
        this.dupa(10000, () => this.nemiscat && this.ridica('inactivitate_baie', 'urgenta', 'baie',
          `${ION.nume} nu s-a mai miscat in baie de 30 s – posibila cadere!`, 100));
        break;
      case 'gaz':
        this.gaz = 420;
        this.relee[0] = '1';
        this.ridica('gaz', 'urgenta', 'bucatarie', 'Gaz/fum detectat in bucatarie (valoare 420, prag 300).', 80);
        this.dupa(20000, () => {
          this.gaz = 165;
          this.rezolva('gaz', 'bucatarie');
          this.dupa(4000, () => { this.relee[0] = '0'; this.trimiteSistem(); });
        });
        break;
      case 'senzor':
        this.eroare = 'living';
        this.ridica('senzor_defect', 'atentie', 'living', 'Senzorul DHT22 (temperatura/umiditate) din living nu functioneaza – camera nu e monitorizata complet.', 45);
        this.dupa(15000, () => { this.eroare = null; this.rezolva('senzor_defect', 'living'); });
        break;
      case 'curent': {
        this.curent = false;
        this.baterie = 96;
        // ca pe Arduino: luminile se sting si raman stinse la revenire
        for (const c of CAMERE) this.lumini[c] = false;
        this.relee[1] = '0';
        const start = Date.now();
        this.ridica('pana_curent', 'atentie', null, 'Pana de curent – sistemul merge pe baterie (mod standby).', 35);
        this.trimiteSistem();
        this.dupa(40000, () => {   // ~40 s pe baterie: se vede cum scade domul
          this.curent = true;
          this.rezolva('pana_curent', null);
          this.trimiteSistem();
          const s = Math.round((Date.now() - start) / 1000);
          this.emite({ tip: 'raport_curent', mesaj: `Curentul a lipsit ${s} secunde (in demo; in realitate minute). Nu au fost incidente.` });
        });
        break;
      }
      case 'pleaca':   // Maria iese pe usa: acasa ramane doar Ion (mobilitate redusa)
        this.treci(MARIA, 'afara');
        break;
      case 'revine':
        this.treci(MARIA, 'hol');
        this.dupa(4000, () => this.treci(MARIA, 'living'));
        break;
      case 'complet':
        this.ruleaza('sonerie');
        this.dupa(12000, () => this.ruleaza('cadere'));
        this.dupa(40000, () => this.ruleaza('gaz'));
        this.dupa(70000, () => this.ruleaza('curent'));
        break;
    }
  }
}
