'use client';

// Ferestrele peste tot ecranul: SOS, deblocare cu PIN, sonerie, reminder, raportul penei de curent, setari,
// accesibilitate.
import { useEffect, useMemo, useState } from 'react';
import { peEcranulCasei, useCasa, useAcum } from '@/lib/casa';
import { sonerieMare } from '@/lib/stare';
import { useImagineCamera } from '@/lib/cameraLive';
import { amprentaDisponibila } from '@/lib/amprenta';
import { SCENARII } from '@/lib/simulator';
import { setVoce, spune, voceActiva } from '@/lib/voce';
import { LUMINOZITATE_MAX, LUMINOZITATE_MIN, MARIMI, useTema, type Acces, type Tema } from '@/lib/tema';
import { Ecran } from './Ecran';
import Link from 'next/link';
import { NUME_CAMERA } from '@/lib/tipuri';
import { Card, Toggle, btnPericol, btnPrimar, btnSecundar } from './ui';
import NotificariTelefon from './Notificari';

const BtnInchide = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label="Inchide" className="grid h-11 w-11 place-items-center rounded-full bg-panou text-estompat shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.06] active:scale-95">✕</button>
);

export function Sos() {
  const { ajutor, deschide } = useCasa();
  const [ramas, setRamas] = useState(5);
  const [trimis, setTrimis] = useState(false);
  const inchide = () => deschide(null);

  const trimite = () => {
    if (trimis) return;
    setTrimis(true);
    ajutor(); // merge fara PIN
    spune('Am trimis cererea de ajutor persoanei de contact.');
  };

  useEffect(() => {
    if (trimis) return;
    if (ramas === 0) { trimite(); return; }
    const t = setTimeout(() => setRamas((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [ramas, trimis]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Ecran eticheta="SOS">
      <Card className="w-full max-w-md p-8 text-center">
        {trimis ? (
          <>
            <h2 className="text-2xl font-semibold text-primar">Ajutorul a fost chemat</h2>
            <p className="mt-2 text-sm text-estompat">Persoana de contact a fost anuntata.</p>
            <button type="button" className={`${btnPrimar} mt-6 w-full`} onClick={inchide}>Inchide</button>
          </>
        ) : (
          <>
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-accent">SOS</span>
            <div className="mt-2 text-7xl font-bold tabular-nums text-accent">{ramas}</div>
            <p className="mt-2 text-sm text-estompat">Trimit cererea de ajutor catre persoana de contact...</p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button type="button" className={btnPericol} onClick={trimite}>Trimite acum</button>
              <button type="button" className={btnSecundar} onClick={inchide}>Anuleaza</button>
            </div>
          </>
        )}
      </Card>
    </Ecran>
  );
}

export function Deblocare() {
  const { deblocheaza, deblocheazaCuAmprenta, stare, deschide } = useCasa();
  const [pin, setPin] = useState('');
  const [eroare, setEroare] = useState<string | null>(null);
  const [verific, setVerific] = useState(false);
  // pe telefon (https prin Tailscale, cu senzor): conectare si cu amprenta, nu doar cu PIN-ul
  const [cuAmprenta, setCuAmprenta] = useState(false);
  useEffect(() => {
    if (stare.sursa === 'simulator' || peEcranulCasei()) return;
    void amprentaDisponibila().then((d) => setCuAmprenta(d === 'da'));
  }, [stare.sursa]);
  const inchide = () => deschide(null);
  const amprenta = async () => {
    if (verific) return;
    setVerific(true);
    setEroare(null);
    const r = await deblocheazaCuAmprenta();
    setVerific(false);
    if (r.rezultat === 'ok') { inchide(); return; }
    setEroare(r.mesaj ?? 'Amprenta nu a fost acceptata');
  };
  // cifrele isi schimba locul la fiecare afisare: urmele de deget nu tradeaza PIN-ul
  const taste = useMemo(() => {
    const c = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const r = new Uint32Array(c.length);
    crypto.getRandomValues(r);
    for (let i = c.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [c[i], c[j]] = [c[j], c[i]]; }
    return c;
  }, []);

  // PIN de exact 6 cifre: la a 6-a cifra se verifica singur
  const verifica = async (p: string) => {
    if (p.length !== 6 || verific) return;
    setVerific(true);
    const r = await deblocheaza(p);
    setVerific(false);
    if (r === 'ok') { inchide(); return; }
    setPin('');
    setEroare({
      gresit: 'PIN gresit',
      blocat: 'Prea multe incercari. Asteptati cateva minute.',
      indisponibil: 'Casa nu raspunde. Verificati conexiunea (Tailscale / Wi-Fi) si incercati din nou.',
    }[r]);
  };
  const apasa = (d: string) => {
    if (pin.length >= 6 || verific) return;
    const nou = pin + d;
    setPin(nou);
    setEroare(null);
    if (nou.length === 6) void verifica(nou);
  };

  // taste "neumorfice" (pastile ridicate, ca butoanele Paymark); apasate se scufunda
  const tasta = 'min-h-14 rounded-2xl bg-panou text-xl font-medium tabular-nums shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.06] transition-[transform,background-color,color] duration-150 active:scale-[.96] active:bg-ok active:text-pe-primar [@media(max-height:540px)]:min-h-12';
  return (
    <Ecran eticheta="Deblocare">
      <Card className="w-full max-w-sm p-6 [@media(max-height:540px)]:p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-medium tracking-[-0.03em]">Introduceti PIN-ul</h2>
          <BtnInchide onClick={inchide} />
        </div>
        <div className="my-5 flex justify-center gap-3 [@media(max-height:540px)]:my-3" aria-label={`${pin.length} cifre introduse`}>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={`h-3.5 w-3.5 rounded-full transition-colors ${i < pin.length ? 'bg-ok' : 'bg-scris/15'}`} />
          ))}
        </div>
        {eroare && <p role="alert" className="mb-3 text-center text-sm text-accent">{eroare}</p>}
        <div className="grid grid-cols-3 gap-2">
          {taste.slice(0, 9).map((d) => (
            <button key={d} type="button" onClick={() => apasa(d)} className={tasta}>{d}</button>
          ))}
          <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} className="min-h-14 rounded-2xl text-sm text-estompat [@media(max-height:540px)]:min-h-12">Sterge</button>
          <button type="button" onClick={() => apasa(taste[9])} className={tasta}>{taste[9]}</button>
          <button type="button" onClick={() => void verifica(pin)} disabled={pin.length !== 6 || verific}
            className="min-h-14 rounded-2xl bg-primar text-sm font-semibold text-pe-primar shadow-[0_3px_0_0_color-mix(in_srgb,var(--c-primar)_55%,#000)] disabled:opacity-30 disabled:shadow-none [@media(max-height:540px)]:min-h-12">
            {verific ? '...' : 'OK'}
          </button>
        </div>
        {cuAmprenta && (
          <button type="button" onClick={() => void amprenta()} disabled={verific}
            className="mt-3 min-h-14 w-full rounded-full bg-panou text-sm font-semibold shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.06] transition-colors active:bg-ok active:text-pe-primar disabled:opacity-30">
            Intra cu amprenta
          </button>
        )}
        {stare.sursa === 'simulator' && (
          <p className="mt-4 text-center text-[11px] text-estompat">Simulator: 123456 Ion · 000000 Maria (admin) · 111111 vizitator</p>
        )}
      </Card>
    </Ecran>
  );
}

