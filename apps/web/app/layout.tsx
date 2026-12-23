import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { Toaster } from '@/components/ui/sonner';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'iZhinga Flight CX', template: '%s | iZhinga Flight CX' },
  description: 'Operations console for iZhinga Flight CX',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#14185a' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={jakarta.variable}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
