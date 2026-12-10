'use client';

// Administratie (doar cont de admin): cheia fizica a casei si paza sistemului.
// Pe ecranul casei: tot. Stick pierdut -> parola de recuperare (generata la instalare) deschide datele
// pentru 30 de minute -> "Cheie noua" (stick-ul pierdut nu mai deschide nimic) -> cheia pe un stick nou.
// De pe telefon / laptop: PIN-ul de admin + cheia de acces generata pe ecranul casei (fara stick).
// Sesiunea tine 15 minute, apoi (sau la iesirea din pagina) se inchide si telefonul se deconecteaza.
// Ce cere stick-ul sau e doar al ecranului (cheie noua, stick, recuperare, iesire in sistem) nu apare.
// Backend: GET/POST /admin/* (docs/api.md, docs/securitate.md).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { adresaApi, peEcranulCasei, useAcum, useCasa } from '@/lib/casa';
import Blocat from '@/components/Blocat';
import Santinela from '@/components/Santinela';
import { Card, Pill, Titlu, Toggle, btnPericol, btnPrimar, btnSecundar, camp } from '@/components/ui';

interface StareSecuritate {
  date_deblocate: boolean;
  deblocat_prin: 'stick' | 'recuperare' | null;
  recuperare_expira_in: number | null;
  are_recuperare: boolean;
  recuperare_blocata_in: number;
  blocat_manual?: boolean;
  stickuri: { folder: string; are_cheie: boolean }[];
  distanta?: { are_cheie: boolean; expira_in: number | null };
}

type Raspuns = { ok: boolean; status: number; date: Record<string, unknown> };

const minute = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Parola (sau cheia de acces) apare o singura data: adminul o scrie pe hartie. */
function ParolaNoua({ parola, onGata, titlu = 'Parola de recuperare noua', text }: { parola: string; onGata: () => void; titlu?: string; text?: string }) {
  const [scrisa, setScrisa] = useState(false);
  return (
    <Card className="space-y-3 border-2 border-atentie p-5">
      <h2 className="font-semibold">{titlu}</h2>
      <p className="select-all break-all rounded-xl bg-fond p-4 text-center font-mono text-2xl font-bold tracking-widest">{parola}</p>
      <p className="text-sm text-estompat">
        {text ?? 'Scrieti-o pe hartie acum si tineti-o in alt loc decat stick-ul. Nu se mai afiseaza niciodata si nu se poate recupera. Parola veche nu mai merge.'}
      </p>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-[var(--c-ok)]" checked={scrisa} onChange={(e) => setScrisa(e.target.checked)} />
        Am scris parola pe hartie
      </label>
      <button type="button" className={btnPrimar} disabled={!scrisa} onClick={onGata}>Gata</button>
    </Card>
  );
}

/** Jos de tot: inchide interfata de pe ecran si ramane desktop-ul Raspberry Pi-ului. Senzorii, alertele,
 *  camera si telefoanele merg mai departe (serviciile raman pornite); interfata se redeschide din
 *  iconita "Casa Sigura" de pe desktop sau la repornire. Inchiderea o face serverul interfetei de pe Pi
 *  (deploy/server_interfata.py, POST /__iesi), doar pentru cererile venite chiar de pe ecran. */
function IesireInSistem() {
  const [confirma, setConfirma] = useState(false);
  const [lucrez, setLucrez] = useState(false);
  const [mesaj, setMesaj] = useState<string | null>(null);
  const iesi = async () => {
    setLucrez(true); setMesaj(null);
    try {
      const r = await fetch('/__iesi', { method: 'POST' });
      if (r.ok) { setMesaj('Interfata se inchide...'); return; }
      setMesaj(r.status === 404 ? 'Iesirea in sistem e oprita pe acest Raspberry Pi (IESIRE_KIOSK=0).' : `Nu se poate iesi (eroare ${r.status}).`);
    } catch {
      setMesaj('Serverul interfetei nu raspunde.');
    }
    setLucrez(false);
  };
  return (
    <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
      <h2 className="flex min-w-0 flex-1 items-start gap-2">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-scris/[.07] text-estompat">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 8l-4 4 4 4M5 12h11" />
          </svg>
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">Iesire in sistemul Raspberry Pi</span>
          <span className="block text-sm text-estompat">
            {mesaj ?? 'Inchide interfata de pe ecran si ramane desktop-ul. Casa e supravegheata in continuare; interfata se redeschide din iconita de pe desktop.'}
          </span>
        </span>
      </h2>
      {!confirma ? (
        <button type="button" className={`${btnSecundar} shrink-0`} onClick={() => setConfirma(true)}>Iesire...</button>
      ) : (
        <div className="grid shrink-0 grid-cols-2 gap-2">
          <button type="button" className={btnPericol} disabled={lucrez} onClick={() => void iesi()}>{lucrez ? 'Ies...' : 'Da, ies'}</button>
          <button type="button" className={btnSecundar} disabled={lucrez} onClick={() => { setConfirma(false); setMesaj(null); }}>Anuleaza</button>
        </div>
      )}
    </Card>
  );
}

