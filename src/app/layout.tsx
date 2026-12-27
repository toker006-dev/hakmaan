import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Lao } from 'next/font/google';
import '@/styles/globals.css';

const lao = Noto_Sans_Lao({ subsets: ['lao', 'latin'], weight: ['400', '600', '700'], variable: '--font-noto-lao', display: 'swap' });

export const metadata: Metadata = { title: 'HAKMAAN', robots: { index: false, follow: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, colorScheme: 'only light', themeColor: '#ffffff' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="lo" className={lao.variable}>
      <body>{children}</body>
    </html>
  );
}
