'use client';

import { useCasa } from '@/lib/casa';
import { culoareCamera } from '@/lib/stare';
import { TITLU } from '@/lib/instructiuni';
import { CAMERE, NUME_CAMERA, type CameraId } from '@/lib/tipuri';
import { Card, Pill } from './ui';

export default function PanouLateral({ onCamera }: { onCamera: (id: CameraId) => void }) {
  const { stare, acum } = useCasa();
  const alerte = [...stare.alerte].sort((a, b) => (a.nivel === b.nivel ? b.timp - a.timp : a.nivel === 'urgenta' ? -1 : 1));
  const urgente = alerte.some((a) => a.nivel === 'urgenta' && !a.confirmata);
  const gri = CAMERE.filter((c) => culoareCamera(stare.camere[c], acum) === 'gri');
  const persoane = Object.values(stare.persoane);

  const [titlu, ton] = urgente
    ? ['Alertă activă', 'text-red-300']
    : alerte.length
      ? ['Atenție', 'text-amber-300']
      : gri.length
        ? ['Senzori fără date', 'text-[#EEEEEE]/60']
        : ['Totul e în regulă', 'text-emerald-300'];

  return (
    <Card className="anim-fade-up flex flex-col gap-5 p-5" style={{ animationDelay: '250ms' }}>
      <div>
        <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#FFD369]" suppressHydrationWarning>
          {new Date(acum).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' })}
        </span>
        <h2 className={`mt-1 text-xl font-semibold tracking-tight ${ton}`}>{titlu}</h2>
        {gri.length > 0 && (
          <p className="mt-1 text-xs text-[#EEEEEE]/50">Fără date: {gri.map((c) => NUME_CAMERA[c].toLowerCase()).join(', ')}</p>
        )}
      </div>

      <section>
        <h3 className="mb-2 text-[10px] font-mono uppercase tracking-[0.18em] text-[#EEEEEE]/45">Acasă acum</h3>
        {persoane.length === 0 ? (
          <p className="text-sm text-[#EEEEEE]/50">Nimeni identificat</p>
        ) : (
          <ul className="space-y-1.5">
            {persoane.map((p) => (
              <li key={p.id} className="flex items-center gap-2.5 text-sm">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[#FFD369] text-[11px] font-bold text-[#222831]">{p.nume.slice(0, 1)}</span>
                <span>{p.nume}</span>
                <span className="text-[#EEEEEE]/45">· {p.camera ? NUME_CAMERA[p.camera] : 'plecat'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="min-h-0 flex-1">
        <h3 className="mb-2 text-[10px] font-mono uppercase tracking-[0.18em] text-[#EEEEEE]/45">Alerte</h3>
        {alerte.length === 0 ? (
          <p className="text-sm text-[#EEEEEE]/50">Nicio alertă</p>
        ) : (
          <ul className="space-y-2">
            {alerte.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => a.camera && onCamera(a.camera)}
                  className={`w-full rounded-xl border p-3 text-left transition hover:brightness-110 ${a.nivel === 'urgenta' ? 'border-red-400/30 bg-red-400/10' : a.nivel === 'atentie' ? 'border-amber-400/25 bg-amber-400/10' : 'border-[#EEEEEE]/10 bg-[#222831]/60'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{TITLU[a.regula] ?? a.regula}</span>
                    {a.confirmata ? <Pill ton="ok">confirmată</Pill> : <Pill ton={a.nivel === 'urgenta' ? 'alerta' : a.nivel === 'atentie' ? 'galben' : 'neutru'}>{a.nivel}</Pill>}
                  </div>
                  <p className="mt-1 text-xs leading-snug text-[#EEEEEE]/65">{a.mesaj}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}
