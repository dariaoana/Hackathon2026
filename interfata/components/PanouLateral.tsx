'use client';

import Link from 'next/link';
import { useCasa } from '@/lib/casa';
import { culoareCamera } from '@/lib/stare';
import { urmatorul } from '@/lib/remindere';
import { TITLU } from '@/lib/instructiuni';
import { CAMERE, NUME_CAMERA, type Alerta, type CameraId } from '@/lib/tipuri';
import { Card, Pill } from './ui';

export function CardAlerta({ a, onClick }: { a: Alerta; onClick?: () => void }) {
  const stil = a.nivel === 'urgenta' ? 'border-accent/40 bg-accent/10' : a.nivel === 'atentie' ? 'border-atentie/40 bg-atentie/10' : 'border-scris/10 bg-fond/60';
  return (
    <button type="button" onClick={onClick} className={`w-full rounded-2xl border p-3 text-left transition-colors hover:bg-scris/[.03] ${stil}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{TITLU[a.regula] ?? a.regula}</span>
        {a.confirmata ? <Pill ton="ok">confirmata</Pill> : <Pill ton={a.nivel === 'urgenta' ? 'alerta' : a.nivel === 'atentie' ? 'atentie' : 'neutru'}>{a.nivel}</Pill>}
      </div>
      <p className="mt-1 text-xs leading-snug text-estompat">{a.mesaj}</p>
    </button>
  );
}

const Eticheta = ({ children }: { children: string }) => (
  <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-estompat">{children}</h3>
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
    : alerte.length ? ['Atentie', 'text-atentie-scris']
      : gri.length ? ['Senzori fara date', 'text-estompat']
        : ['Totul e in regula', 'text-primar'];

  return (
    <Card className="flex flex-col gap-4 p-4 xl:gap-5 xl:p-5">
      <div className="[@media(min-height:541px)]:hidden">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-atentie-scris" suppressHydrationWarning>
          {new Date(acum).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' }).normalize('NFD').replace(/[̀-ͯ]/g, '')}
        </span>
        <h2 className={`mt-1 text-xl font-medium tracking-[-0.03em] ${ton}`}>{titlu}</h2>
        {gri.length > 0 && <p className="mt-1 text-xs text-estompat">Fara date: {gri.map((c) => NUME_CAMERA[c].toLowerCase()).join(', ')}</p>}
      </div>

      {urm && (
        <section>
          <Eticheta>Urmatorul reminder</Eticheta>
          <Link href="/remindere" className="flex items-center justify-between rounded-2xl bg-fond/60 p-3 text-sm ring-1 ring-scris/[.05] transition-colors hover:bg-fond">
            <span>{urm.discret && !sesiune ? 'Aveti un reminder' : urm.text}</span>
            <span className="font-mono text-xs text-atentie-scris">{urm.ora}</span>
          </Link>
        </section>
      )}

      {stare.camere.hol.usa && (
        <section className="ridica flex items-center gap-3 rounded-2xl border-2 border-accent/60 bg-accent/10 p-3">
          <span className="relative grid h-3 w-3 place-items-center">
            <span className="absolute h-3 w-3 animate-ping rounded-full bg-accent/60" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent" />
          </span>
          <span className="text-sm font-bold text-accent">Usa de la intrare e deschisa</span>
        </section>
      )}

      <section>
        <Eticheta>Acasa acum</Eticheta>
        {persoane.length === 0 ? (
          <p className="text-sm text-estompat">Nimeni identificat</p>
        ) : (
          <ul className="space-y-1.5">
            {persoane.map((p) => (
              <li key={p.id} className="flex items-center gap-2.5 text-sm">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-secundar text-[11px] font-bold text-pe-primar">{p.nume.slice(0, 1)}</span>
                <span>{p.nume}</span>
                <span className="text-estompat">· {p.camera ? NUME_CAMERA[p.camera] : 'plecat'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="min-h-0 flex-1">
        <Eticheta>Alerte</Eticheta>
        {alerte.length === 0 ? (
          <p className="text-sm text-estompat">Nicio alerta</p>
        ) : (
          <ul className="space-y-2">
            {alerte.slice(0, 3).map((a) => <li key={a.id}><CardAlerta a={a} onClick={() => a.camera && onCamera(a.camera)} /></li>)}
            {alerte.length > 3 && <li><Link href="/alerte" className="text-xs text-ok">Toate alertele ({alerte.length}) →</Link></li>}
          </ul>
        )}
      </section>
    </Card>
  );
}
