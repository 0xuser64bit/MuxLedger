import {
  parseSacTransferEvent,
  parseTreasuryRefundEvent,
  paymentRef,
  SacEventError,
  StellarRpcError,
  type SacMovement,
  type SacTransferPayment,
  type SorobanRpcClient,
  type StellarContractEvent,
  type StellarEventsPage,
  type StellarRpcHealth,
  type TreasuryRefund,
} from '@muxledger/stellar';
import { calculateInvoiceBalanceFromPaidTotal } from '@muxledger/domain';
import { and, eq } from 'drizzle-orm';

import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import {
  chainPayments,
  customers,
  destinations,
  ingestionCursors,
  invoices,
  refunds,
  treasuryMovements,
} from '../../db/schema.js';
import type { Logger } from '../../lib/logger.js';
import { netReceivedBy } from '../reconciliation/net-received.js';
import { enqueueWebhook } from '../webhooks/service.js';
import { IngestionAbortedError, IngestionError } from './errors.js';
import { ingestionStreamKey } from './stream-key.js';

const DEFAULT_PAGE_LIMIT = 100;
const DEFAULT_MAX_PAGES = 1000;

export interface IngestionServiceDeps {
  readonly database: DatabaseClient;
  readonly rpc: SorobanRpcClient;
  readonly logger: Logger;
  readonly contractId: string;
  readonly assetContractId: string;
  readonly confirmationLag: number;
  readonly startLedger?: number | undefined;
  /** Queue webhook events along with ledger changes. */
  readonly webhooksEnabled?: boolean;
  readonly now?: () => Date;
  readonly pageLimit?: number;
  readonly maxPages?: number;
}

export type IngestionPollResult =
  | {
      readonly status: 'idle';
      readonly nextLedger: number;
      readonly latestLedger: number;
    }
  | {
      readonly status: 'processed';
      readonly fromLedger: number;
      readonly toLedger: number;
      readonly nextLedger: number;
      readonly latestLedger: number;
      readonly pages: number;
      readonly inserted: number;
      readonly duplicates: number;
      readonly ignored: number;
      readonly unmatched: number;
    };

interface PollCounts {
  inserted: number;
  duplicates: number;
  ignored: number;
  unmatched: number;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new IngestionAbortedError();
  }
}

export type IngestionPollStatus = 'idle' | 'processed' | 'failed';

/**
 * Maps ingestion failures to stable, public-safe telemetry codes. Messages and
 * RPC payloads are never persisted, so operator reads cannot leak untrusted
 * data.
 */
function ingestionErrorCode(error: unknown): string {
  if (error instanceof IngestionError) {
    return error.code;
  }
  if (error instanceof StellarRpcError) {
    return error.code;
  }
  if (error instanceof SacEventError) {
    return error.code;
  }
  return 'INGESTION_UNEXPECTED_ERROR';
}

/**
 * Applies verified SAC payments from Stellar RPC into the off-chain ledger.
 *
 * The stream cursor advances only after a complete successful range scan.
 * Payment insertion is keyed by the RPC event id in the database, so retries
 * and overlapping scans are idempotent. All verification or RPC failures abort
 * the scan without advancing the cursor.
 */
export class IngestionService {
  readonly streamKey: string;
  private readonly db: DrizzleDatabase;
  private readonly rpc: SorobanRpcClient;
  private readonly logger: Logger;
  private readonly contractId: string;
  private readonly assetContractId: string;
  private readonly confirmationLag: number;
  private readonly startLedger: number | undefined;
  private readonly webhooksEnabled: boolean;
  private readonly now: () => Date;
  private readonly pageLimit: number;
  private readonly maxPages: number;

  constructor({
    database,
    rpc,
    logger,
    contractId,
    assetContractId,
    confirmationLag,
    startLedger,
    webhooksEnabled = false,
    now = () => new Date(),
    pageLimit = DEFAULT_PAGE_LIMIT,
    maxPages = DEFAULT_MAX_PAGES,
  }: IngestionServiceDeps) {
    this.db = database.db;
    this.rpc = rpc;
    this.logger = logger;
    this.contractId = contractId;
    this.assetContractId = assetContractId;
    this.confirmationLag = confirmationLag;
    this.startLedger = startLedger;
    this.webhooksEnabled = webhooksEnabled;
    this.now = now;
    this.pageLimit = pageLimit;
    this.maxPages = maxPages;
    this.streamKey = ingestionStreamKey(assetContractId, contractId);
  }

