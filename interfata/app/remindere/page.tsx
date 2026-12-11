'use client';

import { useEffect, useState } from 'react';
import { peEcranulCasei, useCasa, useAcum } from '@/lib/casa';
import CalendarRemindere, { LunaCalendar, peZi } from '@/components/CalendarRemindere';
import { createPortal } from 'react-dom';
import { cuAlarma, facutAzi, intelegeDictare, interval, momentAzi, stareReminder, textDurata, durataMin, zi } from '@/lib/remindere';
import type { Reminder, Repetare } from '@/lib/tipuri';
import Blocat from '@/components/Blocat';
import Microfon from '@/components/Microfon';
import { poateDicta as telefonulDicteaza } from '@/lib/dictare';
import { Card, Pill, Titlu, btnPrimar, camp } from '@/components/ui';

type Cand = 'azi' | 'maine' | 'zilnic' | 'alta';
const DURATE = [15, 30, 60, 90, 120];

const IconClopot = ({ taiat = false, className = 'h-5 w-5' }: { taiat?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" />
    {taiat && <path d="M3 3l18 18" />}
  </svg>
);

/** Ziua aleasa din calendar -> optiunea de zi a formularului (azi / maine / alta zi). */
function candPentru(data: string | undefined, acum: number): Cand {
  if (!data || data === zi(acum)) return 'azi';
  return data === zi(acum + 86_400_000) ? 'maine' : 'alta';
}

/** Telefon / laptop: reminder nou cu titlu, zi, ora, durata si tipul (cu sau fara alarma).
 *  dataInitiala: ziua atinsa in calendar; onGata: dupa adaugare (inchide fereastra). */
function Formular({ dataInitiala, onGata }: { dataInitiala?: string; onGata?: () => void } = {}) {
  const { adaugaReminder, locatari, sesiune } = useCasa();
  const acum = useAcum();
  const nume = locatari.length ? locatari.map((l) => l.nume) : [sesiune?.nume ?? 'Ion'];
  const [text, setText] = useState('');
  const [ora, setOra] = useState('');
  const [cand, setCand] = useState<Cand>(() => candPentru(dataInitiala, Date.now()));
  const [dataAlta, setDataAlta] = useState(() => (dataInitiala && candPentru(dataInitiala, Date.now()) === 'alta' ? dataInitiala : zi(Date.now() + 2 * 86_400_000)));
  const [durata, setDurata] = useState(30);
  const [alarma, setAlarma] = useState(true);
  const [pentru, setPentru] = useState(sesiune?.nume && nume.includes(sesiune.nume) ? sesiune.nume : nume[0]);
  const [discret, setDiscret] = useState(false);
  const [poateDicta, setPoateDicta] = useState(false);
  const [adaugat, setAdaugat] = useState<string | null>(null);
  useEffect(() => setPoateDicta(telefonulDicteaza()), []);
  useEffect(() => { if (!adaugat) return; const t = setTimeout(() => setAdaugat(null), 2500); return () => clearTimeout(t); }, [adaugat]);

  // dictarea (Microfon, lib/dictare.ts): textul auzit se intelege pe masura ce vine
  const dictat = (t: string) => {
    const d = intelegeDictare(t, Date.now());
    setText(d.text);
    if (d.ora) setOra(d.ora);
    setCand(d.repetare === 'zilnic' ? 'zilnic' : d.data === zi(Date.now()) ? 'azi' : 'maine');
    if (d.pentru) {
      const gasit = nume.find((n) => n.toLowerCase() === d.pentru!.toLowerCase());
      if (gasit) setPentru(gasit);
    }
  };

  const data = cand === 'maine' ? zi(acum + 86_400_000) : cand === 'alta' ? dataAlta : zi(acum);
  const trimite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const repetare: Repetare = cand === 'zilnic' ? 'zilnic' : 'o_data';
    adaugaReminder({
      text: text.trim(), ora: ora || null, repetare, pentru, discret, data,
      // fara ora nu are durata si nu poate suna (e o sarcina pentru toata ziua)
      durata: ora ? durata : null, alarma: ora ? alarma : false,
    });
    setAdaugat(text.trim());
    setText(''); setOra(''); setDiscret(false);
    onGata?.();
  };

  const pastila = (activ: boolean) => `min-h-11 px-3 text-sm transition-colors ${activ ? 'bg-primar font-semibold text-pe-primar' : 'bg-fond/70 text-estompat ring-1 ring-scris/10'}`;
  const opt = (v: Cand, eticheta: string) => (
    <button type="button" onClick={() => setCand(v)} aria-pressed={cand === v} className={`${pastila(cand === v)} flex-1`}>{eticheta}</button>
  );
  const eticheta = 'pixel mb-1.5 block text-[11px] text-estompat';

  return (
    <Card className="p-5">
      <form onSubmit={trimite} className="space-y-4">
        <h2 className="text-lg font-bold">Reminder nou</h2>
        <div>
          <span className={eticheta}>TITLU</span>
          <div className="relative flex gap-2">
            <input className={camp} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: Pastila de tensiune" aria-label="Titlu" maxLength={120} />
            <Microfon text="" peText={dictat} className="h-12 w-12" />
          </div>
        </div>

        <div>
          <span className={eticheta}>ZIUA</span>
          <div className="flex gap-1.5">{opt('azi', 'Azi')}{opt('maine', 'Maine')}{opt('zilnic', 'Zilnic')}{opt('alta', 'Alta zi')}</div>
          {cand === 'alta' && (
            <input type="date" className={`${camp} mt-2`} value={dataAlta} min={zi(acum)} onChange={(e) => e.target.value && setDataAlta(e.target.value)} aria-label="Data" />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className={eticheta}>ORA</span>
            <input type="time" className={camp} value={ora} onChange={(e) => setOra(e.target.value)} aria-label="Ora" />
          </label>
          <label className="block"><span className={eticheta}>PENTRU</span>
            <select className={camp} value={pentru} onChange={(e) => setPentru(e.target.value)}>
              {nume.map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        </div>

        {ora ? (
          <>
            <div>
              <span className={eticheta}>DURATA</span>
              <div className="flex flex-wrap gap-1.5">
                {DURATE.map((d) => (
                  <button key={d} type="button" onClick={() => setDurata(d)} aria-pressed={durata === d} className={pastila(durata === d)}>{textDurata(d)}</button>
                ))}
              </div>
            </div>
            <div>
              <span className={eticheta}>TIP</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipul reminderului">
                {([true, false] as const).map((v) => (
                  <button key={String(v)} type="button" role="radio" aria-checked={alarma === v} onClick={() => setAlarma(v)}
                    className={`flex items-start gap-2.5 p-3 text-left transition-colors ${alarma === v ? 'bg-primar/15 ring-2 ring-primar' : 'bg-fond/60 ring-1 ring-scris/10'}`}>
                    <span className={`grid h-9 w-9 shrink-0 place-items-center ${alarma === v ? 'bg-primar text-pe-primar' : 'bg-scris/10 text-estompat'}`}><IconClopot taiat={!v} /></span>
                    <span className="min-w-0">
                      <b className="block text-sm">{v ? 'Cu alarma' : 'Fara alarma'}</b>
                      <span className="text-xs text-estompat">{v ? 'ecran mare si voce la ora stabilita' : 'apare doar in calendar'}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-estompat">Fara ora: sarcina apare la &quot;Toata ziua&quot;, fara alarma.</p>
        )}

        <label className="flex min-h-12 items-center justify-between bg-fond/50 px-3">
          <span className="text-sm">Discret <span className="text-xs text-estompat">(pe ecranul blocat: doar &quot;Aveti un reminder&quot;)</span></span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--c-primar)]" checked={discret} onChange={(e) => setDiscret(e.target.checked)} />
        </label>
        <button type="submit" className={`${btnPrimar} w-full`} disabled={!text.trim()}>Adauga reminderul</button>
        {adaugat && <p role="status" className="aparitie text-center text-sm font-semibold text-ok">Adaugat: {adaugat}. Apare si pe ecranul casei.</p>}
        {poateDicta && <p className="text-[11px] text-estompat">Ex. dictat: &quot;Aminteste-i lui Ion sa ia pastila la ora 8 seara in fiecare zi&quot;.</p>}
      </form>
    </Card>
  );
}

function Rand({ r }: { r: Reminder }) {
  const { bifeaza, stergeReminder, sesiune, simplu } = useCasa();
  const acum = useAcum();
  const facut = facutAzi(r, acum);
  const st = stareReminder(r, acum);
  const ascuns = r.discret && !sesiune && !simplu;
  return (
    <li className="flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-scris/[.03]">
      <button type="button" role="checkbox" aria-checked={facut} aria-label={facut ? 'Debifeaza' : 'Bifeaza'} onClick={() => bifeaza(r.id, !facut)}
        className="grid h-12 w-12 shrink-0 place-items-center">
        <span className={`grid h-6 w-6 place-items-center rounded-md border-2 transition-colors ${facut ? 'border-ok bg-ok text-pe-primar' : 'border-estompat/40'}`}>
          {facut && <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="3"><path d="m5 12 5 5 9-10" /></svg>}
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <span className={`block truncate text-sm ${facut ? 'text-estompat line-through' : ''}`}>{ascuns ? 'Aveti un reminder' : r.text}</span>
        <span className="text-[11px] text-estompat">
          {r.ora ? `${interval(r)} (${textDurata(durataMin(r))})` : 'toata ziua'} · {r.repetare === 'zilnic' ? 'zilnic' : r.data === zi(acum) ? 'azi' : r.data} · {r.pentru}{r.discret ? ' · discret' : ''}
        </span>
      </div>
      {r.ora && <span className={cuAlarma(r) ? 'text-primar' : 'text-estompat/60'} title={cuAlarma(r) ? 'Cu alarma' : 'Fara alarma'}><IconClopot taiat={!cuAlarma(r)} className="h-4 w-4" /></span>}
      <Pill ton={st.ton === 'ok' ? 'ok' : st.ton === 'atentie' ? 'atentie' : 'neutru'}>{st.text}</Pill>
      {!simplu && <button type="button" onClick={() => stergeReminder(r.id)} aria-label="Sterge" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-estompat/80 hover:text-accent">✕</button>}
    </li>
  );
}

// Ecranul casei: calendarul (doar se vad, components/CalendarRemindere.tsx). Telefonul / laptopul
// (cu PIN de locatar sau admin): lista si formularul: reminderele se creeaza si se sterg doar de aici.
export default function Remindere() {
  const { sesiune, simplu } = useCasa();
  const [ecran, setEcran] = useState<boolean | null>(null);
  useEffect(() => setEcran(peEcranulCasei()), []);
  if (ecran === null) return null;
  if (ecran) {
    if (!sesiune && !simplu) return <Blocat text="Reminderele sunt private. Deblocati ecranul ca sa le vedeti." />;
    return <div className="aparitie"><CalendarRemindere /></div>;
  }
  if (!sesiune) return <Blocat text="Deblocati cu PIN-ul ca sa vedeti si sa adaugati remindere." />;
  if (sesiune.rol === 'vizitator') return <Blocat text="Reminderele sunt doar pentru familie." />;
  return <ListaTelefon />;
}

/** Fereastra de jos (telefon), deschisa din calendar: reminderele zilei si formularul pentru un reminder nou. */
function FereastraZi({ data, onInchide, onAdaugat }: { data: string; onInchide: () => void; onAdaugat: () => void }) {
  const { remindere } = useCasa();
  const acum = useAcum();
  const [an, luna, z] = data.split('-').map(Number);
  const titlu = new Date(an, luna - 1, z).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });
  const trecuta = data < zi(acum);
  const ale = remindere.filter((r) => peZi(r, data)).sort((x, y) => (x.ora ?? '').localeCompare(y.ora ?? ''));
  useEffect(() => {
    const tasta = (e: KeyboardEvent) => e.key === 'Escape' && onInchide();
    window.addEventListener('keydown', tasta);
    return () => window.removeEventListener('keydown', tasta);
  }, [onInchide]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Reminder nou: ${titlu}`} className="aparitie fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onInchide}>
      <div className="ridica max-h-[92dvh] w-full max-w-lg overflow-y-auto bg-fond p-3 pb-6 shadow-[0_-8px_30px_rgba(0,0,0,.35)]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="pixel text-[11px] text-primar">{data === zi(acum) ? 'AZI' : trecuta ? 'ZI TRECUTA' : 'ZIUA ALEASA'}</p>
            <h2 className="truncate text-xl font-bold capitalize">{titlu}</h2>
          </div>
          <button type="button" onClick={onInchide} aria-label="Inchide" className="grid h-11 w-11 shrink-0 place-items-center text-estompat ring-1 ring-scris/15">✕</button>
        </div>
        {ale.length > 0 && (
          <Card className="mb-3 p-2">
            <p className="pixel px-2 pt-1 text-[10px] text-estompat">IN ACEASTA ZI · {ale.length}</p>
            <ul className="divide-y divide-scris/[.06]">{ale.map((r) => <Rand key={r.id} r={r} />)}</ul>
          </Card>
        )}
        {trecuta
          ? <p className="px-1 text-sm text-estompat">Ziua a trecut: nu se mai pot adauga remindere pentru ea.</p>
          : <Formular dataInitiala={data} onGata={() => { onAdaugat(); onInchide(); }} />}
      </div>
    </div>,
    document.body,
  );
}

function ListaTelefon() {
  const { remindere, simplu } = useCasa();
  const acum = useAcum();
  const [filtru, setFiltru] = useState<'toate' | 'azi' | 'todo'>('azi');
  const [ziua, setZiua] = useState<string | null>(null);
  const [adaugat, setAdaugat] = useState(false);
  useEffect(() => { if (!adaugat) return; const t = setTimeout(() => setAdaugat(false), 2500); return () => clearTimeout(t); }, [adaugat]);

  const ordine = (r: Reminder) => momentAzi(r, acum) ?? Infinity;
  const lista = remindere
    .filter((r) => filtru === 'toate' || (filtru === 'todo' ? !r.ora : momentAzi(r, acum) !== null))
    .sort((a, b) => Number(facutAzi(a, acum)) - Number(facutAzi(b, acum)) || ordine(a) - ordine(b));
  const fil = (v: typeof filtru, e: string) => (
    <button type="button" onClick={() => setFiltru(v)} aria-pressed={filtru === v}
      className={`min-h-10 rounded-lg px-3 text-xs transition-colors ${filtru === v ? 'bg-scris/10 text-scris' : 'text-estompat'}`}>{e}</button>
  );

  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Remindere si sarcini" titlu="Calendar" />
      <div className={simplu ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'}>
        {!simplu && (
          // calendarul: atingerea unei zile deschide reminderul nou pentru ziua aceea
          <div className="flex flex-col gap-2">
            <div className="flex h-[22rem] flex-col"><LunaCalendar aleasa={ziua} onAlege={setZiua} /></div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-estompat">Atingeti o zi ca sa adaugati un reminder.</p>
              <button type="button" className={`${btnPrimar} shrink-0`} onClick={() => setZiua(zi(acum))}>+ Azi</button>
            </div>
            {adaugat && <p role="status" className="aparitie text-sm font-semibold text-ok">Reminder adaugat. Apare si pe ecranul casei.</p>}
          </div>
        )}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">De facut</h2>
            <div className="flex gap-1 bg-panou/55 p-1">{fil('azi', 'Azi')}{fil('todo', 'Fara ora')}{fil('toate', 'Toate')}</div>
          </div>
          <Card className="p-3">
            {lista.length === 0 ? <p className="p-4 text-sm text-estompat">Nimic aici.</p> : <ul className="divide-y divide-scris/[.05]">{lista.map((r) => <Rand key={r.id} r={r} />)}</ul>}
          </Card>
        </div>
      </div>
      {ziua && <FereastraZi data={ziua} onInchide={() => setZiua(null)} onAdaugat={() => setAdaugat(true)} />}
      {!simplu && <p className="text-[11px] text-estompat/80">Cu alarma: la ora stabilita apare pe ecranul casei un ecran mare cu textul, citit cu voce, cu &quot;Am facut&quot; si &quot;Peste 10 minute&quot;. Fara alarma: apare doar in calendar.</p>}
    </div>
  );
}
