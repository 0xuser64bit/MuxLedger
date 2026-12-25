import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/jetbrains-mono';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { siteUrl } from '../config/site';
import { InitialSplash } from '../components/initial-splash';
import './globals.css';

const TITLE = 'MuxLedger: a Stellar address for every invoice';
const DESCRIPTION =
  'Take Stellar payments into one contract, give every invoice its own address, and check your books against the chain.';

// The script policy has a new nonce for every request, so no page can be prerendered.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: { default: TITLE, template: '%s · MuxLedger' },
  description: DESCRIPTION,
  applicationName: 'MuxLedger',
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: 'MuxLedger', type: 'website' },
  // Only the landing page opts in. Checkout links and the console stay private.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#fdda24',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <InitialSplash />
        {children}
      </body>
    </html>
  );
}
