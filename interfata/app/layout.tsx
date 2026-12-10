import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible, Doto, Geist_Mono, Manrope } from 'next/font/google';
import Aplicatie from '@/components/Aplicatie';
import { SCRIPT_KIOSK, SCRIPT_PORNIT, SCRIPT_TEMA } from '@/lib/kiosk';
import './globals.css';

// Tema Lumen: Manrope pentru text, Doto (puncte, ca un afisaj LED) pentru cifre: ora, temperaturi,
// valorile senzorilor. Next le pune in out/: merg si fara internet pe Pi.
const manrope = Manrope({ variable: '--font-text', subsets: ['latin', 'latin-ext'] });
const doto = Doto({ variable: '--font-doto', subsets: ['latin'], axes: ['ROND'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

// font gandit pentru vederea slaba (litere usor de deosebit); optiunea "Font usor de citit"
const lizibil = Atkinson_Hyperlegible({ variable: '--font-lizibil', subsets: ['latin', 'latin-ext'], weight: ['400', '700'], preload: false });

export const metadata: Metadata = {
  title: { default: 'Veghe', template: '%s | Veghe' },
  description: 'Veghe, panoul casei: starea camerelor, alerte, remindere, sonerie',
  // fara oferta Google Translate: bara ei acoperea butoanele SOS / Deblocheaza
  other: { google: 'notranslate' },
};

export const viewport: Viewport = {
  themeColor: '#0b0e0d',   // il schimba lib/tema.tsx cand tema e intunecata
  // ecranul de 7" (800x480) ruleaza in kiosk; blocam zoom-ul accidental
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" translate="no" suppressHydrationWarning className={`${manrope.variable} ${doto.variable} ${geistMono.variable} ${lizibil.variable} h-full antialiased`}>
      <head>
        {/* inainte de prima afisare: tema, luminozitatea, modul kiosk, ecranul de pornire */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA + SCRIPT_KIOSK + SCRIPT_PORNIT }} />
      </head>
      <body className="min-h-full select-none font-sans text-scris">
        <Aplicatie>{children}</Aplicatie>
      </body>
    </html>
  );
}
