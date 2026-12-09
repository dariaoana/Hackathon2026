'use client';

import { useState } from 'react';
import { useCasa } from '@/lib/casa';
import { CATEGORII, NUME_CAMERA, type Locatar, type Rol } from '@/lib/tipuri';
import Blocat from '@/components/Blocat';
import { Ecran } from '@/components/Ecran';
import { Card, Pill, Titlu, btnPericol, btnPrimar, btnSecundar, camp } from '@/components/ui';

/** "Scanare fata": camera de la usa face 8 cadre cu capul usor intors; pe Pi ramane doar
 *  embedding-ul (512 numere ArcFace), criptat, in viziune/date/fete.enc. Nicio poza. */
function ScanareFata({ l, onGata }: { l: Locatar; onGata: () => void }) {
  const { stare, scaneazaFata } = useCasa();
  const [acord, setAcord] = useState(false);
  const [faza, setFaza] = useState<'start' | 'scanez' | 'gata'>('start');
  const [rezultat, setRezultat] = useState<{ ok: boolean; mesaj: string } | null>(null);
  const porneste = async () => {
    setFaza('scanez');
    setRezultat(await scaneazaFata(l.id, l.nume));
    setFaza('gata');
  };
  return (
    <Ecran eticheta="Scanare fata">
      <Card className="w-full max-w-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Scanare fata: {l.nume}</h2>
          {faza !== 'scanez' && <button type="button" onClick={onGata} aria-label="Inchide" className="grid h-11 w-11 place-items-center rounded-lg text-estompat">✕</button>}
        </div>
        {!stare.viziune.disponibil ? (
          <p className="mt-4 text-sm text-estompat">Scanarea merge doar pe ecranul casei, cu camera Raspberry Pi-ului.</p>
        ) : (
          <>
            <div className="mx-auto mt-2 grid aspect-[4/3] h-[34vh] max-w-full place-items-center overflow-hidden rounded-xl bg-fond">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/viziune/video?scanare=1" alt="Camera de la usa, imagine live" className="h-full w-full object-contain" />
            </div>
            {faza === 'start' && (
              <>
                <p className="mt-3 text-sm text-estompat">
                  {l.nume} sta singur in fata camerei, cu lumina pe fata. In timpul scanarii (cel mult 25 s)
                  intoarce usor capul stanga-dreapta. Se pastreaza doar 512 numere criptate, nicio poza.
                </p>
                <label className="mt-3 flex items-start gap-3 rounded-xl bg-fond/50 p-3 text-xs text-estompat">
                  <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--c-ok)]" checked={acord} onChange={(e) => setAcord(e.target.checked)} />
                  {l.nume} isi da acordul (GDPR) pentru recunoasterea faciala in aceasta casa si poate cere oricand stergerea.
                </label>
                <button type="button" className={`${btnPrimar} mt-3 w-full`} disabled={!acord} onClick={porneste}>Porneste scanarea</button>
              </>
            )}
            {faza === 'scanez' && <p className="mt-3 animate-pulse text-center text-base text-atentie-scris">Scanez... priviti camera si intoarceti usor capul.</p>}
            {faza === 'gata' && rezultat && (
              <>
                <p className={`mt-3 text-sm ${rezultat.ok ? 'text-primar' : 'text-accent'}`}>{rezultat.mesaj}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {!rezultat.ok && <button type="button" className={btnPrimar} onClick={porneste}>Incearca din nou</button>}
                  <button type="button" className={btnSecundar} onClick={onGata}>Gata</button>
                </div>
              </>
            )}
          </>
        )}
      </Card>
    </Ecran>
  );
}

function CardPersoana({ l }: { l: Locatar }) {
  const { sesiune, stare, stergeLocatar, stergeFata } = useCasa();
  const [confirm, setConfirm] = useState(false);
  const [scanare, setScanare] = useState(false);
  // fata inregistrata: dupa serviciul de viziune de pe Pi (pe laptop: datele demo)
  const areFata = stare.viziune.disponibil ? stare.viziune.ids.includes(l.id) : l.fata;
  // datele medicale si contactul: doar persoana insasi si administratorul
  const vedeMedical = sesiune?.rol === 'admin' || sesiune?.id === l.id;
  const camera = stare.persoane[l.id]?.camera;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-secundar text-lg font-bold text-pe-primar">{l.nume.slice(0, 1)}</span>
        <div className="min-w-0 flex-1">
          <span className="block font-semibold">{l.nume}{l.varsta ? <span className="font-normal text-estompat">, {l.varsta} ani</span> : null}</span>
          <span className="text-xs text-estompat">{l.rol}{camera ? ` · acum in ${NUME_CAMERA[camera].toLowerCase()}` : ''}</span>
        </div>
        {areFata ? <Pill ton="ok">fata inregistrata</Pill> : <Pill ton="gri">fara fata</Pill>}
      </div>
      {l.categorii.length > 0 && (
        <div className="flex flex-wrap gap-1.5">{l.categorii.map((c) => <Pill key={c} ton="atentie">{CATEGORII[c] ?? c}</Pill>)}</div>
      )}
      {vedeMedical ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-fond/60 p-3 text-xs">
          <dt className="text-estompat">Afectiuni</dt><dd>{l.afectiuni || '–'}</dd>
          <dt className="text-estompat">Contact urgenta</dt><dd>{l.contact || '–'}</dd>
        </dl>
      ) : (
        <p className="text-xs text-estompat/80">Datele medicale se vad doar pentru persoana respectiva si administrator.</p>
      )}
      {vedeMedical && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnSecundar} onClick={() => setScanare(true)}>{areFata ? 'Rescanare fata' : 'Scanare fata'}</button>
          {areFata && stare.viziune.disponibil && (
            <button type="button" className={btnSecundar} onClick={() => void stergeFata(l.id)}>Sterge fata</button>
          )}
        </div>
      )}
      {scanare && <ScanareFata l={l} onGata={() => setScanare(false)} />}
      {vedeMedical && (
        confirm ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btnPericol} onClick={() => stergeLocatar(l.id)}>Sterg tot</button>
            <button type="button" className={btnSecundar} onClick={() => setConfirm(false)}>Anuleaza</button>
          </div>
        ) : (
          <button type="button" className="self-start text-xs text-estompat underline-offset-2 hover:text-accent hover:underline" onClick={() => setConfirm(true)}>
            Sterge datele {sesiune?.id === l.id ? 'mele' : 'persoanei'} (profil, fata, inregistrari)
          </button>
        )
      )}
    </Card>
  );
}

