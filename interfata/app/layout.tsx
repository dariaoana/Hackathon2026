import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import Aplicatie from '@/components/Aplicatie';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: { default: 'Casa Sigura', template: '%s | Casa Sigura' },
  description: 'Panoul casei: starea camerelor, alerte, remindere, sonerie',
  // fara oferta Google Translate: bara ei acoperea butoanele SOS / Deblocheaza
  other: { google: 'notranslate' },
};

export const viewport: Viewport = {
  themeColor: '#252422',
  colorScheme: 'dark',
  // ecranul de 7" (800x480) ruleaza in kiosk; blocam zoom-ul accidental
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" translate="no" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full select-none bg-fond font-sans text-crem">
        <Aplicatie>{children}</Aplicatie>
      </body>
    </html>
  );
}
