'use client';

// Reminderele pe ecranul casei: doar se vad (se creeaza de pe telefon). Un calendar pe centrul paginii;
// o atingere pe o zi il muta la stanga, iar in dreapta apare ziua aleasa pe ore (0:00 - 23:59), cu
// reminderele la ora lor. Miscarea e doar transform/opacity (placa video), latimile sunt fixe in procente.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCasa, useAcum } from '@/lib/casa';
import { cuAlarma, durataMin, facutAzi, interval, zi } from '@/lib/remindere';
import type { Reminder } from '@/lib/tipuri';

const ZILE = ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sa', 'Du'];
const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
const ORA_PX = 52;   // inaltimea unei ore pe linia zilei

/** Reminderul apare in ziua data? (o data: doar in ziua lui; zilnic: din ziua primei aparitii incolo) */
export const peZi = (r: Reminder, data: string) => (r.repetare === 'zilnic' ? data >= r.data : r.data === data);

/** Cele 6 x 7 zile afisate pentru luna (an, luna), incepand cu lunea. */
function zileLuna(an: number, luna: number) {
  const prima = new Date(an, luna, 1);
  const start = new Date(an, luna, 1 - ((prima.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

function Sageata({ inapoi, onClick, eticheta }: { inapoi?: boolean; onClick: () => void; eticheta: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={eticheta}
      className="grid h-11 w-11 place-items-center bg-panou text-scris shadow-[var(--umbra-pastila)] active:translate-y-px">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
        <path d={inapoi ? 'm14 6-6 6 6 6' : 'm10 6 6 6-6 6'} />
      </svg>
    </button>
  );
}

const minute = (ora: string) => { const [h, m] = ora.split(':').map(Number); return h * 60 + m; };

function ZiuaPeOre({ data, lista, onInchide }: { data: string; lista: Reminder[]; onInchide: () => void }) {
  const { sesiune, simplu } = useCasa();
  const acum = useAcum();
  const derulare = useRef<HTMLDivElement>(null);
  const azi = data === zi(acum);
  const cuOra = lista.filter((r) => r.ora).sort((a, b) => a.ora!.localeCompare(b.ora!));
  const faraOra = lista.filter((r) => !r.ora);
  // coloanele pentru reminderele care se suprapun in timp: fiecare grup de suprapuneri isi imparte latimea
  const coloane = useMemo(() => {
    const rez: { col: number; din: number }[] = [];
    let grup: number[] = [], sfarsituri: number[] = [], sfGrup = -1;
    const inchide = () => { const n = sfarsituri.length || 1; grup.forEach((k) => { rez[k].din = n; }); grup = []; sfarsituri = []; };
    cuOra.forEach((r, i) => {
      const inc = minute(r.ora!), sf = inc + durataMin(r);
      if (inc >= sfGrup) { inchide(); sfGrup = -1; }
      let col = sfarsituri.findIndex((x) => x <= inc);
      if (col === -1) { col = sfarsituri.length; sfarsituri.push(sf); } else sfarsituri[col] = sf;
      rez[i] = { col, din: 1 };
      grup.push(i);
      sfGrup = Math.max(sfGrup, sf);
    });
    inchide();
    return rez;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista]);
  const [an, luna, z] = data.split('-').map(Number);
  const titlu = new Date(an, luna - 1, z).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });
  const acumMin = new Date(acum).getHours() * 60 + new Date(acum).getMinutes();

  // la deschidere: la ora curenta (azi) sau la primul reminder
  useEffect(() => {
    const tinta = azi ? acumMin : cuOra.length ? minute(cuOra[0].ora!) : 8 * 60;
    derulare.current?.scrollTo({ top: Math.max(0, (tinta / 60 - 1) * ORA_PX) });
    // doar cand se schimba ziua
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const text = (r: Reminder) => (r.discret && !sesiune && !simplu ? 'Aveti un reminder' : r.text);

  return (
    <div className="intra-dreapta colt-pixel flex h-full min-h-0 flex-col border border-scris/10 bg-panou">
      <div className="flex items-center justify-between gap-2 border-b border-scris/10 px-4 py-2.5">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wider text-estompat">{azi ? 'Azi' : 'Ziua aleasa'} · 0:00 - 23:59</p>
          <h2 className="truncate text-lg font-semibold capitalize">{titlu}</h2>
        </div>
        <button type="button" onClick={onInchide} aria-label="Inapoi la calendar"
          className="grid h-11 w-11 shrink-0 place-items-center text-estompat ring-1 ring-scris/10">✕</button>
      </div>
      {faraOra.length > 0 && (
        <div className="space-y-1 border-b border-scris/10 px-4 py-2">
          <p className="text-[10px] uppercase tracking-wider text-estompat">Toata ziua</p>
          {faraOra.map((r) => (
            <p key={r.id} className={`flex items-center gap-2 text-sm ${azi && facutAzi(r, acum) ? 'text-estompat line-through' : ''}`}>
              <i className="h-2 w-2 shrink-0 bg-secundar" />{text(r)} <span className="text-xs text-estompat">· {r.pentru}</span>
            </p>
          ))}
        </div>
      )}
      <div ref={derulare} className="relative min-h-0 flex-1 overflow-y-auto" data-fara-glisare>
        <div className="relative" style={{ height: 24 * ORA_PX }}>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="absolute inset-x-0 flex border-t border-scris/[.07]" style={{ top: h * ORA_PX, height: ORA_PX }}>
              <span className="cifre w-14 shrink-0 pl-3 pt-1 text-xs text-estompat">{String(h).padStart(2, '0')}:00</span>
            </div>
          ))}
          {azi && (
            // ora de acum: o linie cu un pixel la capat
            <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: (acumMin / 60) * ORA_PX }}>
              <i className="ml-12 h-2.5 w-2.5 bg-accent" /><i className="h-0.5 flex-1 bg-accent/70" />
            </div>
          )}
          {cuOra.map((r, i) => {
            const facut = azi && facutAzi(r, acum);
            const alarma = cuAlarma(r);
            // blocul ocupa durata reminderului; cele care se suprapun stau unul langa altul (pe coloane)
            const { col, din } = coloane[i];
            const inaltime = Math.max(26, (durataMin(r) / 60) * ORA_PX - 3);
            return (
              <div key={r.id}
                className={`absolute flex flex-col overflow-hidden border-l-4 px-2.5 py-1 text-sm ${facut ? 'border-ok bg-ok/10 text-estompat' : alarma ? 'border-primar bg-primar/15' : 'border-secundar bg-secundar/10'}`}
                style={{ top: (minute(r.ora!) / 60) * ORA_PX + 1, height: inaltime, left: `calc(4rem + (100% - 4.75rem) * ${col / din})`, width: `calc((100% - 4.75rem) / ${din} - 2px)` }}>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="cifre shrink-0 text-xs">{r.ora}</span>
                  <span className={`min-w-0 flex-1 truncate ${facut ? 'line-through' : 'font-medium'}`}>{text(r)}</span>
                  {alarma && !facut && <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-primar" fill="none" stroke="currentColor" strokeWidth="2.2" aria-label="cu alarma"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>}
                  {facut && <span className="pixel shrink-0 text-[10px] text-ok">facut</span>}
                </span>
                {inaltime > 40 && <span className="truncate text-xs text-estompat">{interval(r)} · {r.pentru}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Luna cu zilele (6 x 7), sagetile pentru luna trecuta / viitoare si punctele pentru remindere.
 *  Aceeasi pe ecranul casei (zi aleasa -> ziua pe ore) si pe telefon (zi aleasa -> reminder nou). */
export function LunaCalendar({ aleasa, onAlege, className = '' }: { aleasa: string | null; onAlege: (data: string | null) => void; className?: string }) {
  const { remindere } = useCasa();
  const acum = useAcum();
  const azi = zi(acum);
  const [luna, setLuna] = useState(() => { const d = new Date(); return { an: d.getFullYear(), luna: d.getMonth() }; });
  const zile = useMemo(() => zileLuna(luna.an, luna.luna), [luna]);
  const muta = (pas: number) => setLuna(({ an, luna: l }) => { const d = new Date(an, l + pas, 1); return { an: d.getFullYear(), luna: d.getMonth() }; });
  return (
        <div className={`colt-pixel flex min-h-0 flex-1 flex-col border border-scris/10 bg-panou p-3 ${className}`}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <Sageata inapoi eticheta="Luna trecuta" onClick={() => muta(-1)} />
            <div className="text-center">
              <p className="text-[10px] uppercase tracking-wider text-estompat">Remindere</p>
              <h2 className="text-lg font-semibold capitalize">{LUNI[luna.luna]} {luna.an}</h2>
            </div>
            <Sageata eticheta="Luna viitoare" onClick={() => muta(1)} />
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {ZILE.map((z) => <span key={z} className="pixel text-[10px] text-estompat">{z}</span>)}
          </div>
          <div className="mt-1 grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-1">
            {zile.map((d) => {
              const data = zi(d.getTime());
              const ale = remindere.filter((r) => peZi(r, data));
              const inLuna = d.getMonth() === luna.luna;
              const eAleasa = data === aleasa;
              return (
                <button key={data} type="button" onClick={() => onAlege(eAleasa ? null : data)} aria-pressed={eAleasa}
                  aria-label={`${d.getDate()} ${LUNI[d.getMonth()]}: ${ale.length} remindere`}
                  className={`relative flex flex-col items-center justify-center gap-1 transition-colors ${eAleasa ? 'bg-primar text-pe-primar' : data === azi ? 'bg-primar/15 text-scris ring-2 ring-primar' : inLuna ? 'bg-fond/60 text-scris' : 'text-estompat/50'}`}>
                  <span className="cifre text-sm leading-none">{d.getDate()}</span>
                  {ale.length > 0 && (
                    <span className="flex items-center gap-0.5" aria-hidden>
                      {/* cate un patratel pentru fiecare reminder (pana la 4); peste 4: trei patratele si +N */}
                      {ale.slice(0, ale.length > 4 ? 3 : 4).map((r) => <i key={r.id} className={`h-1.5 w-1.5 ${eAleasa ? 'bg-pe-primar' : 'bg-secundar'}`} />)}
                      {ale.length > 4 && <span className={`pixel text-[9px] leading-none ${eAleasa ? 'text-pe-primar' : 'text-secundar'}`}>+{ale.length - 3}</span>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
  );
}

export default function CalendarRemindere() {
  const { remindere } = useCasa();
  const [aleasa, setAleasa] = useState<string | null>(null);

  return (
    <div className="relative h-[calc(100dvh-11.5rem)] min-h-[18rem] overflow-hidden">
      {/* calendarul: 48% din latime; centrat = mutat cu (100% - 48%) / 2 = 54,17% din propria latime */}
      <div className="absolute left-0 top-0 flex h-full w-[48%] flex-col transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)]"
        style={{ transform: aleasa ? 'none' : 'translateX(54.1667%)' }}>
        <LunaCalendar aleasa={aleasa} onAlege={setAleasa} />
        <p className="mt-2 text-center text-[11px] text-estompat">Reminderele se adauga de pe telefon (Remindere, cu PIN).</p>
      </div>

      {aleasa && (
        <div key={aleasa} className="absolute right-0 top-0 h-full w-[50%]">
          <ZiuaPeOre data={aleasa} lista={remindere.filter((r) => peZi(r, aleasa))} onInchide={() => setAleasa(null)} />
        </div>
      )}
    </div>
  );
}
