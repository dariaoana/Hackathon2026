'use client';

// Captura live, ca in Wireshark: fiecare cerere HTTP, conexiune WebSocket, conexiune TCP, login SSH
// si pachet blocat de firewall care ajunge la Raspberry Pi (GET /admin/paza/trafic?dupa=<nr>, la 2 s).
// Randurile au culorile din Wireshark (verde = HTTP bun, galben = refuzat, negru cu rosu = suspect),
// filtru ca "display filter", oprire/pornire, si detaliile pachetului selectat.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Culoare = 'normal' | 'ok' | 'refuz' | 'suspect' | 'eroare';
interface Pachet {
  nr: number; timp: number; sursa: string; clasa: string; destinatie: string; protocol: string;
  lungime: number; info: string; culoare: Culoare; motiv: string[];
}
interface Interfata { nume: string; rx: number; tx: number; rx_pachete: number; tx_pachete: number; rx_s: number | null; tx_s: number | null }
type Cere = (metoda: 'GET' | 'POST', cale: string) => Promise<{ ok: boolean; status: number; date: Record<string, unknown> }>;

const MAX = 600;
const CULORI: Record<Culoare, string> = {
  ok: 'bg-[#e4ffc7] text-[#12272e]',          // HTTP / SSH reusit
  normal: 'bg-[#e7e6ff] text-[#12272e]',      // TCP
  refuz: 'bg-[#fff3a6] text-[#12272e]',       // 401 / 403 / 429
  eroare: 'bg-[#ffc0c0] text-[#5a0000]',      // 5xx
  suspect: 'bg-[#12272e] text-[#ff8a8a]',     // ce a declansat santinela (ca "Bad TCP")
};
const RAPIDE: { id: string; nume: string; f: (p: Pachet) => boolean }[] = [
  { id: 'tot', nume: 'Tot', f: () => true },
  { id: 'suspect', nume: 'Suspecte', f: (p) => p.culoare === 'suspect' },
  { id: 'refuz', nume: 'Refuzate', f: (p) => p.culoare === 'refuz' || p.culoare === 'eroare' },
  { id: 'afara', nume: 'Din afara', f: (p) => p.clasa !== 'local' },
  { id: 'http', nume: 'HTTP', f: (p) => p.protocol === 'HTTP' || p.protocol === 'WS' },
  { id: 'ssh', nume: 'SSH', f: (p) => p.protocol === 'SSH' },
  { id: 'tcp', nume: 'TCP', f: (p) => !['HTTP', 'WS', 'SSH'].includes(p.protocol) },
];
const NUME_CLASA: Record<string, string> = { local: 'Pi-ul insusi', tailscale: 'telefon prin Tailscale', lan: 'reteaua de acasa', public: 'INTERNET', necunoscut: 'necunoscut' };

