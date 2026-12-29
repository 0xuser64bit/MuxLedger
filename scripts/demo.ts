/**
 * Runs MuxLedger against Stellar testnet with nothing prepared in advance.
 *
 *   pnpm demo         deploys your own treasury, takes real payments, and
 *                     leaves the app running
 *   pnpm demo:check   does the same without the web app, also settles, refunds
 *                     and receives webhooks, checks every result, and exits
 *   pnpm demo:check --stablecoin
 *                     the same with a dollar issued for this run as the main
 *                     asset, which its issuer pays with too
 *   pnpm demo:check --base
 *                     also pays an invoice with USDC that is on Base, through
 *                     Circle. Needs Circle, Base Sepolia and a public bundler to
 *                     be up, so it is not part of the plain check
 *
 * One invoice is always in Circle's testnet USDC, which its payer buys with free
 * XLM on Stellar's own exchange.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  burnOnBase,
  createTestKey,
  missingFunds,
  signedBurn,
  testAddress,
  testPayer,
  waitForFunds,
} from '@muxledger/base';
import { formatMuxedContractAddress, paymentRef } from '@muxledger/stellar';
import {
  Keypair,
  StellarClient,
  TESTNET_RPC_URL,
  keypairSigner,
  type Signer,
  type SubmittedTransaction,
} from '@muxledger/stellar/client';

const ROOT = path.resolve(import.meta.dirname, '..');
const XLM = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const USDC = {
  code: 'USDC',
  contractId: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
  issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
};
/** 25.00 of it. */
const USDC_BILL = '250000000';
/** 5.00 of it, which starts on Base. */
const BASE_BILL = '50000000';
const CHECK = process.argv.includes('--check');
const STABLECOIN = CHECK && process.argv.includes('--stablecoin');
const FROM_BASE = CHECK && process.argv.includes('--base');
const API_PORT = CHECK ? 3101 : 3001;
const WEBHOOK_PORT = 3102;
const DIRECTORY = CHECK
  ? mkdtempSync(path.join(tmpdir(), 'muxledger-check-'))
  : path.join(ROOT, '.demo');
const STATE_PATH = path.join(DIRECTORY, 'state.json');

interface State {
  readonly treasuryId: string;
  readonly settlementAddress: string;
  /** Testnet key that may refund. Worthless, but still kept out of Git. */
  readonly adminSecret: string;
  readonly startLedger: number;
  readonly apiToken: string;
  readonly password: string;
  readonly sessionSecret: string;
  readonly webhookSecret: string;
  /** Takes payments from Base for this treasury. */
  readonly receiverId?: string | undefined;
}

interface Invoice {
  readonly id: string;
  readonly status: string;
}

interface Books {
  readonly status: string;
  readonly differenceMinor: string | null;
  readonly chain: { readonly balanceMinor: string } | null;
  readonly ledger: Readonly<Record<string, string>>;
}

const stellar = new StellarClient();
/** What this run is paid in, apart from the one invoice in USDC. */
let asset = { code: 'XLM', contractId: XLM };
/** Issues the stablecoin. XLM comes from the public faucet instead. */
let issuer: Signer | null = null;
const children: ChildProcess[] = [];

function say(message: string): void {
  process.stdout.write(`${message}\n`);
}

/** Base units. */
function units(amount: number): string {
  return String(BigInt(Math.round(amount * 100)) * 100_000n);
}

function money(amount: number): string {
  return `${Number(units(amount)) / 1e7} ${asset.code}`;
}

function txLink({ hash }: SubmittedTransaction): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

async function until<T>(what: string, probe: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const result = await probe().catch(() => undefined);
    if (result !== undefined) {
      return result;
    }
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

function start(name: string, args: readonly string[], env: Record<string, string>): ChildProcess {
  const child = spawn('pnpm', args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    // Its own process group, so stopping it also stops what pnpm started.
    detached: true,
  });
  let output = '';
  const keep = (chunk: Buffer): void => {
    output = (output + chunk.toString()).slice(-4000);
  };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  child.on('exit', (code) => {
    if (code) {
      say(`\n${name} stopped with code ${code}:\n${output}`);
      stopAll();
      process.exit(1);
    }
  });
  children.push(child);
  return child;
}

