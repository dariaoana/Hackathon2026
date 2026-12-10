'use client';

// Paza sistemului (Administratie, doar admin, doar pe ecranul casei): tentativele de spargere,
// furt de date sau distrugere vazute de santinela din backend (GET /admin/paza, docs/api.md).
// Ca un Wireshark care stie ce cauta: fiecare cerere si conexiune catre Pi, cu adresa clasificata
// (local / tailscale / retea locala / internet). Se reincarca singura la 8 s.
import { useCallback, useEffect, useState } from 'react';
import { Card, Pill, type Ton } from '@/components/ui';
import Captura from './Captura';

type Gravitate = 'info' | 'atentie' | 'critic';
type Scop = 'spargere' | 'furt_date' | 'distrugere' | 'recunoastere';
type ClasaIp = 'local' | 'tailscale' | 'lan' | 'public' | 'necunoscut';

interface Eveniment {
  id: number; tip: string; scop: Scop; gravitate: Gravitate; text: string;
  ip: string; clasa_ip: ClasaIp; detalii: string; prima: number; ultima: number; numar: number;
}
interface Adresa {
  ip: string; clasa: ClasaIp; cereri: number; refuzuri: number; evenimente: number; gravitate: Gravitate; ultima: number;
}
interface Raport {
  nivel: 'liniste' | 'atentie' | 'atac';
  surse: { http: boolean; tcp: boolean; ssh: boolean; firewall: boolean };
  rezumat: { ultimele_24h: number; pe_scop: Record<Scop, number>; adrese_vazute: number };
  adrese: Adresa[];
  evenimente: Eveniment[];
  blocare_automata?: boolean;
  blocate?: Blocata[];
}
interface Blocata { ip: string; clasa_ip: ClasaIp; motiv: string; ramas_s: number; nr: number }

type Cere = (metoda: 'GET' | 'POST', cale: string, corp?: unknown) => Promise<{ ok: boolean; status: number; date: Record<string, unknown> }>;

