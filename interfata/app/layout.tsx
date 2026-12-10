import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible, Geist_Mono, Inter_Tight } from 'next/font/google';
import Aplicatie from '@/components/Aplicatie';
import { SCRIPT_KIOSK, SCRIPT_PORNIT, SCRIPT_TEMA } from '@/lib/kiosk';
import './globals.css';

// Inter Tight: titluri stranse, greutate medie (stilul Paymark). Next il pune in out/: merge si fara internet
const interTight = Inter_Tight({ variable: '--font-text', subsets: ['latin', 'latin-ext'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

// font gandit pentru vederea slaba (litere usor de deosebit); optiunea "Font usor de citit"
const lizibil = Atkinson_Hyperlegible({ variable: '--font-lizibil', subsets: ['latin', 'latin-ext'], weight: ['400', '700'], preload: false });

export const metadata: Metadata = {
  title: { default: 'Casa Sigura', template: '%s | Casa Sigura' },
  description: 'Panoul casei: starea camerelor, alerte, remindere, sonerie',
  // fara oferta Google Translate: bara ei acoperea butoanele SOS / Deblocheaza
  other: { google: 'notranslate' },
};

export const viewport: Viewport = {
  themeColor: '#f7f3ea',   // il schimba lib/tema.tsx cand tema e intunecata
  // ecranul de 7" (800x480) ruleaza in kiosk; blocam zoom-ul accidental
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" translate="no" suppressHydrationWarning className={`${interTight.variable} ${geistMono.variable} ${lizibil.variable} h-full antialiased`}>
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