  private readCursor(): number | null | undefined {
    const row = this.db
      .select({ nextLedger: ingestionCursors.nextLedger })
      .from(ingestionCursors)
      .where(eq(ingestionCursors.streamKey, this.streamKey))
      .get();
    return row ? row.nextLedger : undefined;
  }

  private ensureCursor(health: StellarRpcHealth): number {
    const existing = this.readCursor();
    if (typeof existing === 'number') {
      return existing;
    }

    let initialLedger: number;
    if (this.startLedger !== undefined) {
      if (this.startLedger < health.oldestLedger || this.startLedger > health.latestLedger) {
        throw new IngestionError(
          'INGESTION_START_LEDGER_OUT_OF_RETENTION',
          'Configured ingestion start ledger is outside the RPC retained history',
        );
      }
      initialLedger = this.startLedger;
    } else {
      initialLedger = health.latestLedger;
    }

    const updatedAt = this.now().toISOString();
    if (existing === undefined) {
      this.db
        .insert(ingestionCursors)
        .values({
          streamKey: this.streamKey,
          nextLedger: initialLedger,
          updatedAt,
        })
        .onConflictDoNothing({ target: ingestionCursors.streamKey })
        .run();
    } else {
      // A telemetry-only row may exist from a poll that failed before cursor
      // initialization (for example an RPC outage). Attach the cursor now.
      this.db
        .update(ingestionCursors)
        .set({ nextLedger: initialLedger, updatedAt })
        .where(eq(ingestionCursors.streamKey, this.streamKey))
        .run();
    }

    const stored = this.readCursor();
    if (typeof stored !== 'number') {
      throw new IngestionError('INGESTION_INVALID_CURSOR', 'Failed to initialize ingestion cursor');
    }

    this.logger.info(
      { streamKey: this.streamKey, nextLedger: stored },
      'ingestion.cursor_initialized',
    );
    return stored;
  }

  private recordTelemetry(params: {
    at: string;
    status: IngestionPollStatus;
    errorCode: string | null;
    health?: StellarRpcHealth;
    nextLedger?: number;
    advanceCursor: boolean;
  }): void {
    const updated = this.db
      .update(ingestionCursors)
      .set({
        lastPolledAt: params.at,
        lastPollStatus: params.status,
        lastPollErrorCode: params.errorCode,
        ...(params.health
          ? { latestLedger: params.health.latestLedger, oldestLedger: params.health.oldestLedger }
          : {}),
        ...(params.nextLedger !== undefined ? { nextLedger: params.nextLedger } : {}),
        ...(params.advanceCursor ? { updatedAt: params.at } : {}),
      })
      .where(eq(ingestionCursors.streamKey, this.streamKey))
      .run();

    if (updated.changes === 0) {
      // Persist failed telemetry even when no cursor row exists yet, so the
      // operator sees the failure instead of an indefinite "awaiting worker"
      // state. `next_ledger` stays NULL until initialization succeeds.
      this.db
        .insert(ingestionCursors)
        .values({
          streamKey: this.streamKey,
          nextLedger: params.nextLedger ?? null,
          updatedAt: params.at,
          lastPolledAt: params.at,
          lastPollStatus: params.status,
          lastPollErrorCode: params.errorCode,
          latestLedger: params.health?.latestLedger ?? null,
          oldestLedger: params.health?.oldestLedger ?? null,
        })
        .onConflictDoNothing({ target: ingestionCursors.streamKey })
        .run();
    }
  }

