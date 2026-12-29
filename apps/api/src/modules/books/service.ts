import { and, desc, eq, exists, lt, sql } from 'drizzle-orm';

import { acceptedAssets, type Env } from '../../config/env.js';
import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { chainPayments, ingestionCursors, refunds, treasuryMovements } from '../../db/schema.js';
import { assetNotAccepted } from '../../lib/errors.js';
import { ingestionStreamKey } from '../ingestion/stream-key.js';
import { atLeastZero } from '../reconciliation/net-received.js';

export type BooksStatus = 'balanced' | 'catching_up' | 'mismatch' | 'unchecked';

export interface TreasuryMovementRecord {
  readonly eventId: string;
  readonly kind: 'settlement' | 'refund' | 'untagged_deposit' | 'clawback';
  readonly counterparty: string;
  readonly amountMinor: string;
  readonly txHash: string;
  readonly ledger: number;
  readonly eventLedgerClosedAt: string;
}

export interface Books {
  readonly status: BooksStatus;
  readonly contractId: string;
  readonly assetContractId: string;
  readonly ledger: {
    readonly paymentsMinor: string;
    readonly untaggedDepositsMinor: string;
    readonly settledMinor: string;
    readonly refundedMinor: string;
    /** Taken back by the asset's issuer, which some assets allow. */
    readonly clawedBackMinor: string;
    /** What the treasury should hold: deposits minus everything that left. */
    readonly expectedBalanceMinor: string;
  };
  readonly chain: {
    readonly balanceMinor: string;
    readonly lastModifiedLedger: number | null;
    readonly checkedAt: string;
  } | null;
  /** What the contract stores about itself, or `null` until it has been read. */
  readonly treasury: {
    readonly admin: string;
    readonly settlementAddress: string;
    readonly reserveMinor: string;
    /** What `settle` would send now: the balance above the reserve. */
    readonly availableToSettleMinor: string | null;
  } | null;
  /** Chain balance minus expected balance. Signed. */
  readonly differenceMinor: string | null;
  readonly verifiedThroughLedger: number | null;
  readonly movements: readonly TreasuryMovementRecord[];
}

export interface BooksServiceDeps {
  readonly database: DatabaseClient;
  readonly config: Pick<
    Env,
    'STELLAR_CONTRACT_ID' | 'STELLAR_ASSET_CONTRACT_ID' | 'STELLAR_MORE_ASSET_CONTRACT_IDS'
  >;
}

/**
 * Compares what the ledger says the treasury holds with what the chain says.
 *
 * The chain reports the ledger that last changed the balance. If ingestion has
 * scanned past it, both sides describe the same history and must agree exactly.
 * If not, a transfer is still on its way in and no verdict is given.
 */
export class BooksService {
  private readonly db: DrizzleDatabase;
  private readonly contractId: string;
  private readonly assets: ReturnType<typeof acceptedAssets>;

  constructor({ database, config }: BooksServiceDeps) {
    this.db = database.db;
    this.contractId = config.STELLAR_CONTRACT_ID;
    this.assets = acceptedAssets(config);
  }

  /** Each asset has books of its own, because the contract holds a balance in each. */
  getBooks(assetContractId: string = this.assets[0]): Books {
    if (!this.assets.includes(assetContractId)) {
      throw assetNotAccepted();
    }
    // One read transaction, so the worker cannot commit between the queries.
    return this.db.transaction((tx) => this.read(tx, assetContractId));
  }

  getAllBooks(): Books[] {
    return this.assets.map((asset) => this.getBooks(asset));
  }

