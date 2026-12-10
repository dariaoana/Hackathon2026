'use client';

// Administratie (doar cont de admin, doar pe ecranul casei): cheia fizica a casei.
// Stick pierdut -> parola de recuperare (generata la instalare) deschide datele pentru 30 de minute
// -> "Cheie noua" (stick-ul pierdut nu mai deschide nimic) -> se scrie cheia pe un stick nou.
// Backend: GET/POST /admin/* (docs/api.md, docs/securitate.md).
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { adresaApi, peEcranulCasei, useCasa } from '@/lib/casa';
import Blocat from '@/components/Blocat';
import { Card, Pill, Titlu, btnPericol, btnPrimar, btnSecundar, camp } from '@/components/ui';

interface StareSecuritate {
  date_deblocate: boolean;
  deblocat_prin: 'stick' | 'recuperare' | null;
  recuperare_expira_in: number | null;
  are_recuperare: boolean;
  recuperare_blocata_in: number;
  blocat_manual?: boolean;
  stickuri: { folder: string; are_cheie: boolean }[];
}

type Raspuns = { ok: boolean; status: number; date: Record<string, unknown> };

const minute = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Parola apare o singura data: adminul o scrie pe hartie. */
function ParolaNoua({ parola, onGata }: { parola: string; onGata: () => void }) {
  const [scrisa, setScrisa] = useState(false);
  return (
    <Card className="space-y-3 border-2 border-atentie p-5">
      <h2 className="font-semibold">Parola de recuperare noua</h2>
      <p className="select-all break-all rounded-xl bg-fond p-4 text-center font-mono text-2xl font-bold tracking-widest">{parola}</p>
      <p className="text-sm text-estompat">
        Scrieti-o pe hartie acum si tineti-o in alt loc decat stick-ul. Nu se mai afiseaza niciodata
        si nu se poate recupera. Parola veche nu mai merge.
      </p>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-[var(--c-ok)]" checked={scrisa} onChange={(e) => setScrisa(e.target.checked)} />
        Am scris parola pe hartie
      </label>
      <button type="button" className={btnPrimar} disabled={!scrisa} onClick={onGata}>Gata</button>
    </Card>
  );
}

