'use client';

// Ghid: se adapteaza persoanei (lib/ghid.ts): dementa -> repere (cine sunt, ziua mea, „Sunt bine”);
// autism / nu vorbeste -> doar „Spune” (pictograme care vorbesc); combinatii -> sectiunile ambelor.
// Alta persoana nu vede pagina deloc.
//  - „Cine sunt si unde sunt”: data, ora, cine e acasa si unde (fara date medicale)
//  - „Ziua mea”: reminderele zilei ca program cu pictograme, un pas la fiecare moment
//  - „Spune”: panou de pictograme care rostesc fraza cu voce tare (pentru cine nu poate vorbi)
import { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useProfilGhid } from '@/lib/ghid';
import { useCasa, useAcum } from '@/lib/casa';
import { facutAzi, momentAzi, zi } from '@/lib/remindere';
import { NUME_CAMERA } from '@/lib/tipuri';
import { spune } from '@/lib/voce';
import { Card, Titlu, btnPrimar } from '@/components/ui';

const ZILE = ['duminica', 'luni', 'marti', 'miercuri', 'joi', 'vineri', 'sambata'];
const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];

/** Pictograma unui reminder, aleasa dupa cuvinte-cheie din text (nu se incarca poze). */
const PICTOGRAME: [RegExp, string][] = [
  [/medic|pastil|tablet|insulin|tratament/i, '💊'],
  [/mananc|masa|pranz|cina|mic dejun|gustar/i, '🍽️'],
  [/apa|bea|ceai/i, '💧'],
  [/plimb|miscar|exercit|gimnastic/i, '🚶'],
  [/dus|baie|spal|dinti|igien/i, '🚿'],
  [/telefon|suna|apel|sun /i, '📞'],
  [/somn|culc|odihn|pui/i, '🛏️'],
  [/doctor|control|analiz|clinic/i, '🩺'],
];
const pictograma = (text: string) => PICTOGRAME.find(([re]) => re.test(text))?.[1] ?? '📌';

const FRAZE: { text: string; ajutor?: boolean }[] = [
  { text: 'Am nevoie de ajutor', ajutor: true },
  { text: 'Ma doare' },
  { text: 'Vreau apa' },
  { text: 'Vreau sa mananc' },
  { text: 'Vreau la baie' },
  { text: 'Am nevoie de medicament' },
  { text: 'Mi-e frig' },
  { text: 'Mi-e cald' },
  { text: 'Vreau sa ma odihnesc' },
  { text: 'Suna pe cineva pentru mine' },
  { text: 'Da' },
  { text: 'Nu' },
  { text: 'Multumesc' },
];

