'use client';

// Chat intre persoana de acasa si apartinatori. Persoana de acasa (ecranul fara PIN, cont cu
// acces redus, modul simplu): doar raspunsuri rapide, butoane mari (pe ecran e greu de scris).
// Apartinatorii (locatar fara acces redus, admin; pe telefon sau pe ecran): alte raspunsuri
// rapide si mesaj propriu. Mesajele vin pe WebSocket (mesaj_chat / chat_istoric), docs/api.md.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import Microfon from './Microfon';
import { CATALOG, MAX_TEXT, parteaMea, type MesajChat, type Parte, type Raspuns } from '@/lib/chat';
import { spune, voceActiva } from '@/lib/voce';
import Blocat from './Blocat';
import { Card, btnPrimar } from './ui';

// ------------------------------------------------------------ necitite (insigna din dock)
const CHEIE = 'casa-chat-citit';
const ascultatori = new Set<() => void>();
function citit(): number {
  try { return Number(sessionStorage.getItem(CHEIE) ?? 0); } catch { return 0; }
}
export function marcheazaCitit(nr: number) {
  if (nr <= citit()) return;
  try { sessionStorage.setItem(CHEIE, String(nr)); } catch { /* fara stocare */ }
  ascultatori.forEach((f) => f());
}
function useCitit() {
  return useSyncExternalStore((f) => { ascultatori.add(f); return () => ascultatori.delete(f); }, citit, () => 0);
}

/** Cate mesaje de la cealalta parte n-au fost vazute (insigna Chat din dock). */
export function useNecitite(): number {
  const { stare, sesiune, simplu } = useCasa();
  const n = useCitit();
  const [ecran, setEcran] = useState(false);
  useEffect(() => setEcran(peEcranulCasei()), []);
  const parte = parteaMea(sesiune, ecran, simplu);
  if (!parte) return 0;
  return stare.chat.filter((m) => m.nr > n && m.de !== parte).length;
}

const ora = (t: number) => new Date(t * 1000).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });

// pictograme desenate (Pi-ul nu are font cu emoji)
const ICON: Record<string, ReactNode> = {
  ajutor: <><path d="M12 3 2.5 20h19z" /><path d="M12 10v4M12 17h.01" /></>,
  doare: <><circle cx="12" cy="12" r="9" /><path d="M8.5 16.5c1-1.2 2.2-1.8 3.5-1.8s2.5.6 3.5 1.8M9 9.5h.01M15 9.5h.01" /></>,
  bine: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.8 2.8L16.5 9.5" /></>,
  vino: <><circle cx="12" cy="6.5" r="2.5" /><path d="M12 9v6m0 0-3 5m3-5 3 5M7 11.5l5-1 5-3" /></>,
  suna: <path d="M5 3.5h3.5L10 8l-2.2 1.4a11 11 0 0 0 6.8 6.8L16 14l4.5 1.5V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.1 1.5 1.5 0 0 1 5 3.5z" />,
  mancare: <><path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M9 3v6" /><path d="M16 3c-1.7 1.3-2.5 3.6-2.5 6.5 0 1.5.9 2.5 2.5 2.5v9" /></>,
  baie: <><circle cx="7.5" cy="5" r="2" /><circle cx="16.5" cy="5" r="2" /><path d="M5.5 21v-6H4.5l1-6h4l1 6h-1v6M14.5 9h4v6h-1v6h-2v-6h-1z" /></>,
  da: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  nu: <path d="M6 6l12 12M18 6 6 18" />,
  multumesc: <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" />,
};

function Bula({ m, al_meu }: { m: MesajChat; al_meu: boolean }) {
  const cine = m.de === 'persoana' ? (m.nume ?? 'Ecranul casei') : (m.nume ?? 'Apartinator');
  const urgent = m.id === 'ajutor' || m.id === 'doare' || m.id === '112';
  return (
    <li className={`flex ${al_meu ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] rounded-3xl px-4 py-2.5 shadow-[var(--umbra-pastila)] ${al_meu ? 'rounded-br-md bg-primar text-pe-primar' : urgent ? 'rounded-bl-md bg-accent/15 ring-1 ring-accent/40' : 'rounded-bl-md bg-panou'}`}>
        <p className={`text-[11px] font-semibold ${al_meu ? 'text-pe-primar/80' : 'text-estompat'}`}>{al_meu ? 'Eu' : cine} · {ora(m.timp)}</p>
        <p className={`whitespace-pre-wrap break-words text-lg leading-snug ${urgent && !al_meu ? 'font-bold text-accent' : ''}`}>{m.text}</p>
      </div>
    </li>
  );
}

