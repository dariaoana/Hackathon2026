'use client';

// Divertisment (sub planul casei, in Acasa): un selector Spotify / Radio, cu un slide intre ele.
// Acelasi player pentru amandoua: coperta si numele, butonul mare play/stop, iar sub el
// sagetile de o parte si de alta a barei (la Spotify bara piesei, la radio doar sagetile).
// Spotify: contul se conecteaza o data, cu un cod QR (backend/app/spotify.py).
// Radio: lib/radio.tsx (un singur <audio>, merge si cand schimbi pagina).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { adresaApi, useCasa } from '@/lib/casa';
import { POSTURI, useRadio } from '@/lib/radio';
import { Card, btnPrimar, btnSecundar } from './ui';

interface Redare {
  activ: boolean;
  ruleaza?: boolean;
  titlu?: string;
  artist?: string;
  album?: string;
  coperta?: string | null;
  progres_ms?: number;
  durata_ms?: number;
  dispozitiv?: string;
  volum?: number | null;
  volum_reglabil?: boolean;
}
interface StareSpotify {
  configurat: boolean;
  conectat: boolean;
  redare: Redare | null;
  eroare: string | null;
  date_deblocate: boolean;
}
type Sursa = 'spotify' | 'radio';

const VERIFICARE_MS = 4000;
const CHEIE_SURSA = 'casa-divertisment';
const VERDE_SPOTIFY = '#1db954';

const timp = (ms = 0) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

