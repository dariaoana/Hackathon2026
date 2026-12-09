'use client';

import { useState } from 'react';
import { useCasa } from '@/lib/casa';
import { CATEGORII, NUME_CAMERA, type Locatar, type Rol } from '@/lib/tipuri';
import Blocat from '@/components/Blocat';
import { Card, Pill, Titlu, btnPericol, btnPrimar, btnSecundar, camp } from '@/components/ui';

function CardPersoana({ l }: { l: Locatar }) {
  const { sesiune, stare, stergeLocatar } = useCasa();
  const [confirm, setConfirm] = useState(false);
  // datele medicale si contactul: doar persoana insasi si administratorul
  const vedeMedical = sesiune?.rol === 'admin' || sesiune?.id === l.id;
  const camera = stare.persoane[l.id]?.camera;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-nisip text-lg font-bold text-fond">{l.nume.slice(0, 1)}</span>
        <div className="min-w-0 flex-1">
          <span className="block font-semibold">{l.nume}{l.varsta ? <span className="font-normal text-piatra/60">, {l.varsta} ani</span> : null}</span>
          <span className="text-xs text-piatra/60">{l.rol}{camera ? ` · acum in ${NUME_CAMERA[camera].toLowerCase()}` : ''}</span>
        </div>
        {l.fata && <Pill ton="ok">fata inregistrata</Pill>}
      </div>
      {l.categorii.length > 0 && (
        <div className="flex flex-wrap gap-1.5">{l.categorii.map((c) => <Pill key={c} ton="atentie">{CATEGORII[c] ?? c}</Pill>)}</div>
      )}
      {vedeMedical ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-fond/60 p-3 text-xs">
          <dt className="text-piatra/55">Afectiuni</dt><dd>{l.afectiuni || '–'}</dd>
          <dt className="text-piatra/55">Contact urgenta</dt><dd>{l.contact || '–'}</dd>
        </dl>
      ) : (
        <p className="text-xs text-piatra/45">Datele medicale se vad doar pentru persoana respectiva si administrator.</p>
      )}
      {vedeMedical && (
        confirm ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btnPericol} onClick={() => stergeLocatar(l.id)}>Sterg tot</button>
            <button type="button" className={btnSecundar} onClick={() => setConfirm(false)}>Anuleaza</button>
          </div>
        ) : (
          <button type="button" className="self-start text-xs text-piatra/60 underline-offset-2 hover:text-accent hover:underline" onClick={() => setConfirm(true)}>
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
                className={`min-h-10 rounded-full px-3 text-xs transition-colors ${on ? 'bg-tan text-fond' : 'bg-fond/70 text-piatra'}`}>{v}</button>
            );
          })}
        </div>
        <input className={camp} placeholder="Afectiuni (se cripteaza pe server)" value={afectiuni} onChange={(e) => setAfectiuni(e.target.value)} />
        <input className={camp} placeholder="Contact de urgenta" value={contact} onChange={(e) => setContact(e.target.value)} />
        <label className="flex items-start gap-3 rounded-xl bg-fond/50 p-3 text-xs text-piatra/80">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#a4ac86]" checked={gdpr} onChange={(e) => setGdpr(e.target.checked)} />
          Persoana isi da acordul (GDPR) pentru prelucrarea datelor de sanatate si a fetei, doar in aceasta casa. Poate cere oricand stergerea lor.
        </label>
        <p className="text-[11px] text-piatra/50">&quot;Inregistreaza fata&quot; se face la camera de la intrare, dupa salvare.</p>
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
