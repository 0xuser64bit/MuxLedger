import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Link } from '../../../components/app-link';
import { BrandGlyph } from '../../../components/icons';
import { QrCode } from '../../../components/qr-code';
import { assetDisplayConfig, loadOperatorEnv } from '../../../config/env';
import { isApiClientError, type Checkout } from '../../../lib/api-client';
import { isUuid } from '../../../lib/ids';
import { createOperatorApiClient } from '../../../lib/server/operator-api';
import { CheckoutView } from './checkout-view';
import styles from './checkout.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Pay an invoice',
  // The link is the only credential, so keep it out of other sites' logs.
  referrer: 'no-referrer',
};

export default async function CheckoutPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }
  const env = loadOperatorEnv();
  let checkout: Checkout;
  try {
    checkout = await createOperatorApiClient(env).getCheckout(id);
  } catch (error) {
    if (isApiClientError(error) && error.status === 404) {
      notFound();
    }
    throw error;
  }

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <Link href="/" className={styles.brand}>
          <BrandGlyph size={24} />
          MuxLedger
        </Link>
        <span className={styles.network}>Stellar testnet</span>
      </header>
      <CheckoutView
        initial={checkout}
        asset={assetDisplayConfig(env)}
        qrCode={<QrCode value={checkout.address} label="QR code of the payment address" />}
        consoleHref={env.DEMO_READ_ONLY_ENABLED ? `/demo?next=/invoices/${checkout.id}` : null}
      />
    </div>
  );
}
