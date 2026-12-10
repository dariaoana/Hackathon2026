'use client';

// Divertisment (sub planul casei, in Acasa): ce se asculta pe Spotify, play/pauza, piesa
// anterioara/urmatoarea si volumul. Contul se conecteaza o singura data, cu un cod QR scanat de
// pe telefon (backend/app/spotify.py). Pe ecranul casei controlul merge si fara PIN.
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { adresaApi, useCasa } from '@/lib/casa';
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

const VERIFICARE_MS = 4000;

const timp = (ms = 0) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

const Icon = ({ d, plin = false, className = 'h-6 w-6' }: { d: string; plin?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill={plin ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const ICON = {
  play: 'M7 4.5v15l12-7.5z',
  pauza: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z',
  urmatoarea: 'M5 5v14l10-7zM18 5v14',
  anterioara: 'M19 5v14L9 12zM6 5v14',
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  nota: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
};

export default function Divertisment() {
  const { sesiune, stare: casa, deschide } = useCasa();
  const [s, setS] = useState<StareSpotify | null>(null);
  const [eroare, setEroare] = useState<string | null>(null);
  const [qr, setQr] = useState<{ svg: string; pana: number } | null>(null);
  const [volum, setVolum] = useState<number | null>(null);    // ce trage degetul, inainte sa ajunga la Spotify
  const [progres, setProgres] = useState(0);
  const [copertaRupta, setCopertaRupta] = useState<string | null>(null);   // fara internet: pictograma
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

  useEffect(() => {
    if (!live) return;
    void incarca();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void incarca(); }, VERIFICARE_MS);
    return () => clearInterval(t);
  }, [live, incarca]);

  // bara de progres merge si intre verificari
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

  return (
    <Card className="mt-3 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-medium tracking-[-0.02em]">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#1db954]/15 text-[#1db954]"><Icon d={ICON.nota} className="h-4.5 w-4.5" /></span>
          Divertisment
        </h2>
        {s?.conectat && sesiune && (
          <button type="button" onClick={() => void deconecteaza()} className="text-xs text-estompat underline-offset-2 hover:text-accent hover:underline">Deconecteaza Spotify</button>
        )}
      </div>

      {!live ? (
        <p className="text-sm text-estompat">Muzica merge doar cu sistemul real (nu in simulator).</p>
      ) : !s ? (
        <p className="text-sm text-estompat">Incarc...</p>
      ) : !s.configurat ? (
        <p className="text-sm text-estompat">
          Spotify nu e configurat inca. Administratorul pune <span className="font-mono text-xs">SPOTIFY_CLIENT_ID</span> si{' '}
          <span className="font-mono text-xs">SPOTIFY_REDIRECT_URI</span> in .env-ul casei (vezi backend/.env.example).
        </p>
      ) : !s.date_deblocate ? (
        <p className="text-sm text-estompat">Datele casei sunt blocate: contul Spotify se foloseste dupa deblocare (stick-ul cu cheia).</p>
      ) : !s.conectat ? (
        qr ? (
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
            <div className="h-44 w-44 shrink-0 rounded-2xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <div className="space-y-2 text-sm">
              <p className="font-semibold">Scanati codul cu telefonul</p>
              <p className="text-estompat">
                Telefonul trebuie sa fie in reteaua casei (Tailscale). Intrati in contul Spotify si apasati „Agree”.
                Codul merge 5 minute, o singura data.
              </p>
              <button type="button" className={btnSecundar} onClick={() => setQr(null)}>Anuleaza</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-estompat">
              Conectati contul Spotify al casei: apoi puteti opri, porni si schimba piesele si volumul de aici.
              {!sesiune && ' Cere PIN-ul unui locatar.'}
            </p>
            <button type="button" className={`${btnPrimar} shrink-0`} onClick={() => void conecteaza()}>Conecteaza Spotify</button>
          </div>
        )
      ) : !redare?.activ ? (
        <p className="text-sm text-estompat">
          Spotify e conectat. Porniti o piesa in aplicatia Spotify (telefon, laptop, boxa), apoi o controlati de aici.
        </p>
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {redare.coperta && copertaRupta !== redare.coperta ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={redare.coperta} alt="" onError={() => setCopertaRupta(redare.coperta ?? null)} className="h-20 w-20 shrink-0 rounded-2xl object-cover shadow-[var(--umbra-pastila)]" />
            ) : (
              <span className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-fond text-estompat"><Icon d={ICON.nota} /></span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{redare.titlu || '—'}</p>
              <p className="truncate text-sm text-estompat">{redare.artist}</p>
              <div className="mt-2 flex items-center gap-2 font-mono text-[10px] text-estompat">
                <span>{timp(progres)}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-scris/10">
                  <span className="block h-full rounded-full bg-[#1db954]" style={{ width: `${redare.durata_ms ? Math.min(100, (progres / redare.durata_ms) * 100) : 0}%` }} />
                </span>
                <span>{timp(redare.durata_ms)}</span>
              </div>
              {redare.dispozitiv && <p className="mt-1 truncate text-[11px] text-estompat">pe {redare.dispozitiv}</p>}
            </div>
          </div>

          <div className="flex flex-col items-center gap-3">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Piesa anterioara" className={`${btnSecundar} h-12! w-12! px-0!`} onClick={() => void comanda('anterioara')}>
                <Icon d={ICON.anterioara} plin className="h-5 w-5" />
              </button>
              <button type="button" aria-label={ruleaza ? 'Pauza' : 'Porneste'} className={`${btnPrimar} h-14! w-14! px-0!`} onClick={() => void comanda(ruleaza ? 'pauza' : 'play')}>
                <Icon d={ruleaza ? ICON.pauza : ICON.play} plin />
              </button>
              <button type="button" aria-label="Piesa urmatoare" className={`${btnSecundar} h-12! w-12! px-0!`} onClick={() => void comanda('urmatoarea')}>
                <Icon d={ICON.urmatoarea} plin className="h-5 w-5" />
              </button>
            </div>
            {redare.volum_reglabil && vol !== null ? (
              <div className="flex w-56 items-center gap-2">
                <button type="button" aria-label="Mai incet" className="grid h-10 w-10 shrink-0 place-items-center rounded-full ring-1 ring-scris/15 active:scale-95" onClick={() => schimbaVolum(vol - 10)}>
                  <Icon d={ICON.minus} className="h-4 w-4" />
                </button>
                <input type="range" min={0} max={100} step={1} value={vol} aria-label="Volum"
                  onChange={(e) => schimbaVolum(Number(e.target.value))} className="h-10 w-full cursor-pointer accent-[#1db954]" />
                <button type="button" aria-label="Mai tare" className="grid h-10 w-10 shrink-0 place-items-center rounded-full ring-1 ring-scris/15 active:scale-95" onClick={() => schimbaVolum(vol + 10)}>
                  <Icon d={ICON.plus} className="h-4 w-4" />
                </button>
                <span className="w-8 text-right font-mono text-xs text-estompat">{vol}</span>
              </div>
            ) : (
              <p className="text-[11px] text-estompat">Volumul se schimba din dispozitiv.</p>
            )}
          </div>
        </div>
      )}

      {(eroare || s?.eroare) && <p role="alert" className="mt-3 text-sm text-accent">{eroare ?? s?.eroare}</p>}
    </Card>
  );
}
