'use client';

import { useCasa } from '@/lib/casa';
import { Card, btnPrimar } from './ui';

/** Afisat in locul paginilor cu date personale cat timp ecranul e blocat. */
export default function Blocat({ text = 'Deblocati ecranul ca sa vedeti aceasta pagina.' }: { text?: string }) {
  const { deschide } = useCasa();
  return (
    <Card className="flex flex-col items-start gap-4 p-6">
      <p className="text-sm text-piatra/75">{text}</p>
      <button type="button" className={btnPrimar} onClick={() => deschide('pin')}>Deblocheaza</button>
    </Card>
  );
}
