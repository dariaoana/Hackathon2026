'use client';

// Prezentarea proiectului, pentru cine scaneaza codul QR de langa logo. Pagina de sine statatoare
// (components/Aplicatie.tsx nu pune bara de sus si dock-ul aici), servita tot de pe Raspberry Pi.
// Nu cere conectare si nu citeste nimic din casa: doar text si ilustratii, in tema pixel a interfetei.
// Ilustratiile SVG: ./ilustratii.tsx; animatiile si formele (trepte, hexagon, romb): ./prezentare.css.
// Etichetele mici sunt in Silkscreen, care nu are diacritice: le scriem fara.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Logo from '@/components/Logo';
import { useTema } from '@/lib/tema';
import { CasaErou, Flux, Iconita, Puls, ScutOrbita, Trepte, type NumeIconita } from './ilustratii';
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
  { daca: 'Cade Raspberry Pi-ul', atunci: 'Arduino continuă singur: alarma de gaz și CO, ventilatorul și buzzerul merg mai departe.', icon: 'placa' },
  { daca: 'Se ia curentul', atunci: 'Trecem pe baterie, ecranul intră în standby, senzorii vitali rămân activi; pauza se scrie în jurnal.', icon: 'baterie' },
  { daca: 'Se strică un senzor', atunci: 'Camera devine gri, nu verde, și apare o alertă: sistemul nu tace niciodată.', icon: 'senzor' },
  { daca: 'Cade internetul', atunci: 'Totul rulează local, în casă. Nimic nu depinde de cloud.', icon: 'glob' },
  { daca: 'Lipsește stick-ul cu cheia', atunci: 'Datele personale rămân criptate, dar alarmele, SOS-ul, luminile și ușa merg în continuare.', icon: 'cheie' },
  { daca: 'Nimeni nu confirmă o urgență', atunci: 'După 2 minute alerta urcă la contactul de urgență.', icon: 'sos' },
];

const BANDOU = ['FARA CLOUD', 'FARA ABONAMENT', 'CRIPTAT AES-256', 'PROFIL PE PERSOANA', 'MERGE SI FARA CURENT', 'ZERO PORTURI DESCHISE', 'RECUNOASTERE FACIALA LOCALA'];

