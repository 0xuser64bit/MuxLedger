import type { Metadata } from 'next';

import { publicSiteUrl } from '../../config/site';
import { MuxedAddress } from '../../components/address';
import { Link } from '../../components/app-link';
import { BooksBars, BooksVerdict } from '../../components/books-bars';
import { Brand } from '../../components/brand';
import { ExplorerLink } from '../../components/explorer-link';
import ui from '../../components/ui.module.css';
import { assetDisplayConfig, loadOperatorEnv, type OperatorEnv } from '../../config/env';
import type { Books, DestinationWithDisplay } from '../../lib/api-client';
import { stellarExpertContractUrl } from '../../lib/console';
import { createOperatorApiClient } from '../../lib/server/operator-api';
import { SandboxForm } from '../sandbox-form';
import styles from '../landing.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  // Without a known address there is none: a wrong one would hide the page from search.
  ...(publicSiteUrl() ? { alternates: { canonical: '/' } } : {}),
  robots: { index: true, follow: true },
};

const SOURCE_URL = 'https://github.com/0xuser64bit/MuxLedger';

const COMPARISON = [
  {
    question: 'What the payer has to get right',
    memo: 'The address and a memo',
    accounts: 'The address',
    muxledger: 'The address',
  },
  {
    question: 'What one more customer costs',
    memo: 'Nothing',
    accounts: 'A 1 XLM reserve and a key to guard',
    muxledger: 'Nothing',
  },
  {
    question: 'Where the money ends up',
    memo: 'One account',
    accounts: 'One account per customer, to sweep',
    muxledger: 'One contract',
  },
] as const;

const API_EXAMPLE = `curl -X POST $API/v1/invoices \\
  -H "Authorization: Bearer $TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{ "customerId": "0e24…",
        "reference": "INV-2101",
        "amountMinor": "1200000000",
        "issueAddress": true }'`;

const WEBHOOK_EXAMPLE = `POST /your-endpoint
webhook-id: …
webhook-timestamp: …
webhook-signature: v1,…

{ "type": "invoice.paid",
  "timestamp": "…",
  "data": { "reference": "INV-2101", … } }`;

interface LiveData {
  readonly books: Books;
  readonly addresses: readonly DestinationWithDisplay[];
}

/** Shown only where the read-only demo already makes this data public. */
async function loadLiveData(env: OperatorEnv | null): Promise<LiveData | null> {
  if (!env?.DEMO_READ_ONLY_ENABLED) {
    return null;
  }
  const api = createOperatorApiClient(env);
  try {
    const [books, destinations] = await Promise.all([
      api.getBooks(),
      api.getDestinationsPage({ limit: 4 }),
    ]);
    return { books, addresses: destinations.items };
  } catch {
    // The page still explains the product when the API is down.
    return null;
  }
}

function safeEnv(): OperatorEnv | null {
  try {
    return loadOperatorEnv();
  } catch {
    return null;
  }
}

