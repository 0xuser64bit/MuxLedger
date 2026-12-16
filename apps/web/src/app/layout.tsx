import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/newsreader';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'MuxLedger · Operator console',
    template: '%s · MuxLedger',
  },
  description:
    'MuxLedger issues CAP-84 muxed contract destinations on Stellar, verifies incoming SAC payments from RPC, and reconciles them to customers and invoices with exact integer accounting.',
  applicationName: 'MuxLedger',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f211f',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
