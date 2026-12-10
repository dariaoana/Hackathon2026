'use client';

// PANA DE CURENT. Pi-ul si display-ul raman pornite pe baterie pana la 50% (apoi Arduino le taie):
//  - ECRANUL CASEI trece pe pagina de standby a placii (ESP8266, /urgenta/standby, prin puntea
//    deploy/server_interfata.py): doar ora si bateria, cu lumina display-ului redusa (/__lumina).
//    Daca placa nu raspunde (sau e testul din prezentare), acelasi ecran e aratat de aici.
//  - TELEFONUL (prin Tailscale) trece, dupa o numaratoare, pe interfata de urgenta a placii
//    (/urgenta/), care ramane accesibila si direct pe placa dupa ce Pi-ul se opreste.
// "Interfata completa" (atingere pe ecran / "Raman aici") opreste comutarea PAUZA_MS.
import { useEffect, useState } from 'react';
import { peEcranulCasei, useCasa } from '@/lib/casa';

const PAUZA_MS = 10 * 60_000;
const ASTEPTARE_MS = 3_000;      // nu comutam la o clipire a curentului
const REINCERCARE_MS = 30_000;   // placa isi porneste reteaua proprie abia dupa 30 s fara router
const NUMARATOARE_S = 8;

async function placaRaspunde(): Promise<boolean> {
  try {
    const r = await fetch('/urgenta/stare.json', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return r.ok && (await r.json())?.urgenta === 1;
  } catch {
    return false;
  }
}

function lumina(mod: 'redus' | 'normal') {
  try {
    if (mod === 'redus') sessionStorage.setItem('lumina-redusa', '1');
    else if (!sessionStorage.getItem('lumina-redusa')) return;   // n-am redus-o noi: n-o atingem
    else sessionStorage.removeItem('lumina-redusa');
  } catch { /* fara sessionStorage */ }
  void fetch('/__lumina', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mod }) })
    .catch(() => {});
}

function inPauza(): boolean {
  try {
    const t = Number(sessionStorage.getItem('standby-pauza'));
    return t > 0 && Date.now() - t < PAUZA_MS;
  } catch {
    return false;
  }
}
function pauza() {
  try { sessionStorage.setItem('standby-pauza', String(Date.now())); } catch { /* */ }
}

const ora = (t: number) =>
  new Date(t).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

function IconBaterie({ pct }: { pct: number }) {
  const culoare = pct < 0 ? 'bg-[#778da9]/50' : pct < 20 ? 'bg-accent' : pct < 50 ? 'bg-atentie' : 'bg-ok';
  return (
    <span aria-hidden className="relative mr-[.35em] inline-block h-[.95em] w-[1.9em] rounded-[.3em] border-2 border-current p-[2px] align-[-.12em]
      after:absolute after:-right-[.32em] after:top-1/4 after:h-1/2 after:w-[.18em] after:rounded-r-sm after:bg-current">
      <i className={`block h-full rounded-sm ${culoare}`} style={{ width: `${pct < 0 ? 100 : Math.min(pct, 100)}%` }} />
    </span>
  );
}

/** Acelasi ecran ca /standby de pe placa, aratat de interfata cand placa nu raspunde. */
function EcranStandby({ baterie, acum, iesi }: { baterie: number; acum: number; iesi: () => void }) {
  return (
    <button type="button" onClick={iesi} aria-label="Interfata completa"
      className="aparitie fixed inset-0 z-[55] flex cursor-pointer flex-col items-center justify-center gap-[2vh] bg-[#02060b] text-[#aab6c6]">
      <span className="font-extralight leading-[.9] tracking-[-.05em] tabular-nums text-[#d5dbe3]" style={{ fontSize: 'min(28vw,56vh)' }}>
        {ora(acum)}
      </span>
      <span className="tabular-nums text-[#8fa1bd]" style={{ fontSize: 'min(7vw,9vh)' }}>
        <IconBaterie pct={baterie} />{baterie >= 0 ? `${baterie}%` : 'Pe baterie'}
      </span>
      <span className="text-sm text-[#3a4859]">Atingeti ecranul pentru interfata completa</span>
    </button>
  );
}

