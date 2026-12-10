'use client';

// Prezentarea proiectului, pentru cine scaneaza codul QR de langa logo. Pagina de sine statatoare
// (components/Aplicatie.tsx nu pune bara de sus si dock-ul aici), servita tot de pe Raspberry Pi.
// Etichetele mici sunt in Silkscreen, care nu are diacritice: le scriem fara. Nu cere conectare si nu citeste nimic din casa: doar text, in aceeasi tema pixel ca interfata.
import type { ReactNode } from 'react';
import Logo from '@/components/Logo';
import { useTema } from '@/lib/tema';

function Sectiune({ id, eticheta, titlu, children }: { id?: string; eticheta: string; titlu: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-14 scroll-mt-6 sm:mt-20">
      <span className="pixel inline-flex items-center gap-2 bg-panou px-2.5 py-1 text-[11px] text-primar shadow-[var(--umbra-pastila)]">
        <i className="h-2 w-2 bg-primar" />{eticheta}
      </span>
      <h2 className="mt-3 text-[clamp(1.6rem,4.5vw,2.4rem)] font-bold leading-[1.1] tracking-[-0.02em]">{titlu}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Cutie({ titlu, children, ton = 'primar', className = '' }: { titlu: string; children: ReactNode; ton?: 'primar' | 'secundar' | 'accent' | 'atentie'; className?: string }) {
  const bara = { primar: 'bg-primar', secundar: 'bg-secundar', accent: 'bg-accent', atentie: 'bg-atentie' }[ton];
  return (
    <div className={`colt-pixel border border-scris/10 bg-panou p-5 shadow-[var(--umbra-card)] ${className}`}>
      <i className={`mb-3 block h-1.5 w-8 ${bara}`} />
      <h3 className="text-lg font-bold leading-tight">{titlu}</h3>
      <div className="mt-2 text-[15px] leading-relaxed text-estompat">{children}</div>
    </div>
  );
}

function Lista({ elemente, ton = 'bg-primar' }: { elemente: ReactNode[]; ton?: string }) {
  return (
    <ul className="space-y-2.5">
      {elemente.map((e, i) => (
        <li key={i} className="flex gap-3 text-[15px] leading-relaxed">
          <i className={`mt-[0.55em] h-2 w-2 shrink-0 ${ton}`} />
          <span>{e}</span>
        </li>
      ))}
    </ul>
  );
}

const ARHITECTURA = [
  { nume: 'Senzori', rol: 'gaz, CO, fum, temperatură, umiditate, mișcare, uși, camere la uși', ton: 'bg-secundar' },
  { nume: 'Arduino', rol: 'reflexul: alarmele de gaz și CO pornesc direct din placă', ton: 'bg-atentie' },
  { nume: 'Raspberry Pi', rol: 'creierul: recunoaștere, profiluri de risc, rutine, jurnal', ton: 'bg-primar' },
  { nume: 'Display + telefon', rol: 'ecranul din casă și aplicația, prin VPN criptat', ton: 'bg-ok' },
];

const REDUNDANTA: [string, string][] = [
  ['Cade Raspberry Pi-ul', 'Arduino continuă singur: alarma de gaz și CO, ventilatorul și buzzerul merg mai departe.'],
  ['Se ia curentul', 'Trecem pe baterie, ecranul intră în standby, senzorii vitali rămân activi; pauza se scrie în jurnal.'],
  ['Se strică un senzor', 'Camera devine gri, nu verde, și apare o alertă: sistemul nu tace niciodată.'],
  ['Cade internetul', 'Totul rulează local, în casă. Nimic nu depinde de cloud.'],
  ['Lipsește stick-ul cu cheia', 'Datele personale rămân criptate, dar alarmele, SOS-ul, luminile și ușa merg în continuare.'],
  ['Nimeni nu confirmă o urgență', 'După 2 minute alerta urcă la contactul de urgență.'],
];

export default function Prezentare() {
  const { intunecat, setTema } = useTema();
  return (
    <div className="fundal-veghe min-h-dvh select-text text-scris">
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-5 sm:px-6">
        {/* bara de sus a prezentarii: logo + schimbarea temei */}
        <header className="colt-pixel flex items-center gap-3 border border-scris/10 bg-panou/90 p-2 pr-3 shadow-[var(--umbra-card)]">
          <Logo className="h-10 w-10" />
          <span className="titlu text-xl font-bold tracking-[-0.03em]">Veghe</span>
          <span className="pixel ml-1 hidden text-[11px] text-estompat sm:inline">CASA INTELIGENTA SIGURA</span>
          <button
            type="button" onClick={() => setTema(intunecat ? 'luminoasa' : 'intunecata')}
            className="pixel ml-auto min-h-10 px-3 text-[11px] text-estompat ring-1 ring-scris/15 active:scale-95"
          >
            {intunecat ? 'TEMA DESCHISA' : 'TEMA INCHISA'}
          </button>
        </header>

        {/* deschiderea */}
        <section className="mt-12 sm:mt-16">
          <span className="pixel text-[12px] tracking-[0.12em] text-primar">PREZENTAREA PROIECTULUI</span>
          <h1 className="mt-3 max-w-3xl text-[clamp(2.2rem,7vw,4.2rem)] font-bold leading-[1.02] tracking-[-0.035em]">
            Casa care știe cine locuiește în ea și ce o pune în pericol pe <span className="text-primar">fiecare persoană</span>.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-estompat">
            Veghe urmărește senzorii din fiecare cameră, recunoaște locatarii și aplică pentru fiecare
            propriul profil de risc. Datele rămân în casă, criptate, iar casa poate fi controlată în siguranță de oriunde.
          </p>
          <div className="mt-7 flex flex-wrap gap-2">
            {['FARA CLOUD', 'FARA ABONAMENT', 'CRIPTAT CAP-COADA', 'PROFIL PE PERSOANA', 'MERGE SI FARA CURENT'].map((t) => (
              <span key={t} className="pixel bg-panou px-3 py-1.5 text-[11px] text-scris shadow-[var(--umbra-pastila)]">{t}</span>
            ))}
          </div>
        </section>

        <Sectiune eticheta="CUM E GANDIT" titlu="Patru niveluri, fiecare cu treaba lui">
          <div className="grid gap-3 sm:grid-cols-4">
            {ARHITECTURA.map((n, i) => (
              <div key={n.nume} className="relative">
                <div className="colt-pixel h-full border border-scris/10 bg-panou p-4 shadow-[var(--umbra-card)]">
                  <span className="pixel text-[11px] text-estompat">NIVEL {i + 1}</span>
                  <div className="mt-2 flex items-center gap-2"><i className={`h-3 w-3 ${n.ton}`} /><b className="text-lg">{n.nume}</b></div>
                  <p className="mt-2 text-sm leading-relaxed text-estompat">{n.rol}</p>
                </div>
                {i < ARHITECTURA.length - 1 && (
                  <span aria-hidden className="pixel absolute -bottom-3 left-1/2 z-10 -translate-x-1/2 text-primar sm:-right-3 sm:bottom-auto sm:left-auto sm:top-1/2 sm:-translate-y-1/2 sm:translate-x-0">
                    <span className="sm:hidden">▼</span><span className="hidden sm:inline">▶</span>
                  </span>
                )}
              </div>
            ))}
          </div>
          <p className="mt-6 max-w-3xl leading-relaxed text-estompat">
            Fiecare regulă încălcată (prea mult timp în baie, gaz peste prag, temperatură periculoasă) dă puncte,
            înmulțite cu vulnerabilitatea persoanei din cameră. Din scor rezultă nivelul: <b className="text-scris">info</b>,
            {' '}<b className="text-atentie-scris">atenție</b> sau <b className="text-accent">urgență</b>.
          </p>
        </Sectiune>

        <Sectiune eticheta="CE FACE" titlu="Ce face sistemul, mai exact">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Cutie titlu="Vede pericolul înainte">Gaz, monoxid de carbon, fum, temperatură și umiditate în fiecare cameră, cu grafice în timp real și alarme locale.</Cutie>
            <Cutie titlu="Știe cine e în cameră" ton="secundar">Camerele de la uși și senzorii de ușă recunosc cine intră și cine iese din fiecare cameră. Fața nu se salvează: doar o amprentă numerică, criptată.</Cutie>
            <Cutie titlu="Detectează căderile" ton="accent">Prea mult timp fără mișcare în baie sau pe hol, pentru o persoană vulnerabilă, devine urgență: buzzer, lumini, telefon.</Cutie>
            <Cutie titlu="Ușa inteligentă" ton="atentie">Soneria arată cine e la ușă; locatarii intră cu fața, cartela, PIN-ul sau amprenta de pe telefon.</Cutie>
            <Cutie titlu="Remindere și rutine" ton="secundar">Medicamentele și activitățile se programează de pe telefon și apar pe ecranul casei sub formă de calendar, pe ore.</Cutie>
            <Cutie titlu="SOS dintr-o atingere" ton="accent">Un buton SOS mare pe ecran și pe telefon, cu mesaje rapide către familie și contactul de urgență.</Cutie>
          </div>
        </Sectiune>

        <Sectiune eticheta="BENEFICII" titlu="De ce contează">
          <div className="grid gap-3 sm:grid-cols-3">
            <Cutie titlu="Ajutor mai repede">O oră petrecută pe podea după o cădere crește mult riscul de complicații. Veghe anunță familia în câteva minute, nu după ore.</Cutie>
            <Cutie titlu="Independență" ton="secundar">Vârstnicii și persoanele cu dizabilități pot locui singuri mai mult timp, fără să poarte un buton de panică pe care trebuie să și-l amintească.</Cutie>
            <Cutie titlu="Liniște pentru familie" ton="atentie">Familia vede starea casei de oriunde, fără să vadă diagnostice sau imagini: doar „totul e în regulă” sau „alertă în baie”.</Cutie>
          </div>
        </Sectiune>

        <Sectiune eticheta="SECURITATE" titlu="Securitate crescută și acces de oriunde din lume">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="colt-pixel border border-scris/10 bg-panou p-5 shadow-[var(--umbra-card)]">
              <h3 className="text-lg font-bold">Datele stau acasă, criptate</h3>
              <div className="mt-4">
                <Lista elemente={[
                  <>Toate datele personale sunt criptate cu <b>AES-256-GCM</b> pe Raspberry Pi.</>,
                  <>Cheia de citire stă pe un <b>stick USB</b>: fără el, nimeni nu poate citi datele, nici măcar serverul.</>,
                  <>Nu păstrăm poze cu fețe, doar amprente numerice, criptate.</>,
                  <>Fiecare acces intră într-un <b>jurnal cu lanț de hash-uri</b>: o modificare se observă imediat.</>,
                  <>Roluri separate: administrator, locatar, vizitator. Vizitatorul nu vede date medicale.</>,
                ]} />
              </div>
            </div>
            <div className="colt-pixel border border-scris/10 bg-panou p-5 shadow-[var(--umbra-card)]">
              <h3 className="text-lg font-bold">Controlul casei, de oriunde</h3>
              <div className="mt-4">
                <Lista ton="bg-secundar" elemente={[
                  <>Telefonul se conectează printr-un <b>VPN criptat</b> (Tailscale), cu <b>zero porturi deschise</b> spre internet.</>,
                  <>Lumini, ventilație, ușă, remindere și SOS, din orice țară, ca de pe ecranul din casă.</>,
                  <>Administrarea de la distanță cere o <b>cheie de acces generată pe ecranul casei</b> și se închide singură după 15 minute.</>,
                  <>Încercările repetate greșite blochează accesul, iar paza semnalează orice cerere suspectă.</>,
                  <>Notificările spun „Alertă în baie”, niciodată diagnosticul.</>,
                ]} />
              </div>
            </div>
          </div>
        </Sectiune>

        <Sectiune eticheta="SIGURANTA" titlu="Sisteme de siguranță performante și redundante">
          <div className="colt-pixel overflow-hidden border border-scris/10 bg-panou shadow-[var(--umbra-card)]">
            <div className="pixel grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 bg-primar px-5 py-2.5 text-[11px] text-pe-primar">
              <span>CE SE INTAMPLA DACA...</span><span>CE FACE VEGHE</span>
            </div>
            {REDUNDANTA.map(([c, r]) => (
              <div key={c} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 border-t border-scris/10 px-5 py-3.5 text-[15px] leading-relaxed">
                <b>{c}</b><span className="text-estompat">{r}</span>
              </div>
            ))}
          </div>
        </Sectiune>

        <Sectiune id="pentru-cine" eticheta="PENTRU CINE" titlu="O singură casă, adaptată fiecărei persoane">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="colt-pixel border border-scris/10 bg-panou p-6 shadow-[var(--umbra-card)]">
              <span className="pixel text-[11px] text-secundar">COLOANA 1</span>
              <h3 className="mt-1 text-2xl font-bold tracking-[-0.02em]">Pentru toți locatarii</h3>
              <p className="mt-2 text-[15px] text-estompat">Tot ce găsiți în aplicație, pe ecranul din casă și pe telefon:</p>
              <div className="mt-5">
                <Lista ton="bg-secundar" elemente={[
                  <><b>Controlul luminilor</b> pe camere, cu protecție la aprinderi repetate prea dese.</>,
                  <><b>Ventilație</b> manuală sau automată, pornită singură la gaz sau CO.</>,
                  <><b>Divertisment</b>: radio și muzică direct pe ecranul casei.</>,
                  <><b>Ușa și soneria</b>: vedeți cine sună și deschideți de la distanță.</>,
                  <><b>Remindere</b> create de pe telefon, afișate ca un calendar pe ore.</>,
                  <><b>Chat și mesaje rapide</b> între membrii familiei.</>,
                  <><b>Grafice</b> pentru temperatură, umiditate, gaz, CO și calitatea aerului.</>,
                ]} />
              </div>
            </div>
            <div className="colt-pixel border-2 border-primar/50 bg-panou p-6 shadow-[var(--umbra-card)]">
              <span className="pixel text-[11px] text-primar">COLOANA 2</span>
              <h3 className="mt-1 text-2xl font-bold tracking-[-0.02em]">Pentru persoanele cu dizabilități</h3>
              <p className="mt-2 text-[15px] text-estompat">Un sistem dedicat, care învață rutina fiecăruia din senzori:</p>
              <div className="mt-5">
                <Lista elemente={[
                  <><b>Rutina învățată</b>: casa învață din senzori când se trezește fiecare, cât stă în baie, când iese din casă, și observă abaterile.</>,
                  <><b>Praguri personale</b>: pentru mobilitate redusă, 15 minute fără mișcare în baie înseamnă urgență; pentru astm, pragul de gaz e mai mic.</>,
                  <><b>Modul de asistență</b> pornește singur când în casă rămân doar persoane cu dizabilități: meniu simplificat, text mare, doar ce contează.</>,
                  <><b>Alerte pe mai multe simțuri</b>: lumini care clipesc pentru deficiențe de auz, contrast mare pentru vederea slabă.</>,
                  <><b>Accesibilitate</b>: font ușor de citit, mărirea textului, butoane mari, fără animații.</>,
                  <><b>Familia este anunțată</b> automat dacă o urgență nu e confirmată.</>,
                ]} />
              </div>
            </div>
          </div>
        </Sectiune>

        <footer className="mt-16 flex flex-wrap items-center gap-3 border-t border-scris/10 pt-6 text-sm text-estompat">
          <Logo className="h-7 w-7" />
          <span><b className="text-scris">Veghe</b> · casă inteligentă sigură și privată</span>
          <span className="pixel ml-auto text-[11px]">SERVIT DE PE RASPBERRY PI</span>
        </footer>
      </div>
    </div>
  );
}