/** De pe telefon / laptop: cheia de acces generata pe ecranul casei deschide Administratia 15 minute. */
function IntrareDistanta({ cere, onIntrat }: { cere: (m: 'GET' | 'POST', c: string, corp?: unknown) => Promise<Raspuns>; onIntrat: (s: number) => void }) {
  const [cheie, setCheie] = useState('');
  const [lucrez, setLucrez] = useState(false);
  const [eroare, setEroare] = useState<string | null>(null);
  const intra = async () => {
    setLucrez(true); setEroare(null);
    const r = await cere('POST', 'admin/distanta/intra', { cheie });
    setLucrez(false); setCheie('');
    if (r.ok) { onIntrat(Number(r.date.expira_in ?? 900)); return; }
    const ramase = r.date.incercari_ramase;
    setEroare(`${String(r.date.detail ?? `Eroare ${r.status}`)}${typeof ramase === 'number' ? ` (mai sunt ${ramase} incercari)` : ''}`);
  };
  return (
    <div className="aparitie mx-auto max-w-lg space-y-4">
      <Titlu eticheta="Administratie" titlu="Acces de la distanta" />
      <Card className="space-y-3 p-5">
        <p className="text-sm text-estompat">
          De pe telefon sau laptop, Administratia se deschide doar cu <b className="text-scris">cheia de acces</b> generata pe
          ecranul casei (Administratie &rarr; Cheia casei &rarr; Acces de pe telefon / laptop). Fara stick. Sesiunea tine
          15 minute, apoi va deconectati automat.
        </p>
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void intra(); }}>
          <input className={`${camp} font-mono uppercase tracking-widest`} placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
            autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} autoFocus
            value={cheie} onChange={(e) => setCheie(e.target.value)} aria-label="Cheia de acces" />
          <button type="submit" className={btnPrimar} disabled={lucrez || cheie.replace(/[^0-9a-z]/gi, '').length < 20}>
            {lucrez ? 'Verific...' : 'Intra in Administratie'}
          </button>
        </form>
        {eroare && <p role="alert" className="bg-accent/15 px-3 py-2 text-sm text-accent">{eroare}</p>}
      </Card>
    </div>
  );
}

/** Pe ecranul casei: cheia pentru administrarea de pe telefon / laptop (generata aici, aratata o data). */
function CheieDistanta({ s, cere, onCheie, lucrez }: { s: StareSecuritate | null; cere: (m: 'GET' | 'POST', c: string, corp?: unknown) => Promise<Raspuns>; onCheie: (c: string) => void; lucrez: boolean }) {
  const [confirma, setConfirma] = useState(false);
  const are = s?.distanta?.are_cheie ?? false;
  const genereaza = async () => {
    const r = await cere('POST', 'admin/distanta/cheie');
    setConfirma(false);
    if (r.ok) onCheie(String(r.date.cheie));
  };
  return (
    <>
      <p className="text-sm text-estompat">
        Cu PIN-ul de admin si aceasta cheie, Administratia (paza, modul simplu, blocarea datelor) se deschide si de pe
        telefon sau laptop, 15 minute, fara stick. {are ? 'Exista o cheie; una noua o anuleaza pe cea veche.' : 'Nu exista inca o cheie.'}
      </p>
      {!confirma ? (
        <button type="button" className={`${are ? btnSecundar : btnPrimar} mt-auto`} disabled={lucrez} onClick={() => (are ? setConfirma(true) : void genereaza())}>
          {are ? 'Cheie noua...' : 'Genereaza cheia'}
        </button>
      ) : (
        <div className="mt-auto grid grid-cols-2 gap-2">
          <button type="button" className={btnPericol} onClick={() => void genereaza()}>Da, cheie noua</button>
          <button type="button" className={btnSecundar} onClick={() => setConfirma(false)}>Anuleaza</button>
        </div>
      )}
    </>
  );
}

