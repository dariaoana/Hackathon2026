'use client';

// Comutatorul unei lumini, cu pauza de protectie (lib/lumini.ts): dupa o comutare, cateva secunde
// e blocat si arata cate secunde mai sunt, ca sa nu se aprinda si stinga becul in rafala.
import { useAcum } from '@/lib/casa';
import { pauzaRamasa, type CheieLumina } from '@/lib/lumini';
import { Toggle } from './ui';

export default function ToggleLumina({ lumina, pornit, label, dezactivat, onClick }: {
  lumina: CheieLumina; pornit: boolean; label: string; dezactivat?: boolean; onClick: () => void;
}) {
  const acum = useAcum();   // bate o data pe secunda: numaratoarea inversa
  const ramas = pauzaRamasa(lumina, acum);
  return (
    <span className="flex items-center gap-1">
      {ramas > 0 && !dezactivat && (
        <span className="pixel min-w-6 text-right text-[11px] text-estompat" title="Pauza de protectie a becului" aria-live="polite">
          {Math.ceil(ramas / 1000)}s
        </span>
      )}
      <Toggle pornit={pornit} label={ramas > 0 ? `${label} (asteptati ${Math.ceil(ramas / 1000)} s)` : label}
        dezactivat={dezactivat || ramas > 0} onClick={onClick} />
    </span>
  );
}