export default function Administratie() {
  const { sesiune, reincarcaDate } = useCasa();
  const [s, setS] = useState<StareSecuritate | null>(null);
  const [eroare, setEroare] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
  const [parola, setParola] = useState('');
  const [lucrez, setLucrez] = useState(false);
  const [parolaNoua, setParolaNoua] = useState<string | null>(null);
  const [confirmCheie, setConfirmCheie] = useState('');
  const [arataCheie, setArataCheie] = useState(false);
  const token = sesiune?.token;

  const cere = useCallback(async (metoda: 'GET' | 'POST', cale: string, corp?: unknown): Promise<Raspuns> => {
    try {
      const r = await fetch(`${adresaApi()}/${cale}`, {
        method: metoda,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: metoda === 'POST' ? JSON.stringify(corp ?? {}) : undefined,
      });
      return { ok: r.ok, status: r.status, date: await r.json().catch(() => ({})) };
    } catch {
      return { ok: false, status: 0, date: { detail: 'Backend-ul nu raspunde.' } };
    }
  }, [token]);

  const incarca = useCallback(async () => {
    const r = await cere('GET', 'admin/securitate');
    if (r.ok) { setS(r.date as unknown as StareSecuritate); setEroare(null); }
    else setEroare(String(r.date.detail ?? `Eroare ${r.status}`));
  }, [cere]);

  useEffect(() => {
    if (!token || sesiune?.rol !== 'admin') return;
    void incarca();
    const t = setInterval(() => void incarca(), 5000);   // stick introdus / scos, timpul ramas
    return () => clearInterval(t);
  }, [token, sesiune?.rol, incarca]);

  if (!sesiune) return <Blocat text="Administratia e doar pentru administrator." />;
  if (sesiune.rol !== 'admin') return <Blocat text="Administratia e doar pentru administrator (PIN admin)." />;
  if (!peEcranulCasei()) {
    return (
      <div className="aparitie space-y-4">
        <Titlu eticheta="Administratie" titlu="Doar pe ecranul casei" />
        <Card className="p-5 text-sm text-estompat">
          Cheia casei, parola de recuperare si stick-urile se administreaza doar de pe ecranul din casa,
          nu de pe telefon: cine ar fura telefonul sau parola nu ar putea deschide datele de la distanta.
        </Card>
      </div>
    );
  }
  if (!token) {
    return (
      <div className="aparitie space-y-4">
        <Titlu eticheta="Administratie" titlu="Cheia casei" />
        <Card className="p-5 text-sm text-estompat">In modul simulator nu exista backend: pagina merge doar cu sistemul real.</Card>
      </div>
    );
  }

  const actiune = async (fn: () => Promise<void>) => {
    setLucrez(true); setMesaj(null); setEroare(null);
    try { await fn(); } finally { setLucrez(false); void incarca(); }
  };

  const deblocheaza = () => actiune(async () => {
    const r = await cere('POST', 'admin/recuperare/deblocheaza', { parola });
    setParola('');
    if (r.ok) {
      setMesaj('Date deschise temporar (30 de minute). Faceti acum o cheie noua si scrieti-o pe un stick nou.');
      reincarcaDate();
    } else {
      const ramase = r.date.incercari_ramase;
      setEroare(`${String(r.date.detail ?? 'Eroare')}${typeof ramase === 'number' ? ` (mai sunt ${ramase} incercari)` : ''}`);
    }
  });

  const blocheaza = () => actiune(async () => {
    const r = await cere('POST', 'admin/blocheaza');
    if (r.ok) { setMesaj('Datele sunt blocate.'); reincarcaDate(); } else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const redeschide = () => actiune(async () => {
    const r = await cere('POST', 'admin/redeschide');
    if (r.ok) { setMesaj('Datele sunt deschise din nou cu cheia din Raspberry Pi.'); reincarcaDate(); }
    else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const recuperareNoua = () => actiune(async () => {
    const r = await cere('POST', 'admin/recuperare/noua');
    if (r.ok) setParolaNoua(String(r.date.parola)); else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const cheieNoua = () => actiune(async () => {
    const r = await cere('POST', 'admin/cheie/noua', { confirmare: confirmCheie });
    if (r.ok) {
      setParolaNoua(String(r.date.parola));
      setArataCheie(false); setConfirmCheie('');
      setMesaj('Cheia casei e noua. Stick-ul pierdut si parola veche nu mai deschid nimic. Scrieti acum cheia pe un stick.');
    } else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const scriePeStick = (folder: string) => actiune(async () => {
    const r = await cere('POST', 'admin/stick/scrie', { folder });
    if (r.ok) setMesaj(`Cheia e scrisa pe stick (${folder}). Faceti si un stick de rezerva, tinut in alt loc.`);
    else setEroare(String(r.date.detail ?? 'Eroare'));
  });

  const deblocat = s?.date_deblocate ?? false;

  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Administratie" titlu="Cheia casei"
        dreapta={<Link href="/persoane" className={btnSecundar}>Conturi si persoane</Link>} />

      {parolaNoua && <ParolaNoua parola={parolaNoua} onGata={() => setParolaNoua(null)} />}
      {mesaj && <p role="status" className="rounded-2xl bg-ok/15 px-4 py-2 text-sm">{mesaj}</p>}
      {eroare && <p role="alert" className="rounded-2xl bg-accent/15 px-4 py-2 text-sm text-accent">{eroare}</p>}

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Starea datelor</h2>
        {!s ? <p className="text-sm text-estompat">Incarc...</p> : (
          <div className="flex flex-wrap items-center gap-2">
            {deblocat ? <Pill ton="ok">date deschise</Pill> : <Pill ton="alerta">date blocate</Pill>}
            {s.deblocat_prin === 'stick' && <Pill ton="ok">cu stick-ul</Pill>}
            {s.deblocat_prin === 'recuperare' && (
              <Pill ton="atentie">cu parola de recuperare · se blocheaza in {minute(s.recuperare_expira_in ?? 0)}</Pill>
            )}
            {s.are_recuperare ? <Pill ton="neutru">parola de recuperare: da</Pill> : <Pill ton="atentie">fara parola de recuperare</Pill>}
          </div>
        )}
        {deblocat && (
          <>
            <p className="text-sm text-estompat">
              Blocate, datele raman inchise chiar daca cheia sta mereu in Raspberry Pi. Se deschid la loc doar cu
              butonul de aici, cu stick-ul scos si pus la loc sau cu parola de recuperare.
            </p>
            <button type="button" className={btnSecundar} disabled={lucrez} onClick={() => void blocheaza()}>
              {lucrez ? 'Blochez...' : 'Blocheaza datele acum'}
            </button>
          </>
        )}
        {s && !deblocat && (s.blocat_manual || s.stickuri.some((st) => st.are_cheie)) && (
          <>
            <p className="text-sm text-estompat">Datele au fost blocate din acest ecran. Cheia casei e inca in Raspberry Pi.</p>
            <button type="button" className={btnPrimar} disabled={lucrez} onClick={() => void redeschide()}>
              {lucrez ? 'Deschid...' : 'Redeschide cu cheia'}
            </button>
          </>
        )}
      </Card>

      {s && !deblocat && (
        <Card className="space-y-3 p-5">
          <h2 className="font-semibold">Stick-ul s-a pierdut?</h2>
          <p className="text-sm text-estompat">
            Introduceti parola de recuperare primita la instalarea sistemului (20 de semne, pe hartie).
            Datele se deschid pentru 30 de minute: timp sa faceti o cheie noua si s-o scrieti pe alt stick.
          </p>
          {s.recuperare_blocata_in > 0 ? (
            <p className="text-sm text-accent">Prea multe incercari gresite. Mai incercati peste {minute(s.recuperare_blocata_in)}.</p>
          ) : !s.are_recuperare ? (
            <p className="text-sm text-accent">Sistemul nu are parola de recuperare. Fara stick, datele nu se pot deschide.</p>
          ) : (
            <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void deblocheaza(); }}>
              <input className={`${camp} flex-1 font-mono uppercase tracking-widest`} placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64}
                value={parola} onChange={(e) => setParola(e.target.value)} aria-label="Parola de recuperare" />
              <button type="submit" className={btnPrimar} disabled={lucrez || parola.replace(/[^0-9a-z]/gi, '').length < 20}>
                {lucrez ? 'Verific...' : 'Deschide datele'}
              </button>
            </form>
          )}
        </Card>
      )}

      {s && deblocat && (
        <>
          <Card className="space-y-3 p-5">
            <h2 className="font-semibold">Cheie noua (stick pierdut sau furat)</h2>
            <p className="text-sm text-estompat">
              Face o cheie noua pentru toata casa. Datele raman, dar stick-urile vechi si parola de recuperare veche
              nu le mai deschid. Primiti o parola de recuperare noua; apoi scrieti cheia pe un stick nou.
            </p>
            {!arataCheie ? (
              <button type="button" className={btnPericol} onClick={() => setArataCheie(true)}>Cheie noua...</button>
            ) : (
              <div className="space-y-2">
                <label className="block text-sm">Scrieti <b className="font-mono">CHEIE NOUA</b> ca sa confirmati:</label>
                <input className={`${camp} w-full font-mono`} value={confirmCheie} onChange={(e) => setConfirmCheie(e.target.value.toUpperCase())}
                  autoComplete="off" aria-label="Confirmare cheie noua" />
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={btnPericol} disabled={lucrez || confirmCheie !== 'CHEIE NOUA'} onClick={() => void cheieNoua()}>
                    {lucrez ? 'Schimb cheia...' : 'Fa cheia noua'}
                  </button>
                  <button type="button" className={btnSecundar} onClick={() => { setArataCheie(false); setConfirmCheie(''); }}>Anuleaza</button>
                </div>
              </div>
            )}
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="font-semibold">Scrie cheia pe stick</h2>
            <p className="text-sm text-estompat">
              Introduceti un stick USB in Raspberry Pi. Cheia se scrie criptata si legata de seria stick-ului
              (copiata pe alt stick nu merge).
            </p>
            {s.stickuri.length === 0 ? (
              <p className="text-sm text-atentie-scris">Niciun stick montat. Introduceti unul si asteptati cateva secunde.</p>
            ) : (
              <ul className="space-y-2">
                {s.stickuri.map((st) => (
                  <li key={st.folder} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-fond/60 p-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{st.folder.startsWith('/media/') ? 'Stick USB' : 'Cardul Raspberry Pi (mereu conectat)'}</span>
                      <span className="block break-all font-mono text-xs text-estompat">{st.folder}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {st.are_cheie && <Pill ton="gri">are deja o cheie</Pill>}
                      <button type="button" className={btnPrimar} disabled={lucrez} onClick={() => void scriePeStick(st.folder)}>
                        {st.are_cheie ? 'Rescrie cheia' : 'Scrie cheia'}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="font-semibold">Parola de recuperare</h2>
            <p className="text-sm text-estompat">
              Daca parola de pe hartie s-a pierdut sau a vazut-o altcineva: faceti una noua. Cea veche nu mai merge.
            </p>
            <button type="button" className={btnSecundar} disabled={lucrez} onClick={() => void recuperareNoua()}>Parola de recuperare noua</button>
          </Card>
        </>
      )}

      <Card className="space-y-2 p-5">
        <h2 className="font-semibold">Conturi noi</h2>
        <p className="text-sm text-estompat">
          Persoanele si conturile (PIN, rol, date medicale) se adauga din pagina Persoane, cu datele deschise
          (stick-ul in Raspberry Pi sau parola de recuperare).
        </p>
        <Link href="/persoane" className={`${btnPrimar} inline-flex`}>Adauga persoana</Link>
      </Card>
    </div>
  );
}
