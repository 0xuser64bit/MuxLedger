import { URL } from 'node:url';

import { formatNonNegativeInteger } from '@muxledger/domain';
import { Address, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import type { ScVal } from '@stellar/stellar-sdk/xdr';
import { Server } from '@stellar/stellar-sdk/rpc';

import { isContractAddress } from './address.js';
import type { StellarContractEvent } from './sac-events.js';
import { decodeTreasuryTerms, type TreasuryTerms } from './treasury-terms.js';

const MAX_U32 = 0xffffffff;
const MAX_RPC_TIMEOUT_MS = 2_147_483_647;
export const MAX_EVENT_LIMIT = 10_000;
const DEFAULT_EVENT_LIMIT = 100;

export type RpcOperation =
  'config' | 'getEvents' | 'getHealth' | 'getLedgerEntries' | 'getTransaction';

export class StellarRpcError extends Error {
  readonly code = 'STELLAR_RPC_ERROR';
  readonly operation: RpcOperation;

  constructor(operation: RpcOperation, message = 'Stellar RPC request failed') {
    super(message);
    this.name = 'StellarRpcError';
    this.operation = operation;
  }
}

export interface StellarRpcHealth {
  readonly status: 'healthy';
  readonly latestLedger: number;
  readonly oldestLedger: number;
  readonly ledgerRetentionWindow: number;
}

/** Which events to read: the treasury's own, and asset transfers that touch it. */
export interface StellarEventsRequest {
  readonly assetContractId: string;
  readonly treasuryContractId: string;
  readonly startLedger: number;
  /** Exclusive. */
  readonly endLedger: number;
  readonly limit?: number;
}

export interface StellarEventsPage {
  readonly events: readonly StellarContractEvent[];
  /**
   * The last ledger this page covers in full. The RPC scans a limited number of
   * ledgers per request, so a page with few events, or none, does not mean the
   * requested range is done.
   */
  readonly completeThroughLedger: number;
  readonly latestLedger: number;
  readonly oldestLedger: number;
}

export interface StellarTransactionResult {
  readonly status: 'SUCCESS' | 'FAILED' | 'NOT_FOUND';
  readonly txHash: string;
  readonly ledger: number | null;
}

/** What the chain says about the treasury, all from one ledger. */
export interface StellarTreasury {
  /** How much of the asset the treasury holds. */
  readonly balanceMinor: string;
  /** The ledger that last changed this balance, or `null` if it never held any. */
  readonly lastModifiedLedger: number | null;
  /** The ledger the RPC node had reached when it answered. */
  readonly asOfLedger: number;
  /** `null` if the contract is not a MuxLedger treasury. */
  readonly terms: TreasuryTerms | null;
}

export interface SorobanRpcClient {
  getHealth(): Promise<StellarRpcHealth>;
  getEvents(request: StellarEventsRequest): Promise<StellarEventsPage>;
  getTransaction(txHash: string): Promise<StellarTransactionResult>;
  getTreasury(assetContractId: string, treasuryContractId: string): Promise<StellarTreasury>;
}

export interface SorobanRpcClientOptions {
  readonly rpcUrl: string;
  readonly timeoutMs?: number;
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

/**
 * Accepts HTTPS RPC URLs and HTTP only for loopback hosts. Embedded credentials
 * are rejected so secrets never live in a committed or logged URL.
 */
export function isAllowedStellarRpcUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  try {
    const url = new URL(value);
    if (url.username || url.password || url.hostname.length === 0) {
      return false;
    }
    if (url.protocol === 'https:') {
      return true;
    }
    return url.protocol === 'http:' && isLoopbackHostname(url.hostname);
  } catch {
    return false;
  }
}

function parseLedgerValue(value: unknown, operation: RpcOperation): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > MAX_U32) {
    throw new StellarRpcError(operation, 'Stellar RPC returned an invalid ledger value');
  }
  return value;
}

