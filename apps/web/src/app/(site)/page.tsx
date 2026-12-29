import type { Metadata } from 'next';

import { publicSiteUrl } from '../../config/site';
import { Link } from '../../components/app-link';
import { Brand } from '../../components/brand';
import { ExplorerLink } from '../../components/explorer-link';
import { ExternalLinkIcon } from '../../components/icons';
import ui from '../../components/ui.module.css';
import { assetBook, loadOperatorEnv, type AssetBook, type OperatorEnv } from '../../config/env';
import {
  formatAmount,
  formatDate,
  groupDecimalString,
  subtractDecimalStrings,
  sumDecimalStrings,
} from '../../lib/amount';
import type { Books } from '../../lib/api-client';
import { summarizeBooks, worstBooks } from '../../lib/books';
import { stellarExpertContractUrl, stellarExpertTxUrl } from '../../lib/console';
import {
  GRAIN_COUNTS,
  GRAIN_EXITS,
  OWN_ADDRESSES,
  REPLAY,
  SHARED_ADDRESS,
  type ReplayedInvoice,
} from '../../lib/replay';
import { createOperatorApiClient } from '../../lib/server/operator-api';
import { MoneyScene } from '../money-scene';
import { SandboxForm } from '../sandbox-form';
import styles from '../landing.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  // Without a known address there is none: a wrong one would hide the page from search.
  ...(publicSiteUrl() ? { alternates: { canonical: '/' } } : {}),
  robots: { index: true, follow: true },
};

/** The amount field of the form at the top. A link to it scrolls there and focuses it. */
const SANDBOX_AMOUNT_ID = 'sandbox-amount';

const SOURCE_URL = 'https://github.com/0xuser64bit/MuxLedger';

