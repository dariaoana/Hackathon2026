'use client';

// Raspunsurile rapide ale chat-ului direct pe ecranul Acasa din modul simplu: persoana de acasa
// cere ajutor sau raspunde familiei fara sa caute pagina Chat. Acelasi chat ca pagina Chat
// (lib/chat.ts, POST /mesaje, stare.chat); compact = primele sase raspunsuri.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';
import { CATALOG, parteaMea, type MesajChat } from '@/lib/chat';
import { ButonRapid } from './Chat';

export default function MesajeRapide({ compact = false }: { compact?: boolean }) {
  const { stare, sesiune, simplu, trimiteMesaj } = useCasa();
  const [ecran, setEcran] = useState(false);
  const [ocupat, setOcupat] = useState(false);
  const [eroare, setEroare] = useState<string | null>(null);
  useEffect(() => setEcran(peEcranulCasei()), []);
  const parte = parteaMea(sesiune, ecran, simplu);
  if (!parte) return null;

  let primit: MesajChat | undefined;
  let trimis: MesajChat | undefined;
  for (let i = stare.chat.length - 1; i >= 0 && !(primit && trimis); i--) {
    const m = stare.chat[i];
    if (m.de === parte) trimis ??= m; else primit ??= m;
  }
  const butoane = compact ? CATALOG[parte].slice(0, 6) : CATALOG[parte];
  const trimite = async (id: string) => {
    setOcupat(true); setEroare(null);
    setEroare(await trimiteMesaj({ id }, parte));
    setOcupat(false);
  };

  return (
    <section aria-label="Mesaje rapide" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-estompat">Mesaje</h2>
        <Link href="/chat" className="text-sm font-semibold text-primar">Deschide chat-ul</Link>
      </div>
      {primit && (
        <p role="status" aria-live="assertive" className="rounded-2xl bg-scris/[.06] px-3 py-2 text-lg font-semibold">
          {parte === 'persoana' ? 'Familia' : 'Persoana din casa'}: {primit.text}
        </p>
      )}
      {eroare && <p role="alert" className="rounded-2xl bg-accent/15 px-3 py-2 text-sm text-accent">{eroare}</p>}
      <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3'}`}>
        {butoane.map((r) => <ButonRapid key={r.id} r={r} mare ocupat={ocupat} onClick={() => void trimite(r.id)} />)}
      </div>
      {trimis && <p className="text-xs text-estompat">Trimis: {trimis.text}</p>}
    </section>
  );
}
