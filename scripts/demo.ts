/**
 * Runs MuxLedger against Stellar testnet with nothing prepared in advance.
 *
 *   pnpm demo         deploys your own treasury, takes real payments, and
 *                     leaves the app running
 *   pnpm demo:check   does the same without the web app, also settles, refunds
 *                     and receives webhooks, checks every result, and exits
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import { formatMuxedContractAddress, paymentRef } from '@muxledger/stellar';
import {
  Keypair,
  StellarClient,
  TESTNET_RPC_URL,
  keypairSigner,
  type SubmittedTransaction,
} from '@muxledger/stellar/client';

const ROOT = path.resolve(import.meta.dirname, '..');
const XLM = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const CHECK = process.argv.includes('--check');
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
const children: ChildProcess[] = [];

function say(message: string): void {
  process.stdout.write(`${message}\n`);
}

function xlm(amount: number): string {
  return String(BigInt(Math.round(amount * 100)) * 100_000n);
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

async function setUp(): Promise<{ state: State; isNew: boolean }> {
  if (existsSync(STATE_PATH)) {
    return { state: JSON.parse(readFileSync(STATE_PATH, 'utf8')) as State, isNew: false };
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
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), { mode: 0o600 });
  return { state, isNew: true };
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
    STELLAR_ASSET_CONTRACT_ID: XLM,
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
  const entries = await Promise.all(
    SAMPLE.map(async (sample) => {
      const customer = await api<{ id: string }>('/customers', {
        name: sample.customer,
        externalRef: sample.ref,
      });
      const invoice = await api<Invoice>('/invoices', {
        customerId: customer.id,
        reference: sample.invoice,
        amountMinor: xlm(sample.amount),
      });
      const { address } = await api<{ address: string }>('/destinations', {
        invoiceId: invoice.id,
      });
      if (sample.pays > 0) {
        const payer = keypairSigner(await stellar.createTestAccount());
        const payment = await stellar.transfer(payer, {
          assetContractId: XLM,
          to: address,
          amountMinor: xlm(sample.pays),
        });
        say(`  ${sample.invoice}: ${sample.pays} of ${sample.amount} XLM  ${txLink(payment)}`);
      }
      return [sample.invoice, invoice] as const;
    }),
  );

  const stranger = keypairSigner(await stellar.createTestAccount());
  const stray = await stellar.transfer(stranger, {
    assetContractId: XLM,
    to: formatMuxedContractAddress(treasuryId, '424242'),
    amountMinor: xlm(3),
  });
  say(`  3 XLM to an address nobody issued, so it has no owner  ${txLink(stray)}`);
  return new Map(entries);
}

async function balancedBooks(api: ApiCall, expectedMinor: string): Promise<Books> {
  return until('the books to balance', async () => {
    const books = await api<Books>('/books');
    return books.status === 'balanced' && books.chain?.balanceMinor === expectedMinor
      ? books
      : undefined;
  });
}

async function check(state: State, api: ApiCall, invoices: Map<string, Invoice>): Promise<void> {
  const results: [string, boolean][] = [];
  const record = (label: string, passed: boolean): void => {
    results.push([label, passed]);
    say(`  ${passed ? 'PASS' : 'FAIL'}  ${label}`);
  };
  const status = async (reference: string): Promise<string> =>
    (await api<Invoice>(`/invoices/${invoices.get(reference)?.id ?? ''}`)).status;

  say('\nChecking against the chain');
  await balancedBooks(api, xlm(273));
  record('273 XLM received, and the ledger matches the on-chain balance', true);
  record(
    'invoices are paid, overpaid, partial and unpaid as expected',
    (await Promise.all(SAMPLE.map(({ invoice }) => status(invoice)))).join() ===
      'paid,overpaid,partial,unpaid',
  );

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
    assetContractId: XLM,
    to: overpayment.fromAddress,
    amountMinor: xlm(11.5),
    paymentRef: paymentRef(overpayment.eventId),
  };
  say(`  refund      ${txLink(await stellar.refund(admin, refund))}`);
  await balancedBooks(api, xlm(261.5));
  record(
    'refunding 11.5 XLM turns the overpaid invoice into a paid one',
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
  record(
    'a stranger cannot refund',
    await stellar.refund(stranger, { ...refund, paymentRef: paymentRef('another') }).then(
      () => false,
      () => true,
    ),
  );
  const sweep = await stellar.settle(stranger, {
    treasuryId: state.treasuryId,
    assetContractId: XLM,
  });
  say(`  settlement  ${txLink(sweep)}`);
  const books = await balancedBooks(api, '0');
  record(
    'a stranger can settle, and all 261.5 XLM go to the settlement address',
    sweep.returnValue === BigInt(xlm(261.5)) && books.ledger.settledMinor === xlm(261.5),
  );

  const expected = {
    'payment.received': 4,
    'invoice.paid': 2,
    'payment.refunded': 1,
  };
  const received = await until('webhooks', async () =>
    webhooks.length >= 7 ? webhooks : undefined,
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
  const { state, isNew } = await setUp();
  const env = apiEnv(state);
  const api = apiClient(state);
  const receiver = CHECK ? receiveWebhooks(state.webhookSecret) : null;

  await run(['--filter', '@muxledger/api', 'db:migrate'], env);
  start('API', ['--filter', '@muxledger/api', 'exec', 'tsx', 'src/server.ts'], env);
  start('Worker', ['--filter', '@muxledger/api', 'exec', 'tsx', 'src/worker/main.ts'], env);
  await until('the API', () => api('/status'));

  if (CHECK) {
    await check(state, api, await takePayments(api, state.treasuryId));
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
    DEMO_READ_ONLY_ENABLED: 'true',
    SANDBOX_ENABLED: 'true',
  });
  if (isNew) {
    await takePayments(api, state.treasuryId);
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
