import Link from 'next/link';
import { btnPrimar } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="flex min-h-[calc(60vh/var(--marime,1))] items-center justify-center p-6">
      <div className="space-y-4 rounded-3xl border border-scris/[.07] bg-panou/60 px-10 py-12 text-center">
        <div className="font-mono text-6xl font-semibold text-accent">404</div>
        <h1 className="text-xl font-semibold">Pagina nu exista</h1>
        <p className="max-w-sm text-sm text-estompat">Adresa este gresita sau pagina a fost mutata.</p>
        <Link href="/" className={btnPrimar}>Inapoi acasa</Link>
      </div>
    </div>
  );
}