export default function ComutareStandby() {
  const { stare, panaTest, acum } = useCasa();
  const pana = !stare.sistem.curent;
  const live = stare.sursa === 'live' && !panaTest;   // placa reala stie de pana
  // o alarma se vede pe interfata (ecranul de urgenta), cu lumina normala
  const alarma = !!stare.sistem.alarma || stare.alerte.some((a) => a.nivel === 'urgenta' && !a.confirmata);

  const [ecran, setEcran] = useState(false);
  const [local, setLocal] = useState(false);                     // ecranul de standby al interfetei
  const [numaratoare, setNumaratoare] = useState<number | null>(null);   // telefon

  useEffect(() => {
    setEcran(peEcranulCasei());
    // venit de pe placa ("Interfata completa"): nu comutam imediat inapoi
    if (new URLSearchParams(window.location.search).has('interfata')) pauza();
  }, []);

  // ECRANUL CASEI
  useEffect(() => {
    if (!ecran) return;
    if (!pana) { setLocal(false); lumina('normal'); return; }
    let anulat = false;
    let t: ReturnType<typeof setTimeout>;
    const incearca = async () => {
      if (anulat) return;
      if (inPauza()) { t = setTimeout(incearca, 15_000); return; }
      lumina('redus');
      if (live && await placaRaspunde()) {
        if (!anulat) window.location.replace('/urgenta/standby');
        return;
      }
      if (anulat) return;
      setLocal(true);
      if (live) t = setTimeout(incearca, REINCERCARE_MS);   // poate placa raspunde intre timp
    };
    t = setTimeout(incearca, ASTEPTARE_MS);
    return () => { anulat = true; clearTimeout(t); };
  }, [ecran, pana, live]);

  // alarma peste standby: lumina normala cat dureaza
  useEffect(() => {
    if (ecran && pana && local) lumina(alarma ? 'normal' : 'redus');
  }, [ecran, pana, local, alarma]);

  // TELEFONUL
  useEffect(() => {
    if (ecran || !pana || !live) { setNumaratoare(null); return; }
    let anulat = false;
    const t = setTimeout(async () => {
      if (!inPauza() && await placaRaspunde() && !anulat) setNumaratoare(NUMARATOARE_S);
    }, ASTEPTARE_MS);
    return () => { anulat = true; clearTimeout(t); };
  }, [ecran, pana, live]);

  useEffect(() => {
    if (numaratoare === null) return;
    if (numaratoare <= 0) { window.location.assign('/urgenta/'); return; }
    const t = setTimeout(() => setNumaratoare((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [numaratoare]);

  if (ecran && pana && local && !alarma) {
    return <EcranStandby baterie={stare.sistem.baterie} acum={acum}
      iesi={() => { pauza(); setLocal(false); lumina('normal'); }} />;
  }
  if (numaratoare !== null && pana) {
    const b = stare.sistem.baterie;
    return (
      <div role="alertdialog" aria-modal="true" aria-labelledby="standby-titlu"
        className="aparitie fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
        <div className="ridica w-full max-w-md rounded-[1.75rem] bg-panou p-6 text-center shadow-[var(--umbra-card)]">
          <span className="inline-flex items-center rounded-full bg-atentie/25 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-atentie-scris">
            Pana de curent
          </span>
          <h2 id="standby-titlu" className="mt-3 text-2xl font-medium tracking-tight">Casa e pe baterie{b >= 0 ? ` (${b}%)` : ''}</h2>
          <p className="mt-2 text-estompat">
            Trec pe interfata de urgenta a placii Arduino: ea merge si dupa ce sistemul principal se opreste,
            ca sa economiseasca bateria.
          </p>
          <div className="mt-5 grid gap-2">
            <a href="/urgenta/" className="inline-flex min-h-12 items-center justify-center rounded-full bg-gradient-to-b from-[#33b3a4] to-primar px-5 font-semibold text-pe-primar shadow-[var(--umbra-pastila)]">
              Treci acum ({numaratoare})
            </a>
            <button type="button" onClick={() => { pauza(); setNumaratoare(null); }}
              className="min-h-12 rounded-full bg-panou px-5 font-semibold shadow-[var(--umbra-pastila)] ring-1 ring-estompat/20">
              Raman aici
            </button>
          </div>
        </div>
      </div>
    );
  }
  return null;
}
