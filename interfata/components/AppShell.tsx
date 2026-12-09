'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useCasa } from '@/lib/casa';

function Ceas() {
  const { acum } = useCasa();
  return (
    <span className="font-mono text-sm tabular-nums text-[#EEEEEE]/80" suppressHydrationWarning>
      {new Date(acum).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' })}
    </span>
  );
}

export default function AppShell({ children, onSos, onDeblocare, onSetari }: { children: ReactNode; onSos: () => void; onDeblocare: () => void; onSetari: () => void }) {
  const { stare, sesiune, blocheaza, planB } = useCasa();
  const { sistem, conectat, sursa } = stare;
  const apasare = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [planBActivat, setPlanB] = useState(false);

  // PLANUL B: apăsare lungă (3 s) pe logo -> scenariul de demo cu date simulate
  const start = () => { apasare.current = setTimeout(() => { planB(); setPlanB(true); }, 3000); };
  const stop = () => clearTimeout(apasare.current);
  useEffect(() => () => clearTimeout(apasare.current), []);

  const pePe = !sistem.curent;
  return (
    <div className={`min-h-screen ${pePe ? 'bg-[#15181d]' : 'bg-[#222831]'}`}>
      <header className="sticky top-0 z-30 border-b border-[#EEEEEE]/[.06] bg-[#222831]/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6">
          <button
            type="button"
            onPointerDown={start} onPointerUp={stop} onPointerLeave={stop}
            className="flex min-h-12 items-center gap-2.5 select-none"
            aria-label="Casa Sigură (apăsare lungă: demo)"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#FFD369]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
              <path d="M3 10.5 12 3l9 7.5V21H3z" />
              <path d="M9 21v-6h6v6" />
            </svg>
            <span className="text-sm font-semibold tracking-tight">Casa Sigură</span>
            {(sursa === 'simulator' || planBActivat) && (
              <span className="rounded-full bg-[#FFD369]/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#FFD369]">simulator</span>
            )}
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 font-mono text-[10px] text-[#EEEEEE]/50 sm:flex">
              <i className={`h-1.5 w-1.5 rounded-full ${sistem.curent ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
              {sistem.curent ? 'REȚEA' : `BATERIE${sistem.baterie >= 0 ? ` ${sistem.baterie}%` : ''}`}
            </span>
            <Ceas />
            <button type="button" onClick={onSos} className="min-h-11 rounded-xl bg-red-500 px-4 text-sm font-bold tracking-wide text-white shadow-[0_0_0_3px_rgba(248,113,113,.18)] transition active:scale-95">
              SOS
            </button>
            <button type="button" onClick={onSetari} aria-label="Setări" className="grid h-11 w-11 place-items-center rounded-xl text-[#EEEEEE]/70 transition hover:bg-[#EEEEEE]/[.06]">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" />
              </svg>
            </button>
            {sesiune ? (
              <button type="button" onClick={blocheaza} className="min-h-11 rounded-xl border border-[#EEEEEE]/15 px-3 text-sm text-[#EEEEEE]/80">
                Blochează
              </button>
            ) : (
              <button type="button" onClick={onDeblocare} className="min-h-11 rounded-xl bg-[#FFD369] px-4 text-sm font-semibold text-[#222831]">
                Deblochează
              </button>
            )}
          </div>
        </div>
        {!conectat && (
          <div role="status" className="bg-amber-400/15 px-4 py-1.5 text-center text-xs text-amber-200">
            Conexiunea cu sistemul s-a pierdut. Reîncerc automat…
          </div>
        )}
        {pePe && (
          <div role="status" className="bg-amber-500/20 px-4 py-1.5 text-center text-xs text-amber-100">
            Casa funcționează pe baterie{sistem.baterie >= 0 ? ` (${sistem.baterie}%)` : ''}. Se văd doar gazul, CO-ul și temperatura; camera e oprită.
          </div>
        )}
      </header>
      <main className="mx-auto max-w-7xl space-y-4 p-3 sm:p-6">{children}</main>
    </div>
  );
}
