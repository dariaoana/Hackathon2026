import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible, Figtree, Geist_Mono, Silkscreen, Space_Grotesk } from 'next/font/google';
import Aplicatie from '@/components/Aplicatie';
import { SCRIPT_KIOSK, SCRIPT_PORNIT, SCRIPT_TEMA } from '@/lib/kiosk';
import './globals.css';

// Figtree pentru text si cifre (ora, temperaturi): modern, prietenos, putin mai ingust decat Manrope
// (mai mult loc pe display-ul de 800x480). Next pune fonturile in out/: merg si fara internet pe Pi.
const figtree = Figtree({ variable: '--font-text', subsets: ['latin', 'latin-ext'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });
// Tema pixel: titluri si cifre in Space Grotesk (geometric, cu colturi drepte), etichetele mici in
// Silkscreen (font pe grila de pixeli, desenat pentru marimi mici: 8-16 px raman clare).
const grotesk = Space_Grotesk({ variable: '--font-titlu', subsets: ['latin', 'latin-ext'], weight: ['500', '600', '700'] });
const pixel = Silkscreen({ variable: '--font-pixel', subsets: ['latin', 'latin-ext'], weight: ['400', '700'] });

// font gandit pentru vederea slaba (litere usor de deosebit); optiunea "Font usor de citit"
const lizibil = Atkinson_Hyperlegible({ variable: '--font-lizibil', subsets: ['latin', 'latin-ext'], weight: ['400', '700'], preload: false });

export const metadata: Metadata = {
  title: { default: 'Dome', template: '%s | Dome' },
  description: 'Dome, un scut pentru fiecare om din casa: starea camerelor, alerte, remindere, sonerie',
  // fara oferta Google Translate: bara ei acoperea butoanele SOS / Deblocheaza
  other: { google: 'notranslate' },
  // aplicatia pe ecranul principal al telefonului (pe iPhone: necesar pentru notificari)
  manifest: '/manifest.json',
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Dome', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  themeColor: '#140d26',   // il schimba lib/tema.tsx cand tema e intunecata
  // ecranul de 7" (800x480) ruleaza in kiosk; blocam zoom-ul accidental
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" translate="no" suppressHydrationWarning className={`${figtree.variable} ${geistMono.variable} ${grotesk.variable} ${pixel.variable} ${lizibil.variable} h-full antialiased`}>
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