function parseNonNegativeInteger(
  value: unknown,
  operation: RpcOperation,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw new StellarRpcError(operation, 'Stellar RPC returned an invalid numeric value');
  }
  return value;
}

function parseNonEmptyString(value: unknown, operation: RpcOperation): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new StellarRpcError(operation, 'Stellar RPC returned an invalid string value');
  }
  return value;
}

function validateEventRequest(request: StellarEventsRequest): void {
  if (
    !isContractAddress(request.assetContractId) ||
    !isContractAddress(request.treasuryContractId)
  ) {
    throw new StellarRpcError('getEvents', 'Invalid contract filter');
  }

  const limit = request.limit ?? DEFAULT_EVENT_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_EVENT_LIMIT) {
    throw new StellarRpcError('getEvents', 'Invalid event limit');
  }

  if (
    !Number.isSafeInteger(request.startLedger) ||
    !Number.isSafeInteger(request.endLedger) ||
    request.startLedger < 0 ||
    request.startLedger > MAX_U32 ||
    request.endLedger < 0 ||
    request.endLedger > MAX_U32 ||
    request.endLedger <= request.startLedger
  ) {
    throw new StellarRpcError('getEvents', 'Invalid event ledger range');
  }
}

/**
 * Asks for only the transfers to or from the treasury. A busy asset such as XLM
 * has dozens of transfers per ledger, and nearly all of them are someone else's.
 */
function treasuryEventFilters({ assetContractId, treasuryContractId }: StellarEventsRequest) {
  const named = (event: string) => nativeToScVal(event, { type: 'symbol' }).toXDR('base64');
  const treasury = new Address(treasuryContractId).toScVal().toXDR('base64');
  return [
    {
      type: 'contract' as const,
      contractIds: [assetContractId],
      // `**` matches any further topics, so an unexpected shape still arrives
      // and stops the scan instead of being filtered out unseen.
      topics: [
        [named('transfer'), '*', treasury, '**'],
        [named('transfer'), treasury, '**'],
        // Transfers from and to the asset's issuer, and what it takes back. The RPC
        // allows five patterns, so another one needs a filter of its own.
        [named('mint'), treasury, '**'],
        [named('burn'), treasury, '**'],
        [named('clawback'), treasury, '**'],
      ],
    },
    { type: 'contract' as const, contractIds: [treasuryContractId] },
  ];
}

/** A cursor is a position in the chain, with the ledger in its upper 32 bits. */
function cursorLedger(cursor: string): number {
  const position = /^(\d{1,19})-\d+$/.exec(cursor)?.[1];
  if (position === undefined) {
    throw new StellarRpcError('getEvents', 'Stellar RPC returned an invalid event cursor');
  }
  return parseLedgerValue(Number(BigInt(position) >> 32n), 'getEvents');
}