export default function Prezentare() {
  const { intunecat, setTema } = useTema();
  useApare();
  return (
    <div className="prez fundal-veghe relative min-h-dvh select-text overflow-x-clip text-scris">
      {/* pixelii care urca incet prin fundal */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        {[6, 18, 31, 47, 58, 72, 84, 93].map((x, i) => (
          <i key={x} className="pixel-zbor" style={{ left: `${x}%`, animationDuration: `${14 + (i % 4) * 5}s`, animationDelay: `${i * 1.7}s`, opacity: 0.4, background: i % 2 ? 'var(--c-secundar)' : undefined }} />
        ))}
      </div>

      <div className="relative mx-auto max-w-5xl px-4 pb-16 pt-5 sm:px-6">
        <header className="trepte flex items-center gap-3 bg-panou/90 p-2.5 pr-3">
          <Logo className="h-10 w-10" animat />
          <span className="titlu text-xl font-bold tracking-[-0.03em]">Veghe</span>
          <span className="pixel ml-1 hidden text-[11px] text-estompat sm:inline">CASA INTELIGENTA SIGURA</span>
          <button type="button" onClick={() => setTema(intunecat ? 'luminoasa' : 'intunecata')} aria-label="Schimba tema"
            className="pixel ml-auto flex min-h-10 items-center gap-2 px-3 text-[11px] text-estompat ring-1 ring-scris/15 active:scale-95">
            <span className={`romb h-3 w-3 ${intunecat ? 'bg-atentie' : 'bg-primar'}`} />{intunecat ? 'TEMA DESCHISA' : 'TEMA INCHISA'}
          </button>
        </header>

        {/* deschiderea: text + casa animata */}
        <section className="mt-10 grid items-center gap-8 sm:mt-14 md:grid-cols-[1.1fr_1fr]">
          <div className="apare apare-stanga">
            <span className="pixel text-[12px] tracking-[0.12em] text-primar">&gt; PREZENTAREA PROIECTULUI</span>
            <h1 className="mt-3 text-[clamp(2.2rem,6.4vw,4rem)] font-bold leading-[1.02] tracking-[-0.035em]">
              Casa care știe cine locuiește în ea și ce o pune în pericol pe <span className="text-curge">fiecare persoană</span><span className="cursor" aria-hidden />
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-estompat">
              Veghe urmărește senzorii din fiecare cameră, recunoaște locatarii și aplică pentru fiecare propriul
              profil de risc. Datele rămân în casă, criptate, iar casa poate fi controlată în siguranță de oriunde.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href="#pentru-cine" className="trepte pixel bg-primar px-5 py-3 text-[12px] text-pe-primar transition-transform active:scale-95">PENTRU CINE E</a>
              <a href="#securitate" className="trepte pixel bg-panou px-5 py-3 text-[12px] text-scris transition-transform active:scale-95">CUM PROTEJEAZA</a>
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
            { n: 4, s: '', t: 'niveluri de protecție', ton: 'primar' as Ton },
            { n: 0, s: '', t: 'porturi deschise spre internet', ton: 'secundar' as Ton },
            { n: 100, s: '%', t: 'din date rămân în casă', ton: 'ok' as Ton },
            { n: 2, s: ' min', t: 'până urgența ajunge la familie', ton: 'accent' as Ton },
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
              { ton: 'ok' as Ton, t: 'Info', d: 'Totul e în regulă sau o abatere mică, doar notată.' },
              { ton: 'atentie' as Ton, t: 'Atenție', d: 'Ceva iese din rutina persoanei: ecran și buzzer scurt.' },
              { ton: 'accent' as Ton, t: 'Urgență', d: 'Pericol: buzzer, lumini, telefon, apoi contactul de urgență.' },
            ].map((n, i) => (
              <div key={n.t} className="apare flex items-start gap-3" style={{ transitionDelay: `${i * 100}ms` }}>
                <span className={`hexagon mt-0.5 h-8 w-9 shrink-0 ${TON[n.ton].fond}`} />
                <p className="text-[15px] leading-relaxed text-estompat"><b className={TON[n.ton].text}>{n.t}.</b> {n.d}</p>
              </div>
            ))}
          </div>
          <p className="apare mt-5 max-w-3xl leading-relaxed text-estompat">
            Fiecare regulă încălcată (prea mult timp în baie, gaz peste prag, temperatură periculoasă) dă puncte,
            înmulțite cu vulnerabilitatea persoanei din cameră. Din scor rezultă nivelul alertei.
          </p>
        </Sectiune>

        <Sectiune eticheta="CE FACE" titlu="Ce face sistemul, mai exact">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Cutie icon="flacara" titlu="Vede pericolul înainte" ton="accent">Gaz, monoxid de carbon, fum, temperatură și umiditate în fiecare cameră, cu grafice în timp real și alarme locale.</Cutie>
            <Cutie icon="fata" titlu="Știe cine e în cameră" ton="secundar" intarziere={80}>Camerele de la uși și senzorii de ușă recunosc cine intră și cine iese din fiecare cameră. Fața nu se salvează: doar o amprentă numerică, criptată.</Cutie>
            <Cutie icon="cadere" titlu="Detectează căderile" ton="primar" intarziere={160}>Prea mult timp fără mișcare în baie sau pe hol, pentru o persoană vulnerabilă, devine urgență: buzzer, lumini, telefon.</Cutie>
            <Cutie icon="usa" titlu="Ușa inteligentă" ton="atentie">Soneria arată cine e la ușă; locatarii intră cu fața, cartela, PIN-ul sau amprenta de pe telefon.</Cutie>
            <Cutie icon="calendar" titlu="Remindere și rutine" ton="secundar" intarziere={80}>Medicamentele și activitățile se programează de pe telefon, cu sau fără alarmă, și apar pe ecranul casei ca un calendar pe ore.</Cutie>
            <Cutie icon="sos" titlu="SOS dintr-o atingere" ton="accent" intarziere={160}>Un buton SOS mare pe ecran și pe telefon, cu mesaje rapide către familie și contactul de urgență.</Cutie>
          </div>
        </Sectiune>

        <Sectiune eticheta="BENEFICII" titlu="De ce contează">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { icon: 'ceas' as NumeIconita, t: 'Ajutor mai repede', d: 'O oră petrecută pe podea după o cădere crește mult riscul de complicații. Veghe anunță familia în câteva minute, nu după ore.', ton: 'accent' as Ton },
              { icon: 'persoana' as NumeIconita, t: 'Independență', d: 'Vârstnicii și persoanele cu dizabilități pot locui singuri mai mult timp, fără un buton de panică pe care trebuie să și-l amintească.', ton: 'primar' as Ton },
              { icon: 'inima' as NumeIconita, t: 'Liniște pentru familie', d: 'Familia vede starea casei de oriunde, fără diagnostice sau imagini: doar „totul e în regulă” sau „alertă în baie”.', ton: 'secundar' as Ton },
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

        <Sectiune id="securitate" eticheta="SECURITATE" titlu="Securitate crescută și acces de oriunde din lume">
          <div className="grid items-center gap-6 lg:grid-cols-[1fr_240px_1fr]">
            <div className="apare apare-stanga taiat bg-panou p-6">
              <h3 className="flex items-center gap-2 text-lg font-bold"><Iconita nume="cheie" className="h-5 w-5 text-primar" />Datele stau acasă, criptate</h3>
              <div className="mt-4">
                <Lista elemente={[
                  { icon: 'scut', text: <>Toate datele personale sunt criptate cu <b>AES-256-GCM</b> pe Raspberry Pi.</> },
                  { icon: 'cheie', text: <>Cheia de citire stă pe un <b>stick USB</b>: fără el, nimeni nu poate citi datele.</> },
                  { icon: 'fata', text: <>Nu păstrăm poze cu fețe, doar amprente numerice, criptate.</> },
                  { icon: 'grafic', text: <>Fiecare acces intră într-un <b>jurnal cu lanț de hash-uri</b>.</> },
                  { icon: 'persoana', text: <>Roluri separate: administrator, locatar, vizitator.</> },
                ]} />
              </div>
            </div>
            <div className="apare mx-auto"><ScutOrbita /></div>
            <div className="apare apare-dreapta taiat bg-panou p-6">
              <h3 className="flex items-center gap-2 text-lg font-bold"><Iconita nume="glob" className="h-5 w-5 text-secundar" />Controlul casei, de oriunde</h3>
              <div className="mt-4">
                <Lista ton="secundar" elemente={[
                  { icon: 'telefon', text: <>Telefonul intră printr-un <b>VPN criptat</b> (Tailscale), cu <b>zero porturi deschise</b>.</> },
                  { icon: 'bec', text: <>Lumini, ventilație, ușă, remindere și SOS, din orice țară.</> },
                  { icon: 'cheie', text: <>Administrarea de la distanță cere o <b>cheie generată pe ecranul casei</b> și se închide singură după 15 minute.</> },
                  { icon: 'ochi', text: <>Încercările greșite blochează accesul; paza semnalează orice cerere suspectă.</> },
                  { icon: 'chat', text: <>Notificările spun „Alertă în baie”, niciodată diagnosticul.</> },
                ]} />
              </div>
            </div>
          </div>
        </Sectiune>

        <Sectiune eticheta="SIGURANTA" titlu={<>Sisteme de siguranță <span className="text-curge">performante și redundante</span></>}>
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

        <Sectiune id="pentru-cine" eticheta="PENTRU CINE" titlu="O singură casă, adaptată fiecărei persoane">
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="apare apare-stanga">
              <div className="taiat h-full bg-panou">
                <div className="relative overflow-hidden bg-secundar/15 px-6 pb-5 pt-6">
                  <span className="pixel text-[11px] text-secundar">COLOANA 1</span>
                  <h3 className="mt-1 text-2xl font-bold tracking-[-0.02em]">Pentru toți locatarii</h3>
                  <p className="mt-1 text-[15px] text-estompat">Tot ce găsiți în aplicație, pe ecran și pe telefon.</p>
                  <div aria-hidden className="absolute -right-3 -top-3 flex gap-2 opacity-80">
                    {(['bec', 'ventilator', 'nota'] as NumeIconita[]).map((n, i) => (
                      <span key={n} className="hexagon plutire grid h-12 w-14 place-items-center bg-secundar text-white" style={{ animationDelay: `${i * 0.5}s`, marginTop: i * 14 }}><Iconita nume={n} className="h-5 w-5" /></span>
                    ))}
                  </div>
                </div>
                <Trepte />
                <div className="px-6 pb-6 pt-3">
                  <Lista ton="secundar" elemente={[
                    { icon: 'bec', text: <><b>Controlul luminilor</b> pe camere, cu protecție la aprinderi prea dese.</> },
                    { icon: 'ventilator', text: <><b>Ventilație</b> manuală sau automată, pornită singură la gaz sau CO.</> },
                    { icon: 'nota', text: <><b>Divertisment</b>: radio și muzică direct pe ecranul casei.</> },
                    { icon: 'usa', text: <><b>Ușa și soneria</b>: vedeți cine sună și deschideți de la distanță.</> },
                    { icon: 'calendar', text: <><b>Remindere</b> create de pe telefon, afișate ca un calendar pe ore.</> },
                    { icon: 'chat', text: <><b>Chat și mesaje rapide</b> între membrii familiei.</> },
                    { icon: 'grafic', text: <><b>Grafice</b> pentru temperatură, umiditate, gaz, CO și aer.</> },
                  ]} />
                </div>
              </div>
            </div>
            <div className="apare apare-dreapta">
              <div className="taiat h-full bg-panou ring-2 ring-inset ring-primar/40">
                <div className="relative overflow-hidden bg-primar/15 px-6 pb-5 pt-6">
                  <span className="pixel text-[11px] text-primar">COLOANA 2</span>
                  <h3 className="mt-1 text-2xl font-bold tracking-[-0.02em]">Pentru persoanele cu dizabilități</h3>
                  <p className="mt-1 text-[15px] text-estompat">Un sistem dedicat, care învață rutina fiecăruia din senzori.</p>
                  <div aria-hidden className="absolute -right-3 -top-3 flex gap-2 opacity-80">
                    {(['acces', 'rutina', 'aparinator'] as NumeIconita[]).map((n, i) => (
                      <span key={n} className="hexagon plutire grid h-12 w-14 place-items-center bg-primar text-white" style={{ animationDelay: `${i * 0.5}s`, marginTop: i * 14 }}><Iconita nume={n} className="h-5 w-5" /></span>
                    ))}
                  </div>
                </div>
                <Trepte />
                <div className="px-6 pb-6 pt-3">
                  <Lista elemente={[
                    { icon: 'rutina', text: <><b>Rutina învățată</b>: casa învață din senzori când se trezește fiecare, cât stă în baie, când iese, și observă abaterile.</> },
                    { icon: 'cadere', text: <><b>Praguri personale</b>: pentru mobilitate redusă, 15 minute fără mișcare în baie înseamnă urgență; pentru astm, pragul de gaz e mai mic.</> },
                    { icon: 'casa', text: <><b>Modul de asistență</b> pornește singur când în casă rămân doar persoane cu dizabilități: meniu simplu, text mare, doar valorile de bază.</> },
                    { icon: 'ureche', text: <><b>Alerte pe mai multe simțuri</b>: lumini care clipesc pentru deficiențe de auz, contrast mare pentru vederea slabă.</> },
                    { icon: 'ochi', text: <><b>Accesibilitate</b>: font ușor de citit, text mărit, butoane mari, fără animații.</> },
                    { icon: 'aparinator', text: <><b>Familia este anunțată</b> automat dacă o urgență nu e confirmată.</> },
                  ]} />
                </div>
              </div>
            </div>
          </div>
        </Sectiune>

        <footer className="apare mt-20">
          <Trepte />
          <div className="flex flex-wrap items-center gap-3 bg-primar/10 px-5 py-5 text-sm text-estompat">
            <Logo className="h-8 w-8" />
            <span><b className="text-scris">Veghe</b> · casă inteligentă sigură și privată</span>
            <span className="pixel ml-auto flex items-center gap-2 text-[11px]"><i className="h-2 w-2 animate-pulse bg-ok" />SERVIT DE PE RASPBERRY PI</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
