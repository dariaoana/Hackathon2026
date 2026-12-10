'use client';

import { useCasa } from '@/lib/casa';

// Aceleasi mesaje ca in backend/app/mesaje.py (merge si cand catalogul nu s-a incarcat)
const DE_LA_PERSOANA = [
  { id: 'ajutor', text: 'Am nevoie de ajutor', urgent: true },
  { id: 'doare', text: 'Mă doare', urgent: true },
  { id: 'suna', text: 'Sună-mă' },
  { id: 'vino', text: 'Vino la mine' },
  { id: 'mancare', text: 'Mi-e foame sau sete' },
  { id: 'bine', text: 'Sunt bine' },
];
const DE_LA_APARTINATOR = [
  { id: 'vin', text: 'Vin acum' },
  { id: '112', text: 'Am sunat la 112' },
  { id: 'stai', text: 'Rămâi pe loc, vin imediat' },
  { id: 'te_sun', text: 'Te sun acum' },
  { id: 'respira', text: 'Respiră adânc, ești în siguranță' },
  { id: 'ok', text: 'Am văzut, mulțumesc' },
];

/** Butoane mari cu mesaje fixe: persoana de pe ecran, aparatorul de pe telefon (cu PIN). */
export default function MesajeRapide({ compact = false }: { compact?: boolean }) {
  const { stare, trimiteMesaj, sesiune } = useCasa();
  const apartinator = Boolean(sesiune);
  const butoane = apartinator ? DE_LA_APARTINATOR : DE_LA_PERSOANA;
  const ultimul = [...stare.mesaje].reverse().find((m) => m.de === (apartinator ? 'persoana' : 'apartinator'));
  const eu = [...stare.mesaje].reverse().find((m) => m.de === (apartinator ? 'apartinator' : 'persoana'));

  return (
    <section aria-label="Mesaje rapide" className="space-y-2">
      {ultimul && (
        <p role="status" aria-live="assertive" className="rounded-xl bg-scris/[.06] p-3 text-lg font-semibold">
          {apartinator ? 'Persoana' : 'Aparținătorul'}: {ultimul.text}
        </p>
      )}
      <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3'}`}>
        {butoane.map((b) => (
          <button key={b.id} type="button" onClick={() => trimiteMesaj(b.id, b.text)}
            className={`min-h-14 rounded-xl px-3 py-2 text-base font-semibold ${'urgent' in b && b.urgent ? 'bg-red-600 text-white' : 'bg-scris/[.08]'}`}>
            {b.text}
          </button>
        ))}
      </div>
      {eu && <p className="text-xs text-estompat">Trimis: {eu.text}</p>}
    </section>
  );
}