function stopAll(): void {
  for (const child of children.splice(0)) {
    child.removeAllListeners('exit');
    if (child.pid !== undefined && child.exitCode === null) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    }
  }
  if (CHECK) {
    rmSync(DIRECTORY, { recursive: true, force: true });
  }
}

async function run(args: readonly string[], env: Record<string, string>): Promise<void> {
  const child = start(args.join(' '), args, env);
  await new Promise((resolve) => child.once('close', resolve));
}

async function issueStablecoin(): Promise<void> {
  issuer = keypairSigner(await stellar.createTestAccount());
  asset = { code: 'TUSD', contractId: await stellar.deployAsset(issuer, 'TUSD') };
  say(`Paying in ${asset.code}, ${asset.contractId}`);
}

/** Makes accounts that hold these amounts. One at a time, as one account pays them all. */
async function createPayers(amounts: readonly number[]): Promise<Signer[]> {
  const payers = await Promise.all(
    amounts.map(async () => keypairSigner(await stellar.createTestAccount())),
  );
  if (issuer !== null) {
    await Promise.all(payers.map((payer) => stellar.trust(payer, asset.contractId)));
    for (const [index, payer] of payers.entries()) {
      await stellar.transfer(issuer, {
        assetContractId: asset.contractId,
        to: payer.address,
        amountMinor: units(amounts[index] ?? 0),
      });
    }
  }
  return payers;
}

async function setUp(): Promise<{ state: State; isNew: boolean; settlement?: Signer }> {
  if (existsSync(STATE_PATH)) {
    const saved = JSON.parse(readFileSync(STATE_PATH, 'utf8')) as State;
    const state = saved.receiverId === undefined ? await addReceiver(saved) : saved;
    // Every asset read before goes on where it stopped. Only one added since then
    // starts here, and the network forgets old ledgers after about a week.
    return { state: { ...state, startLedger: await stellar.latestLedger() }, isNew: false };
  }

  say('Deploying your own treasury contract to Stellar testnet...');
  const [admin, settlement, startLedger] = await Promise.all([
    stellar.createTestAccount(),
    stellar.createTestAccount(),
    stellar.latestLedger(),
  ]);
  const treasuryId = await stellar.deployTreasury(keypairSigner(admin), {
    wasm: readFileSync(path.join(ROOT, 'contracts/artifacts/muxledger_treasury.wasm')),
    admin: admin.publicKey(),
    settlementAddress: settlement.publicKey(),
  });
  say(`  https://stellar.expert/explorer/testnet/contract/${treasuryId}`);

  const state: State = {
    treasuryId,
    settlementAddress: settlement.publicKey(),
    adminSecret: admin.secret(),
    startLedger,
    apiToken: randomBytes(32).toString('hex'),
    password: randomBytes(9).toString('base64url'),
    sessionSecret: randomBytes(32).toString('hex'),
    webhookSecret: `whsec_${randomBytes(32).toString('base64')}`,
  };
  mkdirSync(DIRECTORY, { recursive: true });
  save(state);
  const [complete] = await Promise.all([
    CHECK && !FROM_BASE ? state : addReceiver(state),
    // An account has to accept an asset before it can be paid out in it.
    stellar.trust(keypairSigner(settlement), USDC.contractId),
  ]);
  return { state: complete, isNew: true, settlement: keypairSigner(settlement) };
}

function save(state: State): void {
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), { mode: 0o600 });
}

/** The receiver serves one treasury for good and has no admin, so anyone may deploy it. */
async function addReceiver(state: State): Promise<State> {
  const receiverId = await stellar.deployReceiver(
    keypairSigner(await stellar.createTestAccount()),
    {
      wasm: readFileSync(path.join(ROOT, 'contracts/artifacts/muxledger_cctp_receiver.wasm')),
      treasuryId: state.treasuryId,
    },
  );
  const complete = { ...state, receiverId };
  save(complete);
  return complete;
}