  private read(db: Pick<DrizzleDatabase, 'select'>, assetContractId: string): Books {
    const cursor = db
      .select()
      .from(ingestionCursors)
      .where(eq(ingestionCursors.streamKey, ingestionStreamKey(assetContractId, this.contractId)))
      .get();
    const nextLedger = cursor?.nextLedger ?? null;

    // The worker stores a transfer moments before it moves the cursor and stores
    // the new balance. Until then the transfer has no balance to be compared with.
    const inScope = (
      table: typeof chainPayments | typeof treasuryMovements,
    ): ReturnType<typeof and> =>
      and(
        eq(table.contractId, this.contractId),
        eq(table.assetContractId, assetContractId),
        nextLedger === null ? undefined : lt(table.ledger, nextLedger),
      );
    const isRefund = exists(
      db
        .select({ one: sql`1` })
        .from(refunds)
        .where(
          and(
            eq(refunds.txHash, treasuryMovements.txHash),
            eq(refunds.contractId, treasuryMovements.contractId),
            eq(refunds.assetContractId, treasuryMovements.assetContractId),
          ),
        ),
    );
    const kind = sql<
      TreasuryMovementRecord['kind']
    >`CASE WHEN ${treasuryMovements.direction} = 'in' THEN 'untagged_deposit' WHEN ${treasuryMovements.direction} = 'clawback' THEN 'clawback' WHEN ${isRefund} THEN 'refund' ELSE 'settlement' END`;

    const payments = BigInt(
      db
        .select({ total: sql<string>`muxledger_sum_amounts(${chainPayments.amountMinor})` })
        .from(chainPayments)
        .where(inScope(chainPayments))
        .get()?.total ?? '0',
    );
    const totals = new Map(
      db
        .select({
          kind,
          total: sql<string>`muxledger_sum_amounts(${treasuryMovements.amountMinor})`,
        })
        .from(treasuryMovements)
        .where(inScope(treasuryMovements))
        .groupBy(kind)
        .all()
        .map((row) => [row.kind, BigInt(row.total)]),
    );
    const untagged = totals.get('untagged_deposit') ?? 0n;
    const settled = totals.get('settlement') ?? 0n;
    const refunded = totals.get('refund') ?? 0n;
    const clawedBack = totals.get('clawback') ?? 0n;
    const expected = payments + untagged - settled - refunded - clawedBack;

    const movements = db
      .select({
        eventId: treasuryMovements.eventId,
        kind,
        counterparty: treasuryMovements.counterparty,
        amountMinor: treasuryMovements.amountMinor,
        txHash: treasuryMovements.txHash,
        ledger: treasuryMovements.ledger,
        eventLedgerClosedAt: treasuryMovements.eventLedgerClosedAt,
      })
      .from(treasuryMovements)
      .where(inScope(treasuryMovements))
      .orderBy(desc(treasuryMovements.ledger), desc(treasuryMovements.eventId))
      .limit(25)
      .all();

    const chain =
      cursor?.balanceMinor != null && cursor.balanceCheckedAt !== null
        ? {
            balanceMinor: cursor.balanceMinor,
            lastModifiedLedger: cursor.balanceModifiedLedger,
            checkedAt: cursor.balanceCheckedAt,
          }
        : null;
    const difference = chain === null ? null : BigInt(chain.balanceMinor) - expected;

    let status: BooksStatus;
    if (chain === null || nextLedger === null) {
      status = 'unchecked';
    } else if ((chain.lastModifiedLedger ?? 0) >= nextLedger) {
      status = 'catching_up';
    } else {
      status = difference === 0n ? 'balanced' : 'mismatch';
    }

    return {
      status,
      contractId: this.contractId,
      assetContractId,
      ledger: {
        paymentsMinor: payments.toString(),
        untaggedDepositsMinor: untagged.toString(),
        settledMinor: settled.toString(),
        refundedMinor: refunded.toString(),
        clawedBackMinor: clawedBack.toString(),
        expectedBalanceMinor: expected.toString(),
      },
      chain,
      treasury: readTerms(cursor),
      differenceMinor: difference?.toString() ?? null,
      verifiedThroughLedger: nextLedger === null ? null : nextLedger - 1,
      movements,
    };
  }
}

function readTerms(cursor: typeof ingestionCursors.$inferSelect | undefined): Books['treasury'] {
  const admin = cursor?.treasuryAdmin;
  const settlementAddress = cursor?.treasurySettlementAddress;
  const reserveMinor = cursor?.treasuryReserveMinor;
  if (admin == null || settlementAddress == null || reserveMinor == null) {
    return null;
  }
  return {
    admin,
    settlementAddress,
    reserveMinor,
    availableToSettleMinor:
      cursor?.balanceMinor == null
        ? null
        : atLeastZero(BigInt(cursor.balanceMinor) - BigInt(reserveMinor)).toString(),
  };
}
