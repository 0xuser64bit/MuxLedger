import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { Link } from '../../../components/app-link';
import { Brand } from '../../../components/brand';
import { QrCode } from '../../../components/qr-code';
import { assetBook, loadOperatorEnv } from '../../../config/env';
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
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: Promise<{ readonly base?: string | string[] }>;
}) {
  const [{ id }, { base }] = await Promise.all([params, searchParams]);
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
          <Brand size={24} />
        </Link>
        <span className={styles.network}>Stellar testnet</span>
      </header>
      <CheckoutView
        initial={checkout}
        asset={assetBook(env).of(checkout.assetContractId)}
        qrCode={<QrCode value={checkout.address} label="QR code of the payment address" />}
        cctpReceiverId={env.CCTP_RECEIVER_ID ?? null}
        burnToFinish={typeof base === 'string' ? base : null}
        consoleHref={env.DEMO_READ_ONLY_ENABLED ? `/demo?next=/invoices/${checkout.id}` : null}
      />
    </div>
  );
}