function apiEnv(state: State): Record<string, string> {
  return {
    NODE_ENV: 'development',
    LOG_LEVEL: 'warn',
    HOST: '127.0.0.1',
    PORT: String(API_PORT),
    DATABASE_PATH: path.join(DIRECTORY, 'muxledger.db'),
    API_ACCESS_TOKEN: state.apiToken,
    STELLAR_RPC_URL: TESTNET_RPC_URL,
    STELLAR_CONTRACT_ID: state.treasuryId,
    STELLAR_ASSET_CONTRACT_ID: asset.contractId,
    STELLAR_MORE_ASSET_CONTRACT_IDS: USDC.contractId,
    INGESTION_ENABLED: 'true',
    INGESTION_POLL_INTERVAL_MS: '2000',
    INGESTION_CONFIRMATION_LAG: '0',
    INGESTION_START_LEDGER: String(state.startLedger),
    WEBHOOK_URL: CHECK ? `http://127.0.0.1:${WEBHOOK_PORT}/` : '',
    WEBHOOK_SECRET: CHECK ? state.webhookSecret : '',
  };
}

function apiClient(state: State) {
  return async <T>(route: string, body?: unknown): Promise<T> => {
    const response = await fetch(`http://127.0.0.1:${API_PORT}/v1${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${state.apiToken}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      throw new Error(`${route} answered ${response.status}: ${await response.text()}`);
    }
    return (await response.json()) as T;
  };
}

type ApiCall = ReturnType<typeof apiClient>;

const SAMPLE = [
  { customer: 'Halcyon Freight', ref: 'crm-1042', invoice: 'INV-2101', amount: 120, pays: 120 },
  { customer: 'Tern & Ash Studio', ref: 'crm-1043', invoice: 'INV-2102', amount: 48.5, pays: 60 },
  { customer: 'Pavel Orlov', ref: 'crm-1044', invoice: 'INV-2103', amount: 300, pays: 90 },
  { customer: 'Ines Barreto', ref: 'crm-1045', invoice: 'INV-2104', amount: 18, pays: 0 },
] as const;

/** Creates sample invoices and pays them on testnet from separate accounts. */
async function takePayments(api: ApiCall, treasuryId: string): Promise<Map<string, Invoice>> {
  say('Creating invoices and paying them on testnet...');
  const paying = SAMPLE.filter(({ pays }) => pays > 0);
  const [stranger, ...payers] = await createPayers([3, ...paying.map(({ pays }) => pays)]);
  const entries = await Promise.all(
    SAMPLE.map(async (sample) => {
      const customer = await api<{ id: string }>('/customers', {
        name: sample.customer,
        externalRef: sample.ref,
      });
      const invoice = await api<Invoice>('/invoices', {
        customerId: customer.id,
        reference: sample.invoice,
        amountMinor: units(sample.amount),
      });
      const { address } = await api<{ address: string }>('/destinations', {
        invoiceId: invoice.id,
      });
      const payer = payers[paying.findIndex(({ invoice }) => invoice === sample.invoice)];
      if (payer) {
        const payment = await stellar.transfer(payer, {
          assetContractId: asset.contractId,
          to: address,
          amountMinor: units(sample.pays),
        });
        say(
          `  ${sample.invoice}: ${money(sample.pays)} of ${money(sample.amount)}  ${txLink(payment)}`,
        );
      }
      return [sample.invoice, invoice] as const;
    }),
  );

  const stray = await stellar.transfer(stranger as Signer, {
    assetContractId: asset.contractId,
    to: formatMuxedContractAddress(treasuryId, '424242'),
    amountMinor: units(3),
  });
  say(`  ${money(3)} to an address nobody issued, so it has no owner  ${txLink(stray)}`);
  return new Map(entries);
}

/** Bills in USDC next to the main asset, and pays from an account that only had XLM. */
async function takeUsdcPayment(api: ApiCall): Promise<Invoice> {
  const [payer, customer] = await Promise.all([
    stellar.createTestAccount().then(keypairSigner),
    api<{ id: string }>('/customers', { name: 'Marlow Imports', externalRef: 'crm-1046' }),
  ]);
  const invoice = await api<Invoice & { destination: { address: string } }>('/invoices', {
    customerId: customer.id,
    reference: 'INV-2105',
    amountMinor: USDC_BILL,
    assetContractId: USDC.contractId,
    issueAddress: true,
  });
  await stellar.buyWithXlm(payer, { ...USDC, amountMinor: USDC_BILL });
  const payment = await stellar.transfer(payer, {
    assetContractId: USDC.contractId,
    to: invoice.destination.address,
    amountMinor: USDC_BILL,
  });
  say(`  INV-2105: 25 USDC of 25 USDC  ${txLink(payment)}`);
  return invoice;
}

/**
 * Pays an invoice with USDC that is on Base, from an account made for it. The USDC
 * gets there from Stellar, because no faucet on Base gives any to a program.
 */
async function takeBasePayment(api: ApiCall, receiverId: string): Promise<Invoice> {
  const key = createTestKey();
  const [payer, customer] = await Promise.all([
    stellar.createTestAccount().then(keypairSigner),
    api<{ id: string }>('/customers', { name: 'Okafor Textiles', externalRef: 'crm-1047' }),
  ]);
  const invoice = await api<Invoice & { destination: { address: string } }>('/invoices', {
    customerId: customer.id,
    reference: 'INV-2106',
    amountMinor: BASE_BILL,
    assetContractId: USDC.contractId,
    issueAddress: true,
  });
  const target = await stellar.cctpTarget({
    receiverId,
    address: invoice.destination.address,
  });

  // 0.20 USDC is the most that Circle takes for delivering it on Base.
  const missing = await missingFunds(testAddress(key), BASE_BILL);
  const funds = {
    usdcContractId: USDC.contractId,
    amountMinor: (BigInt(missing) + 2_000_000n).toString(),
    to: testAddress(key),
  };
  await stellar.buyWithXlm(payer, { ...USDC, amountMinor: funds.amountMinor });
  await stellar.sendToBase(payer, funds);
  await waitForFunds(testAddress(key), BASE_BILL);

  const burned = await burnOnBase(await testPayer(key), {
    ...target,
    amountMinor: BASE_BILL,
    onSent: () => undefined,
  });
  say(`  INV-2106: burned on Base    https://sepolia.basescan.org/tx/${burned}`);
  const signed = await signedBurn(burned, target, { latestLedger: await stellar.latestLedger() });
  const delivery = await stellar.deliver(payer, { receiverId, ...signed });
  say(`  INV-2106: 5 USDC of 5 USDC  ${txLink(delivery)}`);
  return invoice;
}

async function balancedBooks(
  api: ApiCall,
  expectedMinor: string,
  assetContractId = asset.contractId,
): Promise<Books> {
  return until('the books to balance', async () => {
    const books = await api<Books>(`/books?assetContractId=${assetContractId}`);
    return books.status === 'balanced' && books.chain?.balanceMinor === expectedMinor
      ? books
      : undefined;
  });
}

async function check(
  state: State,
  api: ApiCall,
  invoices: Map<string, Invoice>,
  usdcInvoice: Invoice,
  baseInvoice: Invoice | null,
  settlement: Signer,
): Promise<void> {
  const results: [string, boolean][] = [];
  const record = (label: string, passed: boolean): void => {
    results.push([label, passed]);
    say(`  ${passed ? 'PASS' : 'FAIL'}  ${label}`);
  };
  const status = async (reference: string): Promise<string> =>
    (await api<Invoice>(`/invoices/${invoices.get(reference)?.id ?? ''}`)).status;

  say('\nChecking against the chain');
  await balancedBooks(api, units(273));
  record(`${money(273)} received, and the ledger matches the on-chain balance`, true);
  record(
    'invoices are paid, overpaid, partial and unpaid as expected',
    (await Promise.all(SAMPLE.map(({ invoice }) => status(invoice)))).join() ===
      'paid,overpaid,partial,unpaid',
  );

  const usdcTotal = String(BigInt(USDC_BILL) + BigInt(baseInvoice === null ? 0 : BASE_BILL));
  await balancedBooks(api, usdcTotal, USDC.contractId);
  record(
    "an invoice in Circle's USDC is paid, and its books match the chain on their own",
    (await api<Invoice>(`/invoices/${usdcInvoice.id}`)).status === 'paid',
  );
  if (baseInvoice !== null) {
    record(
      'USDC burned on Base pays its invoice on Stellar, to the last unit',
      (await api<Invoice>(`/invoices/${baseInvoice.id}`)).status === 'paid',
    );
  }

  const overpaidId = invoices.get('INV-2102')?.id ?? '';
  const [overpayment] = await api<{ eventId: string; fromAddress: string }[]>(
    `/payments?invoiceId=${overpaidId}`,
  );
  if (!overpayment) {
    throw new Error('The overpayment was not recorded');
  }
  const admin = keypairSigner(Keypair.fromSecret(state.adminSecret));
  const refund = {
    treasuryId: state.treasuryId,
    assetContractId: asset.contractId,
    to: overpayment.fromAddress,
    amountMinor: units(11.5),
    paymentRef: paymentRef(overpayment.eventId),
  };
  say(`  refund      ${txLink(await stellar.refund(admin, refund))}`);
  await balancedBooks(api, units(261.5));
  record(
    `refunding ${money(11.5)} turns the overpaid invoice into a paid one`,
    (await status('INV-2102')) === 'paid',
  );
  record(
    'the contract refuses to refund the same payment twice',
    await stellar.refund(admin, refund).then(
      () => false,
      () => true,
    ),
  );

  const stranger = keypairSigner(await stellar.createTestAccount());
  // The deployed contract lists the approvals it needs, and the client reads that.
  record(
    'a stranger cannot refund',
    await stellar.refund(stranger, { ...refund, paymentRef: paymentRef('another') }).then(
      () => false,
      (error: unknown) => String(error).includes("Only the treasury's admin account can refund"),
    ),
  );
  const sweepArgs = { treasuryId: state.treasuryId, assetContractId: asset.contractId };
  if (STABLECOIN) {
    const refusal = await stellar.settle(stranger, sweepArgs).then(
      () => '',
      (error: unknown) => String(error),
    );
    say(`  ${refusal}`);
    record(
      'settling waits, with a reason, until the settlement address accepts the asset',
      refusal.includes('has not accepted this asset'),
    );
    await balancedBooks(api, units(261.5));
    await stellar.trust(settlement, asset.contractId);
  }
  const sweep = await stellar.settle(stranger, sweepArgs);
  say(`  settlement  ${txLink(sweep)}`);
  const books = await balancedBooks(api, '0');
  record(
    `a stranger can settle, and all ${money(261.5)} go to the settlement address`,
    sweep.returnValue === BigInt(units(261.5)) && books.ledger.settledMinor === units(261.5),
  );

  // Settling one asset leaves the other where it is.
  await balancedBooks(api, usdcTotal, USDC.contractId);
  const usdcSweep = await stellar.settle(stranger, {
    ...sweepArgs,
    assetContractId: USDC.contractId,
  });
  say(`  settlement  ${txLink(usdcSweep)}`);
  await balancedBooks(api, '0', USDC.contractId);
  record('the USDC is settled separately, in full', usdcSweep.returnValue === BigInt(usdcTotal));

  if (issuer !== null) {
    // The asset contract announces this one as a mint and not as a transfer.
    const unpaidId = invoices.get('INV-2104')?.id ?? '';
    const [destination] = await api<{ address: string }[]>(`/destinations?invoiceId=${unpaidId}`);
    const payment = await stellar.transfer(issuer, {
      assetContractId: asset.contractId,
      to: destination?.address ?? '',
      amountMinor: units(18),
    });
    say(`  issuer pays ${txLink(payment)}`);
    await balancedBooks(api, units(18));
    record(
      `${money(18)} from the asset's own issuer pay an invoice like any other money`,
      (await status('INV-2104')) === 'paid',
    );
  }

  const more = (issuer === null ? 0 : 1) + (baseInvoice === null ? 0 : 1);
  const expected = {
    'payment.received': 5 + more,
    'invoice.paid': 3 + more,
    'payment.refunded': 1,
  };
  const total = Object.values(expected).reduce((sum, count) => sum + count, 0);
  const received = await until('webhooks', async () =>
    webhooks.length >= total ? webhooks : undefined,
  );
  record(
    'every webhook arrived once with a valid signature',
    received.every((webhook) => webhook.valid) &&
      Object.entries(expected).every(
        ([type, count]) => received.filter((webhook) => webhook.type === type).length === count,
      ),
  );

  const failed = results.filter(([, passed]) => !passed).length;
  say(failed === 0 ? `\nAll ${results.length} checks passed.` : `\n${failed} checks failed.`);
  process.exitCode = failed === 0 ? 0 : 1;
}

const webhooks: { type: string; valid: boolean }[] = [];

/** Verifies signatures independently of the code that creates them. */
function receiveWebhooks(secret: string): ReturnType<typeof createServer> {
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  return createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString();
      const { headers } = request;
      const signed = `${String(headers['webhook-id'])}.${String(headers['webhook-timestamp'])}.${body}`;
      const signature = createHmac('sha256', key).update(signed).digest('base64');
      webhooks.push({
        type: (JSON.parse(body) as { type: string }).type,
        valid: headers['webhook-signature'] === `v1,${signature}`,
      });
      response.writeHead(204).end();
    });
  }).listen(WEBHOOK_PORT, '127.0.0.1');
}

