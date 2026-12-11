'use client';

import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { adresaApi, peEcranulCasei, useCasa } from '@/lib/casa';
import { CATEGORII, DIZABILITATI, NUME_CAMERA, PRAG_VARSTA_ASISTENTA, nevoieDeAsistenta, type AlegereAsistenta, type Locatar, type Rol } from '@/lib/tipuri';
import { NUME_FEL, SFATURI, type FelSfat } from '@/lib/sfaturi';
import ChatMesaje from '@/components/ChatMesaje';
import Blocat from '@/components/Blocat';
import { vedePersoaneSiJurnal } from '@/components/Navigare';
import { Ecran } from '@/components/Ecran';
import AjutorPraguri from '@/components/AjutorPraguri';
import { Card, Pill, Titlu, Toggle, btnPericol, btnPrimar, btnSecundar, camp } from '@/components/ui';

/** "Amprenta pe telefon": ecranul casei arata un cod QR (5 minute, de unica folosinta).
 *  Locatarul il scaneaza cu telefonul si pune degetul; in baza de date ajunge doar cheia publica. */
function AmprentaTelefon({ l, onGata }: { l: Locatar; onGata: () => void }) {
  const [qr, setQr] = useState<{ svg: string; url: string | null; cod: string } | null>(null);
  const [eroare, setEroare] = useState<string | null>(null);
  const [chei, setChei] = useState<number | null>(null);
  const [ramas, setRamas] = useState(300);

  const incarcaChei = async () => {
    const r = await fetch(`/acces/chei?nume=${encodeURIComponent(l.nume)}`).catch(() => null);
    const d = r?.ok ? await r.json() : null;
    setChei(d ? d.chei.length : null);
  };
  useEffect(() => {
    void (async () => {
      const r = await fetch('/acces/cod', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nume: l.nume }) }).catch(() => null);
      const d = r ? await r.json().catch(() => ({})) : {};
      if (!r || !r.ok) { setEroare(String(d.detail ?? 'Merge doar pe ecranul casei (Raspberry Pi).')); return; }
      const tinta = d.url ?? `${window.location.origin}/usa/?cod=${d.cod}`;
      setQr({ svg: await QRCode.toString(tinta, { type: 'svg', margin: 1, color: { dark: '#17122b', light: '#ffffff' } }), url: d.url, cod: d.cod });
      void incarcaChei();
    })();
    const t = setInterval(() => setRamas((x) => Math.max(0, x - 1)), 1000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const sterge = async () => {
    await fetch('/acces/sterge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nume: l.nume }) }).catch(() => null);
    void incarcaChei();
  };

  return (
    <Ecran eticheta="Amprenta pe telefon">
      <Card className="ridica w-full max-w-lg p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Amprenta pe telefon: {l.nume}</h2>
          <button type="button" onClick={onGata} aria-label="Inchide" className="grid h-11 w-11 place-items-center rounded-lg text-estompat">✕</button>
        </div>
        {eroare ? (
          <p className="mt-3 text-sm text-accent">{eroare}</p>
        ) : !qr ? (
          <p className="mt-3 text-sm text-estompat">Generez codul...</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 items-center gap-4 sm:grid-cols-[180px_1fr]">
            <div className="mx-auto h-44 w-44 rounded-2xl bg-white p-2 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <div className="space-y-2 text-sm">
              <p>1. Pe telefonul lui {l.nume}: scanati codul (camera telefonului).</p>
              <p>2. Pe pagina deschisa: <b>Inregistreaza</b> si puneti degetul.</p>
              <p className="text-estompat">Amprenta ramane in telefon; casa salveaza doar o cheie publica, in baza de date, la profilul lui {l.nume}.</p>
              {!qr.url && <p className="text-atentie-scris">Tailscale nu e configurat inca: codul merge doar dupa ce Pi-ul are adresa https (vezi docs).</p>}
              <p className="font-mono text-xs text-estompat">Cod: {qr.cod} · expira in {Math.floor(ramas / 60)}:{String(ramas % 60).padStart(2, '0')}</p>
            </div>
          </div>
        )}
        {chei !== null && (
          <div className="mt-4 flex items-center justify-between border-t border-scris/[.08] pt-3 text-sm">
            <span>Telefoane inregistrate: <b>{chei}</b></span>
            {chei > 0 && <button type="button" className={btnSecundar} onClick={sterge}>Sterge amprentele</button>}
          </div>
        )}
      </Card>
    </Ecran>
  );
}

/** "Scanare fata": camera de la usa face 8 cadre cu capul usor intors; pe Pi ramane doar
 *  embedding-ul (512 numere ArcFace), criptat, in viziune/date/fete.enc. Nicio poza. */
function ScanareFata({ l, onGata }: { l: Locatar; onGata: () => void }) {
  const { stare, scaneazaFata } = useCasa();
  const [acord, setAcord] = useState(false);
  const [faza, setFaza] = useState<'start' | 'scanez' | 'gata'>('start');
  const [rezultat, setRezultat] = useState<{ ok: boolean; mesaj: string } | null>(null);
  const porneste = async () => {
    setFaza('scanez');
    setRezultat(await scaneazaFata(l.id, l.nume));
    setFaza('gata');
  };
  return (
    <Ecran eticheta="Scanare fata">
      <Card className="w-full max-w-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Scanare fata: {l.nume}</h2>
          {faza !== 'scanez' && <button type="button" onClick={onGata} aria-label="Inchide" className="grid h-11 w-11 place-items-center rounded-lg text-estompat">✕</button>}
        </div>
        {!stare.viziune.disponibil ? (
          <p className="mt-4 text-sm text-estompat">Scanarea merge doar pe ecranul casei, cu camera Raspberry Pi-ului.</p>
        ) : (
          <>
            <div className="mx-auto mt-2 grid aspect-[4/3] h-[calc(34vh/var(--marime,1))] max-w-full place-items-center overflow-hidden rounded-xl bg-fond">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/viziune/video?scanare=1" alt="Camera de la usa, imagine live" className="h-full w-full object-contain" />
            </div>
            {faza === 'start' && (
              <>
                <p className="mt-3 text-sm text-estompat">
                  {l.nume} sta singur in fata camerei, cu lumina pe fata. In timpul scanarii (cel mult 25 s)
                  intoarce usor capul stanga-dreapta. Se pastreaza doar 512 numere criptate, nicio poza.
                </p>
                <label className="mt-3 flex items-start gap-3 rounded-xl bg-fond/50 p-3 text-xs text-estompat">
                  <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--c-ok)]" checked={acord} onChange={(e) => setAcord(e.target.checked)} />
                  {l.nume} isi da acordul (GDPR) pentru recunoasterea faciala in aceasta casa si poate cere oricand stergerea.
                </label>
                <button type="button" className={`${btnPrimar} mt-3 w-full`} disabled={!acord} onClick={porneste}>Porneste scanarea</button>
              </>
            )}
            {faza === 'scanez' && <p className="mt-3 animate-pulse text-center text-base text-atentie-scris">Scanez... priviti camera si intoarceti usor capul.</p>}
            {faza === 'gata' && rezultat && (
              <>
                <p className={`mt-3 text-sm ${rezultat.ok ? 'text-primar' : 'text-accent'}`}>{rezultat.mesaj}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {!rezultat.ok && <button type="button" className={btnPrimar} onClick={porneste}>Incearca din nou</button>}
                  <button type="button" className={btnSecundar} onClick={onGata}>Gata</button>
                </div>
              </>
            )}
          </>
        )}
      </Card>
    </Ecran>
  );
}

