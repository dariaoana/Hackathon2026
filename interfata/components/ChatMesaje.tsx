'use client';

import { useState } from 'react';
import { useCasa } from '@/lib/casa';
import { Ecran } from '@/components/Ecran';
import MesajeRapide from '@/components/MesajeRapide';
import { Card, btnSecundar } from '@/components/ui';

const ora = (s: number) => new Date(s * 1000).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });

/** Buton care deschide chatul cu mesaje fixe: conversatia + butoanele de raspuns. */
export default function ChatMesaje() {
  const { stare, sesiune } = useCasa();
  const [deschis, setDeschis] = useState(false);
  const eu = sesiune ? 'apartinator' : 'persoana';

  return (
    <>
      <button type="button" className={btnSecundar} onClick={() => setDeschis(true)}>Mesaje</button>
      {deschis && (
        <Ecran eticheta="Mesaje">
          <Card className="w-full max-w-lg space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Mesaje</h2>
              <button type="button" className={btnSecundar} onClick={() => setDeschis(false)}>Inchide</button>
            </div>
            <ul className="max-h-56 space-y-1.5 overflow-y-auto" aria-live="polite">
              {stare.mesaje.length === 0 && <li className="text-sm text-estompat">Niciun mesaj inca.</li>}
              {stare.mesaje.slice(-12).map((m, i) => (
                <li key={`${m.timp}-${i}`} className={`flex ${m.de === eu ? 'justify-end' : 'justify-start'}`}>
                  <span className={`max-w-[85%] rounded-2xl px-3 py-2 text-base ${m.de === eu ? 'bg-primar text-pe-primar' : 'bg-scris/[.08]'}`}>
                    {m.text}<i className="ml-2 text-[10px] not-italic opacity-60">{ora(m.timp)}</i>
                  </span>
                </li>
              ))}
            </ul>
            <MesajeRapide compact />
          </Card>
        </Ecran>
      )}
    </>
  );
}
