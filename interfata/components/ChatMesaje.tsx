'use client';

// Scurtatura din Persoane catre chat-ul cu persoana de acasa (pagina Chat), cu mesajele necitite.
import Link from 'next/link';
import { useNecitite } from './Chat';
import { btnSecundar } from './ui';

export default function ChatMesaje() {
  const necitite = useNecitite();
  return (
    <Link href="/chat" className={`${btnSecundar} relative`}>
      Mesaje
      {necitite > 0 && (
        <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-pe-primar">{necitite}</span>
      )}
    </Link>
  );
}
