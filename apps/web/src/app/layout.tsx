import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import './globals.css';

export const metadata: Metadata = {
  title: 'MuxLedger — Engineering Foundation',
  description:
    'Foundation status for MuxLedger, Stellar-native virtual-account reconciliation infrastructure.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
