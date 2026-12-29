import {
  MAX_EVENT_LIMIT,
  parseSacTransferEvent,
  parseTreasuryRefundEvent,
  paymentRef,
  SacEventError,
  StellarRpcError,
  type SacMovement,
  type SacTransferPayment,
  type SorobanRpcClient,
  type StellarContractEvent,
  type StellarRpcHealth,
  type StellarTransactionResult,
  type StellarTreasury,
  type TreasuryRefund,
  type TreasuryTerms,
} from '@muxledger/stellar';
import { calculateInvoiceBalanceFromPaidTotal } from '@muxledger/domain';
import { and, eq, isNull, or } from 'drizzle-orm';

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
import { netReceivedByInvoice } from '../reconciliation/net-received.js';
import { enqueueWebhook } from '../webhooks/service.js';
import { IngestionAbortedError, IngestionError } from './errors.js';
import { ingestionStreamKey } from './stream-key.js';

const DEFAULT_PAGE_LIMIT = 100;
/** Testnet needs up to 5 ms per ledger, and a request is given up after 10 seconds. */
const SCAN_LEDGERS = 1000;
/** Transactions looked up at the same time while catching up. */
const VERIFY_CONCURRENCY = 5;

type WriteTransaction = Parameters<Parameters<DrizzleDatabase['transaction']>[0]>[0];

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
 * The stream cursor only ever moves past ledgers whose events are all stored,
 * as far as the RPC says it read them. Payment insertion is keyed by the RPC
 * event id in the database, so retries and overlapping scans are idempotent. A
 * verification or RPC failure ends the scan and keeps the progress before it.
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
  private termsAsOfLedger = 0;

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
    /** Moves the cursor, together with the treasury state that belongs to it. */
    advance?: { readonly nextLedger: number; readonly treasury: StellarTreasury | null };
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
        ...(params.advance
          ? {
              nextLedger: params.advance.nextLedger,
              updatedAt: params.at,
              balanceMinor: params.advance.treasury?.balanceMinor ?? null,
              balanceModifiedLedger: params.advance.treasury?.lastModifiedLedger ?? null,
              balanceCheckedAt: params.advance.treasury === null ? null : params.at,
            }
          : {}),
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
          nextLedger: null,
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
      });
      return {
        status: 'idle',
        nextLedger,
        latestLedger: health.latestLedger,
      };
    }

    const fromLedger = nextLedger;
    const counts: PollCounts = { inserted: 0, duplicates: 0, ignored: 0, unmatched: 0 };
    let pages = 0;
    let limit = this.pageLimit;

    this.logger.debug(
      { streamKey: this.streamKey, fromLedger, toLedger: safeUpper },
      'ingestion.poll_started',
    );

    try {
      while (nextLedger <= safeUpper) {
        const startLedger = nextLedger;
        const endLedger = Math.min(startLedger + SCAN_LEDGERS, safeUpper + 1);
        const page = await this.rpc.getEvents({
          assetContractId: this.assetContractId,
          treasuryContractId: this.contractId,
          startLedger,
          endLedger,
          limit,
        });
        pages += 1;
        assertNotAborted(signal);

        if (page.events.some(({ ledger }) => ledger < startLedger || ledger >= endLedger)) {
          throw new IngestionError(
            'INGESTION_UNEXPECTED_LEDGER',
            'RPC returned an event outside the requested ledger range',
          );
        }
        // A ledger the page covers only in part is read again, from its start.
        const completeThrough = Math.min(page.completeThroughLedger, endLedger - 1);
        if (completeThrough >= startLedger) {
          await this.processEvents(
            page.events.filter(({ ledger }) => ledger <= completeThrough),
            counts,
            signal,
          );
          const treasury = await this.readTreasury(completeThrough);
          assertNotAborted(signal);
          if (treasury?.terms) {
            this.recordTerms(treasury.terms, treasury.asOfLedger);
          }
          nextLedger = completeThrough + 1;
          this.recordTelemetry({
            at: this.now().toISOString(),
            status: 'processed',
            errorCode: null,
            health,
            advance: { nextLedger, treasury },
          });
          continue;
        }

        // This node has not reached the ledger the health check promised, which
        // happens behind a load balancer. The next poll asks again from here.
        if (page.completeThroughLedger >= page.latestLedger) {
          break;
        }
        // One ledger holds more events than fit on a page.
        if (limit === MAX_EVENT_LIMIT) {
          throw new IngestionError(
            'INGESTION_NO_PROGRESS',
            'RPC cannot return all events of one ledger',
          );
        }
        limit = Math.min(limit * 10, MAX_EVENT_LIMIT);
      }
    } catch (error) {
      if (!(error instanceof IngestionAbortedError)) {
        this.recordTelemetry({
          at: polledAt,
          status: 'failed',
          errorCode: ingestionErrorCode(error),
          health,
        });
      }
      throw error;
    }

    if (nextLedger === fromLedger) {
      this.recordTelemetry({ at: polledAt, status: 'idle', errorCode: null, health });
      return { status: 'idle', nextLedger, latestLedger: health.latestLedger };
    }

    const result = {
      fromLedger,
      toLedger: nextLedger - 1,
      nextLedger,
      latestLedger: health.latestLedger,
      pages,
      ...counts,
    };
    // Every few seconds, forever: only worth a line when something was in it.
    this.logger[counts.inserted > 0 || pages > 1 ? 'info' : 'debug'](
      { streamKey: this.streamKey, ...result },
      'ingestion.poll_completed',
    );
    return { status: 'processed', ...result };
  }

  /**
   * Takes the write lock before reading. The API writes from another process, and
   * SQLite refuses to turn a read into a write once somebody else has written.
   */
  private write<T>(work: (tx: WriteTransaction) => T): T {
    return this.db.transaction(work, { behavior: 'immediate' });
  }

  /**
   * Reads the treasury as it was after a scan through `scannedLedger`. Returns
   * `null` if the read fails or the node is behind the scan: comparing new
   * payments with an old balance would report a false mismatch.
   */
  private async readTreasury(scannedLedger: number): Promise<StellarTreasury | null> {
    try {
      const read = await this.rpc.getTreasury(this.assetContractId, this.contractId);
      return read.asOfLedger >= scannedLedger ? read : null;
    } catch {
      this.logger.warn({ streamKey: this.streamKey }, 'ingestion.treasury_unavailable');
      return null;
    }
  }

  /**
   * Stores who controls the treasury and where it pays out. The contract applies
   * a new payout address at once, so a change is announced the moment it is seen.
   * Nodes behind a load balancer differ by a ledger or two, so an answer older
   * than the last one is ignored: it would look like the change was taken back.
   */
  private recordTerms(terms: TreasuryTerms, asOfLedger: number): void {
    if (asOfLedger < this.termsAsOfLedger) {
      return;
    }
    this.termsAsOfLedger = asOfLedger;
    const now = this.now().toISOString();
    const stream = eq(ingestionCursors.streamKey, this.streamKey);
    const changed = this.write((tx) => {
      const row = tx
        .select({
          admin: ingestionCursors.treasuryAdmin,
          settlementAddress: ingestionCursors.treasurySettlementAddress,
          reserveMinor: ingestionCursors.treasuryReserveMinor,
        })
        .from(ingestionCursors)
        .where(stream)
        .get();
      if (
        row?.admin === terms.admin &&
        row.settlementAddress === terms.settlementAddress &&
        row.reserveMinor === terms.reserveMinor
      ) {
        return null;
      }
      tx.update(ingestionCursors)
        .set({
          treasuryAdmin: terms.admin,
          treasurySettlementAddress: terms.settlementAddress,
          treasuryReserveMinor: terms.reserveMinor,
        })
        .where(stream)
        .run();
      if (row?.admin == null) {
        return null;
      }
      if (this.webhooksEnabled) {
        enqueueWebhook(
          tx,
          'treasury.changed',
          {
            contractId: this.contractId,
            // The reserve is kept per asset.
            assetContractId: this.assetContractId,
            previous: row,
            current: terms,
          },
          now,
        );
      }
      return row;
    });
    if (changed !== null) {
      this.logger.warn(
        { streamKey: this.streamKey, previous: changed, current: terms },
        'treasury.changed',
      );
    }
  }

  /**
   * Stores events in chain order. Lookups run a few at a time, but an event is
   * stored only after every one before it, just as if they ran one by one.
   */
  private async processEvents(
    events: readonly StellarContractEvent[],
    counts: PollCounts,
    signal?: AbortSignal,
  ): Promise<void> {
    const recordings: { readonly event: StellarContractEvent; readonly record: () => void }[] = [];
    let malformed: unknown;
    for (const event of events) {
      try {
        const record = this.classify(event, counts);
        if (record !== null) {
          recordings.push({ event, record });
        }
      } catch (error) {
        malformed = error;
        break;
      }
    }

    // A refund and its transfer share a transaction.
    const lookups = new Map<string, Promise<StellarTransactionResult>>();
    const lookUp = (txHash: string): Promise<StellarTransactionResult> => {
      const lookup = lookups.get(txHash) ?? this.rpc.getTransaction(txHash);
      lookups.set(txHash, lookup);
      return lookup;
    };
    for (let start = 0; start < recordings.length; start += VERIFY_CONCURRENCY) {
      const batch = recordings.slice(start, start + VERIFY_CONCURRENCY);
      const transactions = await Promise.allSettled(batch.map(({ event }) => lookUp(event.txHash)));
      assertNotAborted(signal);
      for (const [index, { event, record }] of batch.entries()) {
        const transaction = transactions[index];
        if (transaction?.status !== 'fulfilled') {
          throw transaction?.reason;
        }
        if (this.isVerified(event, transaction.value)) {
          record();
        } else {
          counts.ignored += 1;
        }
      }
    }

    if (malformed !== undefined) {
      throw malformed;
    }
  }

  /** Decodes an event and returns how to store it, or `null` if it moved no money. */
  private classify(event: StellarContractEvent, counts: PollCounts): (() => void) | null {
    const refund = parseTreasuryRefundEvent(event, {
      contractId: this.contractId,
      assetContractId: this.assetContractId,
    });
    if (refund !== null) {
      return () => this.count(counts, this.persistRefund(refund));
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
      return null;
    }
    if (classification.kind === 'movement') {
      const { movement } = classification;
      return () => this.count(counts, this.persistMovement(movement));
    }
    const { payment } = classification;
    return () => this.recordPayment(payment, counts);
  }

  private recordPayment(payment: SacTransferPayment, counts: PollCounts): void {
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
  private isVerified(event: StellarContractEvent, transaction: StellarTransactionResult): boolean {
    if (transaction.status === 'FAILED') {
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

    return this.write((tx) => {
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
          .where(
            and(
              eq(chainPayments.paymentRef, refund.paymentRef),
              eq(chainPayments.contractId, refund.contractId),
              eq(chainPayments.assetContractId, refund.assetContractId),
            ),
          )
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

    return this.write((tx) => {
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
            // Units of one asset say nothing about a bill in another. Somebody who
            // pays the wrong one is shown as a payment without an owner.
            or(isNull(invoices.id), eq(invoices.assetContractId, payment.assetContractId)),
          ),
        )
        .get();
      const destinationId = destination?.id ?? null;

      const invoiceBalance = () =>
        destination?.invoiceId == null || destination.invoiceAmountMinor === null
          ? null
          : calculateInvoiceBalanceFromPaidTotal(
              destination.invoiceAmountMinor,
              netReceivedByInvoice(tx, { invoiceId: destination.invoiceId }).get(
                destination.invoiceId,
              ) ?? '0',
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
              assetContractId: payment.assetContractId,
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
