'use client';

import { useCasa } from '@/lib/casa';
import { TITLU, instructiuni } from '@/lib/instructiuni';
import { NUME_CAMERA } from '@/lib/tipuri';
import { eAjutorDeschis, poateConfirmaAjutor } from '@/lib/stare';
import { CardAlerta } from '@/components/PanouLateral';
import { Acordeon, Card, Pill, Titlu, btnPrimar } from '@/components/ui';
import Blocat from '@/components/Blocat';
import { vedeAlerte } from '@/components/Navigare';

const ora = (s: number) => new Date(s * 1000).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });

export default function Alerte() {
  const { stare, confirma, sesiune, simplu } = useCasa();
  const active = [...stare.alerte].sort((a, b) => (a.nivel === b.nivel ? b.timp - a.timp : a.nivel === 'urgenta' ? -1 : 1));
  // sub 18 ani: fara pagina Alerte (o alarma urgenta apare oricum pe tot ecranul, pentru oricine e in casa)
  if (!vedeAlerte(sesiune)) return <Blocat text="Pagina Alerte nu e disponibila pentru acest cont." />;

  return (
    <div className="aparitie cascada space-y-4">
      <Titlu eticheta="Alerte" titlu={active.length ? `${active.length} active` : 'Nicio alerta activa'} />

      <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {active.map((a) => (
          <Card key={a.id} className="space-y-3 p-3">
            <CardAlerta a={a} />
            {/* pasii de urmat (ca FAQ-ul din Paymark): deschisi la urgente */}
            <Acordeon titlu="Ce faceti acum" deschis={a.nivel === 'urgenta' && !a.confirmata}>
              <ol className="space-y-1.5">
                {instructiuni(a.regula).map((p, i) => <li key={p} className="flex gap-2"><b className="text-scris">{i + 1}.</b>{p}</li>)}
              </ol>
            </Acordeon>
            <div className="flex items-center justify-between px-1 text-xs text-estompat">
              <span>{a.camera ? NUME_CAMERA[a.camera] : 'Casa'} · {ora(a.timp)}</span>
              {!a.confirmata && (eAjutorDeschis(a) && !poateConfirmaAjutor(sesiune, a)
                ? <span className="text-right font-semibold text-accent">Confirma un alt locatar, cu PIN-ul lui</span>
                : <button type="button" className={`${btnPrimar} min-h-11`} onClick={() => confirma(a.id)}>{eAjutorDeschis(a) ? 'E in siguranta' : 'Sunt bine'}</button>)}
            </div>
          </Card>
        ))}
      </section>

      {!simplu && <Card className="p-5">
        <h2 className="mb-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-estompat">Istoric (sesiunea curenta)</h2>
        {!sesiune ? (
          <p className="text-sm text-estompat">Deblocati ca sa vedeti istoricul.</p>
        ) : stare.istoric.length === 0 ? (
          <p className="text-sm text-estompat">Nicio alerta rezolvata.</p>
        ) : (
          <ul className="divide-y divide-scris/[.05]">
            {stare.istoric.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <span className="block font-medium">{TITLU[a.regula] ?? a.regula}</span>
                  <span className="block truncate text-xs text-estompat">{a.mesaj}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Pill ton={a.nivel === 'urgenta' ? 'alerta' : a.nivel === 'atentie' ? 'atentie' : 'neutru'}>{a.nivel}</Pill>
                  <span className="font-mono text-[11px] text-estompat">{ora(a.timp)}–{a.rezolvata ? ora(a.rezolvata) : ''}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>}
    </div>
  );
}
