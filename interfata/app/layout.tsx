import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin', 'latin-ext'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin', 'latin-ext'] });

export const metadata: Metadata = {
  title: { default: 'Casa Sigură', template: '%s | Casa Sigură' },
  description: 'Panoul casei: starea camerelor, alerte, sonerie',
};

export const viewport: Viewport = {
  themeColor: '#222831',
  colorScheme: 'dark',
  // ecranul de 7" (800x480) rulează în kiosk; blocăm zoom-ul accidental
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-[#222831] font-sans text-[#EEEEEE]">{children}</body>
    </html>
  );
}