  async pollOnce(signal?: AbortSignal): Promise<IngestionPollResult> {
    assertNotAborted(signal);
    const polledAt = this.now().toISOString();

    let health: StellarRpcHealth;
    try {
      health = await this.rpc.getHealth();
    } catch (error) {
      if (!(error instanceof IngestionAbortedError)) {
        this.recordTelemetry({
          at: polledAt,
          status: 'failed',
          errorCode: ingestionErrorCode(error),
          advanceCursor: false,
        });
      }
      throw error;
    }
    assertNotAborted(signal);

    let nextLedger: number;
    try {
      nextLedger = this.ensureCursor(health);

      if (nextLedger < health.oldestLedger) {
        this.logger.error(
          {
            streamKey: this.streamKey,
            nextLedger,
            oldestLedger: health.oldestLedger,
            latestLedger: health.latestLedger,
          },
          'ingestion.retention_gap',
        );
        throw new IngestionError(
          'INGESTION_RETENTION_GAP',
          'Ingestion cursor precedes the RPC retained history',
        );
      }

      // A cursor one ledger past latest is an idle stream with zero
      // confirmation lag; anything further ahead means the RPC history
      // regressed (for example a network reset) and must fail closed.
      if (nextLedger > health.latestLedger + 1) {
        this.logger.error(
          {
            streamKey: this.streamKey,
            nextLedger,
            oldestLedger: health.oldestLedger,
            latestLedger: health.latestLedger,
          },
          'ingestion.cursor_ahead',
        );
        throw new IngestionError(
          'INGESTION_CURSOR_AHEAD',
          'Ingestion cursor is ahead of the RPC latest ledger',
        );
      }
    } catch (error) {
      if (!(error instanceof IngestionAbortedError)) {
        this.recordTelemetry({
          at: polledAt,
          status: 'failed',
          errorCode: ingestionErrorCode(error),
          health,
          advanceCursor: false,
        });
      }
      throw error;
    }

    const safeUpper = health.latestLedger - this.confirmationLag;
    if (safeUpper < nextLedger) {
      this.recordTelemetry({
        at: polledAt,
        status: 'idle',
        errorCode: null,
        health,
        advanceCursor: false,
      });
      return {
        status: 'idle',
        nextLedger,
        latestLedger: health.latestLedger,
      };
    }

    const fromLedger = nextLedger;
    const toLedger = safeUpper;
    const counts: PollCounts = { inserted: 0, duplicates: 0, ignored: 0, unmatched: 0 };
    let pages = 0;
    let cursor: string | undefined;
    const seenCursors = new Set<string>();
    let reachedUpperBound = false;

    this.logger.info({ streamKey: this.streamKey, fromLedger, toLedger }, 'ingestion.poll_started');

    try {
      while (true) {
        assertNotAborted(signal);
        if (pages >= this.maxPages) {
          throw new IngestionError(
            'INGESTION_PAGE_LIMIT',
            'Ingestion scan exceeded the maximum page count',
          );
        }

        let page: StellarEventsPage;
        if (cursor === undefined) {
          page = await this.rpc.getEvents({
            contractIds: [this.assetContractId, this.contractId],
            startLedger: fromLedger,
            endLedger: toLedger + 1,
            limit: this.pageLimit,
          });
        } else {
          page = await this.rpc.getEvents({
            contractIds: [this.assetContractId, this.contractId],
            cursor,
            limit: this.pageLimit,
          });
        }

        pages += 1;
        assertNotAborted(signal);

        for (const event of page.events) {
          assertNotAborted(signal);
          if (event.ledger > toLedger) {
            reachedUpperBound = true;
            break;
          }
          if (event.ledger < fromLedger) {
            throw new IngestionError(
              'INGESTION_UNEXPECTED_LEDGER',
              'RPC returned an event outside the requested ledger range',
            );
          }
          await this.processEvent(event, counts, signal);
        }

        if (reachedUpperBound || page.events.length < this.pageLimit) {
          break;
        }

        if (!page.cursor || seenCursors.has(page.cursor)) {
          throw new IngestionError(
            'INGESTION_INVALID_CURSOR',
            'RPC returned a repeated or missing pagination cursor',
          );
        }
        seenCursors.add(page.cursor);
        cursor = page.cursor;
      }
    } catch (error) {
      if (!(error instanceof IngestionAbortedError)) {
        this.recordTelemetry({
          at: polledAt,
          status: 'failed',
          errorCode: ingestionErrorCode(error),
          health,
          advanceCursor: false,
        });
      }
      throw error;
    }

    this.recordTelemetry({
      at: polledAt,
      status: 'processed',
      errorCode: null,
      health,
      nextLedger: toLedger + 1,
      advanceCursor: true,
    });
    assertNotAborted(signal);
    await this.recordChainBalance(toLedger);

    this.logger.info(
      {
        streamKey: this.streamKey,
        fromLedger,
        toLedger,
        pages,
        inserted: counts.inserted,
        duplicates: counts.duplicates,
        ignored: counts.ignored,
        unmatched: counts.unmatched,
      },
      'ingestion.poll_completed',
    );

    return {
      status: 'processed',
      fromLedger,
      toLedger,
      nextLedger: toLedger + 1,
      latestLedger: health.latestLedger,
      pages,
      inserted: counts.inserted,
      duplicates: counts.duplicates,
      ignored: counts.ignored,
      unmatched: counts.unmatched,
    };
  }