const SCOPURI: { id: Scop; nume: string; icon: string }[] = [
  { id: 'spargere', nume: 'Spargere', icon: 'M7 11V7a5 5 0 0 1 9.9-1M5 11h14v10H5zM12 15v2' },
  { id: 'furt_date', nume: 'Furt de date', icon: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 0v12c0 1.7 3.6 3 8 3m8-15v5M16 16l5 5m0-5-5 5' },
  { id: 'distrugere', nume: 'Distrugere', icon: 'M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6' },
  { id: 'recunoastere', nume: 'Recunoastere', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3' },
];

const CLASA: Record<ClasaIp, { text: string; ton: Ton }> = {
  local: { text: 'Pi', ton: 'gri' },
  tailscale: { text: 'tailscale', ton: 'ok' },
  lan: { text: 'retea locala', ton: 'atentie' },
  public: { text: 'internet', ton: 'alerta' },
  necunoscut: { text: '?', ton: 'gri' },
};
const PUNCT: Record<Gravitate, string> = { info: 'bg-estompat', atentie: 'bg-atentie', critic: 'bg-accent' };
const NIVEL = {
  liniste: { text: 'Liniste', detaliu: 'Nicio tentativa in ultimele 10 minute.', clasa: 'bg-ok/12 text-ok ring-ok/25' },
  atentie: { text: 'Activitate suspecta', detaliu: 'Cineva cauta puncte slabe. Nimic grav inca.', clasa: 'bg-atentie/15 text-atentie-scris ring-atentie/30' },
  atac: { text: 'Atac in desfasurare', detaliu: 'Tentative grave in ultimele 10 minute: vedeti lista de mai jos.', clasa: 'bg-accent/12 text-accent ring-accent/30' },
};

const ora = (t: number) => new Date(t * 1000).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function Santinela({ cere }: { cere: Cere }) {
  const [r, setR] = useState<Raport | null>(null);
  const [eroare, setEroare] = useState<string | null>(null);
  const [filtru, setFiltru] = useState<Scop | null>(null);
  const [lucrez, setLucrez] = useState(false);

  const incarca = useCallback(async () => {
    const x = await cere('GET', 'admin/paza');
    if (x.ok) { setR(x.date as unknown as Raport); setEroare(null); }
    else setEroare(String(x.date.detail ?? `Eroare ${x.status}`));
  }, [cere]);

  useEffect(() => {
    void incarca();
    const t = setInterval(() => void incarca(), 8000);
    return () => clearInterval(t);
  }, [incarca]);

  const actiune = async (cale: string) => {
    setLucrez(true);
    try { await cere('POST', cale); } finally { setLucrez(false); void incarca(); }
  };

  const nivel = NIVEL[r?.nivel ?? 'liniste'];
  const evs = (r?.evenimente ?? []).filter((e) => !filtru || e.scop === filtru);

  return (
    <section className="space-y-3" aria-label="Paza sistemului">
      {eroare && <p role="alert" className="rounded-2xl bg-accent/15 px-4 py-2 text-sm text-accent">{eroare}</p>}

      <div className={`flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 ring-1 ${nivel.clasa}`} role="status">
        <span className="relative flex h-3 w-3">
          {r?.nivel === 'atac' && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" />}
          <span className="relative inline-flex h-3 w-3 rounded-full bg-current" />
        </span>
        <span className="font-semibold">{nivel.text}</span>
        <span className="text-sm opacity-80 max-lg:hidden">{nivel.detaliu}</span>
        {r && (
          <span className="ml-auto flex flex-wrap gap-1.5 text-xs">
            {(['http', 'tcp', 'ssh', 'firewall'] as const).map((s) => (
              <span key={s} title={r.surse[s] ? 'se urmareste' : 'indisponibil pe acest sistem'}
                className={`rounded-full px-2 py-0.5 font-mono ${r.surse[s] ? 'bg-panou/80 text-scris' : 'bg-panou/40 text-estompat line-through'}`}>{s}</span>
            ))}
          </span>
        )}
        <span className="flex gap-1.5">
          <button type="button" disabled={lucrez} onClick={() => void actiune('admin/paza/demo')}
            className="rounded-full bg-panou px-3 py-1.5 text-xs font-semibold text-scris shadow-[var(--umbra-pastila)] disabled:opacity-50">Simuleaza un atac</button>
          <button type="button" disabled={lucrez || !r?.evenimente.length} onClick={() => void actiune('admin/paza/sterge')}
            className="rounded-full bg-panou px-3 py-1.5 text-xs font-semibold text-scris shadow-[var(--umbra-pastila)] disabled:opacity-50">Goleste</button>
        </span>
      </div>

      {r?.blocate && r.blocate.length > 0 && (
        <Card className="overflow-hidden p-0" >
          <div className="border-b border-scris/10 px-4 py-2.5 text-sm font-semibold">Adrese blocate automat ({r.blocate.length})</div>
          <ul className="divide-y divide-scris/[.06]">
            {r.blocate.map((b) => (
              <li key={b.ip} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-sm font-semibold">{b.ip}</span>
                  <span className="block text-[11px] text-estompat">{b.motiv} · inca {Math.ceil(b.ramas_s / 60)} min{b.nr > 1 ? ` · a ${b.nr}-a oara` : ''}</span>
                </span>
                <Pill ton={CLASA[b.clasa_ip].ton}>{CLASA[b.clasa_ip].text}</Pill>
                <button type="button" disabled={lucrez}
                  onClick={async () => { setLucrez(true); try { await cere('POST', 'admin/paza/deblocheaza', { ip: b.ip }); } finally { setLucrez(false); void incarca(); } }}
                  className="rounded-full bg-panou px-3 py-1.5 text-xs font-semibold text-scris shadow-[var(--umbra-pastila)] disabled:opacity-50">Deblocheaza</button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Captura cere={cere} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {SCOPURI.map((s) => {
          const n = r?.rezumat.pe_scop[s.id] ?? 0;
          const activ = filtru === s.id;
          return (
            <button key={s.id} type="button" onClick={() => setFiltru(activ ? null : s.id)} aria-pressed={activ}
              className={`flex items-center gap-3 rounded-2xl bg-panou p-4 text-left shadow-[var(--umbra-card)] ring-2 transition ${activ ? 'ring-primar' : 'ring-transparent'}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${n ? 'bg-accent/12 text-accent' : 'bg-primar/10 text-primar'}`}>
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={s.icon} /></svg>
              </span>
              <span>
                <span className="block text-2xl font-bold tabular-nums leading-none">{n}</span>
                <span className="block text-xs text-estompat">{s.nume} · 24 h</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[2fr_1fr]">
        <Card className="overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-scris/10 px-4 py-2.5 text-sm">
            <span className="font-semibold">Jurnal live{filtru && ` · ${SCOPURI.find((s) => s.id === filtru)?.nume}`}</span>
            <span className="text-xs text-estompat">{evs.length} evenimente</span>
          </div>
          {!r ? <p className="p-4 text-sm text-estompat">Incarc...</p> : evs.length === 0 ? (
            <p className="p-6 text-center text-sm text-estompat">Nicio tentativa inregistrata. Santinela urmareste fiecare cerere si conexiune catre casa.</p>
          ) : (
            <ol className="max-h-[22rem] divide-y divide-scris/[.06] overflow-y-auto font-mono text-[12.5px]">
              {evs.map((e) => (
                <li key={e.id} className="grid grid-cols-[auto_auto_1fr] items-start gap-x-3 gap-y-0.5 px-4 py-2">
                  <span className={`mt-1.5 h-2 w-2 rounded-full ${PUNCT[e.gravitate]}`} aria-label={e.gravitate} />
                  <span className="tabular-nums text-estompat">{ora(e.ultima)}</span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{e.ip}</span>
                      <Pill ton={CLASA[e.clasa_ip].ton}>{CLASA[e.clasa_ip].text}</Pill>
                      {e.numar > 1 && <span className="rounded bg-scris/10 px-1.5 text-[11px]">×{e.numar}</span>}
                    </span>
                    <span className="block font-sans text-sm">{e.text}</span>
                    {e.detalii && <span className="block break-all text-estompat">{e.detalii}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="border-b border-scris/10 px-4 py-2.5 text-sm font-semibold">Adrese suspecte</div>
          {!r || r.adrese.length === 0 ? (
            <p className="p-4 text-sm text-estompat">Nicio adresa suspecta.</p>
          ) : (
            <ul className="divide-y divide-scris/[.06]">
              {r.adrese.map((a) => (
                <li key={a.ip} className="flex items-center gap-3 px-4 py-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${PUNCT[a.gravitate]}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-sm font-semibold">{a.ip}</span>
                    <span className="block text-[11px] text-estompat">{a.evenimente} semnale · {a.refuzuri} refuzuri · {ora(a.ultima)}</span>
                  </span>
                  <Pill ton={CLASA[a.clasa].ton}>{CLASA[a.clasa].text}</Pill>
                </li>
              ))}
            </ul>
          )}
          {r && <p className="border-t border-scris/10 px-4 py-2 text-[11px] text-estompat">{r.rezumat.adrese_vazute} adrese vazute de la pornire</p>}
        </Card>
      </div>
    </section>
  );
}
