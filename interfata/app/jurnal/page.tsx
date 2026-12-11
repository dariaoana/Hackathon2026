'use client';

import { useEffect, useState } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import Blocat from '@/components/Blocat';
import { vedePersoaneSiJurnal } from '@/components/Navigare';
import { Card, Pill, Titlu, btnSecundar } from '@/components/ui';

export default function Jurnal() {
  const { sesiune, jurnal, verificaJurnal, incarcaJurnal } = useCasa();
  const [rezultat, setRezultat] = useState<string | null>(null);

  // tot ce se intampla e salvat pe Pi; pagina deschisa se actualizeaza singura
  useEffect(() => {
    if (!sesiune) return;
    incarcaJurnal();
    const t = setInterval(incarcaJurnal, 10_000);
    return () => clearInterval(t);
  }, [sesiune, incarcaJurnal]);

  if (!sesiune) return <Blocat text="Jurnalul de acces cere PIN-ul unui locatar sau al administratorului." />;
  if (!vedePersoaneSiJurnal(sesiune)) return <Blocat text="Jurnalul de acces nu e disponibil pentru acest cont." />;
  if (!peEcranulCasei()) return <Blocat text="Jurnalul de acces se vede doar pe ecranul casei. Tot ce se intampla ramane salvat acolo, pe Raspberry Pi." />;

  const verifica = async () => {
    const r = await verificaJurnal();
    setRezultat(r === undefined ? 'Verificarea nu a reusit (backend indisponibil).'
      : r === null ? 'Lant intact: toate intrarile verificate.' : `Lant COMPROMIS la intrarea #${r}.`);
  };

  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Jurnal de acces" titlu="Cine, ce, cand"
        dreapta={<button type="button" className={btnSecundar} onClick={verifica}>Verifica integritatea</button>} />
      {rezultat && <p role="status" className={`text-sm ${rezultat.startsWith('Lant intact') ? 'text-primar' : 'text-accent'}`}>{rezultat}</p>}
      <Card className="overflow-x-auto p-2">
        {jurnal.length === 0 ? (
          <p className="p-4 text-sm text-estompat">Nicio intrare inca.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="font-mono text-[10px] uppercase tracking-wider text-estompat">
              <tr><th className="p-2">#</th><th className="p-2">Cand</th><th className="p-2">Cine</th><th className="p-2">Ce</th><th className="p-2">Rezultat</th><th className="hidden p-2 md:table-cell">Hash</th></tr>
            </thead>
            <tbody className="divide-y divide-scris/[.05]">
              {[...jurnal].reverse().map((e) => (
                <tr key={e.id}>
                  <td className="p-2 font-mono text-xs text-estompat">{e.id}</td>
                  <td className="p-2 font-mono text-xs">{new Date(e.timp).toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
                  <td className="p-2">{e.cine}</td>
                  <td className="p-2">{e.ce}</td>
                  <td className="p-2"><Pill ton={e.rezultat === 'permis' ? 'ok' : 'alerta'}>{e.rezultat}</Pill></td>
                  <td className="hidden p-2 font-mono text-[10px] text-estompat/80 md:table-cell">{e.hash.slice(0, 12)}...</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <p className="text-[11px] text-estompat/80">Totul ramane salvat pe Raspberry Pi (criptat), si dupa ce iesiti din cont: aici apar ultimele {jurnal.length} intrari. Fiecare intrare contine hash-ul (SHA-256) celei anterioare: o intrare modificata sau stearsa rupe lantul.</p>
    </div>
  );
}
