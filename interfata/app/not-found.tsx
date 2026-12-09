import Link from 'next/link';
import { btnPrimar } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#222831] p-6 text-[#EEEEEE]">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#393E46_1px,transparent_1px),linear-gradient(to_bottom,#393E46_1px,transparent_1px)] bg-[size:3rem_3rem] opacity-20" />
      <div className="anim-scale-in relative space-y-4 rounded-3xl border border-[#EEEEEE]/[.07] bg-[#393E46]/70 px-10 py-12 text-center">
        <div className="font-mono text-6xl font-semibold text-[#FFD369]">404</div>
        <h1 className="text-xl font-semibold">Pagina nu există</h1>
        <p className="max-w-sm text-sm text-[#EEEEEE]/55">Adresa este greșită sau pagina a fost mutată.</p>
        <Link href="/" className={btnPrimar}>Înapoi acasă</Link>
      </div>
    </div>
  );
}