export function ButonRapid({ r, mare, onClick, ocupat }: { r: Raspuns; mare: boolean; onClick: () => void; ocupat: boolean }) {
  const ton = r.ton === 'urgent' ? 'bg-accent text-pe-primar' : r.ton === 'bine' ? 'bg-ok text-pe-primar' : 'bg-panou text-scris ring-1 ring-scris/10';
  if (!mare) {
    return (
      <button type="button" disabled={ocupat} onClick={onClick}
        className={`rounded-full px-3.5 py-2 text-sm font-semibold shadow-[var(--umbra-pastila)] transition active:scale-95 disabled:opacity-50 ${ton}`}>{r.text}</button>
    );
  }
  return (
    <button type="button" disabled={ocupat} onClick={onClick}
      className={`flex min-h-14 items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-base font-bold leading-tight shadow-[var(--umbra-pastila)] transition active:scale-95 disabled:opacity-50 ${ton}`}>
      {ICON[r.id] && (
        <svg viewBox="0 0 24 24" className="h-7 w-7 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICON[r.id]}</svg>
      )}
      {r.text}
    </button>
  );
}

export default function Chat() {
  const { stare, sesiune, simplu, trimiteMesaj, deschide } = useCasa();
  const [ecran, setEcran] = useState(false);
  const [text, setText] = useState('');
  const [eroare, setEroare] = useState<string | null>(null);
  const [ocupat, setOcupat] = useState(false);
  const lista = useRef<HTMLOListElement>(null);
  useEffect(() => setEcran(peEcranulCasei()), []);
  const parte = parteaMea(sesiune, ecran, simplu);

  // pagina deschisa = mesajele sunt vazute; derulare la ultimul
  const ultim = stare.chat[stare.chat.length - 1]?.nr ?? 0;
  useEffect(() => {
    marcheazaCitit(ultim);
    lista.current?.scrollTo({ top: lista.current.scrollHeight, behavior: 'smooth' });
  }, [ultim]);

  if (!parte) {
    return sesiune?.rol === 'vizitator'
      ? <Blocat text="Chat-ul e doar pentru familia si persoana din casa." />
      : (
        <div className="aparitie mx-auto max-w-md space-y-3 pt-6 text-center">
          <Blocat text="Deblocati cu PIN-ul ca sa vorbiti cu persoana din casa." />
          <button type="button" className={btnPrimar} onClick={() => deschide('pin')}>Deblocheaza</button>
        </div>
      );
  }

  const trimite = async (corp: { id?: string; text?: string }) => {
    setOcupat(true); setEroare(null);
    const e = await trimiteMesaj(corp, parte);
    setOcupat(false);
    if (e) setEroare(e); else if (corp.text !== undefined) setText('');
  };
  const persoana = parte === 'persoana';
  const rapide = CATALOG[parte];

  return (
    <div className="aparitie grid h-[calc(100dvh-12.5rem)] min-h-[17rem] max-sm:h-auto grid-cols-1 gap-3 sm:grid-cols-[1fr_minmax(0,22rem)]">
      <Card className="flex min-h-0 flex-col overflow-hidden p-0 max-sm:h-[calc(100dvh-16rem)]">
        <div className="flex items-center justify-between border-b border-scris/10 px-4 py-2.5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-estompat">Chat</p>
            <p className="font-semibold">{persoana ? 'Cu familia' : 'Cu persoana din casa'}</p>
          </div>
          <span className={`flex items-center gap-1.5 text-xs ${stare.conectat ? 'text-ok' : 'text-estompat'}`}>
            <span className={`h-2 w-2 rounded-full ${stare.conectat ? 'bg-ok' : 'bg-estompat'}`} />{stare.conectat ? 'conectat' : 'reconectare...'}
          </span>
        </div>
        <ol ref={lista} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite" data-fara-glisare>
          {stare.chat.length === 0 && (
            <li className="grid h-full place-items-center text-center text-sm text-estompat">
              {persoana ? 'Apasati un buton ca sa trimiteti un mesaj familiei.' : 'Niciun mesaj inca. Trimiteti un raspuns rapid sau scrieti mai jos.'}
            </li>
          )}
          {stare.chat.map((m) => <Bula key={m.nr} m={m} al_meu={m.de === parte} />)}
        </ol>
        {!persoana && (
          <form className="relative flex items-end gap-2 border-t border-scris/10 p-2.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void trimite({ text }); }}>
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Mesaj propriu</span>
              <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT))} rows={1} maxLength={MAX_TEXT}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) void trimite({ text }); } }}
                placeholder="Scrieti un mesaj..." className="block max-h-28 min-h-11 w-full resize-none rounded-2xl border border-scris/15 bg-fond px-4 py-2.5 pr-14 text-base outline-none focus:border-primar" />
              <span className="pointer-events-none absolute bottom-2 right-3 text-[10px] text-estompat">{text.length}/{MAX_TEXT}</span>
            </label>
            <Microfon text={text} peText={(t) => setText(t.slice(0, MAX_TEXT))} />
            <button type="submit" disabled={ocupat || !text.trim()} aria-label="Trimite" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primar text-pe-primar shadow-[var(--umbra-pastila)] disabled:opacity-40">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 12 20 4l-6 16-3-7z" /><path d="m11 13 9-9" /></svg>
            </button>
          </form>
        )}
      </Card>

      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto" data-fara-glisare>
        <p className="px-1 text-xs font-semibold uppercase tracking-wider text-estompat">{persoana ? 'Apasati ca sa trimiteti' : 'Raspunsuri rapide'}</p>
        {eroare && <p role="alert" className="rounded-2xl bg-accent/15 px-3 py-2 text-sm text-accent">{eroare}</p>}
        <div className={persoana ? 'grid grid-cols-2 gap-2' : 'flex flex-wrap gap-2'}>
          {rapide.map((r) => <ButonRapid key={r.id} r={r} mare={persoana} ocupat={ocupat} onClick={() => void trimite({ id: r.id })} />)}
        </div>
        {persoana && <p className="px-1 text-xs text-estompat">„Am nevoie de ajutor” si „Ma doare” anunta si contactul de urgenta.</p>}
      </div>
    </div>
  );
}