async function main(): Promise<void> {
  const [{ state, isNew, settlement }] = await Promise.all([
    setUp(),
    STABLECOIN ? issueStablecoin() : undefined,
  ]);
  const env = apiEnv(state);
  const api = apiClient(state);
  const receiver = CHECK ? receiveWebhooks(state.webhookSecret) : null;

  await run(['--filter', '@muxledger/api', 'db:migrate'], env);
  start('API', ['--filter', '@muxledger/api', 'exec', 'tsx', 'src/server.ts'], env);
  start('Worker', ['--filter', '@muxledger/api', 'exec', 'tsx', 'src/worker/main.ts'], env);
  await until('the API', () => api('/status'));

  if (CHECK && settlement) {
    const [invoices, usdcInvoice, baseInvoice] = await Promise.all([
      takePayments(api, state.treasuryId),
      takeUsdcPayment(api),
      FROM_BASE && state.receiverId ? takeBasePayment(api, state.receiverId) : null,
    ]);
    await check(state, api, invoices, usdcInvoice, baseInvoice, settlement);
    receiver?.close();
    stopAll();
    return;
  }

  start('Web app', ['--filter', '@muxledger/web', 'dev'], {
    API_BASE_URL: `http://127.0.0.1:${API_PORT}`,
    API_ACCESS_TOKEN: state.apiToken,
    DASHBOARD_PASSWORD: state.password,
    SESSION_SECRET: state.sessionSecret,
    ASSET_CODE: 'XLM',
    ASSET_DECIMALS: '7',
    MORE_ASSETS: `USDC:7:${USDC.contractId}`,
    CCTP_RECEIVER_ID: state.receiverId ?? '',
    DEMO_READ_ONLY_ENABLED: 'true',
    SANDBOX_ENABLED: 'true',
  });
  if (isNew) {
    await Promise.all([takePayments(api, state.treasuryId), takeUsdcPayment(api)]);
  }
  await until('the web app', async () =>
    (await fetch('http://localhost:3000/login')).ok ? true : undefined,
  );
  say(`
MuxLedger is running on Stellar testnet.

  Try it as a payer     http://localhost:3000
  Operator console      http://localhost:3000/login
  Operator password     ${state.password}
  Admin key, to refund  "adminSecret" in .demo/state.json (import it into a wallet)

Press Ctrl+C to stop. Your treasury and data stay in .demo/ for next time.`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopAll();
    process.exit(0);
  });
}

try {
  await main();
} catch (error) {
  say(`\n${error instanceof Error ? error.message : String(error)}`);
  stopAll();
  process.exit(1);
}