function mapEvent(raw: unknown): StellarContractEvent {
  const operation: RpcOperation = 'getEvents';

  if (typeof raw !== 'object' || raw === null) {
    throw new StellarRpcError(operation, 'Stellar RPC returned an invalid event');
  }

  const event = raw as Record<string, unknown>;
  let contract: string | null = null;

  if (event.contractId !== undefined && event.contractId !== null) {
    const candidate = event.contractId;
    if (typeof candidate !== 'object' || !('contractId' in candidate)) {
      throw new StellarRpcError(operation, 'Stellar RPC returned an invalid event contract');
    }
    const getter = (candidate as { contractId?: unknown }).contractId;
    if (typeof getter !== 'function') {
      throw new StellarRpcError(operation, 'Stellar RPC returned an invalid event contract');
    }
    let value: unknown;
    try {
      value = (getter as () => unknown).call(candidate);
    } catch {
      throw new StellarRpcError(operation, 'Stellar RPC returned an invalid event contract');
    }
    if (typeof value !== 'string' || !isContractAddress(value)) {
      throw new StellarRpcError(operation, 'Stellar RPC returned an invalid event contract');
    }
    contract = value;
  }

  if (event.type !== 'contract' && event.type !== 'system') {
    throw new StellarRpcError(operation, 'Stellar RPC returned an invalid event type');
  }

  if (event.type === 'contract' && contract === null) {
    throw new StellarRpcError(
      operation,
      'Stellar RPC returned a contract event without a contract',
    );
  }

  if (!Array.isArray(event.topic) || event.value === undefined) {
    throw new StellarRpcError(operation, 'Stellar RPC returned invalid event data');
  }

  if (
    event.inSuccessfulContractCall !== undefined &&
    typeof event.inSuccessfulContractCall !== 'boolean'
  ) {
    throw new StellarRpcError(operation, 'Stellar RPC returned invalid event success state');
  }

  const mapped: StellarContractEvent = {
    id: parseNonEmptyString(event.id, operation),
    type: event.type,
    ledger: parseLedgerValue(event.ledger, operation),
    ledgerClosedAt: parseNonEmptyString(event.ledgerClosedAt, operation),
    transactionIndex: parseNonNegativeInteger(event.transactionIndex, operation, MAX_U32),
    operationIndex: parseNonNegativeInteger(event.operationIndex, operation, MAX_U32),
    txHash: parseNonEmptyString(event.txHash, operation).toLowerCase(),
    contractId: contract,
    topics: event.topic as readonly ScVal[],
    value: event.value as ScVal,
    ...(typeof event.inSuccessfulContractCall === 'boolean'
      ? { inSuccessfulContractCall: event.inSuccessfulContractCall }
      : {}),
  };

  return mapped;
}

function contractDataKey(contractId: string, key: ScVal): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      durability: xdr.ContractDataDurability.persistent,
      key,
    }),
  );
}

/**
 * Creates the Soroban RPC client boundary. Raw SDK and transport errors become
 * safe errors that do not expose URLs, payloads, or arbitrary RPC text.
 */