  /**
   * Stores the on-chain balance for comparison with the ledger. A failed read,
   * or one from a node behind the scan, clears the stored value: comparing new
   * payments with an old balance would report a false mismatch.
   */
  private async recordChainBalance(scannedLedger: number): Promise<void> {
    let balance = null;
    try {
      const read = await this.rpc.getContractBalance(this.assetContractId, this.contractId);
      balance = read.asOfLedger >= scannedLedger ? read : null;
    } catch {
      this.logger.warn({ streamKey: this.streamKey }, 'ingestion.balance_unavailable');
    }

    this.db
      .update(ingestionCursors)
      .set({
        balanceMinor: balance?.amountMinor ?? null,
        balanceModifiedLedger: balance?.lastModifiedLedger ?? null,
        balanceCheckedAt: balance === null ? null : this.now().toISOString(),
      })
      .where(eq(ingestionCursors.streamKey, this.streamKey))
      .run();
  }

  private async processEvent(
    event: StellarContractEvent,
    counts: PollCounts,
    signal?: AbortSignal,
  ): Promise<void> {
    const refund = parseTreasuryRefundEvent(event, {
      contractId: this.contractId,
      assetContractId: this.assetContractId,
    });
    if (refund !== null) {
      if (await this.isVerified(event, counts, signal)) {
        this.count(counts, this.persistRefund(refund));
      }
      return;
    }

    const classification = parseSacTransferEvent(event, {
      assetContractId: this.assetContractId,
      destinationContractId: this.contractId,
    });
    if (classification.kind === 'ignored') {
      counts.ignored += 1;
      this.logger.debug(
        { streamKey: this.streamKey, eventId: event.id, reason: classification.reason },
        'ingestion.event_ignored',
      );
      return;
    }
    if (!(await this.isVerified(event, counts, signal))) {
      return;
    }

    if (classification.kind === 'movement') {
      this.count(counts, this.persistMovement(classification.movement));
      return;
    }

    const { payment } = classification;
    const outcome = this.persistPayment(payment);
    this.count(counts, outcome.inserted);
    if (!outcome.inserted) {
      this.logger.debug(
        { streamKey: this.streamKey, eventId: payment.eventId },
        'ingestion.event_duplicate',
      );
      return;
    }
    if (outcome.destinationId === null) {
      counts.unmatched += 1;
    }
    this.logger.info(
      {
        streamKey: this.streamKey,
        eventId: payment.eventId,
        ledger: payment.ledger,
        txHash: payment.txHash,
        destinationId: outcome.destinationId,
      },
      'ingestion.event_ingested',
    );
  }

  private count(counts: PollCounts, inserted: boolean): void {
    if (inserted) {
      counts.inserted += 1;
    } else {
      counts.duplicates += 1;
    }
  }

  /** Confirms the event's transaction. Returns `false` if the transaction failed. */
  private async isVerified(
    event: StellarContractEvent,
    counts: PollCounts,
    signal?: AbortSignal,
  ): Promise<boolean> {
    assertNotAborted(signal);
    const transaction = await this.rpc.getTransaction(event.txHash);
    assertNotAborted(signal);

    if (transaction.status === 'FAILED') {
      counts.ignored += 1;
      this.logger.warn(
        {
          streamKey: this.streamKey,
          eventId: event.id,
          txHash: event.txHash,
          reason: 'failed_transaction',
        },
        'ingestion.event_ignored',
      );
      return false;
    }

    if (transaction.status !== 'SUCCESS') {
      throw new IngestionError(
        'INGESTION_TRANSACTION_UNVERIFIED',
        'Transaction could not be verified as successful',
      );
    }

    if (
      transaction.ledger !== event.ledger ||
      transaction.txHash.toLowerCase() !== event.txHash.toLowerCase()
    ) {
      throw new IngestionError(
        'INGESTION_TRANSACTION_MISMATCH',
        'Transaction verification did not match the event',
      );
    }
    return true;
  }

  private persistMovement(movement: SacMovement): boolean {
    const { ledgerClosedAt, ...row } = movement;
    const result = this.db
      .insert(treasuryMovements)
      .values({
        ...row,
        txHash: movement.txHash.toLowerCase(),
        eventLedgerClosedAt: ledgerClosedAt,
        ingestedAt: this.now().toISOString(),
      })
      .onConflictDoNothing({ target: treasuryMovements.eventId })
      .run();
    return result.changes > 0;
  }

