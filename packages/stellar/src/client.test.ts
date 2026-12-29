import { Address, Keypair, type Transaction, xdr } from '@stellar/stellar-sdk';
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

describe('StellarClient.buyWithXlm', () => {
  const USDC = { code: 'USDC', issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5' };

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-29T00:00:00Z') });
    vi.spyOn(Server.prototype, 'getLedgerEntries').mockResolvedValue({
      latestLedger: 1,
      entries: [{ val: { type: 'account', value: { seqNum: 1n } } }],
    } as unknown as Api.GetLedgerEntriesResponse);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function buy(amountMinor = '250000001') {
    const settled = new StellarClient().buyWithXlm(signer, { ...USDC, amountMinor }).then(
      () => null,
      (error: unknown) => error,
    );
    return vi.advanceTimersByTimeAsync(120_000).then(() => settled);
  }

  it('accepts the asset and buys the exact amount, in one transaction', async () => {
    const send = vi.spyOn(Server.prototype, 'sendTransaction').mockResolvedValue(accepted);
    vi.spyOn(Server.prototype, 'getTransaction').mockImplementation(() => answer('SUCCESS'));

    expect(await buy()).toBeNull();
    const sent = send.mock.calls[0]?.[0] as Transaction;
    expect(sent.operations).toMatchObject([
      { type: 'changeTrust', line: USDC },
      {
        type: 'pathPaymentStrictReceive',
        destination: signer.address,
        destAsset: USDC,
        destAmount: '25.0000001',
      },
    ]);
    await buy('1');
    expect((send.mock.calls[1]?.[0] as Transaction).operations[1]).toMatchObject({
      destAmount: '0.0000001',
    });
  });

  const failedWith = (outcome: xdr.PathPaymentStrictReceiveResult) =>
    vi.spyOn(Server.prototype, 'getTransaction').mockResolvedValue({
      status: 'FAILED',
      latestLedgerCloseTime: seconds(),
      resultXdr: {
        result: xdr.TransactionResultResult.txFailed([
          xdr.OperationResult.opInner(
            xdr.OperationResultTr.changeTrust(xdr.ChangeTrustResult.changeTrustSuccess()),
          ),
          xdr.OperationResult.opInner(xdr.OperationResultTr.pathPaymentStrictReceive(outcome)),
        ]),
      },
    } as unknown as Api.GetTransactionResponse);

  it('tells an account that ran out of XLM from an exchange that ran out of the asset', async () => {
    vi.spyOn(Server.prototype, 'sendTransaction').mockResolvedValue(accepted);
    failedWith(xdr.PathPaymentStrictReceiveResult.pathPaymentStrictReceiveUnderfunded());
    // The code that makes the checkout start over with a new account.
    expect(await buy()).toMatchObject({ code: 'NOT_FUNDED' });

    failedWith(xdr.PathPaymentStrictReceiveResult.pathPaymentStrictReceiveOverSendmax());
    expect(await buy()).toMatchObject({
      code: 'REJECTED',
      message: expect.stringContaining('cannot sell that much'),
    });
    failedWith(xdr.PathPaymentStrictReceiveResult.pathPaymentStrictReceiveMalformed());
    expect(await buy()).toMatchObject({
      code: 'REJECTED',
      message: 'The transaction failed on Stellar. No money moved.',
    });
  });

  it('never leaves a payer wondering about a purchase, because nothing was paid', async () => {
    vi.spyOn(Server.prototype, 'sendTransaction').mockResolvedValue(accepted);
    vi.spyOn(Server.prototype, 'getTransaction').mockImplementation(offline);
    expect(await buy()).toMatchObject({ code: 'UNREACHABLE', hash: null });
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

describe('StellarClient and payments from Base', () => {
  const RECEIVER = 'CAAF7CKK7NBG4HP4HUTKW6Q4NMCY4QZFQP5EPFIJCECOCKATBO6NICAN';
  const TREASURY = 'CC7JWF2R66UHDGXKQNHQDDPX3EFWYNVBSR5AY477FNAO64474KXWTJX5';
  const target = (address: string) =>
    new StellarClient().cctpTarget({ receiverId: RECEIVER, address });
  const serves = (treasury: string) =>
    vi.spyOn(Server.prototype, 'simulateTransaction').mockResolvedValue({
      transactionData: {},
      result: { auth: [], retval: new Address(treasury).toScVal() },
    } as unknown as Api.SimulateTransactionResponse);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names an address the way the message does that paid it on testnet', async () => {
    serves(TREASURY);
    // From Base transaction 0xa87a8b73f2af8da81991a1b27c934128a72da662721649fa087e7c2288827ab4.
    const number = BigInt('0xfedcba9876543210').toString();
    await expect(target(formatMuxedContractAddress(TREASURY, number))).resolves.toEqual({
      receiver: '0x005f894afb426e1dfc3d26ab7a1c6b058e432583fa4795091104e128130bbcd4',
      number,
    });
  });

  it('refuses a receiver that would pay into another treasury', async () => {
    serves(ASSET);
    await expect(target(formatMuxedContractAddress(TREASURY, '7'))).rejects.toMatchObject({
      code: 'REJECTED',
      message: 'Payments from Base are not set up for this treasury. Nothing was sent.',
    });
  });

  it('tells a payment that was delivered before from one that failed', async () => {
    vi.spyOn(Server.prototype, 'getLedgerEntries').mockResolvedValue({
      latestLedger: 1,
      entries: [{ val: { type: 'account', value: { seqNum: 1n } } }],
    } as unknown as Api.GetLedgerEntriesResponse);
    const send = vi.spyOn(Server.prototype, 'sendTransaction');
    vi.spyOn(Server.prototype, 'simulateTransaction').mockResolvedValue({
      error: 'HostError: Error(Contract, #6908)',
    } as unknown as Api.SimulateTransactionResponse);

    await expect(
      new StellarClient().deliver(signer, {
        receiverId: RECEIVER,
        message: '0x00',
        attestation: '0x00',
      }),
    ).rejects.toMatchObject({ code: 'DELIVERED' });
    expect(send).not.toHaveBeenCalled();
  });
});
