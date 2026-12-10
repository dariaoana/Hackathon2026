'use client';

// Wi-Fi si Bluetooth, in coltul din stanga sus (doar pe ecranul casei: le schimba Raspberry Pi-ul).
// Serverul de pe Pi (deploy/server_interfata.py + deploy/retea.py) vorbeste cu nmcli si bluetoothctl:
//   GET /__retea            starea pentru iconite (fara cont)
//   GET/POST /__retea/wifi  doar administratorul (o retea gresita scoate casa de pe internet)
//   GET/POST /__retea/bt    locatar sau admin (ex. casti pentru cine aude greu)
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import { btnPrimar, btnSecundar, camp } from './ui';

interface StareRetea {
  wifi: { disponibil: boolean; pornit?: boolean; conectat?: string | null; semnal?: number | null };
  bt: { disponibil: boolean; pornit?: boolean; conectate?: { mac: string; nume: string }[] };
}
interface ReteaWifi { ssid: string; semnal: number; securizata: boolean; activa: boolean }
interface DispozitivBt { mac: string; nume: string; asociat: boolean; conectat: boolean; fara_nume: boolean }

const ICON_WIFI = <><path d="M2.5 9a14 14 0 0 1 19 0" /><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0" /><path d="M8.7 16a5 5 0 0 1 6.6 0" /><path d="M12 19.5h.01" /></>;
const ICON_BT = <path d="m7 7 10 10-5 4.5v-19L17 7 7 17" />;

