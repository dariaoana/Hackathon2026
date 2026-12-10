'use client';

import { useMemo, useRef, useState } from 'react';
import { useCasa } from '@/lib/casa';
import { facutAzi, intelegeDictare, momentAzi, stareReminder, zi } from '@/lib/remindere';
import type { Reminder, Repetare } from '@/lib/tipuri';
import Blocat from '@/components/Blocat';
import { Card, Pill, Titlu, btnPrimar, camp } from '@/components/ui';

type Cand = 'azi' | 'maine' | 'zilnic';

// Web Speech API (Chrome): trimite sunetul la serviciul Google -> optional, doar pe telefon.
type Recunoastere = { lang: string; interimResults: boolean; start(): void; onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null; onend: (() => void) | null };
function creeazaRecunoastere(): Recunoastere | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, new () => Recunoastere>;
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return C ? new C() : null;
}

function Formular() {
  const { adaugaReminder, locatari, sesiune, acum } = useCasa();
  const nume = locatari.length ? locatari.map((l) => l.nume) : [sesiune?.nume ?? 'Ion'];
  const [text, setText] = useState('');
  const [ora, setOra] = useState('');
  const [cand, setCand] = useState<Cand>('azi');
  const [pentru, setPentru] = useState(sesiune?.nume && nume.includes(sesiune.nume) ? sesiune.nume : nume[0]);
  const [discret, setDiscret] = useState(false);
  const [ascult, setAscult] = useState(false);
  const rec = useRef<Recunoastere | null>(null);
  const poateDicta = useMemo(() => creeazaRecunoastere() !== null, []);

  const dicteaza = () => {
    const r = creeazaRecunoastere();
    if (!r) return;
    r.lang = 'ro-RO';
    r.interimResults = false;
    r.onresult = (e) => {
      const d = intelegeDictare(e.results[0][0].transcript, Date.now());
      setText(d.text);
      if (d.ora) setOra(d.ora);
      setCand(d.repetare === 'zilnic' ? 'zilnic' : d.data === zi(Date.now()) ? 'azi' : 'maine');
      if (d.pentru) {
        const gasit = nume.find((n) => n.toLowerCase() === d.pentru!.toLowerCase());
        if (gasit) setPentru(gasit);
      }
    };
    r.onend = () => setAscult(false);
    rec.current = r;
    setAscult(true);
    r.start();
  };

  const trimite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const repetare: Repetare = cand === 'zilnic' ? 'zilnic' : 'o_data';
    adaugaReminder({
      text: text.trim(), ora: ora || null, repetare, pentru, discret,
      data: cand === 'maine' ? zi(acum + 86_400_000) : zi(acum),
    });
    setText(''); setOra(''); setDiscret(false);
  };

  const opt = (v: Cand, eticheta: string) => (
    <button type="button" onClick={() => setCand(v)} aria-pressed={cand === v}
      className={`min-h-12 flex-1 rounded-xl text-sm transition-colors ${cand === v ? 'bg-ok text-pe-primar font-semibold' : 'bg-fond/70 text-estompat'}`}>
      {eticheta}
    </button>
  );

  return (
    <Card className="p-5">
      <form onSubmit={trimite} className="space-y-3">
        <div className="flex gap-2">
          <input className={camp} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: Pastila de tensiune" aria-label="Text" />
          {poateDicta && (
            <button type="button" onClick={dicteaza} aria-label="Dicteaza" title="Dicteaza (trimite sunetul la Google)"
              className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl border ${ascult ? 'animate-pulse border-accent text-accent' : 'border-scris/15 text-estompat'}`}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-estompat">Ora (optional)
            <input type="time" className={`${camp} mt-1`} value={ora} onChange={(e) => setOra(e.target.value)} />
          </label>
          <label className="text-xs text-estompat">Pentru
            <select className={`${camp} mt-1`} value={pentru} onChange={(e) => setPentru(e.target.value)}>
              {nume.map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <div className="flex gap-2">{opt('azi', 'Azi')}{opt('maine', 'Maine')}{opt('zilnic', 'In fiecare zi')}</div>
        <label className="flex min-h-12 items-center justify-between rounded-xl bg-fond/50 px-3">
          <span className="text-sm">Discret <span className="text-xs text-estompat">(pe ecranul blocat: doar &quot;Aveti un reminder&quot;)</span></span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--c-ok)]" checked={discret} onChange={(e) => setDiscret(e.target.checked)} />
        </label>
        <button type="submit" className={`${btnPrimar} w-full`} disabled={!text.trim()}>Adauga</button>
        {poateDicta && <p className="text-[11px] text-estompat">Ex. dictat: &quot;Aminteste-i lui Ion sa ia pastila la ora 8 seara in fiecare zi&quot;.</p>}
      </form>
    </Card>
  );
}

function Rand({ r }: { r: Reminder }) {
  const { acum, bifeaza, stergeReminder, sesiune, simplu } = useCasa();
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
          {r.ora ?? 'fara ora'} · {r.repetare === 'zilnic' ? 'zilnic' : r.data === zi(acum) ? 'azi' : r.data} · {r.pentru}{r.discret ? ' · discret' : ''}
        </span>
      </div>
      <Pill ton={st.ton === 'ok' ? 'ok' : st.ton === 'atentie' ? 'atentie' : 'neutru'}>{st.text}</Pill>
      {!simplu && <button type="button" onClick={() => stergeReminder(r.id)} aria-label="Sterge" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-estompat/80 hover:text-accent">✕</button>}
    </li>
  );
}

export default function Remindere() {
  const { remindere, acum, sesiune, simplu } = useCasa();
  const [filtru, setFiltru] = useState<'toate' | 'azi' | 'todo'>('azi');

  if (!sesiune && !simplu) return <Blocat text="Reminderele sunt private. Deblocati ecranul ca sa le vedeti." />;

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
      <Titlu eticheta="Remindere si sarcini" titlu="De facut" dreapta={<div className="flex gap-1 rounded-xl bg-panou/55 p-1">{fil('azi', 'Azi')}{fil('todo', 'Fara ora')}{fil('toate', 'Toate')}</div>} />
      <div className={simplu ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 md:grid-cols-[1fr_340px]'}>
        <Card className="p-3">
          {lista.length === 0 ? <p className="p-4 text-sm text-estompat">Nimic aici.</p> : <ul className="divide-y divide-scris/[.05]">{lista.map((r) => <Rand key={r.id} r={r} />)}</ul>}
        </Card>
        {!simplu && <Formular />}
      </div>
      {!simplu && <p className="text-[11px] text-estompat/80">La ora stabilita apare un ecran mare cu textul, citit cu voce, cu &quot;Am facut&quot; si &quot;Peste 10 minute&quot;.</p>}
    </div>
  );
}