/** Mesaj nou de la cealalta parte, cand nu esti pe pagina Chat: apare sus si (cu vocea pornita) e citit. */
export function ToastChat() {
  const { stare, sesiune, simplu } = useCasa();
  const cale = usePathname();
  const [ecran, setEcran] = useState(false);
  const [arata, setArata] = useState<MesajChat | null>(null);
  const vazut = useRef<number | null>(null);
  useEffect(() => setEcran(peEcranulCasei()), []);
  const parte: Parte | null = parteaMea(sesiune, ecran, simplu);
  const ultim = stare.chat[stare.chat.length - 1];

  useEffect(() => {
    if (!ultim) return;
    if (vazut.current === null) { vazut.current = ultim.nr; return; }   // istoricul de la conectare: nu e "nou"
    if (ultim.nr <= vazut.current) return;
    vazut.current = ultim.nr;
    if (!parte || ultim.de === parte || cale.startsWith('/chat')) return;
    setArata(ultim);
    if (voceActiva()) spune(`Mesaj nou: ${ultim.text}`);
    const t = setTimeout(() => setArata(null), 12_000);
    return () => clearTimeout(t);
  }, [ultim, parte, cale]);

  if (!arata || cale.startsWith('/chat')) return null;
  return (
    <div role="status" className="fixed inset-x-3 top-20 z-40 mx-auto flex max-w-xl items-center gap-3 rounded-3xl bg-panou p-3 pl-4 shadow-[var(--umbra-card)] ring-2 ring-primar" style={{ animation: 'ridica .4s cubic-bezier(.2,.8,.2,1) both' }}>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primar/12 text-primar">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 5h16v11H9l-5 4z" /></svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-estompat">Mesaj de la {arata.nume ?? (arata.de === 'persoana' ? 'ecranul casei' : 'familie')}</span>
        <span className="block truncate text-lg font-semibold">{arata.text}</span>
      </span>
      <Link href="/chat" onClick={() => setArata(null)} className={`${btnPrimar} shrink-0`}>Raspunde</Link>
      <button type="button" aria-label="Inchide" onClick={() => setArata(null)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-estompat">×</button>
    </div>
  );
}
