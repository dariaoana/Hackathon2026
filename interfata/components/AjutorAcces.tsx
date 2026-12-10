'use client';

// Ajutoare pentru miscare: anti-tremor (apasare lunga) si scanare (un singur buton / pedala / Space).
// Raman pornite doar cat timp optiunea e bifata in Accesibilitate; nu schimba restul aplicatiei.
import { useEffect, useRef, useState } from 'react';
import { useTema } from '@/lib/tema';

const TINE_MS = 450;          // cat trebuie tinut apasat un buton (anti-tremor)
const PAS_SCANARE_MS = 1600;  // cat sta evidentierea pe un element
const INTERACTIV = 'button:not([disabled]), a[href], [role=radio], [role=switch], [role=tab], input:not([type=hidden]):not([disabled]), select, textarea';
// SOS-ul si butoanele marcate data-fara-tremor raman cu o singura atingere: in urgenta nu pierdem secunde
const EXCEPTIE_TREMOR = '[data-fara-tremor], input, textarea, select';

function vizibil(el: Element) {
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < window.innerHeight;
}

/** Elementele pe care le poate alege scanarea: cele din fereastra deschisa (daca exista), altfel din pagina. */
function candidati(): HTMLElement[] {
  const ferestre = document.querySelectorAll('[role=dialog]');
  const radacina: ParentNode = ferestre.length ? ferestre[ferestre.length - 1] : document;
  return Array.from(radacina.querySelectorAll<HTMLElement>(INTERACTIV))
    .filter((e) => !e.closest('[data-fara-scanare]') && vizibil(e));
}

function Tremor() {
  const [sfat, setSfat] = useState(false);
  const jos = useRef<{ el: Element; t: number } | null>(null);
  useEffect(() => {
    const pornit = (e: PointerEvent) => {
      const el = (e.target as Element).closest('button, a[href], [role=radio], [role=switch], [role=tab]');
      jos.current = el ? { el, t: Date.now() } : null;
    };
    const click = (e: MouseEvent) => {
      if (e.detail === 0) return;                      // tastatura / scanare: deja intentionat
      const el = (e.target as Element).closest('button, a[href], [role=radio], [role=switch], [role=tab]');
      if (!el || el.closest(EXCEPTIE_TREMOR)) return;
      const j = jos.current;
      if (j && j.el === el && Date.now() - j.t >= TINE_MS) return;
      e.stopPropagation();
      e.preventDefault();
      setSfat(true);
    };
    window.addEventListener('pointerdown', pornit, { capture: true, passive: true });
    window.addEventListener('click', click, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', pornit, { capture: true });
      window.removeEventListener('click', click, { capture: true });
    };
  }, []);
  useEffect(() => {
    if (!sfat) return;
    const t = setTimeout(() => setSfat(false), 1800);
    return () => clearTimeout(t);
  }, [sfat]);
  if (!sfat) return null;
  return (
    <div role="status" data-fara-scanare className="pointer-events-none fixed inset-x-3 bottom-28 z-[70] mx-auto w-fit max-w-full rounded-full bg-scris px-5 py-3 text-center text-base font-semibold text-fond shadow-lg">
      Tine apasat butonul
    </div>
  );
}

function Scanare() {
  const [i, setI] = useState(0);
  const lista = useRef<HTMLElement[]>([]);
  const curent = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const pas = () => {
      lista.current = candidati();
      setI((x) => (lista.current.length ? (x + 1) % lista.current.length : 0));
    };
    lista.current = candidati();
    const t = setInterval(pas, PAS_SCANARE_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    curent.current?.removeAttribute('data-scanat');
    const el = lista.current[i] ?? null;
    curent.current = el;
    if (el) {
      el.setAttribute('data-scanat', '');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return () => el?.removeAttribute('data-scanat');
  }, [i]);

  const alege = () => {
    const el = curent.current;
    if (el && document.contains(el)) el.click();
  };
  useEffect(() => {
    const tasta = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      if ((e.target as Element)?.closest('input, textarea, select')) return;
      e.preventDefault();
      alege();
    };
    window.addEventListener('keydown', tasta);
    return () => window.removeEventListener('keydown', tasta);
  }, []);

  return (
    <button type="button" data-fara-scanare data-fara-tremor onClick={alege}
      className="fixed inset-x-4 bottom-4 z-[70] mx-auto min-h-20 max-w-md rounded-3xl bg-primar text-3xl font-bold text-pe-primar shadow-[0_6px_0_0_color-mix(in_srgb,var(--c-primar)_55%,#000)] active:translate-y-1">
      ALEGE
    </button>
  );
}

export default function AjutorAcces() {
  const { acces } = useTema();
  return (
    <>
      {acces.tremor && <Tremor />}
      {acces.scanare && <Scanare />}
    </>
  );
}