export function createSorobanRpcClient({
  rpcUrl,
  timeoutMs = 10_000,
}: SorobanRpcClientOptions): SorobanRpcClient {
  if (!isAllowedStellarRpcUrl(rpcUrl)) {
    throw new StellarRpcError('config', 'Invalid Stellar RPC URL');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_RPC_TIMEOUT_MS) {
    throw new StellarRpcError('config', 'Invalid Stellar RPC timeout');
  }

  const url = new URL(rpcUrl);
  const server = new Server(rpcUrl, {
    allowHttp: url.protocol === 'http:',
    timeout: timeoutMs,
  });

  return {
    async getHealth(): Promise<StellarRpcHealth> {
      let raw: unknown;
      try {
        raw = await server.getHealth();
      } catch {
        throw new StellarRpcError('getHealth');
      }

      if (typeof raw !== 'object' || raw === null) {
        throw new StellarRpcError('getHealth', 'Stellar RPC returned an invalid health response');
      }
      const health = raw as Record<string, unknown>;
      if (health.status !== 'healthy') {
        throw new StellarRpcError('getHealth', 'Stellar RPC is not healthy');
      }

      return {
        status: 'healthy',
        latestLedger: parseLedgerValue(health.latestLedger, 'getHealth'),
        oldestLedger: parseLedgerValue(health.oldestLedger, 'getHealth'),
        ledgerRetentionWindow: parseNonNegativeInteger(
          health.ledgerRetentionWindow,
          'getHealth',
          MAX_U32,
        ),
      };
    },

    async getEvents(request: StellarEventsRequest): Promise<StellarEventsPage> {
      validateEventRequest(request);

      const filters = treasuryEventFilters(request);
      const limit = request.limit ?? DEFAULT_EVENT_LIMIT;

      let raw: unknown;
      try {
        raw = await server.getEvents({
          startLedger: request.startLedger,
          endLedger: request.endLedger,
          filters,
          limit,
        });
      } catch {
        throw new StellarRpcError('getEvents');
      }

      if (typeof raw !== 'object' || raw === null) {
        throw new StellarRpcError('getEvents', 'Stellar RPC returned an invalid events response');
      }
      const page = raw as Record<string, unknown>;
      if (!Array.isArray(page.events)) {
        throw new StellarRpcError('getEvents', 'Stellar RPC returned invalid events');
      }

      const reached = cursorLedger(parseNonEmptyString(page.cursor, 'getEvents'));
      return {
        events: page.events.map(mapEvent),
        // A full page may end in the middle of a ledger.
        completeThroughLedger: page.events.length >= limit ? reached - 1 : reached,
        latestLedger: parseLedgerValue(page.latestLedger, 'getEvents'),
        oldestLedger: parseLedgerValue(page.oldestLedger, 'getEvents'),
      };
    },

    async getTransaction(txHash: string): Promise<StellarTransactionResult> {
      if (typeof txHash !== 'string' || txHash.length === 0) {
        throw new StellarRpcError('getTransaction', 'Invalid transaction hash');
      }

      let raw: unknown;
      try {
        raw = await server.getTransaction(txHash);
      } catch {
        throw new StellarRpcError('getTransaction');
      }

      if (typeof raw !== 'object' || raw === null) {
        throw new StellarRpcError(
          'getTransaction',
          'Stellar RPC returned an invalid transaction response',
        );
      }
      const transaction = raw as Record<string, unknown>;
      const responseHash = parseNonEmptyString(transaction.txHash, 'getTransaction').toLowerCase();

      if (transaction.status === 'SUCCESS' || transaction.status === 'FAILED') {
        return {
          status: transaction.status,
          txHash: responseHash,
          ledger: parseLedgerValue(transaction.ledger, 'getTransaction'),
        };
      }

      if (transaction.status === 'NOT_FOUND') {
        return { status: 'NOT_FOUND', txHash: responseHash, ledger: null };
      }

      throw new StellarRpcError(
        'getTransaction',
        'Stellar RPC returned an invalid transaction status',
      );
    },

    async getTreasury(
      assetContractId: string,
      treasuryContractId: string,
    ): Promise<StellarTreasury> {
      if (!isContractAddress(assetContractId) || !isContractAddress(treasuryContractId)) {
        throw new StellarRpcError('getLedgerEntries', 'Invalid contract address');
      }

      const balanceKey = contractDataKey(
        assetContractId,
        nativeToScVal(['Balance', treasuryContractId], { type: ['symbol', 'address'] }),
      );
      const instanceKey = contractDataKey(
        treasuryContractId,
        xdr.ScVal.scvLedgerKeyContractInstance(),
      );

      try {
        const { entries, latestLedger } = await server.getLedgerEntries(balanceKey, instanceKey);
        const asOfLedger = parseLedgerValue(latestLedger, 'getLedgerEntries');
        let balance = { balanceMinor: '0', lastModifiedLedger: null as number | null };
        let terms: TreasuryTerms | null = null;

        // An entry that does not exist is left out, so position says nothing.
        for (const { val, lastModifiedLedgerSeq } of entries) {
          if (val.type !== 'contractData') {
            throw new TypeError('Unexpected ledger entry');
          }
          const data = val.value.val;
          if (data.type === 'scvContractInstance') {
            terms = decodeTreasuryTerms(data, assetContractId);
            continue;
          }
          const { amount } = scValToNative(data) as { amount?: unknown };
          if (typeof amount !== 'bigint') {
            throw new TypeError('Unexpected balance entry');
          }
          balance = {
            balanceMinor: formatNonNegativeInteger(amount),
            lastModifiedLedger: parseLedgerValue(lastModifiedLedgerSeq, 'getLedgerEntries'),
          };
        }
        return { ...balance, asOfLedger, terms };
      } catch {
        throw new StellarRpcError('getLedgerEntries');
      }
    },
  };
}