function Icon({ d, className = 'h-5 w-5' }: { d: ReactNode; className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;
}

function Bare({ semnal }: { semnal: number }) {
  const n = semnal >= 75 ? 4 : semnal >= 50 ? 3 : semnal >= 25 ? 2 : 1;
  return (
    <span className="flex items-end gap-[2px]" aria-label={`semnal ${semnal}%`}>
      {[1, 2, 3, 4].map((i) => <span key={i} className={`w-[3px] rounded-sm ${i <= n ? 'bg-current' : 'bg-current opacity-20'}`} style={{ height: 3 + i * 3 }} />)}
    </span>
  );
}

async function cere<T>(metoda: 'GET' | 'POST', cale: string, token?: string, corp?: unknown): Promise<{ ok: boolean; date: T & { detail?: string } }> {
  try {
    const r = await fetch(cale, {
      method: metoda,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: metoda === 'POST' ? JSON.stringify(corp ?? {}) : undefined,
    });
    const date = await r.json().catch(() => ({}));
    return { ok: r.ok, date };
  } catch {
    return { ok: false, date: { detail: 'Raspberry Pi-ul nu raspunde' } as T & { detail?: string } };
  }
}

function Fereastra({ titlu, icon, children, onInchide }: { titlu: string; icon: ReactNode; children: ReactNode; onInchide: () => void }) {
  // Portal in body: antetul are backdrop-filter, care ar prinde `fixed` inauntrul lui.
  return createPortal(
    <div role="dialog" aria-modal aria-label={titlu} className="fixed inset-0 z-[60] grid place-items-center bg-black/60 p-3 backdrop-blur-sm" onClick={onInchide}>
      <div className="card-sticla flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-[1.75rem]" onClick={(e) => e.stopPropagation()}
        style={{ animation: 'ridica .35s cubic-bezier(.2,.8,.2,1) both' }}>
        <div className="flex items-center gap-3 px-5 pb-2 pt-4">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-primar/15 text-primar"><Icon d={icon} /></span>
          <h2 className="flex-1 text-lg font-semibold">{titlu}</h2>
          <button type="button" onClick={onInchide} aria-label="Inchide" className="grid h-10 w-10 place-items-center rounded-full bg-scris/[.08] text-xl">×</button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pb-5" data-fara-glisare>{children}</div>
      </div>
    </div>
,
    document.body,
  );
}

function PanouWifi({ stare, onSchimbat, onDeblocheaza }: { stare: StareRetea['wifi']; onSchimbat: () => void; onDeblocheaza: () => void }) {
  const { sesiune } = useCasa();
  const [retele, setRetele] = useState<ReteaWifi[] | null>(null);
  const [aleasa, setAleasa] = useState<ReteaWifi | null>(null);
  const [parola, setParola] = useState('');
  const [lucrez, setLucrez] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<{ ok: boolean; text: string } | null>(null);
  // dupa rol, nu dupa token: in simulator (localhost) sesiunea nu are token; pe Pi cererile il trimit
  const admin = sesiune?.rol === 'admin';

  const cauta = useCallback(async (rescan: boolean) => {
    setLucrez('Caut retele...');
    const r = await cere<{ retele: ReteaWifi[] }>('GET', `/__retea/wifi${rescan ? '?rescan=1' : ''}`, sesiune?.token);
    setLucrez(null);
    if (r.ok) setRetele(r.date.retele); else setMesaj({ ok: false, text: r.date.detail ?? 'Eroare' });
  }, [sesiune?.token]);
  useEffect(() => { if (admin) void cauta(false); }, [admin, cauta]);

  const conecteaza = async () => {
    if (!aleasa) return;
    setLucrez(`Ma conectez la ${aleasa.ssid}...`); setMesaj(null);
    const r = await cere<{ ok: boolean }>('POST', '/__retea/wifi', sesiune?.token, { ssid: aleasa.ssid, parola: aleasa.securizata && !aleasa.activa ? parola : undefined });
    setLucrez(null); setParola('');
    setMesaj({ ok: r.ok, text: r.date.detail ?? (r.ok ? 'Conectat' : 'Eroare') });
    if (r.ok) { setAleasa(null); onSchimbat(); void cauta(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-2xl bg-scris/[.05] px-4 py-3">
        <span className="text-sm text-estompat">Acum:</span>
        <span className="flex-1 truncate font-semibold">{!stare.disponibil ? 'Wi-Fi indisponibil' : stare.conectat ?? 'neconectat'}</span>
        {stare.semnal != null && <span className="text-ok"><Bare semnal={stare.semnal} /></span>}
      </div>
      {!admin ? (
        <div className="space-y-3 text-sm text-estompat">
          <p>Reteaua Wi-Fi o schimba doar administratorul: o retea gresita ar scoate casa de pe internet (telefoanele nu ar mai primi alertele).</p>
          <button type="button" className={btnPrimar} onClick={onDeblocheaza}>Deblocheaza cu PIN-ul de admin</button>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-estompat">Retele in raza</span>
            <button type="button" className="rounded-full bg-scris/[.07] px-3 py-1.5 text-xs font-semibold" disabled={!!lucrez} onClick={() => void cauta(true)}>Cauta din nou</button>
          </div>
          {lucrez && <p className="flex items-center gap-2 text-sm text-estompat"><span className="h-4 w-4 animate-spin rounded-full border-2 border-primar border-t-transparent" />{lucrez}</p>}
          {mesaj && <p role="status" className={`rounded-xl px-3 py-2 text-sm ${mesaj.ok ? 'bg-ok/15' : 'bg-accent/15 text-accent'}`}>{mesaj.text}</p>}
          <ul className="space-y-1.5">
            {(retele ?? []).map((r) => (
              <li key={r.ssid}>
                <button type="button" onClick={() => { setAleasa(aleasa?.ssid === r.ssid ? null : r); setParola(''); setMesaj(null); }}
                  className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left ${r.activa ? 'bg-primar/15 ring-1 ring-primar/40' : 'bg-scris/[.05]'}`}>
                  <Bare semnal={r.semnal} />
                  <span className="min-w-0 flex-1 truncate font-medium">{r.ssid}</span>
                  {r.securizata && <Icon className="h-4 w-4 text-estompat" d={<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>} />}
                  {r.activa && <span className="text-xs font-semibold text-primar">conectat</span>}
                </button>
                {aleasa?.ssid === r.ssid && !r.activa && (
                  <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void conecteaza(); }}>
                    {r.securizata && (
                      <input className={`${camp} min-w-0 flex-1`} type="password" placeholder="Parola Wi-Fi" autoComplete="off" autoFocus
                        value={parola} onChange={(e) => setParola(e.target.value)} aria-label={`Parola pentru ${r.ssid}`} />
                    )}
                    <button type="submit" className={btnPrimar} disabled={!!lucrez || (r.securizata && parola.length < 8)}>Conecteaza</button>
                  </form>
                )}
              </li>
            ))}
            {retele && retele.length === 0 && !lucrez && <li className="text-sm text-estompat">Nicio retea gasita.</li>}
          </ul>
        </>
      )}
    </div>
  );
}

function PanouBt({ stare, onSchimbat, onDeblocheaza }: { stare: StareRetea['bt']; onSchimbat: () => void; onDeblocheaza: () => void }) {
  const { sesiune } = useCasa();
  const [lista, setLista] = useState<DispozitivBt[] | null>(null);
  const [lucrez, setLucrez] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<{ ok: boolean; text: string } | null>(null);
  const cont = !!sesiune && sesiune.rol !== 'vizitator';

  const incarca = useCallback(async (cauta: boolean) => {
    setLucrez(cauta ? 'Caut dispozitive (8 secunde)... Puneti castile sau boxa in modul de asociere.' : 'Incarc...');
    const r = await cere<{ dispozitive: DispozitivBt[] }>('GET', `/__retea/bt${cauta ? '?cauta=1' : ''}`, sesiune?.token);
    setLucrez(null);
    if (r.ok) setLista(r.date.dispozitive); else setMesaj({ ok: false, text: r.date.detail ?? 'Eroare' });
  }, [sesiune?.token]);
  useEffect(() => { if (cont) void incarca(false); }, [cont, incarca]);

  const fa = async (d: DispozitivBt, actiune: 'conecteaza' | 'deconecteaza' | 'uita') => {
    setLucrez(actiune === 'conecteaza' ? `Ma conectez la ${d.nume}...` : 'Un moment...'); setMesaj(null);
    const r = await cere<{ ok: boolean }>('POST', '/__retea/bt', sesiune?.token, { mac: d.mac, actiune });
    setLucrez(null);
    setMesaj({ ok: r.ok, text: r.date.detail ?? (r.ok ? 'Gata' : 'Eroare') });
    onSchimbat(); void incarca(false);
  };

  if (!cont) {
    return (
      <div className="space-y-3 text-sm text-estompat">
        <p>Castile sau boxa Bluetooth se conecteaza dupa ce deblocati cu PIN-ul.</p>
        <button type="button" className={btnPrimar} onClick={onDeblocheaza}>Deblocheaza</button>
      </div>
    );
  }
  const vizibile = (lista ?? []).filter((d) => d.asociat || d.conectat || !d.fara_nume);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-2xl bg-scris/[.05] px-4 py-3 text-sm">
        <span className={`h-2.5 w-2.5 rounded-full ${stare.pornit ? 'bg-ok' : 'bg-estompat'}`} />
        <span className="flex-1">{!stare.disponibil ? 'Bluetooth indisponibil' : stare.pornit ? `Pornit · ${stare.conectate?.length ?? 0} conectate` : 'Oprit (porneste la cautare)'}</span>
        <button type="button" className={btnSecundar} disabled={!!lucrez} onClick={() => void incarca(true)}>Cauta</button>
      </div>
      {lucrez && <p className="flex items-center gap-2 text-sm text-estompat"><span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-primar border-t-transparent" />{lucrez}</p>}
      {mesaj && <p role="status" className={`rounded-xl px-3 py-2 text-sm ${mesaj.ok ? 'bg-ok/15' : 'bg-accent/15 text-accent'}`}>{mesaj.text}</p>}
      <ul className="space-y-1.5">
        {vizibile.map((d) => (
          <li key={d.mac} className={`flex items-center gap-3 rounded-2xl px-4 py-2.5 ${d.conectat ? 'bg-primar/15 ring-1 ring-primar/40' : 'bg-scris/[.05]'}`}>
            <Icon d={ICON_BT} className="h-5 w-5 text-primar" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{d.nume}</span>
              <span className="block text-[11px] text-estompat">{d.conectat ? 'conectat' : d.asociat ? 'asociat' : 'nou'}</span>
            </span>
            {d.conectat
              ? <button type="button" className={btnSecundar} disabled={!!lucrez} onClick={() => void fa(d, 'deconecteaza')}>Deconecteaza</button>
              : <button type="button" className={btnPrimar} disabled={!!lucrez} onClick={() => void fa(d, 'conecteaza')}>{d.asociat ? 'Conecteaza' : 'Asociaza'}</button>}
            {d.asociat && !d.conectat && (
              <button type="button" aria-label={`Uita ${d.nume}`} className="grid h-9 w-9 place-items-center rounded-full text-estompat" disabled={!!lucrez} onClick={() => void fa(d, 'uita')}>×</button>
            )}
          </li>
        ))}
        {lista && vizibile.length === 0 && !lucrez && <li className="text-sm text-estompat">Niciun dispozitiv. Apasati Cauta.</li>}
      </ul>
    </div>
  );
}

/** Cele doua butoane rotunde din antet (stanga sus) si ferestrele lor. */
export default function Retea() {
  const [ecran, setEcran] = useState(false);
  const [stare, setStare] = useState<StareRetea | null>(null);
  const [deschis, setDeschis] = useState<'wifi' | 'bt' | null>(null);
  useEffect(() => setEcran(peEcranulCasei()), []);

  // „Deblocheaza”: fereastra se inchide (altfel PIN-ul ar aparea sub ea), iar dupa un PIN bun se redeschide
  const { sesiune, deschide, fereastra } = useCasa();
  const [revino, setRevino] = useState<{ id: 'wifi' | 'bt'; inainte: typeof sesiune } | null>(null);
  const deblocheaza = (id: 'wifi' | 'bt') => { setDeschis(null); setRevino({ id, inainte: sesiune }); deschide('pin'); };
  useEffect(() => {
    if (!revino) return;
    if (sesiune && sesiune !== revino.inainte) { setDeschis(revino.id); setRevino(null); }   // PIN nou, bun
    else if (fereastra !== 'pin') setRevino(null);                                          // PIN anulat
  }, [sesiune, fereastra, revino]);

  const citeste = useCallback(async () => {
    const r = await cere<StareRetea>('GET', '/__retea');
    setStare(r.ok && r.date.wifi ? r.date : { wifi: { disponibil: false }, bt: { disponibil: false } });
  }, []);
  useEffect(() => {
    if (!ecran) return;
    void citeste();
    const t = setInterval(() => void citeste(), 15_000);
    return () => clearInterval(t);
  }, [ecran, citeste]);

  if (!ecran) return null;
  const wifiOk = !!stare?.wifi.conectat;
  const btConectat = (stare?.bt.conectate?.length ?? 0) > 0;
  const buton = (id: 'wifi' | 'bt', icon: ReactNode, activ: boolean, eticheta: string) => (
    <button type="button" onClick={() => setDeschis(id)} aria-label={eticheta} title={eticheta}
      className={`buton-rotund relative grid h-10 w-10 shrink-0 place-items-center rounded-full transition active:scale-90 ${activ ? 'text-primar' : 'text-estompat'}`}>
      <Icon d={icon} />
      <span className={`absolute right-1 top-1 h-2 w-2 rounded-full ring-2 ring-[var(--c-panou)] ${activ ? 'bg-ok' : 'bg-estompat/60'}`} />
    </button>
  );

  return (
    <>
      <span className="flex items-center gap-1.5">
        {buton('wifi', ICON_WIFI, wifiOk, wifiOk ? `Wi-Fi: ${stare?.wifi.conectat}` : 'Wi-Fi: neconectat')}
        {buton('bt', ICON_BT, btConectat, btConectat ? `Bluetooth: ${stare?.bt.conectate?.map((d) => d.nume).join(', ')}` : 'Bluetooth')}
      </span>
      {deschis === 'wifi' && stare && (
        <Fereastra titlu="Wi-Fi" icon={ICON_WIFI} onInchide={() => setDeschis(null)}>
          <PanouWifi stare={stare.wifi} onSchimbat={() => void citeste()} onDeblocheaza={() => deblocheaza('wifi')} />
        </Fereastra>
      )}
      {deschis === 'bt' && stare && (
        <Fereastra titlu="Bluetooth" icon={ICON_BT} onInchide={() => setDeschis(null)}>
          <PanouBt stare={stare.bt} onSchimbat={() => void citeste()} onDeblocheaza={() => deblocheaza('bt')} />
        </Fereastra>
      )}
    </>
  );
}
