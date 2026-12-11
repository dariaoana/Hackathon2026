'use client';

// Prezentarea proiectului, pentru cine scaneaza codul QR de langa logo. Pagina de sine statatoare
// (components/Aplicatie.tsx nu pune bara de sus si dock-ul aici), servita tot de pe Raspberry Pi.
// Nu cere conectare si nu citeste nimic din casa: doar text si ilustratii, in tema pixel a interfetei.
// Ilustratiile SVG: ./ilustratii.tsx; animatiile si formele (trepte, hexagon, romb): ./prezentare.css.
// Etichetele mici sunt in Silkscreen, care nu are diacritice: le scriem fara.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import Logo, { MOTO, NumeLogo } from '@/components/Logo';
import { useTema } from '@/lib/tema';
import { CasaErou, Flux, Iconita, Puls, ScutOrbita, Trepte, type NumeIconita } from './ilustratii';
import Galerie from './Galerie';
import './prezentare.css';

/** Elementele .apare intra in pagina cand ajung pe ecran (o singura data). */
function useApare() {
  useEffect(() => {
    const el = document.querySelectorAll('.prez .apare');
    if (!('IntersectionObserver' in window)) { el.forEach((e) => e.classList.add('vazut')); return; }
    const o = new IntersectionObserver((intrari) => intrari.forEach((i) => {
      if (i.isIntersecting) { i.target.classList.add('vazut'); o.unobserve(i.target); }
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    el.forEach((e) => o.observe(e));
    return () => o.disconnect();
  }, []);
}

/** Un numar care creste de la 0 cand ajunge pe ecran. */
function Numar({ pana, sufix = '' }: { pana: number; sufix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cadru = 0;
    const o = new IntersectionObserver(([i]) => {
      if (!i.isIntersecting) return;
      o.disconnect();
      const start = performance.now();
      const pas = (t: number) => {
        const p = Math.min(1, (t - start) / 1200);
        setV(Math.round(pana * (1 - (1 - p) ** 3)));
        if (p < 1) cadru = requestAnimationFrame(pas);
      };
      cadru = requestAnimationFrame(pas);
    });
    o.observe(el);
    return () => { o.disconnect(); cancelAnimationFrame(cadru); };
  }, [pana]);
  return <span ref={ref}>{v}{sufix}</span>;
}

function Sectiune({ id, eticheta, titlu, children }: { id?: string; eticheta: string; titlu: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="mt-20 scroll-mt-6 sm:mt-28">
      <div className="apare">
        <span className="steag pixel inline-flex items-center gap-2 bg-primar py-1.5 pl-3 pr-6 text-[11px] text-pe-primar">
          <i className="romb h-2.5 w-2.5 bg-pe-primar" />{eticheta}
        </span>
        <h2 className="mt-4 max-w-3xl text-[clamp(1.7rem,4.8vw,2.7rem)] font-bold leading-[1.08] tracking-[-0.025em]">{titlu}</h2>
      </div>
      <div className="mt-8">{children}</div>
    </section>
  );
}

const TON = {
  primar: { fond: 'bg-primar', text: 'text-primar', usor: 'bg-primar/15' },
  secundar: { fond: 'bg-secundar', text: 'text-secundar', usor: 'bg-secundar/15' },
  accent: { fond: 'bg-accent', text: 'text-accent', usor: 'bg-accent/15' },
  atentie: { fond: 'bg-atentie', text: 'text-atentie-scris', usor: 'bg-atentie/20' },
  ok: { fond: 'bg-ok', text: 'text-ok', usor: 'bg-ok/15' },
} as const;
type Ton = keyof typeof TON;

/** Cartonas cu colturile in trepte si pictograma intr-un hexagon. */
function Cutie({ titlu, icon, children, ton = 'primar', intarziere = 0 }: { titlu: string; icon: NumeIconita; children: ReactNode; ton?: Ton; intarziere?: number }) {
  return (
    <div className="apare" style={{ transitionDelay: `${intarziere}ms` }}>
      <div className="ridica-hover h-full">
        <div className="trepte h-full bg-panou p-5">
          <span className={`hexagon grid h-14 w-16 place-items-center ${TON[ton].fond} text-white`}><Iconita nume={icon} className="h-7 w-7" /></span>
          <h3 className="mt-4 text-lg font-bold leading-tight">{titlu}</h3>
          <div className="mt-2 text-[15px] leading-relaxed text-estompat">{children}</div>
        </div>
      </div>
    </div>
  );
}

function Lista({ elemente, ton = 'primar' }: { elemente: { icon: NumeIconita; text: ReactNode }[]; ton?: Ton }) {
  return (
    <ul className="space-y-3">
      {elemente.map((e, i) => (
        <li key={i} className="apare flex gap-3 text-[15px] leading-relaxed" style={{ transitionDelay: `${i * 70}ms` }}>
          <span className={`romb grid h-9 w-9 shrink-0 place-items-center ${TON[ton].usor} ${TON[ton].text}`}><Iconita nume={e.icon} className="h-4 w-4" /></span>
          <span className="pt-1">{e.text}</span>
        </li>
      ))}
    </ul>
  );
}

const REDUNDANTA: { daca: string; atunci: string; icon: NumeIconita }[] = [
  { daca: 'Cade Raspberry Pi-ul', atunci: 'Arduino continua singur: alarma de gaz si CO, ventilatorul si buzzerul merg mai departe.', icon: 'placa' },
  { daca: 'Se ia curentul', atunci: 'Trecem pe baterie, ecranul intra in standby, senzorii vitali raman activi; pauza se scrie in jurnal.', icon: 'baterie' },
  { daca: 'Se strica un senzor', atunci: 'Camera devine gri, nu verde, si apare o alerta: sistemul nu tace niciodata.', icon: 'senzor' },
  { daca: 'Cade internetul', atunci: 'Totul ruleaza local, in casa. Nimic nu depinde de cloud.', icon: 'glob' },
  { daca: 'Lipseste stick-ul cu cheia', atunci: 'Datele personale raman criptate, dar alarmele, SOS-ul, luminile si usa merg in continuare.', icon: 'cheie' },
  { daca: 'Nimeni nu confirma o urgenta', atunci: 'Dupa 2 minute alerta urca la contactul de urgenta.', icon: 'sos' },
];

// Pragurile pe categorie: oglinda lui algoritm/profiluri.py (REGULI_CATEGORII) si algoritm/config.py.
// Gaz / CO / aer: prag = baza + marja x factor (MQ-2: 150 + 150·f; MQ-7: 100 + 150·f; MQ-135: 150 + 200·f).
// La conflict (mai multe categorii, sau mai multi oameni in casa) castiga regula cea mai stricta.
const PRAGURI_BAZA = [
  { senzor: 'Temperatura', val: '18 – 30 °C', efect: 'Iesirea din interval da puncte de risc si o alerta.' },
  { senzor: 'Umiditate', val: '30 – 70 %', efect: 'Iesirea din interval da puncte de risc.' },
  { senzor: 'Gaz / fum (MQ-2)', val: 'peste 300', efect: 'Alarma, ventilatorul porneste singur.' },
  { senzor: 'Monoxid de carbon (MQ-7)', val: 'peste 250', efect: 'Alarma, ventilatorul porneste singur.' },
  { senzor: 'Calitatea aerului (MQ-135)', val: 'peste 350', efect: 'Alerta de aer slab (cu curent la retea).' },
  { senzor: 'Flacara / apa pe podea', val: 'detectata', efect: 'Alerta imediat; fum + flacara impreuna = incendiu probabil.' },
  { senzor: 'Camera: mana ridicata', val: '2 secunde', efect: 'Mai sus de umar, antebratul in sus: cerere de ajutor, ca la butonul SOS.' },
  { senzor: 'Camera: persoana pe jos', val: '8 s fara miscare', efect: 'Intinsa si nemiscata: urgenta. Daca se misca, dar nu se ridica, urgenta dupa 45 s.' },
];

const PRAGURI_DIZABILITATI: { nume: string; icon: NumeIconita; reguli: string[]; pondere: string }[] = [
  { nume: 'Persoana in varsta (profil la 70+ ani)', icon: 'persoana', pondere: '1,2', reguli: ['Temperatura 20 – 27 °C', 'Fara miscare ziua: 60 min', 'Iesire din casa noaptea (23–06): atentie'] },
  { nume: 'Imobilizat la pat', icon: 'rutina', pondere: '1,4', reguli: ['Pat gol noaptea (22–07, peste 1 min): urgenta', 'Fara miscare in pat: 2 ore'] },
  { nume: 'Mobilitate redusa', icon: 'cadere', pondere: '1,3', reguli: ['Fara miscare in baie: 15 min'] },
  { nume: 'Scaun cu rotile', icon: 'acces', pondere: '1,3', reguli: ['Fara miscare in baie: 10 min', 'Fara miscare ziua: 2 ore'] },
  { nume: 'Amputat / proteza', icon: 'cadere', pondere: '1,3', reguli: ['Fara miscare in baie: 10 min', 'Fara miscare ziua: 60 min', 'Iesire noaptea: atentie'] },
  { nume: 'Boli cardiace', icon: 'inima', pondere: '1,3', reguli: ['Fara miscare in baie: 20 min', 'Fara miscare ziua: 30 min', 'Temperatura maxima 27 °C'] },
  { nume: 'Hipertensiune', icon: 'inima', pondere: '1,3', reguli: ['Fara miscare in baie: 8 min', 'Fara miscare ziua: 45 min', 'Temperatura maxima 27 °C', 'Iesire noaptea: atentie'] },
  { nume: 'Astm / respirator', icon: 'flacara', pondere: '1,2', reguli: ['Gaz peste 255, CO peste 205, aer peste 290 (marja redusa cu 30%)', 'Umiditate 40 – 60 %', 'Ventilatorul porneste la aer slab'] },
  { nume: 'Deficiente de vedere', icon: 'ochi', pondere: '1,2', reguli: ['Gaz peste 270, CO peste 220, aer peste 310 (marja redusa cu 20%)', 'Usa deschisa peste 5 min', 'Fara miscare in baie: 30 min', 'Iesire noaptea: atentie'] },
  { nume: 'Deficiente de auz', icon: 'ureche', pondere: '1,1', reguli: ['Aceleasi praguri, dar alertele clipesc vizual pe ecran'] },
  { nume: 'Dementa / Alzheimer', icon: 'aparinator', pondere: '1,3', reguli: ['Iesire din casa noaptea (23–06): urgenta', 'Usa deschisa peste 2 min', 'Ghid: cine sunt, ziua mea, „Sunt bine”'] },
  { nume: 'Copil', icon: 'persoana', pondere: '1,2', reguli: ['Singur in bucatarie peste 1 min: alerta'] },
  { nume: 'Autism', icon: 'persoana', pondere: '1,1', reguli: ['Aceleasi praguri de senzori', 'Interfata calma: fara clipiri, sunete sau surprize', 'Panou „Spune”: fraze scurte pe care ecranul le rosteste'] },
  { nume: 'Nu vorbeste (mut)', icon: 'chat', pondere: '1,2', reguli: ['Aceleasi praguri de senzori', 'Ajutor cu mana ridicata (2 s) in fata camerei', 'Panou „Spune”: fraze scurte pe care ecranul le rosteste'] },
];

const BANDOU = ['FARA CLOUD', 'FARA ABONAMENT', 'CRIPTAT AES-256', 'PROFIL PE PERSOANA', 'MERGE SI FARA CURENT', 'ZERO PORTURI DESCHISE', 'RECUNOASTERE FACIALA LOCALA'];

export default function Prezentare() {
  const { intunecat, setTema } = useTema();
  useApare();
  return (
    <div className="prez fundal-veghe relative min-h-dvh select-none overflow-x-clip text-scris">
      {/* pixelii care urca incet prin fundal */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        {[6, 18, 31, 47, 58, 72, 84, 93].map((x, i) => (
          <i key={x} className="pixel-zbor" style={{ left: `${x}%`, animationDuration: `${14 + (i % 4) * 5}s`, animationDelay: `${i * 1.7}s`, opacity: 0.4, background: i % 2 ? 'var(--c-secundar)' : undefined }} />
        ))}
      </div>

      <div className="relative mx-auto max-w-5xl px-4 pb-16 pt-5 sm:px-6">
        <header className="trepte sticky top-2 z-30 flex items-center gap-3 bg-panou/95 p-2.5 pr-3 backdrop-blur">
          {/* inapoi in aplicatie (pe ecranul casei nu exista bara de adrese) */}
          <Link href="/" aria-label="Inapoi in Dome" className="pixel flex min-h-11 shrink-0 items-center gap-1.5 bg-primar px-3 text-[12px] text-pe-primar transition-transform active:scale-95">
            <svg viewBox="0 0 8 8" className="h-2.5 w-2.5" fill="currentColor" shapeRendering="crispEdges" aria-hidden><path d="M4 0h2v2H4zM2 2h2v2H2zM0 4h2v0zM2 4h2v2H2zM4 6h2v2H4zM0 3h2v2H0z" /></svg>
            INAPOI
          </Link>
          <Logo className="h-10 w-10" animat />
          <NumeLogo className="text-xl" />
          <span className="pixel ml-1 hidden text-[11px] text-estompat sm:inline">// DOMUL DE APARARE AL CASEI</span>
          <button type="button" onClick={() => setTema(intunecat ? 'luminoasa' : 'intunecata')} aria-label="Schimba tema"
            className="pixel ml-auto flex min-h-10 items-center gap-2 px-3 text-[11px] text-estompat ring-1 ring-scris/15 active:scale-95">
            <span className={`romb h-3 w-3 ${intunecat ? 'bg-atentie' : 'bg-primar'}`} />{intunecat ? 'TEMA DESCHISA' : 'TEMA INCHISA'}
          </button>
        </header>

        {/* deschiderea: text + casa animata */}
        <section className="mt-10 grid items-center gap-8 sm:mt-14 md:grid-cols-[1.1fr_1fr]">
          <div className="apare apare-stanga">
            <span className="pixel text-[12px] tracking-[0.12em] text-primar">&gt; DOME // PREZENTAREA PROIECTULUI</span>
            <h1 className="mt-3 text-[clamp(2.2rem,6.4vw,4rem)] font-bold leading-[1.02] tracking-[-0.035em]">
              Un scut pentru <span className="text-curge">fiecare om</span> din casa<span className="cursor" aria-hidden />
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-estompat">
              Dome este un dom de aparare in jurul casei: urmareste senzorii din fiecare camera, recunoaste locatarii si aplica pentru fiecare propriul
              profil de risc. Datele raman in casa, criptate, iar casa poate fi controlata in siguranta de oriunde.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href="#pentru-cine" className="trepte pixel bg-primar px-5 py-3 text-[12px] text-pe-primar transition-transform active:scale-95">PENTRU CINE E</a>
              <a href="#securitate" className="trepte pixel bg-panou px-5 py-3 text-[12px] text-scris transition-transform active:scale-95">CUM PROTEJEAZA</a>
              <a href="#tur" className="trepte pixel bg-panou px-5 py-3 text-[12px] text-scris transition-transform active:scale-95">APLICATIA IN IMAGINI</a>
            </div>
          </div>
          <div className="apare apare-dreapta"><CasaErou /></div>
        </section>

        {/* bandoul care curge */}
        <div className="relative -mx-4 mt-12 overflow-hidden border-y-4 border-primar bg-primar/10 py-3 sm:-mx-6" aria-label="Pe scurt">
          <div className="bandou flex w-max gap-8">
            {[...BANDOU, ...BANDOU].map((t, i) => (
              <span key={i} className="pixel flex shrink-0 items-center gap-8 text-[12px] text-scris">{t}<i className="romb h-2.5 w-2.5 bg-secundar" /></span>
            ))}
          </div>
        </div>

        {/* cifrele */}
        <div className="mt-12 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { n: 4, s: '', t: 'niveluri de protectie', ton: 'primar' as Ton },
            { n: 0, s: '', t: 'porturi deschise spre internet', ton: 'secundar' as Ton },
            { n: 100, s: '%', t: 'din date raman in casa', ton: 'ok' as Ton },
            { n: 2, s: ' min', t: 'pana urgenta ajunge la familie', ton: 'accent' as Ton },
          ].map((c, i) => (
            <div key={c.t} className="apare" style={{ transitionDelay: `${i * 90}ms` }}>
              <div className={`taiat h-full ${TON[c.ton].usor} p-4`}>
                <p className={`titlu text-4xl font-bold ${TON[c.ton].text}`}><Numar pana={c.n} sufix={c.s} /></p>
                <p className="mt-1 text-sm text-estompat">{c.t}</p>
              </div>
            </div>
          ))}
        </div>

        <Sectiune eticheta="CUM E GANDIT" titlu="Patru niveluri, fiecare cu treaba lui">
          <div className="apare trepte bg-panou px-3 py-6 sm:px-6"><Flux /></div>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { ton: 'ok' as Ton, t: 'Info', d: 'Totul e in regula sau o abatere mica, doar notata.' },
              { ton: 'atentie' as Ton, t: 'Atentie', d: 'Ceva iese din rutina persoanei: ecran si buzzer scurt.' },
              { ton: 'accent' as Ton, t: 'Urgenta', d: 'Pericol: buzzer, lumini, telefon, apoi contactul de urgenta.' },
            ].map((n, i) => (
              <div key={n.t} className="apare flex items-start gap-3" style={{ transitionDelay: `${i * 100}ms` }}>
                <span className={`hexagon mt-0.5 h-8 w-9 shrink-0 ${TON[n.ton].fond}`} />
                <p className="text-[15px] leading-relaxed text-estompat"><b className={TON[n.ton].text}>{n.t}.</b> {n.d}</p>
              </div>
            ))}
          </div>
          <p className="apare mt-5 max-w-3xl leading-relaxed text-estompat">
            Fiecare regula incalcata (prea mult timp in baie, gaz peste prag, temperatura periculoasa) da puncte,
            inmultite cu vulnerabilitatea persoanei din camera. Din scor rezulta nivelul alertei.
          </p>
        </Sectiune>

        <Sectiune eticheta="CE FACE" titlu="Ce face sistemul, mai exact">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Cutie icon="flacara" titlu="Vede pericolul inainte" ton="accent">Gaz, monoxid de carbon, fum, temperatura si umiditate in fiecare camera, cu grafice in timp real si alarme locale.</Cutie>
            <Cutie icon="fata" titlu="Stie cine e in camera" ton="secundar" intarziere={80}>Camerele de la usi si senzorii de usa recunosc cine intra si cine iese din fiecare camera. Fata nu se salveaza: doar o amprenta numerica, criptata.</Cutie>
            <Cutie icon="cadere" titlu="Detecteaza caderile" ton="primar" intarziere={160}>Prea mult timp fara miscare in baie sau pe hol devine urgenta: buzzer, lumini, telefon. Camera de la intrare vede si o persoana intinsa pe jos, fara miscare.</Cutie>
            <Cutie icon="usa" titlu="Usa inteligenta" ton="atentie">Soneria arata cine e la usa; locatarii intra cu fata, cartela, PIN-ul sau amprenta de pe telefon.</Cutie>
            <Cutie icon="calendar" titlu="Remindere si rutine" ton="secundar" intarziere={80}>Medicamentele si activitatile se programeaza de pe telefon, cu sau fara alarma, si apar pe ecranul casei ca un calendar pe ore.</Cutie>
            <Cutie icon="sos" titlu="Ajutor fara sa atingi nimic" ton="accent" intarziere={160}>Buton SOS pe ecran si pe telefon, sau pur si simplu mana ridicata in fata camerei: aceeasi urgenta, cu mesaje rapide catre familie si contactul de urgenta.</Cutie>
          </div>
        </Sectiune>

        <Sectiune id="tur" eticheta="IN IMAGINI" titlu="Cum arata aplicatia">
          <Galerie />
        </Sectiune>

        <Sectiune eticheta="BENEFICII" titlu="De ce conteaza">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { icon: 'ceas' as NumeIconita, t: 'Ajutor mai repede', d: 'O ora petrecuta pe podea dupa o cadere creste mult riscul de complicatii. Dome anunta familia in cateva minute, nu dupa ore.', ton: 'accent' as Ton },
              { icon: 'persoana' as NumeIconita, t: 'Independenta', d: 'Persoanele cu dizabilitati, in recuperare sau in varsta pot locui singure cat mai mult timp, fara un buton de panica pe care trebuie sa si-l aminteasca. Cine e tanar si se descurca cu tehnologia are la dispozitie amprenta, fata si telefonul.', ton: 'primar' as Ton },
              { icon: 'inima' as NumeIconita, t: 'Liniste pentru familie', d: 'Familia vede starea casei de oriunde, fara diagnostice sau imagini: doar „totul e in regula” sau „alerta in baie”.', ton: 'secundar' as Ton },
            ].map((b, i) => (
              <div key={b.t} className="apare" style={{ transitionDelay: `${i * 100}ms` }}>
                <div className="relative h-full pt-8">
                  <span className={`romb balans absolute left-6 top-0 z-10 grid h-16 w-16 place-items-center ${TON[b.ton].fond} text-white`} style={{ animationDelay: `${i * 0.4}s` }}><Iconita nume={b.icon} className="h-7 w-7" /></span>
                  <div className="val-sus h-full bg-panou px-5 pb-5 pt-12">
                    <h3 className="text-lg font-bold">{b.t}</h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-estompat">{b.d}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Sectiune>

        <Sectiune id="securitate" eticheta="SECURITATE" titlu="Securitate crescuta si acces de oriunde din lume">
          <div className="grid items-center gap-6 lg:grid-cols-[1fr_240px_1fr]">
            <div className="apare apare-stanga taiat bg-panou p-6">
              <h3 className="flex items-center gap-2 text-lg font-bold"><Iconita nume="cheie" className="h-5 w-5 text-primar" />Datele stau acasa, criptate</h3>
              <div className="mt-4">
                <Lista elemente={[
                  { icon: 'scut', text: <>Toate datele personale sunt criptate cu <b>AES-256-GCM</b> pe Raspberry Pi.</> },
                  { icon: 'cheie', text: <>Cheia de citire sta pe un <b>stick USB</b>: fara el, nimeni nu poate citi datele.</> },
                  { icon: 'fata', text: <>Nu pastram poze cu fete, doar amprente numerice, criptate.</> },
                  { icon: 'grafic', text: <>Fiecare acces intra intr-un <b>jurnal cu lant de hash-uri</b>.</> },
                  { icon: 'persoana', text: <>Roluri separate: administrator, locatar, vizitator.</> },
                ]} />
              </div>
            </div>
            <div className="apare mx-auto"><ScutOrbita /></div>
            <div className="apare apare-dreapta taiat bg-panou p-6">
              <h3 className="flex items-center gap-2 text-lg font-bold"><Iconita nume="glob" className="h-5 w-5 text-secundar" />Controlul casei, de oriunde</h3>
              <div className="mt-4">
                <Lista ton="secundar" elemente={[
                  { icon: 'telefon', text: <>Telefonul intra printr-un <b>VPN criptat</b> (Tailscale), cu <b>zero porturi deschise</b>.</> },
                  { icon: 'bec', text: <>Lumini, ventilatie, usa, remindere si SOS, din orice tara.</> },
                  { icon: 'cheie', text: <>Administrarea de la distanta cere o <b>cheie generata pe ecranul casei</b> si se inchide singura dupa 15 minute.</> },
                  { icon: 'ochi', text: <>Incercarile gresite blocheaza accesul; paza semnaleaza orice cerere suspecta.</> },
                  { icon: 'chat', text: <>Notificarile spun „Alerta in baie”, niciodata diagnosticul.</> },
                ]} />
              </div>
            </div>
          </div>
        </Sectiune>

        <Sectiune eticheta="SIGURANTA" titlu={<>Sisteme de siguranta <span className="text-curge">performante si redundante</span></>}>
          <div className="apare"><Puls /></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {REDUNDANTA.map((r, i) => (
              <div key={r.daca} className="apare" style={{ transitionDelay: `${(i % 3) * 80}ms` }}>
                <div className="ridica-hover h-full">
                  <div className="trepte h-full bg-panou p-5">
                    <div className="flex items-center gap-3">
                      <span className="hexagon grid h-11 w-12 shrink-0 place-items-center bg-accent/15 text-accent"><Iconita nume={r.icon} className="h-5 w-5" /></span>
                      <span className="pixel text-[11px] text-estompat">DACA...</span>
                    </div>
                    <h3 className="mt-3 font-bold">{r.daca}</h3>
                    <p className="mt-1 flex gap-2 text-[15px] leading-relaxed text-estompat"><span className="font-bold text-ok">→</span>{r.atunci}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Sectiune>

        <Sectiune id="pentru-cine" eticheta="PENTRU CINE" titlu="O singura casa, adaptata fiecarei persoane">
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="apare apare-stanga">
              <div className="taiat h-full bg-panou">
                <div className="relative overflow-hidden bg-secundar/15 px-6 pb-5 pt-6">
                  <span className="pixel text-[11px] text-secundar">COLOANA 1</span>
                  <h3 className="mt-1 text-2xl font-bold tracking-[-0.02em]">Pentru toti locatarii</h3>
                  <p className="mt-1 text-[15px] text-estompat">Tot ce gasiti in aplicatie, pe ecran si pe telefon.</p>
                  <div aria-hidden className="absolute -right-3 -top-3 flex gap-2 opacity-80">
                    {(['bec', 'ventilator', 'nota'] as NumeIconita[]).map((n, i) => (
                      <span key={n} className="hexagon plutire grid h-12 w-14 place-items-center bg-secundar text-white" style={{ animationDelay: `${i * 0.5}s`, marginTop: i * 14 }}><Iconita nume={n} className="h-5 w-5" /></span>
                    ))}
                  </div>
                </div>
                <Trepte />
                <div className="px-6 pb-6 pt-3">
                  <Lista ton="secundar" elemente={[
                    { icon: 'bec', text: <><b>Controlul luminilor</b> pe camere, cu protectie la aprinderi prea dese.</> },
                    { icon: 'ventilator', text: <><b>Ventilatie</b> manuala sau automata, pornita singura la gaz sau CO.</> },
                    { icon: 'nota', text: <><b>Divertisment</b>: radio si muzica direct pe ecranul casei.</> },
                    { icon: 'usa', text: <><b>Usa si soneria</b>: vedeti cine suna si deschideti de la distanta.</> },
                    { icon: 'calendar', text: <><b>Remindere</b> create de pe telefon, afisate ca un calendar pe ore.</> },
                    { icon: 'chat', text: <><b>Chat si mesaje rapide</b> intre membrii familiei.</> },
                    { icon: 'grafic', text: <><b>Grafice</b> pentru temperatura, umiditate, gaz, CO si aer.</> },
                    { icon: 'ureche', text: <><b>Comenzi vocale optionale</b> de pe telefon, recunoscute offline pe Pi (Vosk): „aprinde lumina”, „sunt bine”, „ajutor”; usa si gazul nu se comanda cu vocea.</> },
                  ]} />
                </div>
              </div>
            </div>
            <div className="apare apare-dreapta">
              <div className="taiat h-full bg-panou ring-2 ring-inset ring-primar/40">
                <div className="relative overflow-hidden bg-primar/15 px-6 pb-5 pt-6">
                  <span className="pixel text-[11px] text-primar">COLOANA 2</span>
                  <h3 className="mt-1 text-2xl font-bold tracking-[-0.02em]">Pentru persoanele cu dizabilitati</h3>
                  <p className="mt-1 text-[15px] text-estompat">Un sistem dedicat, care invata rutina fiecaruia din senzori.</p>
                  <div aria-hidden className="absolute -right-3 -top-3 flex gap-2 opacity-80">
                    {(['acces', 'rutina', 'aparinator'] as NumeIconita[]).map((n, i) => (
                      <span key={n} className="hexagon plutire grid h-12 w-14 place-items-center bg-primar text-white" style={{ animationDelay: `${i * 0.5}s`, marginTop: i * 14 }}><Iconita nume={n} className="h-5 w-5" /></span>
                    ))}
                  </div>
                </div>
                <Trepte />
                <div className="px-6 pb-6 pt-3">
                  <Lista elemente={[
                    { icon: 'rutina', text: <><b>Rutina invatata</b>: casa invata din senzori cand se trezeste fiecare, cat sta in baie, cand iese, si observa abaterile.</> },
                    { icon: 'cadere', text: <><b>Praguri personale</b>: pentru mobilitate redusa, 15 minute fara miscare in baie inseamna urgenta; pentru astm, pragul de gaz e mai mic.</> },
                    { icon: 'casa', text: <><b>Modul de asistenta</b> porneste singur cand persoana ramasa singura acasa are nevoie de el: o dizabilitate care incurca telefonul sau cartela, <b>de la 65 de ani</b> (indiferent de alte afectiuni) sau alegerea administratorului. Meniu simplu, text mare, doar valorile de baza.</> },
                    { icon: 'ureche', text: <><b>Alerte pe mai multe simturi</b>: lumini care clipesc pentru deficiente de auz, contrast mare pentru vederea slaba.</> },
                    { icon: 'ochi', text: <><b>Accesibilitate</b>: text marit, contrast, spatiere pentru dislexie, <b>mod calm</b>, <b>anti-tremor</b>, <b>scanare cu un singur buton</b>, citire cu voce, folosire cu o singura mana (stanga sau dreapta).</> },
                    { icon: 'aparinator', text: <><b>Ghid adaptat</b>: pentru dementa — repere (cine sunt, ziua mea, „Sunt bine”); pentru autism sau persoane care nu vorbesc — doar „Spune”, un panou de fraze scurte rostite de ecran; combinatiile primesc sectiunile ambelor. Nimeni nu vede ce nu e pentru el.</> },
                    { icon: 'inima', text: <><b>„Sunt bine” zilnic</b>: cine locuieste singur confirma pana la o ora aleasa; altfel familia e anuntata.</> },
                    { icon: 'aparinator', text: <><b>Familia este anuntata</b> automat daca o urgenta nu e confirmata.</> },
                  ]} />
                </div>
              </div>
            </div>
          </div>
        </Sectiune>

        <Sectiune id="praguri" eticheta="PRAGURI" titlu="Cand se declanseaza o alarma, pentru fiecare persoana">
          <p className="apare max-w-3xl leading-relaxed text-estompat">
            Fiecare senzor are un prag de baza, valabil pentru oricine. Cand in casa e o persoana cu o dizabilitate, pragurile se strang:
            durata de inactivitate devine mai scurta, iar pragul de gaz mai mic. Daca in aceeasi camera sau casa sunt mai multi oameni,
            ori o persoana are mai multe afectiuni, castiga <b className="text-scris">regula cea mai stricta</b>.
            Fiecare alarma se declanseaza abia dupa 3 citiri consecutive, ca un senzor care da gres o data sa nu sperie casa.
          </p>

          <h3 className="apare mt-8 flex items-center gap-2 text-lg font-bold"><Iconita nume="senzor" className="h-5 w-5 text-primar" />Pragurile de baza (orice locatar)</h3>
          <div className="apare mt-3 overflow-x-auto">
            <table className="trepte w-full min-w-[34rem] bg-panou text-left text-[15px]">
              <thead>
                <tr className="pixel text-[11px] text-estompat">
                  <th className="px-4 py-3 font-normal">SENZOR</th>
                  <th className="px-4 py-3 font-normal">PRAG</th>
                  <th className="px-4 py-3 font-normal">CE SE INTAMPLA</th>
                </tr>
              </thead>
              <tbody>
                {PRAGURI_BAZA.map((r) => (
                  <tr key={r.senzor} className="border-t border-scris/10">
                    <td className="px-4 py-2.5 font-semibold">{r.senzor}</td>
                    <td className="cifre px-4 py-2.5 text-primar">{r.val}</td>
                    <td className="px-4 py-2.5 text-estompat">{r.efect}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="apare mt-10 flex items-center gap-2 text-lg font-bold"><Iconita nume="persoana" className="h-5 w-5 text-secundar" />Cum se schimba pragurile pentru fiecare dizabilitate</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PRAGURI_DIZABILITATI.map((d, i) => (
              <div key={d.nume} className="apare" style={{ transitionDelay: `${(i % 3) * 80}ms` }}>
                <div className="ridica-hover h-full">
                  <div className="trepte h-full bg-panou p-5">
                    <div className="flex items-center gap-3">
                      <span className="hexagon grid h-11 w-12 shrink-0 place-items-center bg-primar/15 text-primar"><Iconita nume={d.icon} className="h-5 w-5" /></span>
                      <h4 className="font-bold leading-tight">{d.nume}</h4>
                    </div>
                    <ul className="mt-3 space-y-1.5 text-[14px] leading-snug text-estompat">
                      {d.reguli.map((r) => <li key={r} className="flex gap-2"><span className="font-bold text-primar">›</span>{r}</li>)}
                    </ul>
                    <p className="pixel mt-3 text-[11px] text-secundar">PONDERE DE RISC ×{d.pondere}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <p className="apare mt-5 max-w-3xl text-sm leading-relaxed text-estompat">
            Pragurile de gaz, CO si aer se calculeaza la nivelul intregii case (gazul se raspandeste), cu cea mai stricta marja dintre persoanele de acasa.
            Pe langa ele, casa invata rutina fiecaruia: pragurile personale se adapteaza din ultimele observatii, ramanand intre 0,5× si 1,5× fata de valorile de mai sus.
            Daca nimeni nu confirma o urgenta, dupa 2 minute alerta urca la contactul de urgenta.
          </p>
        </Sectiune>

        <footer className="apare mt-20">
          <Trepte />
          <div className="flex flex-wrap items-center gap-3 bg-primar/10 px-5 py-5 text-sm text-estompat">
            <Logo className="h-8 w-8" />
            <span><b className="text-scris">Dome</b> · {MOTO.replace('casa', 'casa')}</span>
            <span className="pixel ml-auto flex items-center gap-2 text-[11px]"><i className="h-2 w-2 animate-pulse bg-ok" />SERVIT DE PE RASPBERRY PI</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