function Adauga({ onGata }: { onGata: () => void }) {
  const { adaugaLocatar } = useCasa();
  const [nume, setNume] = useState('');
  const [varsta, setVarsta] = useState('');
  const [rol, setRol] = useState<Rol>('locatar');
  const [cat, setCat] = useState<string[]>([]);
  const [afectiuni, setAfectiuni] = useState('');
  const [contact, setContact] = useState('');
  const [gdpr, setGdpr] = useState(false);

  const trimite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nume.trim() || !gdpr) return;
    adaugaLocatar({ nume: nume.trim(), varsta: varsta ? Number(varsta) : undefined, rol, categorii: cat, afectiuni, contact, fata: false });
    onGata();
  };

  return (
    <Card className="p-5">
      <form onSubmit={trimite} className="space-y-3">
        <h2 className="font-semibold">Persoana noua</h2>
        <div className="grid grid-cols-[1fr_90px_130px] gap-2">
          <input className={camp} placeholder="Nume" value={nume} onChange={(e) => setNume(e.target.value)} aria-label="Nume" />
          <input className={camp} placeholder="Varsta" inputMode="numeric" value={varsta} onChange={(e) => setVarsta(e.target.value.replace(/\D/g, ''))} aria-label="Varsta" />
          <select className={camp} value={rol} onChange={(e) => setRol(e.target.value as Rol)} aria-label="Rol">
            <option value="locatar">locatar</option><option value="admin">admin</option><option value="vizitator">vizitator</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(CATEGORII).map(([k, v]) => {
            const on = cat.includes(k);
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => setCat((c) => (on ? c.filter((x) => x !== k) : [...c, k]))}
                className={`min-h-10 rounded-full px-3 text-xs transition-colors ${on ? 'bg-atentie text-pe-atentie' : 'bg-fond/70 text-estompat'}`}>{v}</button>
            );
          })}
        </div>
        <input className={camp} placeholder="Afectiuni (se cripteaza pe server)" value={afectiuni} onChange={(e) => setAfectiuni(e.target.value)} />
        <input className={camp} placeholder="Contact de urgenta" value={contact} onChange={(e) => setContact(e.target.value)} />
        <label className="flex items-start gap-3 rounded-xl bg-fond/50 p-3 text-xs text-estompat">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--c-ok)]" checked={gdpr} onChange={(e) => setGdpr(e.target.checked)} />
          Persoana isi da acordul (GDPR) pentru prelucrarea datelor de sanatate si a fetei, doar in aceasta casa. Poate cere oricand stergerea lor.
        </label>
        <p className="text-[11px] text-estompat">&quot;Inregistreaza fata&quot; se face la camera de la intrare, dupa salvare.</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="submit" className={btnPrimar} disabled={!nume.trim() || !gdpr}>Salveaza</button>
          <button type="button" className={btnSecundar} onClick={onGata}>Anuleaza</button>
        </div>
      </form>
    </Card>
  );
}

export default function Persoane() {
  const { sesiune, locatari } = useCasa();
  const [adauga, setAdauga] = useState(false);
  if (!sesiune) return <Blocat text="Profilurile sunt private. Deblocati ecranul ca sa le vedeti." />;
  if (sesiune.rol === 'vizitator') return <Blocat text="Vizitatorii nu au acces la profiluri." />;

  return (
    <div className="aparitie space-y-4">
      <Titlu eticheta="Persoane" titlu={`${locatari.length} in casa`}
        dreapta={sesiune.rol === 'admin' && !adauga ? <button type="button" className={btnPrimar} onClick={() => setAdauga(true)}>Adauga persoana</button> : undefined} />
      {adauga && <Adauga onGata={() => setAdauga(false)} />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {locatari.map((l) => <CardPersoana key={l.id} l={l} />)}
      </div>
    </div>
  );
}