/** `picture` is where the money goes. All three show the same sum. */
const WAYS = [
  {
    name: 'Shared address and memo',
    picture: 'pile',
    toGetRight: 'The address and a memo',
    cost: 'Nothing',
    endsUp: 'One account, all mixed up',
  },
  {
    name: 'An account per customer',
    picture: 'accounts',
    toGetRight: 'The address',
    cost: 'A 1 XLM reserve and a key to guard',
    endsUp: 'One account per customer, to sweep',
  },
  {
    name: 'MuxLedger',
    picture: 'contract',
    toGetRight: 'The address',
    cost: 'Nothing',
    endsUp: 'One contract, sorted',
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

/** Shown only where the read-only demo already makes this data public. */
async function loadLiveBooks(
  env: OperatorEnv | null,
  assets: AssetBook | null,
): Promise<readonly Books[]> {
  if (!env?.DEMO_READ_ONLY_ENABLED || assets === null) {
    return [];
  }
  const api = createOperatorApiClient(env);
  try {
    const books = await Promise.all([
      api.getBooks(),
      ...assets.more.map(({ contractId }) => api.getBooks(contractId)),
    ]);
    return books.filter(({ ledger }) => ledger.paymentsMinor !== '0');
  } catch {
    // The page still explains the product when the API is down.
    return [];
  }
}

function safeEnv(): OperatorEnv | null {
  try {
    return loadOperatorEnv();
  } catch {
    return null;
  }
}

const RECEIVED = formatAmount(
  sumDecimalStrings(REPLAY.invoices.map(({ paidMinor }) => paidMinor)),
  REPLAY.asset,
);
const GRAINS = groupDecimalString(String(GRAIN_COUNTS.reduce((total, count) => total + count, 0)));
const LARGEST = Math.max(...REPLAY.invoices.map(({ amountMinor }) => Number(amountMinor)));

function outcome({ amountMinor, paidMinor }: ReplayedInvoice): string {
  const missing = subtractDecimalStrings(amountMinor, paidMinor);
  const extra = subtractDecimalStrings(paidMinor, amountMinor);
  if (missing !== '0') {
    return `${formatAmount(missing, REPLAY.asset)} still to pay`;
  }
  return extra === '0' ? 'Paid' : `Overpaid by ${formatAmount(extra, REPLAY.asset)}`;
}

function LiveBooks({
  books: [first, ...rest],
  assets,
}: {
  readonly books: readonly [Books, ...Books[]];
  readonly assets: AssetBook;
}) {
  const books = [first, ...rest];
  const received = books
    .map((one) => formatAmount(summarizeBooks(one).receivedMinor, assets.of(one.assetContractId)))
    .join(' and ');
  const { headline } = summarizeBooks(worstBooks([first, ...rest]));
  return (
    <span>
      This site&apos;s contract has taken in {received} by now. {headline}.{' '}
      <ExplorerLink href={stellarExpertContractUrl(first.contractId)}>
        Look up the contract
      </ExplorerLink>
    </span>
  );
}

export default async function LandingPage() {
  const env = safeEnv();
  const assets = env && assetBook(env);
  const [books, ...moreBooks] = await loadLiveBooks(env, assets);
  const consoleHref = env?.DEMO_READ_ONLY_ENABLED ? '/demo' : '/login';

  return (
    <>
      <header className={styles.header}>
        <Brand size={28} />
        <nav aria-label="Site" className={styles.nav}>
          <a href={SOURCE_URL}>Source</a>
          {/* A full page load: /demo is a route handler that sets a cookie. */}
          <a href={consoleHref}>Console</a>
        </nav>
      </header>

      <main>
        <MoneyScene counts={GRAIN_COUNTS} exits={GRAIN_EXITS} numbers={OWN_ADDRESSES}>
          <div className={styles.hero}>
            <div className={styles.pitch}>
              <h1 className={styles.title}>Give every invoice its own Stellar address</h1>
              <p className={styles.lede}>
                All of them pay into one contract you control. MuxLedger sees each payment land,
                marks the right invoice paid, and checks its books against the chain.
              </p>
              {env?.SANDBOX_ENABLED ? (
                <SandboxForm
                  assets={[
                    { code: assets?.main?.code ?? '', contractId: '' },
                    ...(assets?.more ?? []),
                  ]}
                  payFromBase={env.CCTP_RECEIVER_ID !== undefined}
                />
              ) : (
                <a href={consoleHref} className={`${ui.btn} ${ui.btnSecondary} ${styles.cta}`}>
                  Open the console
                </a>
              )}
            </div>
            <div className={styles.pour} data-grains="pour">
              <p className={styles.neck}>
                <strong>One contract</strong>
                {GRAINS} grains, each 0.01 XLM that really arrived
              </p>
            </div>
          </div>

          <section className={styles.act} aria-labelledby="sorted-title">
            <div className={styles.actText}>
              <h2 id="sorted-title">Money arrives. Whose is it?</h2>
              <p>
                The address says. These four payments reached one contract in the same ledger, and
                nobody typed a memo. The customers are made up, the{' '}
                <span className={styles.nowrap}>testnet payments</span> are real. Open any of them.
              </p>
            </div>
            <ul className={styles.invoices}>
              {REPLAY.invoices.map((invoice) => (
                <li key={invoice.reference}>
                  <a
                    href={stellarExpertTxUrl(invoice.txHash)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className={styles.invoice}
                  >
                    <span className={styles.who}>
                      <strong>{invoice.reference}</strong> {invoice.customer}
                    </span>
                    <span className={styles.own}>
                      <span aria-hidden="true">…</span>
                      {invoice.address.slice(-17)}
                    </span>
                    <span className={`${styles.due} tnum`}>
                      <strong>{formatAmount(invoice.amountMinor, REPLAY.asset)}</strong>{' '}
                      {outcome(invoice)}
                    </span>
                    <ExternalLinkIcon size={14} />
                    <span className="srOnly"> (opens on Stellar Expert in a new tab)</span>
                  </a>
                  {/* One scale for all four, so equal areas are equal money. */}
                  <div
                    className={`${styles.track} ${Number(invoice.paidMinor) > Number(invoice.amountMinor) ? styles.overpaid : ''}`}
                    style={{ width: `${(Number(invoice.amountMinor) / LARGEST) * 100}%` }}
                    aria-hidden="true"
                  >
                    <div
                      className={styles.fill}
                      style={{
                        width: `${(Number(invoice.paidMinor) / Number(invoice.amountMinor)) * 100}%`,
                      }}
                      data-grains="bar"
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.act} aria-labelledby="books-title">
            <div className={styles.actText}>
              <h2 id="books-title">Two counts that have to agree</h2>
              <p>
                MuxLedger writes down every payment, then asks Stellar what the contract holds. If
                one were missed or counted twice, these bars would differ.
              </p>
            </div>
            <dl className={styles.books}>
              <div>
                <dt>Recorded by MuxLedger</dt>
                <dd className="tnum">{RECEIVED}</dd>
                <dd className={styles.recorded} data-grains="recorded" aria-hidden="true" />
              </div>
              <div>
                <dt>In the contract on Stellar</dt>
                <dd className="tnum">{RECEIVED}</dd>
                <dd className={styles.held} data-grains="held" aria-hidden="true" />
              </div>
            </dl>
            <p className={styles.live}>
              <span>
                Ledger {groupDecimalString(String(REPLAY.ledger))}, {formatDate(REPLAY.closedAt)}.
              </span>
              {books && assets ? <LiveBooks books={[books, ...moreBooks]} assets={assets} /> : null}
            </p>
          </section>

          <section className={styles.act} aria-labelledby="problem-title">
            <div className={styles.actText}>
              <h2 id="problem-title">What it replaces</h2>
              <p>
                Today a business on Stellar can share one address and hope that every payer copies
                the memo. Or it can open an account for each customer, and guard a key for each.
              </p>
            </div>
            <ul className={styles.ways}>
              {WAYS.map((way) => (
                <li key={way.name}>
                  <div
                    className={styles[way.picture]}
                    data-grains={way.picture}
                    aria-hidden="true"
                  />
                  <div>
                    <h3>{way.name}</h3>
                    <dl>
                      <div>
                        <dt>The payer has to get right</dt>
                        <dd>{way.toGetRight}</dd>
                      </div>
                      <div>
                        <dt>One more customer costs</dt>
                        <dd>{way.cost}</dd>
                      </div>
                      <div>
                        <dt>The money ends up in</dt>
                        <dd>{way.endsUp}</dd>
                      </div>
                    </dl>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.act} aria-labelledby="address-title">
            <div className={styles.actText}>
              <h2 id="address-title">Possible since November 2026</h2>
              <p>
                Protocol 30 brought CAP-84 to Stellar&apos;s mainnet. A contract address can now
                carry a number. The network moves the money to the contract and reports the number,
                so the address alone says which invoice was paid.
              </p>
            </div>
            <p className={styles.address} data-grains="address" aria-hidden="true">
              <span>{SHARED_ADDRESS}</span>
              <span>{OWN_ADDRESSES[0]}</span>
            </p>
            <div className={styles.anatomy}>
              <div>
                <h3>Your contract</h3>
                <p>The same in every address. All the money is in one place.</p>
              </div>
              <div>
                <h3>This invoice</h3>
                <p>A number that only it has. It costs nothing to make.</p>
                <ul className={styles.numbers}>
                  {REPLAY.invoices.map(({ reference, address }) => (
                    <li key={reference}>
                      {reference}
                      <span className="srOnly"> {address}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section className={styles.act} aria-labelledby="exits-title">
            <div className={styles.actText}>
              <h2 id="exits-title">Money can leave in two ways</h2>
              <p>
                Both happened to these payments, within two minutes. What stays is a reserve that
                the owner chose.
              </p>
            </div>
            <div className={styles.exits}>
              <div className={styles.box}>
                <p>
                  <strong className="tnum">
                    {formatAmount(REPLAY.reserveMinor, REPLAY.asset)}
                  </strong>{' '}
                  stays in the contract
                </p>
                <div className={styles.kept} data-grains="kept" aria-hidden="true" />
              </div>
              <div className={styles.settling} data-grains="settling" aria-hidden="true" />
              <div className={styles.settle}>
                <h3>
                  Settle{' '}
                  <span className="tnum">
                    {formatAmount(REPLAY.settlement.amountMinor, REPLAY.asset)}
                  </span>
                </h3>
                <p>
                  Goes to your payout address, which is stored in the contract. Anyone may trigger
                  it, because whoever does cannot choose where it goes. A scheduler can do it
                  without a valuable key.{' '}
                  <ExplorerLink href={stellarExpertTxUrl(REPLAY.settlement.txHash)}>
                    See this settlement
                  </ExplorerLink>
                </p>
              </div>
              <div className={styles.refunding} data-grains="refunding" aria-hidden="true" />
              <div className={styles.refund}>
                <h3>
                  Refund{' '}
                  <span className="tnum">
                    {formatAmount(REPLAY.refund.amountMinor, REPLAY.asset)}
                  </span>
                </h3>
                <p>
                  Goes back to the payer who sent too much. Only the admin can sign it, and the
                  contract accepts one refund per payment, so a retried request cannot pay twice.{' '}
                  <ExplorerLink href={stellarExpertTxUrl(REPLAY.refund.txHash)}>
                    See this refund
                  </ExplorerLink>
                </p>
              </div>
            </div>
          </section>

          <section className={styles.act} aria-labelledby="api-title">
            <div className={styles.actText}>
              <h2 id="api-title">Two integration points</h2>
              <p>
                Webhooks are signed to the Standard Webhooks spec and retried for more than a day.
                Prefer no code? Send your customer the checkout link.
              </p>
            </div>
            <div>
              <div className={styles.rail} data-grains="rail" aria-hidden="true" />
              <div className={styles.codes}>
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
            </div>
          </section>

          <section className={styles.closing} data-grains="full" aria-labelledby="try-title">
            <div className={styles.closingWords} data-grains="calm">
              <h2 id="try-title">
                {env?.SANDBOX_ENABLED ? 'Now pay one yourself' : 'See it from the inside'}
              </h2>
              <div className={styles.closingSide}>
                <p className={styles.lede}>
                  {env?.SANDBOX_ENABLED
                    ? 'Your browser makes a free test account and signs a real testnet payment. The invoice fills when it lands, usually within 20 seconds.'
                    : 'The console shows every invoice, payment and address, and the books they add up to.'}
                </p>
                <div className={styles.closingActions}>
                  {env?.SANDBOX_ENABLED ? (
                    <a
                      href={`#${SANDBOX_AMOUNT_ID}`}
                      className={`${ui.btn} ${ui.btnPrimary} ${styles.cta}`}
                    >
                      Create a test invoice
                    </a>
                  ) : null}
                  <a
                    href={consoleHref}
                    className={`${ui.btn} ${env?.SANDBOX_ENABLED ? ui.btnSecondary : ui.btnPrimary} ${styles.cta}`}
                  >
                    Open the console
                  </a>
                </div>
              </div>
            </div>
          </section>
        </MoneyScene>
      </main>

      <footer className={styles.footer}>
        <p>Live on Stellar testnet. Open source, from the contract to this page.</p>
        <p className={styles.footerLinks}>
          <a href={`${SOURCE_URL}#how-to-run`}>Run it yourself</a>
          <Link href="/login">Operator sign in</Link>
        </p>
      </footer>
    </>
  );
}