export default function PaginaGhid() {
  const { stare, remindere, sesiune, deschide, bifeaza, checkin, confirmaCheckin, locatari } = useCasa();
  const acum = useAcum();
  const profil = useProfilGhid();
  const router = useRouter();
  useEffect(() => { if (!profil.vizibil) router.replace('/'); }, [profil.vizibil, router]);
  // „Sunt bine” zilnic: pentru cine e acasa (ecranul casei) sau pentru cine e conectat (telefon)
  const pentruMine = checkin.filter((c) => stare.persoane[c.locatar_id]?.camera || c.locatar_id === sesiune?.id);
  const numeCheckin = (id: number) => stare.persoane[id]?.nume ?? locatari.find((l) => l.id === id)?.nume ?? 'Persoana';
  const d = new Date(acum);
  const ora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const partea = d.getHours() < 12 ? 'dimineata' : d.getHours() < 18 ? 'dupa-amiaza' : 'seara';

  const acasa = useMemo(() => Object.values(stare.persoane).filter((p) => p.camera), [stare.persoane]);
  const program = useMemo(() => remindere
    .filter((r) => !r.discret && (momentAzi(r, acum) !== null || (!r.ora && r.data <= zi(acum))))
    .sort((a, b) => (a.ora ?? '99:99').localeCompare(b.ora ?? '99:99')), [remindere, acum]);
  const urmator = program.find((r) => !facutAzi(r, acum));
  if (!profil.vizibil) return null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Titlu eticheta={profil.titlu.toUpperCase()} titlu={profil.titlu} />

      {profil.orientare && (
        <>
      {pentruMine.map((c) => (
        <Card key={c.locatar_id} className={`flex flex-wrap items-center gap-3 p-4 ${c.confirmat_azi ? '' : 'ring-4 ring-primar'}`}>
          <span className="text-5xl" aria-hidden>{c.confirmat_azi ? '✅' : '🙂'}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-xl font-bold">{numeCheckin(c.locatar_id)}: Sunt bine</span>
            <span className="block text-base text-estompat">
              {c.confirmat_azi ? 'Multumim, ai spus ca esti bine azi.' : `Apasa pana la ${c.ora}, ca familia sa stie ca e totul in regula.`}
            </span>
          </span>
          {!c.confirmat_azi && (
            <button type="button" className={`${btnPrimar} min-h-16 px-6 text-xl`} onClick={() => confirmaCheckin(c.locatar_id)}>Sunt bine</button>
          )}
        </Card>
      ))}

      <Card className="p-5 text-center">
        <p className="pixel text-[11px] text-estompat">CINE SUNT SI UNDE SUNT</p>
        <p className="mt-2 text-3xl font-bold capitalize">{ZILE[d.getDay()]}, {d.getDate()} {LUNI[d.getMonth()]}</p>
        <p className="cifre text-6xl font-bold tabular-nums">{ora}</p>
        <p className="text-lg text-estompat">Este {partea}.</p>
        <p className="mt-3 text-xl">
          Esti acasa{sesiune?.nume ? `, ${sesiune.nume}` : ''}.
        </p>
        <p className="mt-1 text-lg text-estompat">
          {acasa.length === 0 ? 'Nu se vede nimeni in casa acum.'
            : acasa.map((p) => `${p.nume} e in ${NUME_CAMERA[p.camera!].toLowerCase()}`).join(' · ')}
        </p>
        {urmator && (
          <p className="mt-3 text-xl font-semibold">
            Urmeaza: {pictograma(urmator.text)} {urmator.text}{urmator.ora ? `, la ${urmator.ora}` : ''}
          </p>
        )}
      </Card>

      <section aria-label="Ziua mea">
        <p className="pixel mb-2 text-[11px] text-estompat">ZIUA MEA</p>
        {program.length === 0 ? (
          <Card className="p-5 text-lg text-estompat">Nimic programat azi. Esti liber(a).</Card>
        ) : (
          <ol className="flex flex-col gap-2">
            {program.map((r) => {
              const facut = facutAzi(r, acum);
              const curent = r === urmator;
              return (
                <li key={r.id}>
                  <Card className={`flex items-center gap-4 p-4 ${curent ? 'ring-4 ring-primar' : ''} ${facut ? 'opacity-60' : ''}`}>
                    <span className="text-5xl" aria-hidden>{pictograma(r.text)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-2xl font-bold">{r.ora ?? 'Azi'}</span>
                      <span className="block text-xl">{r.text}</span>
                    </span>
                    {facut ? <span className="text-4xl" aria-label="Facut">✅</span>
                      : <button type="button" className={`${btnPrimar} min-h-16 px-5 text-lg`} onClick={() => bifeaza(r.id, true)}>Am facut</button>}
                  </Card>
                </li>
              );
            })}
          </ol>
        )}
      </section>
        </>
      )}

      {profil.spune && (
        <section aria-label="Spune">
          <p className="pixel mb-2 text-[11px] text-estompat">ATINGE O FRAZA SI ECRANUL O SPUNE</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {FRAZE.map((f) => (
              <button key={f.text} type="button"
                onClick={() => { spune(f.text, true); if (f.ajutor) deschide('sos'); }}
                className={`flex min-h-20 items-center justify-center p-3 text-center ring-1 active:scale-95 ${f.ajutor ? 'bg-accent text-pe-atentie ring-accent' : 'bg-panou ring-scris/15'}`}>
                <span className="text-lg font-semibold leading-tight">{f.text}</span>
              </button>
            ))}
          </div>
          {profil.vocale && (
            <Card className="mt-3 p-4 text-base">
              <p className="font-semibold">Poti si sa vorbesti</p>
              <p className="mt-1 text-estompat">Casa te asculta fara internet. Poti spune: „aprinde lumina”, „stinge lumina”, „porneste ventilatorul”, „sunt bine”. Pentru ajutor spune „ajutor” de doua ori.</p>
            </Card>
          )}
        </section>
      )}
    </div>
  );
}