const ora = (t: number) => {
  const d = new Date(t * 1000);
  return `${d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.${String(d.getMilliseconds()).padStart(3, '0')}`;
};
const octeti = (n: number | null) => n === null ? '–' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} kB` : `${(n / 1048576).toFixed(1)} MB`;

export default function Captura({ cere }: { cere: Cere }) {
  const [pachete, setPachete] = useState<Pachet[]>([]);
  const [interfete, setInterfete] = useState<Interfata[]>([]);
  const [pauza, setPauza] = useState(false);
  const [rapid, setRapid] = useState('tot');
  const [filtru, setFiltru] = useState('');
  const [ales, setAles] = useState<Pachet | null>(null);
  const [eroare, setEroare] = useState<string | null>(null);
  const ultimul = useRef(0);
  const tabel = useRef<HTMLDivElement>(null);
  const urmareste = useRef(true);

  const ia = useCallback(async () => {
    const r = await cere('GET', `admin/paza/trafic?dupa=${ultimul.current}`);
    if (!r.ok) { setEroare(String(r.date.detail ?? `Eroare ${r.status}`)); return; }
    setEroare(null);
    const noi = (r.date.pachete as Pachet[] | undefined) ?? [];
    const u = Number(r.date.ultimul ?? 0);
    if (u < ultimul.current) setPachete([]);       // backend repornit / captura golita
    ultimul.current = u;
    setInterfete((r.date.interfete as Interfata[] | undefined) ?? []);
    if (noi.length) setPachete((p) => [...p, ...noi].slice(-MAX));
  }, [cere]);

  useEffect(() => {
    if (pauza) return;
    void ia();
    const t = setInterval(() => void ia(), 2000);
    return () => clearInterval(t);
  }, [ia, pauza]);

  const vizibile = useMemo(() => {
    const f = RAPIDE.find((x) => x.id === rapid)?.f ?? (() => true);
    const q = filtru.trim().toLowerCase();
    return pachete.filter((p) => f(p) && (!q || `${p.nr} ${p.sursa} ${p.clasa} ${p.destinatie} ${p.protocol} ${p.info} ${p.culoare} ${p.motiv.join(' ')}`.toLowerCase().includes(q)));
  }, [pachete, rapid, filtru]);

  // ca in Wireshark: lista curge in jos; daca utilizatorul a derulat in sus, nu-l mai tragem
  useEffect(() => {
    const el = tabel.current;
    if (el && urmareste.current) el.scrollTop = el.scrollHeight;
  }, [vizibile.length]);

  const suspecte = pachete.filter((p) => p.culoare === 'suspect').length;

  return (
    <div className="overflow-hidden rounded-2xl bg-panou shadow-[var(--umbra-card)] ring-1 ring-scris/[.06]">
      {/* bara de unelte */}
      <div className="flex flex-wrap items-center gap-2 border-b border-scris/10 px-3 py-2">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span className={`h-2.5 w-2.5 rounded-full ${pauza ? 'bg-estompat' : 'animate-pulse bg-ok'}`} />
          Captura live
        </span>
        <button type="button" onClick={() => setPauza((p) => !p)}
          className={`rounded-full px-3 py-1 text-xs font-semibold ${pauza ? 'bg-ok text-pe-primar' : 'bg-accent/15 text-accent'}`}>
          {pauza ? '▶ Porneste' : '■ Opreste'}
        </button>
        <button type="button" onClick={() => { setPachete([]); setAles(null); }} className="rounded-full bg-scris/[.07] px-3 py-1 text-xs font-semibold">Goleste ecranul</button>
        <span className="ml-auto flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-estompat">
          {interfete.map((i) => (
            <span key={i.nume} title={`total: ${octeti(i.rx)} primiti, ${octeti(i.tx)} trimisi`}>
              {i.nume} ↓{octeti(i.rx_s)}/s ↑{octeti(i.tx_s)}/s
            </span>
          ))}
          <span>{pachete.length} pachete · <b className="text-accent">{suspecte}</b> suspecte</span>
        </span>
      </div>

      {/* filtrul (ca "display filter") */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-scris/10 bg-fond/50 px-3 py-2">
        <input value={filtru} onChange={(e) => setFiltru(e.target.value)} placeholder="Filtru: ip, protocol, cale (ex. 192.168, ssh, /admin)"
          aria-label="Filtru pachete" spellCheck={false}
          className={`min-w-0 flex-1 basis-56 rounded-lg border px-2.5 py-1 font-mono text-xs outline-none ${filtru ? (vizibile.length ? 'border-ok bg-[#e4ffc7] text-[#12272e]' : 'border-accent bg-[#ffc0c0] text-[#5a0000]') : 'border-scris/15 bg-panou'}`} />
        {RAPIDE.map((r) => (
          <button key={r.id} type="button" onClick={() => setRapid(r.id)} aria-pressed={rapid === r.id}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${rapid === r.id ? 'bg-primar text-pe-primar' : 'bg-scris/[.07] text-scris'}`}>{r.nume}</button>
        ))}
      </div>

      {eroare && <p className="px-3 py-2 text-sm text-accent">{eroare}</p>}

      {/* lista de pachete */}
      <div ref={tabel} className="max-h-64 overflow-auto font-mono text-[11.5px] leading-tight" data-fara-glisare
        onScroll={(e) => { const el = e.currentTarget; urmareste.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30; }}>
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10 bg-panou text-left text-[10.5px] uppercase tracking-wider text-estompat shadow-[0_1px_0_rgb(var(--c-umbra)/.12)]">
            <tr>
              <th className="px-2 py-1.5 font-semibold">Nr.</th>
              <th className="px-2 py-1.5 font-semibold">Timp</th>
              <th className="px-2 py-1.5 font-semibold">Sursa</th>
              <th className="px-2 py-1.5 font-semibold max-sm:hidden">Destinatie</th>
              <th className="px-2 py-1.5 font-semibold">Protocol</th>
              <th className="px-2 py-1.5 text-right font-semibold max-md:hidden">Lung.</th>
              <th className="px-2 py-1.5 font-semibold">Info</th>
            </tr>
          </thead>
          <tbody>
            {vizibile.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center font-sans text-sm text-estompat">
                {pachete.length ? 'Niciun pachet nu se potriveste filtrului.' : 'Astept trafic...'}
              </td></tr>
            )}
            {vizibile.map((p) => (
              <tr key={p.nr} onClick={() => setAles(p)} aria-selected={ales?.nr === p.nr}
                className={`cursor-pointer border-b border-black/[.06] ${ales?.nr === p.nr ? 'bg-[#2a5bd7] text-white' : CULORI[p.culoare]}`}>
                <td className="px-2 py-1 tabular-nums">{p.nr}</td>
                <td className="whitespace-nowrap px-2 py-1 tabular-nums">{ora(p.timp)}</td>
                <td className="whitespace-nowrap px-2 py-1">{p.sursa}{p.clasa === 'public' && ' ⚠'}</td>
                <td className="whitespace-nowrap px-2 py-1 max-sm:hidden">{p.destinatie}</td>
                <td className="px-2 py-1 font-semibold">{p.protocol}</td>
                <td className="px-2 py-1 text-right tabular-nums max-md:hidden">{p.lungime || ''}</td>
                <td className="max-w-[22rem] truncate px-2 py-1">{p.info}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* detaliile pachetului (panoul din mijloc din Wireshark) */}
      {ales && (
        <div className="border-t border-scris/10 bg-fond/60 px-3 py-2 font-mono text-[11.5px]">
          <div className="mb-1 flex items-center justify-between font-sans text-xs font-semibold">
            <span>▾ Pachetul {ales.nr}</span>
            <button type="button" onClick={() => setAles(null)} className="text-estompat" aria-label="Inchide detaliile">×</button>
          </div>
          <ul className="space-y-0.5 pl-3">
            <li>▸ Timp: {new Date(ales.timp * 1000).toLocaleString('ro-RO')}</li>
            <li>▸ Sursa: {ales.sursa} <span className={ales.clasa === 'public' ? 'font-bold text-accent' : 'text-estompat'}>({NUME_CLASA[ales.clasa] ?? ales.clasa})</span></li>
            <li>▸ Destinatie: {ales.destinatie}, protocol {ales.protocol}{ales.lungime ? `, ${ales.lungime} octeti in raspuns` : ''}</li>
            <li className="break-all">▸ Info: {ales.info}</li>
            <li>▸ Verdict: {ales.culoare === 'suspect'
              ? <b className="text-accent">SUSPECT{ales.motiv.length ? ` (${ales.motiv.join(', ')})` : ''}</b>
              : ales.culoare === 'refuz' ? 'refuzat de backend (fara drept)' : ales.culoare === 'eroare' ? 'eroare a serverului' : 'normal'}</li>
          </ul>
        </div>
      )}
    </div>
  );
}