  private persistRefund(refund: TreasuryRefund): boolean {
    const { ledgerClosedAt, ...row } = refund;
    const ingestedAt = this.now().toISOString();

    return this.db.transaction((tx) => {
      const result = tx
        .insert(refunds)
        .values({
          ...row,
          txHash: refund.txHash.toLowerCase(),
          eventLedgerClosedAt: ledgerClosedAt,
          ingestedAt,
        })
        .onConflictDoNothing({ target: refunds.eventId })
        .run();

      if (result.changes > 0 && this.webhooksEnabled) {
        const payment = tx
          .select({ eventId: chainPayments.eventId })
          .from(chainPayments)
          .where(eq(chainPayments.paymentRef, refund.paymentRef))
          .get();
        enqueueWebhook(
          tx,
          'payment.refunded',
          {
            paymentEventId: payment?.eventId ?? null,
            toAddress: refund.toAddress,
            amountMinor: refund.amountMinor,
            assetContractId: refund.assetContractId,
            txHash: refund.txHash,
          },
          ingestedAt,
        );
      }
      return result.changes > 0;
    });
  }

  private persistPayment(payment: SacTransferPayment): {
    inserted: boolean;
    destinationId: string | null;
  } {
    const ingestedAt = this.now().toISOString();

    return this.db.transaction((tx) => {
      const destination = tx
        .select({
          id: destinations.id,
          customerId: destinations.customerId,
          customerExternalRef: customers.externalRef,
          invoiceId: destinations.invoiceId,
          invoiceReference: invoices.reference,
          invoiceAmountMinor: invoices.amountMinor,
        })
        .from(destinations)
        .innerJoin(customers, eq(destinations.customerId, customers.id))
        .leftJoin(invoices, eq(destinations.invoiceId, invoices.id))
        .where(
          and(
            eq(destinations.contractId, payment.contractId),
            eq(destinations.muxedId, payment.muxedId),
          ),
        )
        .get();
      const destinationId = destination?.id ?? null;

      const invoiceBalance = () =>
        destination?.invoiceId == null || destination.invoiceAmountMinor === null
          ? null
          : calculateInvoiceBalanceFromPaidTotal(
              destination.invoiceAmountMinor,
              netReceivedBy(tx, 'invoiceId', destination.invoiceId).get(destination.invoiceId) ??
                '0',
            );
      const before = this.webhooksEnabled ? invoiceBalance() : null;

      const result = tx
        .insert(chainPayments)
        .values({
          eventId: payment.eventId,
          contractId: payment.contractId,
          assetContractId: payment.assetContractId,
          muxedId: payment.muxedId,
          destinationId,
          fromAddress: payment.fromAddress,
          amountMinor: payment.amountMinor,
          txHash: payment.txHash.toLowerCase(),
          ledger: payment.ledger,
          transactionIndex: payment.transactionIndex,
          operationIndex: payment.operationIndex,
          eventLedgerClosedAt: payment.ledgerClosedAt,
          ingestedAt,
          paymentRef: paymentRef(payment.eventId),
        })
        .onConflictDoNothing({ target: chainPayments.eventId })
        .run();
      const inserted = result.changes > 0;

      if (inserted && this.webhooksEnabled) {
        enqueueWebhook(
          tx,
          'payment.received',
          {
            eventId: payment.eventId,
            customerId: destination?.customerId ?? null,
            customerExternalRef: destination?.customerExternalRef ?? null,
            invoiceId: destination?.invoiceId ?? null,
            invoiceReference: destination?.invoiceReference ?? null,
            destinationId,
            muxedId: payment.muxedId,
            fromAddress: payment.fromAddress,
            amountMinor: payment.amountMinor,
            assetContractId: payment.assetContractId,
            txHash: payment.txHash,
            ledger: payment.ledger,
          },
          ingestedAt,
        );

        const after = invoiceBalance();
        const isSettled = (status?: string) => status === 'paid' || status === 'overpaid';
        if (destination && after && !isSettled(before?.status) && isSettled(after.status)) {
          enqueueWebhook(
            tx,
            'invoice.paid',
            {
              invoiceId: destination.invoiceId,
              reference: destination.invoiceReference,
              customerId: destination.customerId,
              customerExternalRef: destination.customerExternalRef,
              amountMinor: destination.invoiceAmountMinor,
              ...after,
            },
            ingestedAt,
          );
        }
      }

      return { inserted, destinationId };
    });
  }
}