export default async function LandingPage() {
  const env = safeEnv();
  const asset = env && assetDisplayConfig(env);
  const live = await loadLiveData(env);
  const consoleHref = env?.DEMO_READ_ONLY_ENABLED ? '/demo' : '/login';

  return (
    <>
      <header className={styles.header}>
        <Brand bare size={28} />
        <nav aria-label="Site" className={styles.nav}>
          <a href={SOURCE_URL}>Source</a>
          {/* A full page load: /demo is a route handler that sets a cookie. */}
          <a href={consoleHref}>Console</a>
        </nav>
      </header>

      <main>
        <div className={styles.hero}>
          <div className={styles.pitch}>
            <h1 className={styles.title}>Give every invoice its own Stellar address</h1>
            <div className={styles.pitchSide}>
              <p className={styles.lede}>
                All of them pay into one contract you control. MuxLedger sees each payment land,
                marks the right invoice paid, and checks its books against the chain.
              </p>
              {env?.SANDBOX_ENABLED ? (
                <SandboxForm assetCode={asset?.code ?? ''} />
              ) : (
                <a href={consoleHref} className={`${ui.btn} ${ui.btnPrimary} ${styles.cta}`}>
                  Open the console
                </a>
              )}
            </div>
          </div>
        </div>

        <div className={styles.main}>
          {live && BigInt(live.books.ledger.paymentsMinor) > 0n ? (
            <section className={styles.section} aria-labelledby="books-title">
              <div className={styles.sectionText}>
                <h2 id="books-title">Two counts that have to agree</h2>
                <p>
                  The top bar is every payment MuxLedger recorded. The bottom bar is where the chain
                  says that money is now. If a payment were missed or counted twice, the bars would
                  differ.
                </p>
                <p>
                  These are this site&apos;s real testnet books.{' '}
                  <ExplorerLink href={stellarExpertContractUrl(live.books.contractId)}>
                    Look up the contract
                  </ExplorerLink>
                </p>
              </div>
              <div className={styles.panel}>
                <BooksVerdict books={live.books} />
                <BooksBars books={live.books} asset={asset} />
              </div>
            </section>
          ) : null}

          <section className={styles.section} aria-labelledby="address-title">
            <div className={styles.sectionText}>
              <h2 id="address-title">One contract, as many addresses as you need</h2>
              <p>
                Stellar&apos;s CAP-84 lets a contract address carry an extra number. The network
                moves the money to the contract and reports the number, so the address alone says
                who paid for what. Creating one takes no transaction and no fee.
              </p>
            </div>
            {live && live.addresses.length > 0 ? (
              <ul className={`${styles.panel} ${styles.addresses}`}>
                {live.addresses.map((destination) => (
                  <li key={destination.id}>
                    <span className={styles.addressOwner}>
                      {destination.invoiceReference ?? destination.customerName}
                    </span>
                    <MuxedAddress value={destination.address} />
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className={styles.wide} aria-labelledby="compare-title">
            <h2 id="compare-title">What it replaces</h2>
            <table className={styles.table}>
              <thead>
                <tr>
                  <td />
                  <th scope="col">Shared address and memo</th>
                  <th scope="col">An account per customer</th>
                  <th scope="col">MuxLedger</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((row) => (
                  <tr key={row.question}>
                    <th scope="row">{row.question}</th>
                    <td data-label="Address and memo">{row.memo}</td>
                    <td data-label="Account each">{row.accounts}</td>
                    <td data-label="MuxLedger">{row.muxledger}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className={styles.wide} aria-labelledby="exits-title">
            <h2 id="exits-title">Money can leave in two ways</h2>
            <div className={styles.exits}>
              <div>
                <h3>Settle</h3>
                <p>
                  Sends the balance to your payout address, which is stored in the contract. Anyone
                  may trigger it, because whoever does cannot choose where it goes. You can run it
                  from a scheduler that holds no valuable key.
                </p>
              </div>
              <div>
                <h3>Refund</h3>
                <p>
                  Sends a payment back. Only the admin can sign it, and the contract accepts one
                  refund per payment, so a retried request cannot pay twice.
                </p>
              </div>
            </div>
          </section>

          <section className={styles.wide} aria-labelledby="api-title">
            <h2 id="api-title">Two integration points</h2>
            <div className={styles.exits}>
              <div>
                <h3>Send an invoice, get its address</h3>
                {/* Focusable, because it scrolls sideways on small screens. */}
                <pre
                  className={styles.code}
                  tabIndex={0}
                  role="region"
                  aria-label="Request example"
                >
                  <code>{API_EXAMPLE}</code>
                </pre>
              </div>
              <div>
                <h3>Hear when it is paid</h3>
                {/* Focusable, because it scrolls sideways on small screens. */}
                <pre
                  className={styles.code}
                  tabIndex={0}
                  role="region"
                  aria-label="Webhook example"
                >
                  <code>{WEBHOOK_EXAMPLE}</code>
                </pre>
              </div>
            </div>
            <p className={styles.after}>
              Webhooks are signed to the Standard Webhooks spec and retried for more than a day.
              Prefer no code? Send your customer the checkout link.
            </p>
          </section>
        </div>
      </main>

      <footer className={styles.footer}>
        <p>
          MuxLedger runs on Stellar testnet. The contract has not been audited, so do not put real
          money in it.
        </p>
        <p className={styles.footerLinks}>
          <a href={`${SOURCE_URL}#run-it-yourself`}>Run it yourself</a>
          <Link href="/login">Operator sign in</Link>
        </p>
      </footer>
    </>
  );
}