/** Doar adminul, pe ecranul casei, cu datele deschise: vede PIN-ul persoanei si ii poate pune altul.
 *  PIN-ul afisat se ascunde singur dupa 20 de secunde. */
function PinPersoana({ l, token }: { l: Locatar; token: string }) {
  const [pin, setPin] = useState<string | null | undefined>(undefined);   // undefined = ascuns
  const [schimb, setSchimb] = useState(false);
  const [nou, setNou] = useState('');
  const [mesaj, setMesaj] = useState<{ ok: boolean; text: string } | null>(null);
  const [lucrez, setLucrez] = useState(false);

  useEffect(() => {
    if (pin === undefined) return;
    const t = setTimeout(() => setPin(undefined), 20_000);
    return () => clearTimeout(t);
  }, [pin]);

  const cere = async (metoda: 'GET' | 'POST', corp?: unknown) => {
    try {
      const r = await fetch(`${adresaApi()}/locatari/${l.id}/pin`, {
        method: metoda,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: corp === undefined ? undefined : JSON.stringify(corp),
      });
      const d = await r.json().catch(() => ({}));
      return { ok: r.ok, d, eroare: r.status === 423 ? 'Datele sunt blocate: deschideti-le din Administratie.'
        : r.status === 403 ? 'PIN-urile se vad doar pe ecranul casei.' : String(d.detail ?? `Eroare ${r.status}`) };
    } catch {
      return { ok: false, d: {}, eroare: 'Backend-ul nu raspunde.' };
    }
  };

  const arata = async () => {
    setMesaj(null);
    const r = await cere('GET');
    if (r.ok) setPin(typeof r.d.pin === 'string' ? r.d.pin : null);
    else setMesaj({ ok: false, text: r.eroare });
  };

  const salveaza = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nou.length !== 6 || lucrez) return;
    setLucrez(true);
    const r = await cere('POST', { pin: nou });
    setLucrez(false);
    if (!r.ok) { setMesaj({ ok: false, text: r.eroare }); return; }
    setMesaj({ ok: true, text: `PIN-ul lui ${l.nume} a fost schimbat.` });
    setPin(nou); setNou(''); setSchimb(false);
  };

  return (
    <div className="space-y-2 rounded-xl bg-fond/60 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-estompat">PIN</span>
        <span className="min-w-[6.5ch] font-mono text-base font-semibold tracking-[0.3em]">
          {pin === undefined ? '••••••' : pin ?? '?'}
        </span>
        <span className="ml-auto flex gap-2">
          <button type="button" className={btnSecundar}
            onClick={() => (pin === undefined ? void arata() : setPin(undefined))}>
            {pin === undefined ? 'Arata' : 'Ascunde'}
          </button>
          <button type="button" className={btnSecundar}
            onClick={() => { setSchimb((v) => !v); setMesaj(null); setNou(''); }}>
            {schimb ? 'Anuleaza' : 'Schimba'}
          </button>
        </span>
      </div>
      {pin === null && (
        <p className="text-estompat">PIN-ul a fost pus inainte ca sistemul sa-l pastreze criptat. Puneti-i unul nou ca sa-l vedeti aici.</p>
      )}
      {schimb && (
        <form className="flex gap-2" onSubmit={(e) => void salveaza(e)}>
          <input className={`${camp} flex-1 font-mono tracking-[0.3em]`} inputMode="numeric" autoComplete="off"
            placeholder="6 cifre" maxLength={6} value={nou} aria-label={`PIN nou pentru ${l.nume}`}
            onChange={(e) => setNou(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button type="submit" className={btnPrimar} disabled={nou.length !== 6 || lucrez}>{lucrez ? 'Salvez...' : 'Salveaza'}</button>
        </form>
      )}
      {mesaj && <p role={mesaj.ok ? 'status' : 'alert'} className={mesaj.ok ? 'text-primar' : 'text-accent'}>{mesaj.text}</p>}
    </div>
  );
}

const ICON_FEL: Record<FelSfat, string> = {
  miscare: 'M6.5 6.5h11M6.5 17.5h11M4 9v6M20 9v6M2 11v2M22 11v2M6.5 6.5v11M17.5 6.5v11',
  aer_liber: 'M12 3v2M5.6 5.6l1.4 1.4M3 12h2M17 7l1.4-1.4M19 12h2M8 12a4 4 0 0 1 8 0M3 17c3-2 6 2 9 0s6-2 9 0M3 21c3-2 6 2 9 0s6-2 9 0',
  siguranta: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6zM9 12l2 2 4-4',
  grija: 'M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z',
  comunicare: 'M4 5h16v11H9l-5 4z',
  alimentatie: 'M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M9 3v6M16 3c-1.7 1.3-2.5 3.6-2.5 6.5 0 1.5.9 2.5 2.5 2.5v9',
  odihna: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  minte: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  casa: 'M3 10.5 12 3l9 7.5V21H3zM9 21v-6h6v6',
  sprijin: 'M6 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0M2.5 20a6.5 6.5 0 0 1 13 0M16 11.5l2 2 3.5-4',
};

/** Doua sageti in jos: sfaturi pentru familie, dupa categoriile persoanei (2-3 pe categorie).
 *  Jos, doua sageti in sus inchid lista fara derulat pana sus (si aduc cardul inapoi in ecran). */
function SfaturiIngrijire({ l }: { l: Locatar }) {
  const [deschis, setDeschis] = useState(false);
  const sus = useRef<HTMLDivElement>(null);
  const inchideDeJos = () => {
    setDeschis(false);
    sus.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  const cu = l.categorii.filter((c) => SFATURI[c]);
  if (cu.length === 0) return null;
  return (
    <div ref={sus} className="scroll-mt-24 rounded-2xl bg-primar/[.07] ring-1 ring-primar/15">
      <button type="button" aria-expanded={deschis} onClick={() => setDeschis((d) => !d)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-primar">
        <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0 transition-transform duration-300" style={{ transform: deschis ? 'rotate(180deg)' : undefined }}
          fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m7 6 5 5 5-5M7 13l5 5 5-5" /></svg>
        <span className="flex-1">Cum il puteti ajuta pe {l.nume}</span>
        <span className="text-xs font-normal text-estompat">{cu.reduce((n, c) => n + SFATURI[c].length, 0)} sfaturi</span>
      </button>
      <div className="grid transition-[grid-template-rows] duration-300 ease-out" style={{ gridTemplateRows: deschis ? '1fr' : '0fr' }}>
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-3 px-3 pb-3">
            {cu.map((c) => (
              <div key={c}>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-estompat">{CATEGORII[c] ?? c}</p>
                <ul className="space-y-1.5">
                  {SFATURI[c].map((s) => (
                    <li key={s.text} className="flex gap-2.5 rounded-xl bg-panou px-3 py-2 text-sm shadow-[var(--umbra-pastila)]">
                      <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-primar" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-label={NUME_FEL[s.fel]}><path d={ICON_FEL[s.fel]} /></svg>
                      <span><span className="font-semibold">{NUME_FEL[s.fel]}:</span> {s.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="text-[11px] text-estompat">Sfaturi generale. Pentru un plan potrivit lui, intrebati medicul sau kinetoterapeutul.</p>
            <button type="button" onClick={inchideDeJos} tabIndex={deschis ? 0 : -1}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-panou py-2.5 text-sm font-semibold text-primar shadow-[var(--umbra-pastila)] active:scale-[.98]">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m7 18 5-5 5 5M7 11l5-5 5 5" /></svg>
              Inchide sfaturile
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Usa cu fata: camera de la intrare deschide usa persoanelor cu dizabilitati (poate nu au cheia,
 *  cartela sau telefonul la ei). Doar ele; adminul o poate opri, pe ecranul casei. Backend-ul decide. */
function UsaCuFata({ l, areFata }: { l: Locatar; areFata: boolean }) {
  const { sesiune } = useCasa();
  const [pornit, setPornit] = useState(l.usa_fata !== false);
  const [mesaj, setMesaj] = useState<string | null>(null);
  const [lucrez, setLucrez] = useState(false);
  const [ecran, setEcran] = useState(false);
  useEffect(() => setPornit(l.usa_fata !== false), [l.usa_fata]);
  useEffect(() => setEcran(peEcranulCasei()), []);
  if (!l.categorii.some((c) => DIZABILITATI.includes(c))) return null;
  // comutatorul: adminul, doar pe ecranul casei (ca la PIN-uri); pe telefon se vede doar starea
  const admin = ecran && sesiune?.rol === 'admin' && !!sesiune.token;

  const schimba = async () => {
    if (!admin || lucrez) return;
    const nou = !pornit;
    setLucrez(true); setMesaj(null); setPornit(nou);
    try {
      const r = await fetch(`${adresaApi()}/locatari/${l.id}/usa-fata`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sesiune!.token}` },
        body: JSON.stringify({ pornit: nou }),
      });
      if (!r.ok) {
        setPornit(!nou);
        const d = await r.json().catch(() => ({}));
        setMesaj(r.status === 403 ? 'Se schimba doar de pe ecranul casei.' : r.status === 423 ? 'Datele sunt blocate: deschideti-le din Administratie.' : String(d.detail ?? `Eroare ${r.status}`));
      }
    } catch {
      setPornit(!nou); setMesaj('Backend-ul nu raspunde.');
    } finally { setLucrez(false); }
  };

  return (
    <div className="flex items-start gap-3 rounded-xl bg-fond/60 p-3">
      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primar/15 text-primar">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17" /><path d="M2 21h20" /><path d="M11.5 12.5h.01" /><path d="M18 8.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z" /><path d="M15 21v-2a3 3 0 0 1 6 0v2" />
        </svg>
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <span className="block font-semibold">Usa se deschide cu fata</span>
        <span className="block text-xs text-estompat">
          {!areFata ? `Scanati mai intai fata lui ${l.nume}: apoi camera de la intrare ii deschide singura usa.`
            : pornit ? `Camera de la intrare ii deschide usa cand il recunoaste (fara cheie, cartela sau telefon). O poza nu trece.`
            : 'Oprit: intra cu cartela sau PIN-ul.'}
        </span>
        {mesaj && <span className="mt-1 block text-xs text-accent">{mesaj}</span>}
      </div>
      {admin ? <Toggle pornit={pornit} onClick={() => void schimba()} label={`Usa se deschide cu fata pentru ${l.nume}`} dezactivat={lucrez} />
        : <Pill ton={pornit ? 'ok' : 'gri'}>{pornit ? 'pornit' : 'oprit'}</Pill>}
    </div>
  );
}

const ALEGERI_ASISTENTA: { v: AlegereAsistenta; nume: string }[] = [
  { v: null, nume: 'Automat' }, { v: true, nume: 'Da' }, { v: false, nume: 'Nu' },
];

/** Explicatia, in cuvinte: de ce porneste (sau nu) modul de asistenta pentru aceasta persoana. */
function textAsistenta(l: Pick<Locatar, 'categorii' | 'varsta' | 'asistenta_aleasa'>): string {
  if (l.varsta != null && l.varsta >= PRAG_VARSTA_ASISTENTA) return `De la ${PRAG_VARSTA_ASISTENTA} de ani porneste mereu, indiferent de alte afectiuni.`;
  if (l.asistenta_aleasa === true) return 'Ales de administrator: porneste.';
  if (l.asistenta_aleasa === false) return 'Ales de administrator: nu porneste.';
  return nevoieDeAsistenta(l) ? 'Automat: porneste (dizabilitate sau varsta).' : 'Automat: nu porneste (fara dizabilitate si sub 65 de ani).';
}

/** Modul de asistenta: cand persoana ramane SINGURA acasa, ecranul casei trece pe interfata simpla (text mare,
 *  doar valorile de baza). Pentru cine ar putea avea probleme cu telefonul sau cartela RFID: varsta, dizabilitati.
 *  Adminul il poate schimba, pe ecranul casei; ceilalti vad doar starea. */
function ModAsistenta({ l }: { l: Locatar }) {
  const { sesiune, seteazaAsistenta, stare } = useCasa();
  const [mesaj, setMesaj] = useState<string | null>(null);
  const [ecran, setEcran] = useState(false);
  useEffect(() => setEcran(peEcranulCasei()), []);
  // live: cu token (backend-ul verifica); in simulator contul de admin n-are token, dar poate schimba
  const admin = ecran && sesiune?.rol === 'admin' && (stare.sursa === 'simulator' || !!sesiune.token);
  const pornit = l.asistenta ?? nevoieDeAsistenta(l);
  const alege = async (v: AlegereAsistenta) => { setMesaj(await seteazaAsistenta(l.id, v)); };
  return (
    <div className="rounded-xl bg-fond/60 p-3 text-sm">
      <div className="flex items-center gap-3">
        <span className="block min-w-0 flex-1 font-semibold">Mod de asistenta cand ramane singur(a)</span>
        <Pill ton={pornit ? 'ok' : 'gri'}>{pornit ? 'pornit' : 'oprit'}</Pill>
      </div>
      <p className="mt-1 text-xs text-estompat">{textAsistenta(l)}</p>
      {admin && (
        <div role="group" aria-label={`Mod de asistenta pentru ${l.nume}`} className="mt-2 flex gap-1.5">
          {ALEGERI_ASISTENTA.map((a) => {
            const on = (l.asistenta_aleasa ?? null) === a.v;
            return (
              <button key={String(a.v)} type="button" aria-pressed={on} onClick={() => void alege(a.v)}
                className={`min-h-10 flex-1 rounded-full px-3 text-xs font-semibold transition-colors ${on ? 'bg-primar text-pe-primar' : 'bg-panou text-estompat ring-1 ring-scris/10'}`}>{a.nume}</button>
            );
          })}
        </div>
      )}
      {mesaj && <p role="alert" className="mt-1 text-xs text-accent">{mesaj}</p>}
    </div>
  );
}

/** „Sunt bine” zilnic: persoana apasa un buton pana la ora aleasa; altfel familia primeste o alerta.
 *  Util cand traieste singura. Adminul alege ora, pe ecranul casei. */
function SuntBine({ l }: { l: Locatar }) {
  const { sesiune, checkin, seteazaCheckin, stare } = useCasa();
  const [mesaj, setMesaj] = useState<string | null>(null);
  const [ecran, setEcran] = useState(false);
  useEffect(() => setEcran(peEcranulCasei()), []);
  const admin = ecran && sesiune?.rol === 'admin' && (stare.sursa === 'simulator' || !!sesiune.token);
  const c = checkin.find((x) => x.locatar_id === l.id);
  const alege = async (ora: string | null) => { setMesaj(await seteazaCheckin(l.id, ora)); };
  return (
    <div className="rounded-xl bg-fond/60 p-3 text-sm">
      <div className="flex items-center gap-3">
        <span className="block min-w-0 flex-1 font-semibold">„Sunt bine” zilnic</span>
        <Pill ton={c ? 'ok' : 'gri'}>{c ? `pana la ${c.ora}` : 'oprit'}</Pill>
      </div>
      <p className="mt-1 text-xs text-estompat">Persoana apasa „Sunt bine” (sau spune „sunt bine”) o data pe zi. Daca e acasa si nu o face pana la ora aleasa, familia primeste o alerta.</p>
      {admin && (
        <div className="mt-2 flex items-center gap-2">
          <input type="time" aria-label={`Ora „Sunt bine” pentru ${l.nume}`} defaultValue={c?.ora ?? '10:00'} id={`checkin-${l.id}`}
            className="min-h-10 rounded-xl bg-panou px-3 ring-1 ring-scris/10" />
          <button type="button" className="min-h-10 rounded-full bg-primar px-4 text-xs font-semibold text-pe-primar"
            onClick={() => void alege((document.getElementById(`checkin-${l.id}`) as HTMLInputElement).value || null)}>Porneste</button>
          {c && <button type="button" className="min-h-10 rounded-full bg-panou px-4 text-xs font-semibold text-estompat ring-1 ring-scris/10" onClick={() => void alege(null)}>Opreste</button>}
        </div>
      )}
      {mesaj && <p role="alert" className="mt-1 text-xs text-accent">{mesaj}</p>}
    </div>
  );
}

function CardPersoana({ l }: { l: Locatar }) {
  const { sesiune, stare, stergeLocatar, stergeFata } = useCasa();
  const [confirm, setConfirm] = useState(false);
  const [scanare, setScanare] = useState(false);
  const [amprenta, setAmprenta] = useState(false);
  // fata inregistrata: dupa serviciul de viziune de pe Pi (pe laptop: datele demo)
  const areFata = stare.viziune.disponibil ? stare.viziune.ids.includes(l.id) : l.fata;
  // datele medicale si contactul: doar persoana insasi si administratorul
  const vedeMedical = sesiune?.rol === 'admin' || sesiune?.id === l.id;
  const camera = stare.persoane[l.id]?.camera;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-secundar text-lg font-bold text-pe-primar">{l.nume.slice(0, 1)}</span>
        <div className="min-w-0 flex-1">
          <span className="block font-semibold">{l.nume}{l.varsta ? <span className="font-normal text-estompat">, {l.varsta} ani</span> : null}</span>
          <span className="text-xs text-estompat">{l.rol}{camera ? ` · acum in ${NUME_CAMERA[camera].toLowerCase()}` : ''}</span>
        </div>
        {areFata ? <Pill ton="ok">fata inregistrata</Pill> : <Pill ton="gri">fara fata</Pill>}
      </div>
      {l.categorii.length > 0 && (
        <div className="flex flex-wrap gap-1.5">{l.categorii.map((c) => <Pill key={c} ton="atentie">{CATEGORII[c] ?? c}</Pill>)}</div>
      )}
      {vedeMedical ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-fond/60 p-3 text-xs">
          <dt className="text-estompat">Afectiuni</dt><dd>{l.afectiuni || '–'}</dd>
          <dt className="text-estompat">Contact urgenta</dt><dd>{l.contact || '–'}</dd>
        </dl>
      ) : (
        <p className="text-xs text-estompat/80">Datele medicale se vad doar pentru persoana respectiva si administrator.</p>
      )}
      <ModAsistenta l={l} />
      <SuntBine l={l} />
      <UsaCuFata l={l} areFata={areFata} />
      <SfaturiIngrijire l={l} />
      {sesiune?.rol === 'admin' && sesiune.token && <PinPersoana l={l} token={sesiune.token} />}
      {vedeMedical && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnSecundar} onClick={() => setScanare(true)}>{areFata ? 'Rescanare fata' : 'Scanare fata'}</button>
          <button type="button" className={btnSecundar} onClick={() => setAmprenta(true)}>Amprenta pe telefon</button>
          {areFata && stare.viziune.disponibil && (
            <button type="button" className={btnSecundar} onClick={() => void stergeFata(l.id)}>Sterge fata</button>
          )}
        </div>
      )}
      {scanare && <ScanareFata l={l} onGata={() => setScanare(false)} />}
      {amprenta && <AmprentaTelefon l={l} onGata={() => setAmprenta(false)} />}
      {vedeMedical && (
        confirm ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btnPericol} onClick={() => stergeLocatar(l.id)}>Sterg tot</button>
            <button type="button" className={btnSecundar} onClick={() => setConfirm(false)}>Anuleaza</button>
          </div>
        ) : (
          <button type="button" className="self-start text-xs text-estompat underline-offset-2 hover:text-accent hover:underline" onClick={() => setConfirm(true)}>
            Sterge datele {sesiune?.id === l.id ? 'mele' : 'persoanei'} (profil, fata, inregistrari)
          </button>
        )
      )}
    </Card>
  );
}

function Adauga({ onGata }: { onGata: () => void }) {
  const { adaugaLocatar } = useCasa();
  const [nume, setNume] = useState('');
  const [varsta, setVarsta] = useState('');
  const [rol, setRol] = useState<Rol>('locatar');
  const [cat, setCat] = useState<string[]>([]);
  const [afectiuni, setAfectiuni] = useState('');
  const [contact, setContact] = useState('');
  const [gdpr, setGdpr] = useState(false);
  const [asistenta, setAsistenta] = useState<AlegereAsistenta>(null);   // modul de asistenta: automat / da / nu
  const [pin, setPin] = useState('');
  const [eroare, setEroare] = useState<string | null>(null);
  const [salvez, setSalvez] = useState(false);
  const bun = nume.trim() && gdpr && pin.length === 6;

  const trimite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bun || salvez) return;
    setSalvez(true);
    const err = await adaugaLocatar({ nume: nume.trim(), varsta: varsta ? Number(varsta) : undefined, rol, categorii: cat, afectiuni, contact, fata: false, asistenta_aleasa: asistenta, pin });
    setSalvez(false);
    if (err) { setEroare(err); return; }
    onGata();
  };

  return (
    <Card className="p-5">
      <form onSubmit={trimite} className="space-y-3">
        <h2 className="font-semibold">Persoana noua</h2>
        <div className="grid grid-cols-[1fr_90px_130px] gap-2">
          <input className={camp} placeholder="Nume" value={nume} onChange={(e) => setNume(e.target.value)} aria-label="Nume" />
          <input className={camp} placeholder="Varsta" inputMode="numeric" value={varsta} onChange={(e) => setVarsta(e.target.value.replace(/\D/g, ''))} aria-label="Varsta" />
          <select className={camp} value={rol} onChange={(e) => setRol(e.target.value as Rol)} aria-label="Rol">
            <option value="locatar">locatar</option><option value="admin">admin</option><option value="vizitator">vizitator</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(CATEGORII).map(([k, v]) => {
            const on = cat.includes(k);
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => setCat((c) => (on ? c.filter((x) => x !== k) : [...c, k]))}
                className={`min-h-10 rounded-full px-3 text-xs transition-colors ${on ? 'bg-atentie text-pe-atentie' : 'bg-fond/70 text-estompat'}`}>{v}</button>
            );
          })}
        </div>
        <fieldset className="rounded-xl bg-fond/50 p-3">
          <legend className="px-1 text-xs font-semibold text-estompat">Mod de asistenta cand ramane singur(a) acasa</legend>
          <div role="group" className="flex gap-1.5">
            {ALEGERI_ASISTENTA.map((a) => (
              <button key={String(a.v)} type="button" aria-pressed={asistenta === a.v} onClick={() => setAsistenta(a.v)}
                className={`min-h-10 flex-1 rounded-full px-3 text-xs font-semibold transition-colors ${asistenta === a.v ? 'bg-primar text-pe-primar' : 'bg-panou text-estompat ring-1 ring-scris/10'}`}>{a.nume}</button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-estompat">
            Interfata simpla (text mare, doar valorile de baza) pentru cine ar avea greutati cu telefonul sau cu cartela RFID.{' '}
            {textAsistenta({ categorii: cat, varsta: varsta ? Number(varsta) : undefined, asistenta_aleasa: asistenta })}
          </p>
        </fieldset>
        <input className={`${camp} w-full font-mono tracking-widest`} placeholder="PIN (exact 6 cifre)" inputMode="numeric" autoComplete="off"
          type="password" maxLength={6} value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setEroare(null); }} aria-label="PIN, 6 cifre" />
        <input className={camp} placeholder="Afectiuni (se cripteaza pe server)" value={afectiuni} onChange={(e) => setAfectiuni(e.target.value)} />
        <input className={camp} placeholder="Contact de urgenta" value={contact} onChange={(e) => setContact(e.target.value)} />
        <label className="flex items-start gap-3 rounded-xl bg-fond/50 p-3 text-xs text-estompat">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--c-ok)]" checked={gdpr} onChange={(e) => setGdpr(e.target.checked)} />
          Persoana isi da acordul (GDPR) pentru prelucrarea datelor de sanatate si a fetei, doar in aceasta casa. Poate cere oricand stergerea lor.
        </label>
        {eroare && <p role="alert" className="text-sm text-accent">{eroare}</p>}
        <p className="text-[11px] text-estompat">&quot;Inregistreaza fata&quot; se face la camera de la intrare, dupa salvare.</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="submit" className={btnPrimar} disabled={!bun || salvez}>{salvez ? 'Salvez...' : 'Salveaza'}</button>
          <button type="button" className={btnSecundar} onClick={onGata}>Anuleaza</button>
        </div>
      </form>
    </Card>
  );
}

function PersoaneTelefon({ locatari }: { locatari: (Locatar & { camera?: string | null })[] }) {
  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Persoane" titlu={`${locatari.length} in casa`} />
      <Card className="p-4 text-sm text-estompat">
        Pe telefon se vede doar cine e acasa si in ce camera. Profilurile (varsta, afectiuni, PIN-uri) se vad si se schimba doar pe ecranul din casa.
      </Card>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {locatari.map((l) => (
          <Card key={l.id} className="flex items-center justify-between gap-3 p-4">
            <span className="font-semibold">{l.nume}</span>
            <Pill ton={l.camera ? 'ok' : 'gri'}>{l.camera ? NUME_CAMERA[l.camera as keyof typeof NUME_CAMERA] ?? l.camera : 'nu e acasa'}</Pill>
          </Card>
        ))}
      </div>
    </div>
  );
}

/** Cine a trecut pe la usi: camerele de la usile camerelor (fata) si senzorii usilor. */
function TreceriUsi() {
  const { stare, asistentaAuto } = useCasa();
  const loc = (x: string) => (x === 'afara' ? 'afara' : NUME_CAMERA[x as keyof typeof NUME_CAMERA].toLowerCase());
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Usile casei</h2>
        <span className="text-xs text-estompat">camera cu recunoastere faciala + senzor la fiecare usa</span>
        {asistentaAuto && <span className="ml-auto"><Pill ton="atentie">mod asistenta automat</Pill></span>}
      </div>
      {stare.treceri.length === 0 ? (
        <p className="mt-3 text-sm text-estompat">Nicio trecere inca.</p>
      ) : (
        <ul className="mt-3 divide-y divide-scris/10 text-sm">
          {stare.treceri.slice(0, 8).map((t) => (
            <li key={`${t.la}-${t.id}-${t.spre}`} className="flex items-center gap-3 py-2">
              <span className="w-12 shrink-0 font-mono text-xs text-estompat">{new Date(t.la).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}</span>
              <b className="shrink-0">{t.nume}</b>
              <span className="min-w-0 flex-1 truncate">{t.spre === 'afara' ? 'a iesit din casa' : t.din === 'afara' ? 'a intrat in casa' : `${loc(t.din)} → ${loc(t.spre)}`}</span>
              <span className="pixel shrink-0 text-[10px] text-estompat">{[t.fata && 'FATA', t.senzor && 'USA'].filter(Boolean).join(' + ')}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function Persoane() {
  const { sesiune, locatari, stare } = useCasa();
  const [adauga, setAdauga] = useState(false);
  const [ecran, setEcran] = useState(true);
  useEffect(() => setEcran(peEcranulCasei()), []);
  if (!sesiune) return <Blocat text="Profilurile sunt private. Deblocati ecranul ca sa le vedeti." />;
  if (sesiune.rol === 'vizitator') return <Blocat text="Vizitatorii nu au acces la profiluri." />;
  if (!vedePersoaneSiJurnal(sesiune)) return <Blocat text="Pagina Persoane nu e disponibila pentru acest cont." />;
  // pe telefon (Tailscale) backend-ul da doar numele si camera: profilurile raman pe ecranul casei
  if (!ecran) return <PersoaneTelefon locatari={locatari} />;

  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Persoane" titlu={`${Object.values(stare.persoane).filter((p) => p.camera).length} acasa din ${locatari.length}`}
        dreapta={<div className="flex items-center gap-2"><AjutorPraguri /><ChatMesaje />{sesiune.rol === 'admin' && !adauga && <button type="button" className={btnPrimar} onClick={() => setAdauga(true)}>Adauga persoana</button>}</div>} />
      {adauga && <Adauga onGata={() => setAdauga(false)} />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {locatari.map((l) => <CardPersoana key={l.id} l={l} />)}
      </div>
      <TreceriUsi />
    </div>
  );
}