const TITLU_CAMERA = { sonerie: 'Suna la usa', prezenta: 'Cineva la usa', manual: 'Camera de la usa' } as const;

/** Camera de la usa: imaginea live de la camera Pi-ului, cu recunoastere faciala (ArcFace).
 *  Se deschide la sonerie, la senzorul de prezenta de afara sau din harta / hol. */
export function SonerieEcran() {
  const { stare, sesiune, comanda, inchideSonerie, deschide } = useCasa();
  const s = stare.sonerie;
  const [deschisa, setDeschisa] = useState(false);
  const [extinsa, setExtinsa] = useState(false);       // banda de miscare atinsa: fereastra mare
  const [faraFata, setFaraFata] = useState(false);     // a trecut un timp si camera n-a vazut pe nimeni
  const mare = sonerieMare(s) || extinsa;
  const rezultat = Boolean(s?.identificat || s?.necunoscut);
  // imaginea: pe ecran direct, pe telefon cu bilet (lib/cameraLive.ts); doar cand fereastra arata camera
  const arataCamera = !!s && s.motiv !== 'prezenta' && mare && (stare.cameraLocatie === 'hol' || s.motiv === 'manual');
  const live = useImagineCamera(arataCamera, s?.la ?? 0);

  useEffect(() => {
    setExtinsa(false);
    setFaraFata(false);
    setDeschisa(false);
  }, [s?.la]);

  // vocea: la sonerie, la recunoastere / persoana necunoscuta; nu la fiecare miscare din hol
  useEffect(() => {
    if (!s || s.motiv === 'manual' || !sonerieMare(s)) return;
    spune(s.identificat ? `${TITLU_CAMERA[s.motiv]}. Este ${s.identificat}.`
      : s.necunoscut && s.motiv === 'prezenta' ? 'Persoana necunoscuta la usa.' : `${TITLU_CAMERA[s.motiv]}.`);
  }, [s?.la, s?.identificat, s?.necunoscut]); // eslint-disable-line react-hooks/exhaustive-deps

  // se inchide singura: sonerie 60 s; doar miscare (nimeni in fata camerei) 20 s
  useEffect(() => {
    if (!s || s.motiv === 'manual') return;              // deschisa de mana: ramane pana o inchideti
    const t = setTimeout(inchideSonerie, mare ? 60_000 : 20_000);
    return () => clearTimeout(t);
  }, [s?.la, s?.identificat, mare]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Se verifica fata..." nu ramane la nesfarsit: dupa 15 s fara nicio fata, spunem asta
  useEffect(() => {
    if (!s || rezultat) return;
    const t = setTimeout(() => setFaraFata(true), 15_000);
    return () => clearTimeout(t);
  }, [s?.la, rezultat]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return null;
  // Miscarea / prezenta din hol NU mai deschide nimic pe ecran (nici banda, nici fereastra la recunoastere):
  // incarca ecranul aproape mereu. Raman soneria (butonul de la usa) si camera deschisa de mana.
  if (s.motiv === 'prezenta') return null;
  if (!mare) {
    // doar miscare la usa: banda mica, fara imagine (camera nu trimite video degeaba), fara voce
    return (
      <div role="status" className="fixed inset-x-3 top-20 z-40 mx-auto flex max-w-xl items-center gap-3 rounded-3xl bg-panou p-2.5 pl-3 shadow-[var(--umbra-card)] ring-1 ring-atentie/60"
        style={{ animation: 'ridica .4s cubic-bezier(.2,.8,.2,1) both' }}>
        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-atentie/15 text-atentie-scris">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="7" width="13" height="10" rx="2" /><path d="m16 11 5-3v8l-5-3" />
          </svg>
          {!faraFata && <span className="absolute right-1.5 top-1.5 h-2 w-2 animate-pulse rounded-full bg-atentie" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-estompat">Miscare la usa · Hol</span>
          <span className="block truncate font-semibold">{faraFata ? 'Nu se vede nicio fata la camera' : 'Se verifica fata...'}</span>
        </span>
        <button type="button" className={`${btnSecundar} shrink-0`} onClick={() => setExtinsa(true)}>Vezi camera</button>
        <button type="button" aria-label="Inchide" onClick={inchideSonerie} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-xl text-estompat">×</button>
      </div>
    );
  }
  const poateVedea = Boolean(sesiune && sesiune.rol !== 'vizitator');   // vizitatorul nu vede camera
  // Camera mutata in alta incapere (dormitor, baie...): acolo NU e camera de la usa. Deschisa de mana, doar
  // recunoaste fata (urmarire) si asteapta gestul de ajutor; usa nu se deschide de acolo (backend + viziune).
  // Soneria cat timp camera e in alta incapere: fara imagine (ar fi imaginea din incapere, nu de la usa).
  const laUsa = stare.cameraLocatie === 'hol';
  const inIncapere = !laUsa && s.motiv === 'manual';
  const numeIncapere = NUME_CAMERA[stare.cameraLocatie].toLowerCase();
  const [stareText, ton] = s.identificat
    ? [`${s.identificat} - recunoscut`, 'text-primar']
    : s.necunoscut ? ['Persoana necunoscuta', 'text-accent']
      : inIncapere ? ['Camera urmareste incaperea', 'text-scris']
        : faraFata ? ['Nu se vede nicio fata la camera', 'text-estompat']
          : [s.motiv === 'manual' ? 'Camera porneste...' : 'Se verifica fata...', 'text-scris'];

  return (
    <Ecran eticheta={laUsa ? 'Camera de la usa' : inIncapere ? `Camera din ${NUME_CAMERA[stare.cameraLocatie]}` : TITLU_CAMERA[s.motiv]}>
      <Card className="w-full max-w-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-atentie-scris">{inIncapere ? `Camera activa · ${NUME_CAMERA[stare.cameraLocatie]}` : `${TITLU_CAMERA[s.motiv]} · Hol`}</span>
          {stare.viziune.model && <span className="font-mono text-[10px] text-estompat">{stare.viziune.model === 'arcface' ? 'ArcFace' : 'SFace'}</span>}
        </div>
        {/* inaltimea da marimea (4:3 ca senzorul camerei), ca sa incapa si pe ecranul de 7" */}
        <div className="relative mx-auto mt-2 grid aspect-[4/3] h-[calc(44vh/var(--marime,1))] max-w-full place-items-center overflow-hidden rounded-xl bg-fond text-center text-sm text-estompat">
          {live.src ? (
            // fluxul MJPEG: chenarul si numele sunt desenate de serviciul de viziune
            // eslint-disable-next-line @next/next/no-img-element
            <img src={live.src} alt={inIncapere ? `Camera din ${numeIncapere}, imagine live` : 'Camera de la usa, imagine live'} className="h-full w-full object-contain" />
          ) : !laUsa && !inIncapere ? (
            <span className="px-6">Camera video e acum in {numeIncapere}: la usa nu e nicio imagine.</span>
          ) : sesiune ? (
            <span className="px-6">{live.motiv}</span>
          ) : (
            <span className="flex flex-col items-center gap-3 px-6">
              Deblocati (locatar sau administrator) ca sa vedeti imaginea.
              <button type="button" className={btnSecundar} onClick={() => deschide('pin')}>Deblocheaza</button>
            </span>
          )}
        </div>
        {/* subtitrare mare pentru cine nu aude soneria: cine e la usa, scris cat mai vizibil */}
        <h2 className={`mt-2 font-semibold ${s.identificat || s.necunoscut ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'} ${ton}`}>{stareText}</h2>
        {s.mesaj && !s.identificat && !inIncapere && <p className="mt-1 text-sm text-estompat">{s.mesaj}</p>}
        {inIncapere ? (
          <>
            <p className="mt-2 flex items-center gap-3 rounded-2xl bg-accent/10 p-3 text-sm ring-1 ring-accent/40">
              <span aria-hidden className="text-2xl">✋</span>
              <span>Ajutor fara telefon: ridicati mana deasupra umarului si tineti-o sus 2 secunde. Camera cheama ajutorul (SOS).</span>
            </p>
            <button type="button" className={`${btnSecundar} mt-3 w-full`} onClick={inchideSonerie}>Inchide</button>
          </>
        ) : (
        <div className="mt-3 grid grid-cols-2 gap-3">
          {poateVedea ? (
            <button type="button" disabled={deschisa} className={btnPrimar} onClick={() => { comanda('USA:DESCHIDE'); setDeschisa(true); }}>
              {deschisa ? 'Usa se deschide (5 s)' : 'Deschide usa'}
            </button>
          ) : <span className="self-center text-xs text-estompat">Usa: doar locatarii</span>}
          <button type="button" className={btnSecundar} onClick={inchideSonerie}>Inchide</button>
        </div>
        )}
      </Card>
    </Ecran>
  );
}

/** La ora stabilita: ecran mare cu textul, citit cu voce. "Discret" pe ecran blocat = fara text. */
export function ReminderEcran() {
  const { sunaAcum, sesiune, bifeaza, amana } = useCasa();
  const acum = useAcum();
  const r = sunaAcum[0];

  useEffect(() => {
    if (!r) return;
    const d = new Date(acum);
    const text = r.discret && !sesiune ? 'Aveti un reminder.' : `${r.pentru}, este ora ${d.getHours()}${d.getMinutes() ? ` si ${d.getMinutes()} minute` : ''}. ${r.text}.`;
    spune(text);
  }, [r?.id, r?.amanatPana]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!r) return null;
  const ascuns = r.discret && !sesiune;
  return (
    <Ecran eticheta="Reminder">
      <Card className="w-full max-w-lg p-8 text-center">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-atentie-scris">Reminder · {r.ora ?? ''}</span>
        <h2 className="mt-3 text-4xl font-semibold leading-tight">{ascuns ? 'Aveti un reminder' : r.text}</h2>
        {!ascuns && <p className="mt-2 text-estompat">pentru {r.pentru}</p>}
        <div className="mt-8 grid grid-cols-2 gap-3">
          <button type="button" className={`${btnPrimar} min-h-16 text-lg`} onClick={() => bifeaza(r.id, true)}>Am facut</button>
          <button type="button" className={`${btnSecundar} min-h-16 text-lg`} onClick={() => amana(r.id, 10)}>Peste 10 minute</button>
        </div>
      </Card>
    </Ecran>
  );
}

export function RaportCurent() {
  const { stare, inchideRaport } = useCasa();
  if (!stare.raportCurent) return null;
  return (
    <Ecran eticheta="Raport pana de curent">
      <Card className="w-full max-w-md p-6">
        <h2 className="text-lg font-semibold text-primar">Curentul a revenit</h2>
        <p className="mt-2 text-sm text-scris">{stare.raportCurent}</p>
        <button type="button" className={`${btnPrimar} mt-5 w-full`} onClick={inchideRaport}>Am inteles</button>
      </Card>
    </Ecran>
  );
}

const TEME: { id: Tema; nume: string; icon: string }[] = [
  { id: 'luminoasa', nume: 'Luminoasa', icon: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z' },
  { id: 'intunecata', nume: 'Intunecata', icon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z' },
  { id: 'automata', nume: 'Automata', icon: 'M12 3a9 9 0 1 0 0 18V3zM12 3a9 9 0 0 1 0 18' },
];

const subtitlu = 'mt-4 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat';

const COMUTATOARE: { id: Exclude<keyof Acces, 'daltonism' | 'mana'>; grup: string; nume: string }[] = [
  { id: 'contrast', grup: 'Contrast si culori', nume: 'Contrast ridicat' },
  { id: 'inversat', grup: 'Contrast si culori', nume: 'Inversare culori' },
  { id: 'gri', grup: 'Contrast si culori', nume: 'Tonuri de gri' },
  { id: 'font', grup: 'Lizibilitate', nume: 'Font usor de citit' },
  { id: 'spatiat', grup: 'Lizibilitate', nume: 'Spatiere larga (dislexie)' },
  { id: 'fara-animatii', grup: 'Miscare', nume: 'Opreste animatiile' },
  { id: 'calm', grup: 'Miscare', nume: 'Mod calm (fara clipiri si sunete)' },
  { id: 'tremor', grup: 'Miscare', nume: 'Anti-tremor (tine apasat)' },
  { id: 'scanare', grup: 'Miscare', nume: 'Scanare cu un singur buton' },
];

/** Citeste cu voce tare textul paginii (si daca Naratorul e oprit): pentru cine nu vede bine ecranul. */
function citesteEcranul() {
  const text = (document.querySelector('main') as HTMLElement | null)?.innerText ?? '';
  spune(text.replace(/\s+/g, ' ').trim().slice(0, 1500) || 'Nu e nimic de citit pe ecran.', true);
}
const DALTONISM: { id: Acces['daltonism']; nume: string }[] = [
  { id: '', nume: 'Normal' }, { id: 'rg', nume: 'Rosu-verde' }, { id: 'ag', nume: 'Albastru-galben' },
];

const MANA: { id: Acces['mana']; nume: string }[] = [
  { id: '', nume: 'Oprit' }, { id: 'stanga', nume: '← Stanga' }, { id: 'dreapta', nume: 'Dreapta →' },
];

/** Un singur buton, folosit in Setari si in Accesibilitate: totul inapoi la starea initiala. */
function ButonReset({ dupa }: { dupa?: () => void }) {
  const { reseteaza } = useTema();
  return (
    <button type="button" onClick={() => { reseteaza(); setVoce(false); dupa?.(); }} className={`${btnSecundar} mt-4 w-full`}>
      Reseteaza setarile
    </button>
  );
}

export function Accesibilitate() {
  const { deschide } = useCasa();
  const { marime, setMarime, acces, setAcces } = useTema();
  const comutatoare = (grup: string) => COMUTATOARE.filter((c) => c.grup === grup).map((c) => (
    <div key={c.id} className="flex min-h-12 items-center justify-between gap-3">
      <span className="text-sm font-medium">{c.nume}</span>
      <Toggle label={c.nume} pornit={acces[c.id]} onClick={() => setAcces({ [c.id]: !acces[c.id] })} />
    </div>
  ));
  const treapta = MARIMI.indexOf(marime);
  const buton = 'grid h-16 w-16 shrink-0 place-items-center rounded-full bg-panou text-2xl font-bold shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.07] active:scale-95 disabled:opacity-40';
  return (
    <Ecran eticheta="Accesibilitate">
      <Card className="ridica w-full max-w-sm p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Accesibilitate</h2>
          <BtnInchide onClick={() => deschide(null)} />
        </div>

        <h3 className="mt-3 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">Marime text si butoane</h3>
        <div className="mt-2 flex items-center justify-between gap-3">
          <button type="button" aria-label="Micsoreaza" disabled={treapta <= 0} onClick={() => setMarime(MARIMI[treapta - 1])} className={buton}>A−</button>
          <span role="status" className="text-2xl font-semibold tabular-nums">{Math.round(marime * 100)}%</span>
          <button type="button" aria-label="Mareste" disabled={treapta >= MARIMI.length - 1} onClick={() => setMarime(MARIMI[treapta + 1])} className={buton}>A+</button>
        </div>

        <h3 className={subtitlu}>Folosire cu o mana</h3>
        <p className="mt-1 text-xs text-estompat">Aduna interfata spre partea aleasa, ca sa ajungi la tot cu degetul mare.</p>
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Folosire cu o mana">
          {MANA.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={acces.mana === m.id} onClick={() => setAcces({ mana: m.id })}
              className={`min-h-12 rounded-2xl border px-1 text-xs font-semibold active:scale-95 ${acces.mana === m.id ? 'border-primar bg-primar text-pe-primar' : 'border-scris/15 bg-panou text-scris'}`}>
              {m.nume}
            </button>
          ))}
        </div>

        <h3 className={subtitlu}>Contrast si culori</h3>
        {comutatoare('Contrast si culori')}
        <p className="mt-1 text-sm font-medium">Daltonism</p>
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Daltonism">
          {DALTONISM.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={acces.daltonism === d.id} onClick={() => setAcces({ daltonism: d.id })}
              className={`min-h-12 rounded-2xl border px-1 text-xs font-semibold active:scale-95 ${acces.daltonism === d.id ? 'border-primar bg-primar text-pe-primar' : 'border-scris/15 bg-panou text-scris'}`}>
              {d.nume}
            </button>
          ))}
        </div>

        <h3 className={subtitlu}>Lizibilitate</h3>
        {comutatoare('Lizibilitate')}
        <button type="button" onClick={citesteEcranul} className={`${btnSecundar} mt-2 w-full`}>Citeste ecranul cu voce</button>
        <h3 className={subtitlu}>Miscare</h3>
        {comutatoare('Miscare')}
        <p className="mt-1 text-xs text-estompat">Scanare: evidentiez pe rand butoanele; apesi ALEGE (sau Space / un comutator USB) cand ajunge la cel dorit.</p>
        <ButonReset />
      </Card>
    </Ecran>
  );
}

export function Setari() {
  const { stare, scenariu, deschide } = useCasa();
  const { tema, setTema, luminozitate, setLuminozitate } = useTema();
  const [voce, setV] = useState(voceActiva());
  return (
    <Ecran eticheta="Setari">
      <Card className="ridica w-full max-w-md p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Setari</h2>
          <BtnInchide onClick={() => deschide(null)} />
        </div>

        <h3 className="mt-3 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">Tema</h3>
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tema">
          {TEME.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={tema === t.id} onClick={() => setTema(t.id)}
              className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-semibold transition-all duration-200 active:scale-95 ${tema === t.id ? 'border-primar bg-primar text-pe-primar shadow-[0_6px_16px_-8px_var(--c-primar)]' : 'border-scris/15 bg-panou text-scris'}`}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
              {t.nume}
            </button>
          ))}
        </div>
        {tema === 'automata' && <p className="mt-1.5 text-[11px] text-estompat">Intunecata intre 20:00 si 07:00.</p>}

        <h3 className="mt-4 flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">
          Luminozitate <span className="text-scris">{Math.round(luminozitate * 100)}%</span>
        </h3>
        <div className="mt-2 flex items-center gap-3">
          <button type="button" aria-label="Mai intunecat" onClick={() => setLuminozitate(luminozitate - 0.1)} className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-scris/15 text-xl font-bold active:scale-95">−</button>
          <input type="range" min={LUMINOZITATE_MIN} max={LUMINOZITATE_MAX} step={0.05} value={luminozitate}
            onChange={(e) => setLuminozitate(Number(e.target.value))} aria-label="Luminozitate"
            className="h-12 w-full cursor-pointer accent-[var(--c-primar)]" />
          <button type="button" aria-label="Mai luminos" onClick={() => setLuminozitate(luminozitate + 0.1)} className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-scris/15 text-xl font-bold active:scale-95">+</button>
        </div>
        {Math.abs(luminozitate - 1) > 0.01 && (
          <button type="button" onClick={() => setLuminozitate(1)} className="mt-1 text-xs font-semibold text-primar">Revino la 100%</button>
        )}

        <label className="mt-4 flex min-h-12 items-center justify-between gap-3 border-t border-scris/[.08] pt-3">
          <span>
            <span className="block text-sm font-medium">Narator</span>
            <span className="block text-[11px] text-estompat">Citeste cu voce alertele si mesajele de pe ecran.</span>
          </span>
          <input type="checkbox" className="h-6 w-6 accent-[var(--c-primar)]" checked={voce} onChange={(e) => { setVoce(e.target.checked); setV(e.target.checked); }} />
        </label>
        <NotificariTelefon />
        {(stare.sursa === 'simulator' || stare.conectat) && (
          <>
            <h3 className="mt-3 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-estompat">
              {stare.sursa === 'simulator' ? 'Test (simulator)' : 'Test (prezentare: camerele simulate)'}
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {SCENARII.filter((s) => s.id !== 'profile' || stare.sursa === 'live').map((s) => (
                <button key={s.id} type="button" className={btnSecundar} onClick={() => { scenariu(s.id); deschide(null); }}>
                  {s.id === 'curent' && !stare.sistem.curent && stare.sursa === 'live' ? 'Revine curentul' : s.nume}
                </button>
              ))}
            </div>
            <Link href="/demo" onClick={() => deschide(null)} className={`${btnPrimar} mt-2 w-full`}>Demo-uri prezentare</Link>
          </>
        )}
        <ButonReset dupa={() => setV(true)} />
      </Card>
    </Ecran>
  );
}