/** Sus, pe telefon / laptop: cat mai tine sesiunea de administrare; "Iesi" inchide si deconecteaza. */
function SesiuneDistanta({ pana, onIesi }: { pana: number; onIesi: () => void }) {
  const acum = useAcum();
  const ramas = Math.max(0, Math.ceil((pana - acum) / 1000));
  return (
    <div role="status" className="colt-pixel flex flex-wrap items-center justify-between gap-2 border border-atentie/50 bg-atentie/15 px-4 py-2 text-sm">
      <span>Administratie de la distanta · se inchide singura in <b className="cifre">{minute(ramas)}</b>, apoi va deconectati.</span>
      <button type="button" className={btnSecundar} onClick={onIesi}>Iesi acum</button>
    </div>
  );
}

export default function Administratie() {
  const { sesiune, reincarcaDate, modSimplu, seteazaModSimplu } = useCasa();
  const [s, setS] = useState<StareSecuritate | null>(null);
  const [eroare, setEroare] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
  const [parola, setParola] = useState('');
  const [lucrez, setLucrez] = useState(false);
  const [parolaNoua, setParolaNoua] = useState<string | null>(null);
  const [confirmCheie, setConfirmCheie] = useState('');
  const [arataCheie, setArataCheie] = useState(false);
  const [arataRecuperare, setArataRecuperare] = useState(false);
  const [tab, setTab] = useState<'paza' | 'cheie'>('paza');
  const [ecran, setEcran] = useState<boolean | null>(null);
  const [distantaPana, setDistantaPana] = useState<number | null>(null);   // ms; doar pe telefon / laptop
  const [cheieAcces, setCheieAcces] = useState<string | null>(null);
  const { blocheaza: deconecteaza } = useCasa();
  const router = useRouter();
  const acum = useAcum();
  const token = sesiune?.token;
  useEffect(() => setEcran(peEcranulCasei()), []);

  const cere = useCallback(async (metoda: 'GET' | 'POST', cale: string, corp?: unknown): Promise<Raspuns> => {
    try {
      const r = await fetch(`${adresaApi()}/${cale}`, {
        method: metoda,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: metoda === 'POST' ? JSON.stringify(corp ?? {}) : undefined,
      });
      return { ok: r.ok, status: r.status, date: await r.json().catch(() => ({})) };
    } catch {
      return { ok: false, status: 0, date: { detail: 'Backend-ul nu raspunde.' } };
    }
  }, [token]);

  const incarca = useCallback(async () => {
    const r = await cere('GET', 'admin/securitate');
    if (r.ok) { setS(r.date as unknown as StareSecuritate); setEroare(null); }
    else setEroare(String(r.date.detail ?? `Eroare ${r.status}`));
  }, [cere]);

  useEffect(() => {
    if (!token || sesiune?.rol !== 'admin' || ecran === null || (!ecran && distantaPana === null)) return;
    void incarca();
    const t = setInterval(() => void incarca(), 5000);   // stick introdus / scos, timpul ramas
    return () => clearInterval(t);
  }, [token, sesiune?.rol, incarca, ecran, distantaPana]);

  // De la distanta, la final (timpul a expirat, "Iesi acum" sau iesirea din pagina): sesiunea de
  // administrare se inchide pe server si telefonul / laptopul se deconecteaza (cere iar PIN-ul).
  const iesit = useRef(false);
  const iesiDistanta = useCallback(async (mergiAcasa: boolean) => {
    if (iesit.current) return;
    iesit.current = true;
    await cere('POST', 'admin/distanta/iesi').catch(() => undefined);
    setDistantaPana(null);
    deconecteaza();
    if (mergiAcasa) router.replace('/');
  }, [cere, deconecteaza, router]);
  const sesiuneDeschisa = distantaPana !== null;
  const iesiRef = useRef(iesiDistanta);
  iesiRef.current = iesiDistanta;
  const plecare = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!sesiuneDeschisa) return;
    iesit.current = false;
    clearTimeout(plecare.current);   // montat din nou imediat (React, in dezvoltare): nu e o plecare
    // a parasit pagina Administratie: sesiunea se inchide si telefonul se deconecteaza
    return () => { plecare.current = setTimeout(() => void iesiRef.current(false), 300); };
  }, [sesiuneDeschisa]);
  useEffect(() => {
    if (distantaPana !== null && acum >= distantaPana) void iesiDistanta(true);
  }, [acum, distantaPana, iesiDistanta]);
  // serverul a inchis sesiunea (cheie noua pe ecran, repornire): tot iesire
  useEffect(() => {
    if (distantaPana !== null && eroare && /cheia de acces/i.test(eroare)) void iesiDistanta(true);
  }, [eroare, distantaPana, iesiDistanta]);

  if (!sesiune) return <Blocat text="Administratia e doar pentru administrator." />;
  if (sesiune.rol !== 'admin') return <Blocat text="Administratia e doar pentru administrator (PIN admin)." />;
  if (ecran === null) return null;
  if (!ecran && token && distantaPana === null) {
    return <IntrareDistanta cere={cere} onIntrat={(s) => setDistantaPana(Date.now() + s * 1000)} />;
  }
  if (!token) {
    return (
      <div className="aparitie space-y-4">
        <Titlu eticheta="Administratie" titlu="Cheia casei" />
        <Card className="p-5 text-sm text-estompat">In modul simulator nu exista backend: pagina merge doar cu sistemul real.</Card>
      </div>
    );
  }

  const actiune = async (fn: () => Promise<void>) => {
    setLucrez(true); setMesaj(null); setEroare(null);
    try { await fn(); } finally { setLucrez(false); void incarca(); }
  };

  const deblocheaza = () => actiune(async () => {
    const r = await cere('POST', 'admin/recuperare/deblocheaza', { parola });
    setParola('');
    if (r.ok) {
      setMesaj('Date deschise temporar (30 de minute). Faceti acum o cheie noua si scrieti-o pe un stick nou.');
      reincarcaDate();
    } else {
      const ramase = r.date.incercari_ramase;
      setEroare(`${String(r.date.detail ?? 'Eroare')}${typeof ramase === 'number' ? ` (mai sunt ${ramase} incercari)` : ''}`);
    }
  });

  const blocheaza = () => actiune(async () => {
    const r = await cere('POST', 'admin/blocheaza');
    if (r.ok) { setMesaj('Datele sunt blocate.'); reincarcaDate(); } else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const redeschide = () => actiune(async () => {
    const r = await cere('POST', 'admin/redeschide');
    if (r.ok) { setMesaj('Datele sunt deschise din nou cu cheia din Raspberry Pi.'); reincarcaDate(); }
    else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const recuperareNoua = () => actiune(async () => {
    const r = await cere('POST', 'admin/recuperare/noua');
    if (r.ok) setParolaNoua(String(r.date.parola)); else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const cheieNoua = () => actiune(async () => {
    const r = await cere('POST', 'admin/cheie/noua', { confirmare: confirmCheie });
    if (r.ok) {
      setParolaNoua(String(r.date.parola));
      setArataCheie(false); setConfirmCheie('');
      setMesaj('Cheia casei e noua. Stick-ul pierdut si parola veche nu mai deschid nimic. Scrieti acum cheia pe un stick.');
    } else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const scriePeStick = (folder: string) => actiune(async () => {
    const r = await cere('POST', 'admin/stick/scrie', { folder });
    if (r.ok) setMesaj(`Cheia e scrisa pe stick (${folder}). Faceti si un stick de rezerva, tinut in alt loc.`);
    else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const deblocat = s?.date_deblocate ?? false;

  // casete una langa alta (2 coloane pe ecranul casei, 3 pe ecran mare); pe telefon una sub alta
  const caseta = 'flex flex-col gap-3 p-5';
  const titluCaseta = (icon: string, text: string) => (
    <h2 className="flex items-center gap-2 font-semibold">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primar/12 text-primar">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={icon} /></svg>
      </span>
      {text}
    </h2>
  );
  const ICON = {
    stare: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6zM9 12l2 2 4-4',
    recuperare: 'M15 7a4 4 0 1 1-3.5 6L5 19.5V22H2.5v-2.5l6.5-6.5A4 4 0 0 1 15 7zm1.5 2.5h.01',
    cheie: 'M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4',
    stick: 'M8 3h8v6H8zM6 9h12v9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3zM10 5.5h.01M14 5.5h.01',
    parola: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v2',
    simplu: 'M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5 9h14M12 9v12M8.5 21l3.5-6 3.5 6',
    telefon: 'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2',
  };

  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Administratie" titlu={tab === 'paza' ? 'Paza sistemului' : 'Cheia casei'} dreapta={
        <div role="tablist" className="flex rounded-full bg-scris/[.07] p-1">
          {([['paza', 'Paza (trafic)'], ['cheie', 'Cheia casei']] as const).map(([id, nume]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${tab === id ? 'bg-primar text-pe-primar shadow-[var(--umbra-pastila)]' : 'text-estompat'}`}>{nume}</button>
          ))}
        </div>
      } />

      {!ecran && distantaPana !== null && <SesiuneDistanta pana={distantaPana} onIesi={() => void iesiDistanta(true)} />}

      {tab === 'paza' && <Santinela cere={cere} />}

      {tab === 'cheie' && (<>
      {parolaNoua && <ParolaNoua parola={parolaNoua} onGata={() => setParolaNoua(null)} />}
      {cheieAcces && (
        <ParolaNoua parola={cheieAcces} titlu="Cheia de acces de pe telefon / laptop" onGata={() => setCheieAcces(null)}
          text="Scrieti-o pe hartie sau in managerul de parole. Nu se mai afiseaza niciodata; o cheie noua o anuleaza pe aceasta. Nu deschide datele criptate si nu inlocuieste stick-ul." />
      )}
      {mesaj && <p role="status" className="rounded-2xl bg-ok/15 px-4 py-2 text-sm">{mesaj}</p>}
      {eroare && <p role="alert" className="rounded-2xl bg-accent/15 px-4 py-2 text-sm text-accent">{eroare}</p>}

      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Card className={caseta}>
          <div className="flex items-start justify-between gap-3">
            {titluCaseta(ICON.simplu, 'Mod simplu')}
            <Toggle pornit={modSimplu} label="Mod simplu" onClick={async () => {
              const ok = await seteazaModSimplu(!modSimplu);
              if (ok) { setEroare(null); setMesaj(!modSimplu ? 'Mod simplu pornit.' : 'Mod simplu oprit.'); }
              else { setMesaj(null); setEroare('Nu am putut schimba modul. Verificati conexiunea cu backend-ul.'); }
            }} />
          </div>
          <p className="text-sm text-estompat">
            Pentru persoane cu dizabilitati: ecranul casei arata doar Acasa, Remindere, Alerte, Chat (raspunsuri rapide) si Dispozitive, cu text si butoane mari.
            Remindere, &quot;Sunt bine&quot;, lumini si ventilator merg fara PIN; usa si apa cer in continuare PIN.
            Ca sa iesiti din mod: deblocati cu contul de admin.
          </p>
        </Card>

        <Card className={caseta}>
          {titluCaseta(ICON.stare, 'Starea datelor')}
          {!s ? <p className="text-sm text-estompat">Incarc...</p> : (
            <div className="flex flex-wrap items-center gap-2">
              {deblocat ? <Pill ton="ok">date deschise</Pill> : <Pill ton="alerta">date blocate</Pill>}
              {s.deblocat_prin === 'stick' && <Pill ton="ok">cu stick-ul</Pill>}
              {s.deblocat_prin === 'recuperare' && (
                <Pill ton="atentie">cu parola · se blocheaza in {minute(s.recuperare_expira_in ?? 0)}</Pill>
              )}
              {s.are_recuperare ? <Pill ton="neutru">parola de recuperare: da</Pill> : <Pill ton="atentie">fara parola de recuperare</Pill>}
            </div>
          )}
          {deblocat && (
            <>
              <p className="text-sm text-estompat">Blocate, datele raman inchise chiar daca cheia sta mereu in Raspberry Pi.</p>
              <button type="button" className={`${btnSecundar} mt-auto`} disabled={lucrez} onClick={() => void blocheaza()}>
                {lucrez ? 'Blochez...' : 'Blocheaza datele acum'}
              </button>
            </>
          )}
          {ecran && s && !deblocat && (s.blocat_manual || s.stickuri.some((st) => st.are_cheie)) && (
            <>
              <p className="text-sm text-estompat">Datele au fost blocate din acest ecran. Cheia casei e inca in Raspberry Pi.</p>
              <button type="button" className={`${btnPrimar} mt-auto`} disabled={lucrez} onClick={() => void redeschide()}>
                {lucrez ? 'Deschid...' : 'Redeschide cu cheia'}
              </button>
            </>
          )}
        </Card>

        {ecran && (
          <Card className={caseta}>
            {titluCaseta(ICON.telefon, 'Acces de pe telefon / laptop')}
            <CheieDistanta s={s} cere={cere} lucrez={lucrez} onCheie={(c) => { setCheieAcces(c); void incarca(); }} />
          </Card>
        )}

        {ecran && s && !deblocat && (
          <Card className={caseta}>
            {titluCaseta(ICON.recuperare, 'Stick-ul s-a pierdut?')}
            <p className="text-sm text-estompat">
              Parola de recuperare (20 de semne, pe hartie) deschide datele 30 de minute: timp pentru o cheie noua pe alt stick.
            </p>
            {s.recuperare_blocata_in > 0 ? (
              <p className="text-sm text-accent">Prea multe incercari gresite. Mai incercati peste {minute(s.recuperare_blocata_in)}.</p>
            ) : !s.are_recuperare ? (
              <p className="text-sm text-accent">Sistemul nu are parola de recuperare. Fara stick, datele nu se pot deschide.</p>
            ) : !arataRecuperare ? (
              <button type="button" className={`${btnSecundar} mt-auto`} onClick={() => setArataRecuperare(true)}>Introdu parola de recuperare</button>
            ) : (
              <form className="mt-auto flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void deblocheaza(); }}>
                <input className={`${camp} font-mono uppercase tracking-widest`} placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                  autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} autoFocus
                  value={parola} onChange={(e) => setParola(e.target.value)} aria-label="Parola de recuperare" />
                <div className="grid grid-cols-2 gap-2">
                  <button type="submit" className={btnPrimar} disabled={lucrez || parola.replace(/[^0-9a-z]/gi, '').length < 20}>
                    {lucrez ? 'Verific...' : 'Deschide'}
                  </button>
                  <button type="button" className={btnSecundar} onClick={() => { setArataRecuperare(false); setParola(''); }}>Anuleaza</button>
                </div>
              </form>
            )}
          </Card>
        )}

        {ecran && s && deblocat && (
          <>
            <Card className={caseta}>
              {titluCaseta(ICON.stick, 'Scrie cheia pe stick')}
              <p className="text-sm text-estompat">Cheia se scrie criptata si legata de seria stick-ului (copiata pe alt stick nu merge).</p>
              {s.stickuri.length === 0 ? (
                <p className="text-sm text-atentie-scris">Niciun stick montat. Introduceti unul si asteptati cateva secunde.</p>
              ) : (
                <ul className="mt-auto space-y-2">
                  {s.stickuri.map((st) => (
                    <li key={st.folder} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-fond/60 p-3">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{st.folder.startsWith('/media/') ? 'Stick USB' : 'Cardul Raspberry Pi (mereu conectat)'}</span>
                        <span className="block break-all font-mono text-[11px] text-estompat">{st.folder}</span>
                      </span>
                      <button type="button" className={btnPrimar} disabled={lucrez} onClick={() => void scriePeStick(st.folder)}>
                        {st.are_cheie ? 'Rescrie' : 'Scrie cheia'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className={caseta}>
              {titluCaseta(ICON.parola, 'Parola de recuperare')}
              <p className="text-sm text-estompat">Daca parola de pe hartie s-a pierdut sau a vazut-o altcineva: faceti una noua. Cea veche nu mai merge.</p>
              <button type="button" className={`${btnSecundar} mt-auto`} disabled={lucrez} onClick={() => void recuperareNoua()}>Parola noua</button>
            </Card>

            <Card className={caseta}>
              {titluCaseta(ICON.cheie, 'Cheie noua')}
              <p className="text-sm text-estompat">
                Stick pierdut sau furat: datele raman, dar stick-urile vechi si parola veche nu le mai deschid.
              </p>
              {!arataCheie ? (
                <button type="button" className={`${btnPericol} mt-auto`} onClick={() => setArataCheie(true)}>Cheie noua...</button>
              ) : (
                <div className="mt-auto space-y-2">
                  <label className="block text-sm">Scrieti <b className="font-mono">CHEIE NOUA</b> ca sa confirmati:</label>
                  <input className={`${camp} font-mono`} value={confirmCheie} onChange={(e) => setConfirmCheie(e.target.value.toUpperCase())}
                    autoComplete="off" aria-label="Confirmare cheie noua" autoFocus />
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={btnPericol} disabled={lucrez || confirmCheie !== 'CHEIE NOUA'} onClick={() => void cheieNoua()}>
                      {lucrez ? 'Schimb...' : 'Fa cheia noua'}
                    </button>
                    <button type="button" className={btnSecundar} onClick={() => { setArataCheie(false); setConfirmCheie(''); }}>Anuleaza</button>
                  </div>
                </div>
              )}
            </Card>
          </>
        )}
      </div>
      </>)}

      {/* jos de tot, pe ambele file; doar pe ecranul casei */}
      {ecran && <IesireInSistem />}
    </div>
  );
}
