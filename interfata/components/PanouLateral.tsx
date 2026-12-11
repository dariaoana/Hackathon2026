'use client';

import Link from 'next/link';
import { useCasa } from '@/lib/casa';
import { TITLU } from '@/lib/instructiuni';
import { type Alerta, type CameraId } from '@/lib/tipuri';
import { Card, Pill } from './ui';
import { vedeAlerte } from './Navigare';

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
  const { stare, sesiune } = useCasa();
  const alerte = [...stare.alerte].sort((a, b) => (a.nivel === b.nivel ? b.timp - a.timp : a.nivel === 'urgenta' ? -1 : 1));

  return (
    <Card className="flex flex-1 flex-col gap-4 p-4 [@media(max-height:540px)]:gap-2.5 [@media(max-height:540px)]:p-3">
      {stare.camere.hol.usa && (
        <section className="ridica flex items-center gap-3 rounded-2xl border-2 border-accent/60 bg-accent/10 p-3">
          <span className="relative grid h-3 w-3 place-items-center">
            <span className="absolute h-3 w-3 animate-ping rounded-full bg-accent/60" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent" />
          </span>
          <span className="text-sm font-bold text-accent">Usa de la intrare e deschisa</span>
        </section>
      )}

      <section className="min-h-0 flex-1">
        <Eticheta>Alerte</Eticheta>
        {!vedeAlerte(sesiune) ? (
          <p className="text-sm text-estompat">Alertele le vad adultii din casa.</p>
        ) : alerte.length === 0 ? (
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
