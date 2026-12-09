'use client';

import Link from 'next/link';
import { useCasa } from '@/lib/casa';
import { culoareCamera } from '@/lib/stare';
import { urmatorul } from '@/lib/remindere';
import { TITLU } from '@/lib/instructiuni';
import { CAMERE, NUME_CAMERA, type Alerta, type CameraId } from '@/lib/tipuri';
import { Card, Pill } from './ui';

export function CardAlerta({ a, onClick }: { a: Alerta; onClick?: () => void }) {
  const stil = a.nivel === 'urgenta' ? 'border-accent/40 bg-accent/10' : a.nivel === 'atentie' ? 'border-tan/40 bg-tan/10' : 'border-crem/10 bg-fond/60';
  return (
    <button type="button" onClick={onClick} className={`w-full rounded-xl border p-3 text-left transition-colors hover:bg-crem/[.03] ${stil}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{TITLU[a.regula] ?? a.regula}</span>
        {a.confirmata ? <Pill ton="ok">confirmata</Pill> : <Pill ton={a.nivel === 'urgenta' ? 'alerta' : a.nivel === 'atentie' ? 'atentie' : 'neutru'}>{a.nivel}</Pill>}
      </div>
      <p className="mt-1 text-xs leading-snug text-piatra/80">{a.mesaj}</p>
    </button>
  );
}

const Eticheta = ({ children }: { children: string }) => (
  <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-piatra/55">{children}</h3>
);

export default function PanouLateral({ onCamera }: { onCamera: (id: CameraId) => void }) {
  const { stare, acum, remindere, sesiune } = useCasa();
  const alerte = [...stare.alerte].sort((a, b) => (a.nivel === b.nivel ? b.timp - a.timp : a.nivel === 'urgenta' ? -1 : 1));
  const urgente = alerte.some((a) => a.nivel === 'urgenta' && !a.confirmata);
  const gri = CAMERE.filter((c) => culoareCamera(stare.camere[c], acum) === 'gri');
  const persoane = Object.values(stare.persoane);
  const urm = urmatorul(remindere, acum);

  const [titlu, ton] = urgente
    ? ['Alerta activa', 'text-accent']
    : alerte.length ? ['Atentie', 'text-nisip']
      : gri.length ? ['Senzori fara date', 'text-piatra']
        : ['Totul e in regula', 'text-salvie-deschis'];

  return (
    <Card className="flex flex-col gap-4 p-4 xl:gap-5 xl:p-5">
      <div>
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-tan" suppressHydrationWarning>
          {new Date(acum).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' }).normalize('NFD').replace(/[̀-ͯ]/g, '')}
        </span>
        <h2 className={`mt-1 text-xl font-semibold tracking-tight ${ton}`}>{titlu}</h2>
        {gri.length > 0 && <p className="mt-1 text-xs text-piatra/65">Fara date: {gri.map((c) => NUME_CAMERA[c].toLowerCase()).join(', ')}</p>}
      </div>

      {urm && (
        <section>
          <Eticheta>Urmatorul reminder</Eticheta>
          <Link href="/remindere" className="flex items-center justify-between rounded-xl bg-fond/60 p-3 text-sm transition-colors hover:bg-fond">
            <span>{urm.discret && !sesiune ? 'Aveti un reminder' : urm.text}</span>
            <span className="font-mono text-xs text-tan">{urm.ora}</span>
          </Link>
        </section>
      )}

      <section>
        <Eticheta>Acasa acum</Eticheta>
        {persoane.length === 0 ? (
          <p className="text-sm text-piatra/60">Nimeni identificat</p>
        ) : (
          <ul className="space-y-1.5">
            {persoane.map((p) => (
              <li key={p.id} className="flex items-center gap-2.5 text-sm">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-nisip text-[11px] font-bold text-fond">{p.nume.slice(0, 1)}</span>
                <span>{p.nume}</span>
                <span className="text-piatra/55">· {p.camera ? NUME_CAMERA[p.camera] : 'plecat'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="min-h-0 flex-1">
        <Eticheta>Alerte</Eticheta>
        {alerte.length === 0 ? (
          <p className="text-sm text-piatra/60">Nicio alerta</p>
        ) : (
          <ul className="space-y-2">
            {alerte.slice(0, 3).map((a) => <li key={a.id}><CardAlerta a={a} onClick={() => a.camera && onCamera(a.camera)} /></li>)}
            {alerte.length > 3 && <li><Link href="/alerte" className="text-xs text-salvie">Toate alertele ({alerte.length}) →</Link></li>}
          </ul>
        )}
      </section>
    </Card>
  );
}
