import { decodeFunctionData, erc20Abi, parseAbi, slice, type Hex } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { USDC_ON_BASE, burnCalls, burnFor, quoteBurn, signedBurn } from './cctp';

const BURN = '0xa87a8b73f2af8da81991a1b27c934128a72da662721649fa087e7c2288827ab4';
/** What Circle signed for that transaction on Base Sepolia, which paid 5.000001 USDC. */
const MESSAGE: Hex =
  '0x00000001000000060000001b737827197b93aab2ea199d9628984d136dbdbac8351fbb20965da4a0160365630000000000000000000000008fe6b999dc680ccfdd5bf7eb0974218be2542daada6f9ee0786c812344d82817ef19b648b4af120f8bd10bf658e6b99eacff24b8005f894afb426e1dfc3d26ab7a1c6b058e432583fa4795091104e128130bbcd4000003e8000003e800000001000000000000000000000000036cbd53842c5426634e7929541ec2318f3dcf7e005f894afb426e1dfc3d26ab7a1c6b058e432583fa4795091104e128130bbcd400000000000000000000000000000000000000000000000000000000004c4dcb0000000000000000000000003f01600c7d716e0057424ca6c67dec68b01fc6e4000000000000000000000000000000000000000000000000000000000000028b000000000000000000000000000000000000000000000000000000000000028a0000000000000000000000000000000000000000000000000000000000639049fedcba9876543210';
const TARGET = {
  receiver: '0x005f894afb426e1dfc3d26ab7a1c6b058e432583fa4795091104e128130bbcd4',
  number: BigInt('0xfedcba9876543210').toString(),
} as const;
/** The ledger in which that signature runs out. */
const EXPIRES_AT = 6_525_001;
/** 1.3 hundredths of a percent, which Circle asked in December 2026. */
const RATE = 1300n;

describe('burnFor', () => {
  it('burns the least that brings the exact amount to Stellar', () => {
    for (const due of [1n, 769n, 770n, 7_692n, 5_000_000n, 25_000_000n, 123_456_789_012n]) {
      const { amount, maxFee } = burnFor(due, RATE);
      expect(amount - maxFee).toBe(due);
      expect(maxFee).toBe((amount * RATE) / 10_000_000n);
    }
    // Circle took 650 of these two, so it rounds down: 650.08 and 650.99.
    expect((5_000_651n * RATE) / 10_000_000n).toBe(650n);
    expect((5_007_600n * RATE) / 10_000_000n).toBe(650n);
  });

  it('burns just what is due when Circle asks nothing', () => {
    expect(burnFor(25_000_000n, 0n)).toEqual({ amount: 25_000_000n, maxFee: 0n });
  });
});

describe('burnCalls', () => {
  it('approves and burns the amount, for the receiver and the invoice', () => {
    const [approve, burn] = burnCalls({ amount: 5_000_650n, maxFee: 650n }, TARGET);
    const allowed = decodeFunctionData({ abi: erc20Abi, data: approve?.data ?? '0x' });
    expect(approve?.to).toBe(USDC_ON_BASE);
    expect(allowed).toEqual({ functionName: 'approve', args: [burn?.to, 5_000_650n] });

    // The function that Circle's contract has on Base Sepolia.
    expect(slice(burn?.data ?? '0x', 0, 4)).toBe('0x779b432d');
    const { args } = decodeFunctionData({
      abi: parseAbi([
        'function depositForBurnWithHook(uint256, uint32, bytes32, address, bytes32, uint256, uint32, bytes)',
      ]),
      data: burn?.data ?? '0x',
    });
    expect(args).toEqual([
      5_000_650n,
      27,
      TARGET.receiver,
      USDC_ON_BASE,
      TARGET.receiver,
      650n,
      1000,
      '0xfedcba9876543210',
    ]);
  });
});

describe('talking to Circle', () => {
  const ask = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
  const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  const complete = (message: Hex) => ({
    messages: [{ status: 'complete', message, attestation: '0xaa' }],
  });
  const pending = {
    messages: [{ status: 'pending_confirmations', message: '0x', attestation: '' }],
  };

  async function settle<T>(promise: Promise<T>) {
    const settled = promise.then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error: error as Error }),
    );
    await vi.advanceTimersByTimeAsync(180_000);
    return settled;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', ask);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    ask.mockReset();
  });

  it('rounds an amount up to what USDC has on Base', async () => {
    ask.mockImplementation(() => json([{ finalityThreshold: 1000, minimumFee: 0 }]));
    // 5.0000001 USDC does not exist there.
    await expect(quoteBurn('50000001')).resolves.toEqual({ amount: 5_000_001n, maxFee: 0n });
  });

  it('waits for the signature, over lost answers', async () => {
    ask
      .mockImplementationOnce(() => json({}, 404))
      .mockImplementationOnce(() => Promise.reject(new TypeError('offline')))
      .mockImplementationOnce(() => json(pending))
      .mockImplementation(() => json(complete(MESSAGE)));
    const onSlow = vi.fn();
    const { value } = await settle(signedBurn(BURN, TARGET, { latestLedger: 1, onSlow }));
    expect(value).toEqual({ message: MESSAGE, attestation: '0xaa' });
    expect(ask).toHaveBeenCalledTimes(4);
    expect(onSlow).not.toHaveBeenCalled();
  });

  it('says so when it takes long, and keeps waiting', async () => {
    ask.mockImplementation(() => json(pending));
    const onSlow = vi.fn();
    const waiting = signedBurn(BURN, TARGET, { latestLedger: 1, onSlow });
    await vi.advanceTimersByTimeAsync(300_000);
    expect(onSlow).toHaveBeenCalled();
    ask.mockImplementation(() => json(complete(MESSAGE)));
    expect((await settle(waiting)).value?.message).toBe(MESSAGE);
  });

  it('refuses a transaction that pays another invoice or another receiver', async () => {
    ask.mockImplementation(() => json(complete(MESSAGE)));
    for (const other of [
      { ...TARGET, number: '7' },
      { ...TARGET, receiver: `0x${'11'.repeat(32)}` as const },
    ]) {
      const { error } = await settle(signedBurn(BURN, other, { latestLedger: 1 }));
      expect(error).toMatchObject({
        message: 'That transaction on Base does not pay this invoice.',
        noPayment: true,
      });
    }
  });

  it('gives up on a transaction that Circle never saw', async () => {
    ask.mockImplementation(() => json({}, 404));
    const { error } = await settle(signedBurn(BURN, TARGET, { latestLedger: 1 }));
    expect(error?.message).toMatch(/^Circle does not know this transaction yet/);
    // It may still turn up, so nobody should throw it away.
    expect(error).toMatchObject({ noPayment: false });
  });

  it('has a signature that ran out made again, once', async () => {
    const renewed =
      `${MESSAGE.slice(0, 2 + 2 * 344)}${'0'.repeat(64)}${MESSAGE.slice(2 + 2 * 376)}` as Hex;
    let asked = 0;
    ask.mockImplementation((url, init) => {
      if (init?.method === 'POST') {
        asked += 1;
        expect(url).toMatch(
          /\/reattest\/0x737827197b93aab2ea199d9628984d136dbdbac8351fbb20965da4a016036563$/,
        );
        return json({});
      }
      return json(complete(ask.mock.calls.length > 5 ? renewed : MESSAGE));
    });
    const { value } = await settle(signedBurn(BURN, TARGET, { latestLedger: EXPIRES_AT }));
    expect(value?.message).toBe(renewed);
    expect(asked).toBe(1);
  });
});