const Icon = ({ d, plin = false, className = 'h-6 w-6' }: { d: string; plin?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill={plin ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const ICON = {
  play: 'M8 5.5v13l10.5-6.5z',
  pauza: 'M7.5 5h3v14h-3zM13.5 5h3v14h-3z',
  stop: 'M7 7h10v10H7z',
  urmatoarea: 'M5 5v14l10-7zM18 5v14',
  anterioara: 'M19 5v14L9 12zM6 5v14',
  stanga: 'M15 5l-7 7 7 7',
  dreapta: 'M9 5l7 7-7 7',
  nota: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  radio: 'M4 9h16v11H4zM8 9l9-5M8 14.5h.01M15 13a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  difuzor: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4z',
  difuzorTare: 'M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
};

/* ------------------------------------------------------------------ bucati comune ale playerului */

const btnSageata = 'grid h-14 w-14 shrink-0 place-items-center rounded-full bg-panou text-scris shadow-[var(--umbra-pastila)] ring-1 ring-scris/[.07] transition-transform duration-150 active:scale-90';

function ButonMare({ ruleaza, eticheta, culoare, onClick, iconOprit = ICON.pauza, seIncarca, mare }: {
  ruleaza: boolean; eticheta: string; culoare: string; onClick: () => void; iconOprit?: string; seIncarca?: boolean; mare?: boolean;
}) {
  return (
    <button type="button" aria-label={eticheta} onClick={onClick}
      className={`relative grid ${mare ? 'h-20 w-20' : 'h-16 w-16'} place-items-center rounded-full text-white shadow-[inset_0_1px_0_rgb(255_255_255/.35),inset_0_-2px_0_rgb(0_0_0/.12),0_10px_24px_-10px_var(--culoare)] transition-[transform,background-color] duration-300 active:scale-90`}
      style={{ background: `linear-gradient(180deg, rgb(255 255 255 / .18), transparent 60%), ${culoare}`, ['--culoare' as string]: culoare }}>
      {seIncarca && (
        // rotirea pe un <span>, nu pe <svg>: ramane pe placa video si cu interfata marita (components/Puls.tsx)
        <span className="absolute inset-0" aria-hidden style={{ animation: 'rotire 1.1s linear infinite' }}>
          <svg viewBox="0 0 64 64" className="h-full w-full">
            <circle cx="32" cy="32" r="30" fill="none" stroke="rgb(255 255 255 / .85)" strokeWidth="3" strokeLinecap="round" strokeDasharray="40 160" />
          </svg>
        </span>
      )}
      <span key={ruleaza ? 'oprit' : 'pornit'} className="aparitie">
        <Icon d={ruleaza ? iconOprit : ICON.play} plin className={mare ? 'h-9 w-9' : 'h-7 w-7'} />
      </span>
    </button>
  );
}

function Volum({ valoare, onChange, culoare }: { valoare: number; onChange: (v: number) => void; culoare: string }) {
  return (
    <div className="flex w-full max-w-72 items-center gap-2 text-estompat">
      <button type="button" aria-label="Mai incet" className="grid h-10 w-10 shrink-0 place-items-center rounded-full active:scale-90" onClick={() => onChange(valoare - 10)}>
        <Icon d={ICON.difuzor} className="h-5 w-5" />
      </button>
      <input type="range" min={0} max={100} step={1} value={valoare} aria-label="Volum"
        onChange={(e) => onChange(Number(e.target.value))} className="h-10 w-full cursor-pointer" style={{ accentColor: culoare }} />
      <button type="button" aria-label="Mai tare" className="grid h-10 w-10 shrink-0 place-items-center rounded-full active:scale-90" onClick={() => onChange(valoare + 10)}>
        <Icon d={ICON.difuzorTare} className="h-5 w-5" />
      </button>
    </div>
  );
}

/** Asezarea comuna: coperta + nume in stanga, comenzile in dreapta (unele sub altele pe telefon). */
function Player({ coperta, titlu, detaliu, buton, rand, jos }: {
  coperta: ReactNode; titlu: ReactNode; detaliu: ReactNode; buton: ReactNode; rand: ReactNode; jos?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:gap-6">
      <div className="flex w-full min-w-0 items-center gap-3 sm:flex-1">
        {coperta}
        <div className="min-w-0 flex-1">{titlu}<div className="text-sm text-estompat">{detaliu}</div></div>
      </div>
      <div className="flex w-full flex-col items-center gap-2 sm:w-80">
        {buton}
        <div className="flex w-full items-center gap-3">{rand}</div>
        {jos}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Spotify */

function PanouSpotify({ vizibil }: { vizibil: boolean }) {
  const { sesiune, stare: casa, deschide } = useCasa();
  const [s, setS] = useState<StareSpotify | null>(null);
  const [eroare, setEroare] = useState<string | null>(null);
  const [qr, setQr] = useState<{ svg: string; pana: number } | null>(null);
  const [volum, setVolum] = useState<number | null>(null);    // ce trage degetul, inainte sa ajunga la Spotify
  const [progres, setProgres] = useState(0);
  const [copertaRupta, setCopertaRupta] = useState<string | null>(null);   // fara internet: pictograma
  const [directie, setDirectie] = useState<1 | -1>(1);
  const token = sesiune?.token;
  const live = casa.sursa === 'live';

  const cere = useCallback(async (metoda: 'GET' | 'POST', cale: string, corp?: unknown) => {
    try {
      const r = await fetch(`${adresaApi()}/spotify/${cale}`, {
        method: metoda,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: corp === undefined ? undefined : JSON.stringify(corp),
      });
      const d = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, d };
    } catch {
      return { ok: false, status: 0, d: { detail: 'Casa nu raspunde.' } };
    }
  }, [token]);

  const incarca = useCallback(async () => {
    const r = await cere('GET', 'stare');
    if (r.ok) setS(r.d as StareSpotify);
  }, [cere]);

  // starea se cere doar cat e ales panoul Spotify (mai putine cereri pe Pi)
  useEffect(() => {
    if (!live || !vizibil) return;
    void incarca();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void incarca(); }, VERIFICARE_MS);
    return () => clearInterval(t);
  }, [live, vizibil, incarca]);

  // bara piesei merge si intre verificari
  const redare = s?.redare;
  useEffect(() => {
    setProgres(redare?.progres_ms ?? 0);
    if (!redare?.ruleaza) return;
    const t = setInterval(() => setProgres((p) => Math.min(p + 1000, redare.durata_ms ?? p)), 1000);
    return () => clearInterval(t);
  }, [redare?.progres_ms, redare?.ruleaza, redare?.durata_ms, redare?.titlu]);

  // codul QR dispare cand contul s-a conectat sau cand expira
  useEffect(() => {
    if (!qr) return;
    if (s?.conectat) { setQr(null); return; }
    const t = setTimeout(() => setQr(null), Math.max(0, qr.pana - Date.now()));
    return () => clearTimeout(t);
  }, [qr, s?.conectat]);

  const comanda = async (actiune: string, valoare?: number) => {
    setEroare(null);
    if (actiune === 'urmatoarea') setDirectie(1);
    if (actiune === 'anterioara') setDirectie(-1);
    const r = await cere('POST', 'comanda', valoare === undefined ? { actiune } : { actiune, valoare });
    if (!r.ok) setEroare(String(r.d.detail ?? 'Comanda nu a mers.'));
    setTimeout(() => void incarca(), 400);
  };

  // volumul: trimis cand degetul se opreste (nu la fiecare pas al glisorului)
  const temporizare = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schimbaVolum = (v: number) => {
    const nou = Math.max(0, Math.min(100, Math.round(v)));
    setVolum(nou);
    if (temporizare.current) clearTimeout(temporizare.current);
    temporizare.current = setTimeout(() => { void comanda('volum', nou).then(() => setVolum(null)); }, 350);
  };

  const conecteaza = async () => {
    setEroare(null);
    if (!sesiune) { deschide('pin'); return; }
    const r = await cere('POST', 'conectare');
    if (!r.ok) { setEroare(String(r.d.detail ?? 'Nu s-a putut genera codul.')); return; }
    const svg = await QRCode.toString(String(r.d.url), { type: 'svg', margin: 1, color: { dark: '#264653', light: '#ffffff' } });
    setQr({ svg, pana: Date.now() + Number(r.d.expira_in ?? 300) * 1000 });
  };

  const deconecteaza = async () => {
    if (!sesiune) { deschide('pin'); return; }
    await cere('POST', 'deconectare');
    void incarca();
  };

  const vol = volum ?? redare?.volum ?? null;
  const ruleaza = Boolean(redare?.ruleaza);
  const mesaj = (t: ReactNode) => <p className="mx-auto max-w-md py-4 text-center text-sm text-estompat">{t}</p>;

  let continut: ReactNode;
  if (!live) continut = mesaj('Spotify merge doar cu sistemul real (nu in simulator). Radioul merge oricum.');
  else if (!s) continut = mesaj('Incarc...');
  else if (!s.configurat) continut = mesaj('Spotify nu e configurat inca: administratorul pune SPOTIFY_CLIENT_ID in .env-ul casei.');
  else if (!s.date_deblocate) continut = mesaj('Datele casei sunt blocate: contul Spotify se foloseste dupa deblocare (stick-ul cu cheia).');
  else if (!s.conectat) {
    continut = qr ? (
      <div className="ridica flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
        <div className="h-40 w-40 shrink-0 rounded-2xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr.svg }} />
        <div className="max-w-xs space-y-2 text-sm">
          <p className="font-semibold">Scanati codul cu telefonul</p>
          <p className="text-estompat">Telefonul trebuie sa fie in reteaua casei (Tailscale). Codul merge 5 minute, o singura data.</p>
          <button type="button" className={btnSecundar} onClick={() => setQr(null)}>Anuleaza</button>
        </div>
      </div>
    ) : (
      <div className="flex flex-col items-center gap-3 py-2 text-center">
        <p className="max-w-md text-sm text-estompat">
          Conectati contul Spotify al casei cu un cod QR, apoi porniti si schimbati piesele de aici.
          {!sesiune && ' Cere PIN-ul unui locatar.'}
        </p>
        <button type="button" className={btnPrimar} onClick={() => void conecteaza()}>Conecteaza Spotify</button>
      </div>
    );
  } else if (!redare?.activ) {
    continut = mesaj('Spotify e conectat. Porniti o piesa in aplicatia Spotify (telefon, laptop, boxa), apoi o controlati de aici.');
  } else {
    const clasa = directie > 0 ? 'intra-dreapta' : 'intra-stanga';
    continut = (
      <Player
        coperta={redare.coperta && copertaRupta !== redare.coperta ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={redare.coperta} src={redare.coperta} alt="" onError={() => setCopertaRupta(redare.coperta ?? null)}
            className={`${clasa} h-20 w-20 shrink-0 rounded-2xl object-cover shadow-[var(--umbra-pastila)]`} />
        ) : (
          <span className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-fond text-estompat"><Icon d={ICON.nota} /></span>
        )}
        titlu={<p key={redare.titlu} className={`${clasa} truncate text-base font-semibold`}>{redare.titlu || '—'}</p>}
        detaliu={<>
          <span className="block truncate">{redare.artist}</span>
          {redare.dispozitiv && <span className="block truncate text-[11px]">pe {redare.dispozitiv}</span>}
        </>}
        buton={<ButonMare ruleaza={ruleaza} eticheta={ruleaza ? 'Pauza' : 'Porneste'} culoare={VERDE_SPOTIFY} onClick={() => void comanda(ruleaza ? 'pauza' : 'play')} />}
        rand={<>
          <button type="button" aria-label="Piesa anterioara" className={btnSageata} onClick={() => void comanda('anterioara')}>
            <Icon d={ICON.anterioara} plin className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <span className="block h-1.5 overflow-hidden rounded-full bg-scris/10">
              <span className="block h-full rounded-full transition-[width] duration-1000 ease-linear"
                style={{ width: `${redare.durata_ms ? Math.min(100, (progres / redare.durata_ms) * 100) : 0}%`, background: VERDE_SPOTIFY }} />
            </span>
            <span className="mt-1 flex justify-between font-mono text-[10px] text-estompat"><span>{timp(progres)}</span><span>{timp(redare.durata_ms)}</span></span>
          </div>
          <button type="button" aria-label="Piesa urmatoare" className={btnSageata} onClick={() => void comanda('urmatoarea')}>
            <Icon d={ICON.urmatoarea} plin className="h-5 w-5" />
          </button>
        </>}
        jos={redare.volum_reglabil && vol !== null
          ? <Volum valoare={vol} onChange={schimbaVolum} culoare={VERDE_SPOTIFY} />
          : <p className="text-[11px] text-estompat">Volumul se schimba din dispozitiv.</p>}
      />
    );
  }

  return (
    <div>
      {continut}
      {(eroare || s?.eroare) && <p role="alert" className="aparitie mt-3 text-center text-sm text-accent">{eroare ?? s?.eroare}</p>}
      {s?.conectat && sesiune && (
        <div className="mt-2 text-center">
          <button type="button" onClick={() => void deconecteaza()} className="text-xs text-estompat underline-offset-2 hover:text-accent hover:underline">Deconecteaza Spotify</button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Radio */

function PanouRadio() {
  const r = useRadio();
  const [directie, setDirectie] = useState<1 | -1>(1);
  const schimba = (pas: 1 | -1) => { setDirectie(pas); r.schimba(pas); };
  const clasa = directie > 0 ? 'intra-dreapta' : 'intra-stanga';
  const p = r.post;

  return (
    <div>
      <Player
        coperta={
          // logoul oficial al postului (public/posturi), pe alb ca sa se vada in ambele teme
          <span key={p.id} className={`${clasa} relative grid h-28 w-28 shrink-0 place-items-center overflow-hidden rounded-3xl bg-white shadow-[var(--umbra-pastila)] ring-2 sm:h-36 sm:w-36`}
            style={{ ['--tw-ring-color' as string]: p.culoare }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/posturi/${p.id}.png`} alt="" className="h-full w-full object-contain p-1.5" />
            {r.ruleaza && !r.seIncarca && !r.departe && (
              <span className="egalizator absolute bottom-1.5 flex h-4 items-end gap-0.5 rounded-full bg-black/60 px-2 py-0.5" aria-hidden>
                <i className="block h-full w-1 rounded-full bg-white" /><i className="block h-full w-1 rounded-full bg-white" /><i className="block h-full w-1 rounded-full bg-white" />
              </span>
            )}
          </span>
        }
        titlu={<p key={p.id} className={`${clasa} text-2xl font-semibold leading-tight tracking-[-0.02em] sm:text-3xl`}>{p.nume}</p>}
        detaliu={<span className="mt-1 block text-base sm:text-lg">{r.departe ? 'Canta pe ecranul casei' : r.ruleaza ? (r.seIncarca ? 'Se conecteaza...' : 'In direct') : 'Oprit'}</span>}
        buton={<ButonMare mare ruleaza={r.ruleaza} seIncarca={r.ruleaza && r.seIncarca} iconOprit={ICON.stop}
          eticheta={r.ruleaza ? 'Opreste radioul' : 'Porneste radioul'} culoare={p.culoare} onClick={r.ruleaza ? r.opreste : r.porneste} />}
        rand={<>
          <button type="button" aria-label="Postul anterior" className={btnSageata} onClick={() => schimba(-1)}>
            <Icon d={ICON.stanga} className="h-6 w-6" />
          </button>
          {/* la radio: doar sagetile; punctele arata unde esti in lista */}
          <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5" aria-hidden>
            {POSTURI.map((x, i) => (
              <i key={x.id} className="block h-1.5 rounded-full transition-all duration-300"
                style={{ width: i === r.index ? 18 : 6, background: i === r.index ? p.culoare : 'rgb(var(--c-umbra) / .18)' }} />
            ))}
          </div>
          <button type="button" aria-label="Postul urmator" className={btnSageata} onClick={() => schimba(1)}>
            <Icon d={ICON.dreapta} className="h-6 w-6" />
          </button>
        </>}
        jos={<Volum valoare={r.volum} onChange={r.seteazaVolum} culoare={p.culoare} />}
      />
      {r.eroare && <p role="alert" className="aparitie mt-3 text-center text-sm text-accent">{r.eroare}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ cartonasul */

export default function Divertisment() {
  const radio = useRadio();
  const [sursa, setSursa] = useState<Sursa>('spotify');
  useEffect(() => {
    try { if (localStorage.getItem(CHEIE_SURSA) === 'radio') setSursa('radio'); } catch { /* */ }
  }, []);
  const alege = (x: Sursa) => {
    setSursa(x);
    try { localStorage.setItem(CHEIE_SURSA, x); } catch { /* */ }
  };
  const pePrima = sursa === 'spotify';

  return (
    <Card className="mt-3 p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-medium tracking-[-0.02em]">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-primar/15 text-primar"><Icon d={ICON.nota} className="h-4.5 w-4.5" /></span>
          Divertisment
        </h2>

        {/* selectorul: pastila aluneca sub optiunea aleasa */}
        <div role="tablist" aria-label="Sursa muzicii" data-fara-glisare
          className="relative grid w-56 grid-cols-2 rounded-full bg-scris/[.07] p-1 ring-1 ring-scris/[.05]">
          <span aria-hidden className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-panou shadow-[var(--umbra-pastila)] transition-transform duration-[400ms] ease-[cubic-bezier(.2,.8,.2,1)]"
            style={{ transform: pePrima ? 'translateX(0)' : 'translateX(100%)' }} />
          {(['spotify', 'radio'] as const).map((x) => (
            <button key={x} type="button" role="tab" aria-selected={sursa === x} onClick={() => alege(x)}
              className={`relative z-10 flex min-h-10 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors duration-300 ${sursa === x ? 'text-scris' : 'text-estompat'}`}>
              {x === 'spotify' ? (
                <><i className="h-2 w-2 rounded-full" style={{ background: VERDE_SPOTIFY }} />Spotify</>
              ) : (
                <>
                  <Icon d={ICON.radio} className="h-4 w-4" />Radio
                  {radio.ruleaza && sursa !== 'radio' && <i className="h-1.5 w-1.5 rounded-full bg-accent" style={{ animation: 'puls-usa 1.6s ease-in-out infinite' }} />}
                </>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* cele doua panouri stau unul langa altul; se vede unul, cu slide intre ele */}
      <div className="overflow-hidden" data-fara-glisare>
        <div className="flex w-[200%] items-stretch transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)]"
          style={{ transform: pePrima ? 'translateX(0)' : 'translateX(-50%)' }}>
          <section className={`flex w-1/2 shrink-0 flex-col justify-center px-0.5 transition-opacity duration-500 ${pePrima ? 'opacity-100' : 'opacity-0'}`} aria-hidden={!pePrima} inert={!pePrima}>
            <PanouSpotify vizibil={pePrima} />
          </section>
          <section className={`flex w-1/2 shrink-0 flex-col justify-center px-0.5 transition-opacity duration-500 ${!pePrima ? 'opacity-100' : 'opacity-0'}`} aria-hidden={pePrima} inert={pePrima}>
            <PanouRadio />
          </section>
        </div>
      </div>
    </Card>
  );
}
