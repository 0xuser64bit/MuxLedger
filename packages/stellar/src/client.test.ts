import { Keypair } from '@stellar/stellar-sdk';
import { type Api, Server } from '@stellar/stellar-sdk/rpc';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatMuxedContractAddress } from './address.js';
import { StellarClient, keypairSigner } from './client.js';

const ASSET = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const signer = keypairSigner(Keypair.random());

const offline = () => Promise.reject(new TypeError('Failed to fetch'));
const seconds = () => Math.floor(Date.now() / 1000);
const accepted = { status: 'PENDING' } as Api.SendTransactionResponse;
const answer = (status: string) =>
  Promise.resolve({
    status,
    latestLedgerCloseTime: seconds(),
  } as unknown as Api.GetTransactionResponse);

function pay() {
  const settled = new StellarClient()
    .transfer(signer, { assetContractId: ASSET, to: signer.address, amountMinor: '1' })
    .then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    );
  return vi.advanceTimersByTimeAsync(120_000).then(() => settled);
}

describe('StellarClient.transfer', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-23T00:00:00Z') });
    vi.spyOn(Server.prototype, 'getLedgerEntries').mockResolvedValue({
      latestLedger: 1,
      entries: [{ val: { type: 'account', value: { seqNum: 1n } } }],
    } as unknown as Api.GetLedgerEntriesResponse);
    // Simulation builds real XDR, which these tests are not about.
    vi.spyOn(Server.prototype, 'simulateTransaction').mockResolvedValue({
      _parsed: true,
      minResourceFee: '1',
      transactionData: { build: () => undefined },
      result: { auth: [] },
    } as unknown as Api.SimulateTransactionResponse);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('survives lost answers after the payment was sent', async () => {
    vi.spyOn(Server.prototype, 'sendTransaction').mockResolvedValue(accepted);
    const poll = vi
      .spyOn(Server.prototype, 'getTransaction')
      .mockImplementationOnce(offline)
      .mockImplementationOnce(() => answer('NOT_FOUND'))
      .mockImplementationOnce(offline)
      .mockImplementation(() => answer('SUCCESS'));

    const { value, error } = await pay();
    expect(error).toBeNull();
    expect(value?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(poll).toHaveBeenCalledTimes(4);
  });

  it('sends the same transaction again when the network is busy or silent', async () => {
    const send = vi
      .spyOn(Server.prototype, 'sendTransaction')
      .mockResolvedValueOnce({ status: 'TRY_AGAIN_LATER' } as Api.SendTransactionResponse)
      .mockImplementationOnce(offline)
      // The silent attempt had arrived, so its sequence number is now used up.
      .mockResolvedValueOnce({ status: 'ERROR' } as Api.SendTransactionResponse);
    vi.spyOn(Server.prototype, 'getTransaction')
      .mockImplementationOnce(() => answer('NOT_FOUND'))
      .mockImplementationOnce(() => answer('NOT_FOUND'))
      .mockImplementation(() => answer('SUCCESS'));

    const { error } = await pay();
    expect(error).toBeNull();
    const hashes = send.mock.calls.map(([sent]) => Buffer.from(sent.hash()).toString('hex'));
    expect(hashes).toHaveLength(3);
    expect(new Set(hashes).size).toBe(1);
  });

  it('reports an unknown outcome, with the hash, only when the network goes silent', async () => {
    vi.spyOn(Server.prototype, 'sendTransaction').mockResolvedValue(accepted);
    vi.spyOn(Server.prototype, 'getTransaction').mockImplementation(offline);

    const { error } = await pay();
    expect(error).toMatchObject({ code: 'UNCONFIRMED', hash: expect.stringMatching(/^\w{64}$/) });
  });

  it('says a payment is safe to repeat once its time limit has passed on the ledger', async () => {
    vi.spyOn(Server.prototype, 'sendTransaction').mockResolvedValue(accepted);
    vi.spyOn(Server.prototype, 'getTransaction').mockImplementation(() => answer('NOT_FOUND'));

    expect((await pay()).error).toMatchObject({ code: 'EXPIRED' });
  });

  it('separates an unreachable network from an account that does not exist', async () => {
    const send = vi.spyOn(Server.prototype, 'sendTransaction');
    const load = vi.spyOn(Server.prototype, 'getLedgerEntries').mockImplementation(offline);
    expect((await pay()).error).toMatchObject({ code: 'UNREACHABLE' });

    load.mockResolvedValue({ latestLedger: 1, entries: [] });
    expect((await pay()).error).toMatchObject({ code: 'NOT_FUNDED' });
    expect(send).not.toHaveBeenCalled();
  });

  const refuseWith = (code: number) =>
    vi.spyOn(Server.prototype, 'simulateTransaction').mockResolvedValue({
      error: `HostError: Error(Contract, #${code})`,
    } as unknown as Api.SimulateTransactionResponse);

  it('explains a contract error in words', async () => {
    refuseWith(10);
    expect((await pay()).error).toMatchObject({
      code: 'NOT_FUNDED',
      message: 'This account does not hold enough to pay that amount.',
    });
  });

  it('says who has not accepted the asset yet', async () => {
    const send = vi.spyOn(Server.prototype, 'sendTransaction');
    refuseWith(13);
    const client = new StellarClient();
    const treasury = { treasuryId: ASSET, assetContractId: ASSET };

    expect((await pay()).error).toMatchObject({
      code: 'NOT_FUNDED',
      message: expect.stringContaining('This account does not hold the asset'),
    });
    await expect(client.settle(signer, treasury)).rejects.toMatchObject({
      code: 'REJECTED',
      message: expect.stringContaining('The payout account has not accepted this asset'),
    });
    await expect(
      client.refund(signer, {
        ...treasury,
        to: signer.address,
        amountMinor: '1',
        paymentRef: '00'.repeat(32),
      }),
    ).rejects.toMatchObject({
      code: 'REJECTED',
      message: expect.stringContaining('That account does not accept this asset'),
    });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('StellarClient.refund', () => {
  const OTHER = 'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526';
  const sign = vi.fn(signer.sign);
  const refund = (to: string) =>
    new StellarClient().refund(
      { ...signer, sign },
      {
        treasuryId: ASSET,
        assetContractId: OTHER,
        to,
        amountMinor: '1',
        paymentRef: '00'.repeat(32),
      },
    );

  beforeEach(() => {
    sign.mockClear();
    vi.spyOn(Server.prototype, 'getLedgerEntries').mockResolvedValue({
      latestLedger: 1,
      entries: [{ val: { type: 'account', value: { seqNum: 1n } } }],
    } as unknown as Api.GetLedgerEntriesResponse);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The contract accepts it, and the payment could never be refunded again.
  // Testnet tx 078e78b6c89a051db7870ac03a92a6a00ec7308e4b9c1ca05ed066229e2e2f10
  it.each([
    ['its own address', ASSET],
    ['one of its deposit addresses', formatMuxedContractAddress(ASSET, '78')],
  ])('does not send money back to the treasury, at %s', async (_label, to) => {
    const simulate = vi.spyOn(Server.prototype, 'simulateTransaction');
    await expect(refund(to)).rejects.toMatchObject({
      code: 'REJECTED',
      message: expect.stringContaining('belongs to the treasury itself'),
    });
    expect(simulate).not.toHaveBeenCalled();
  });

  // Testnet tx 1c93f757eb88eb54b0d464283d728943a6b98df0fa85dd3af9469ed9fca3247c
  it('does not ask an account to sign what only the admin can', async () => {
    vi.spyOn(Server.prototype, 'simulateTransaction').mockResolvedValue({
      _parsed: true,
      minResourceFee: '1',
      transactionData: { build: () => undefined },
      result: { auth: [{ credentials: { type: 'sorobanCredentialsAddress' } }] },
    } as unknown as Api.SimulateTransactionResponse);
    await expect(refund(signer.address)).rejects.toMatchObject({
      code: 'REJECTED',
      message: expect.stringContaining("Only the treasury's admin account can refund"),
    });
    expect(sign).not.toHaveBeenCalled();
  });
});

describe('StellarClient.createTestAccount', () => {
  const missing = { latestLedger: 1, entries: [] } as unknown as Api.GetLedgerEntriesResponse;
  const funded = {
    latestLedger: 1,
    entries: [{ val: { type: 'account', value: { seqNum: 1n } } }],
  } as unknown as Api.GetLedgerEntriesResponse;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function create() {
    const settled = new StellarClient().createTestAccount().then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    );
    return vi.advanceTimersByTimeAsync(60_000).then(() => settled);
  }

  it('asks again for the same account when the faucet turns it down', async () => {
    const faucet = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementationOnce(offline)
      .mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', faucet);
    vi.spyOn(Server.prototype, 'getLedgerEntries')
      .mockResolvedValueOnce(missing)
      .mockResolvedValueOnce(missing)
      .mockResolvedValueOnce(missing)
      .mockResolvedValue(funded);

    const { value } = await create();
    expect(faucet).toHaveBeenCalledTimes(3);
    expect(new Set(faucet.mock.calls.map(([url]) => String(url))).size).toBe(1);
    expect(String(faucet.mock.calls[0]?.[0])).toContain(value?.publicKey());
  });

  it('uses an account that was funded although the answer got lost', async () => {
    const faucet = vi.fn<typeof fetch>().mockImplementation(offline);
    vi.stubGlobal('fetch', faucet);
    vi.spyOn(Server.prototype, 'getLedgerEntries').mockResolvedValue(funded);
    expect((await create()).error).toBeNull();
    expect(faucet).toHaveBeenCalledTimes(1);
  });

  it('says so when the faucet keeps refusing', async () => {
    const faucet = vi.fn<typeof fetch>().mockImplementation(offline);
    vi.stubGlobal('fetch', faucet);
    vi.spyOn(Server.prototype, 'getLedgerEntries').mockResolvedValue(missing);
    expect((await create()).error).toMatchObject({ code: 'UNREACHABLE' });
    expect(faucet).toHaveBeenCalledTimes(3);
  });
});
