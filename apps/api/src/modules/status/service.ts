import { eq } from 'drizzle-orm';

import type { Env } from '../../config/env.js';
import type { DatabaseClient, DrizzleDatabase } from '../../db/client.js';
import { ingestionCursors } from '../../db/schema.js';
import type { IngestionPollStatus } from '../ingestion/service.js';
import { ingestionStreamKey } from '../ingestion/stream-key.js';

export interface IngestionCursorStatus {
  readonly streamKey: string;
  readonly nextLedger: number | null;
  readonly updatedAt: string;
  readonly lastPolledAt: string | null;
  readonly lastStatus: IngestionPollStatus | null;
  readonly lastErrorCode: string | null;
  readonly latestLedger: number | null;
  readonly oldestLedger: number | null;
}

export interface OperatorStatus {
  readonly network: 'testnet';
  readonly contractId: string;
  readonly assetContractId: string;
  readonly rpcUrl: string;
  readonly ingestion: {
    readonly enabled: boolean;
    readonly pollIntervalMs: number;
    readonly confirmationLag: number;
    readonly streamKey: string;
    readonly cursor: IngestionCursorStatus | null;
  };
}

export interface StatusServiceDeps {
  readonly database: DatabaseClient;
  readonly config: Pick<
    Env,
    | 'STELLAR_NETWORK'
    | 'STELLAR_CONTRACT_ID'
    | 'STELLAR_ASSET_CONTRACT_ID'
    | 'STELLAR_RPC_URL'
    | 'INGESTION_ENABLED'
    | 'INGESTION_POLL_INTERVAL_MS'
    | 'INGESTION_CONFIRMATION_LAG'
  >;
}

function parsePollStatus(value: string | null): IngestionPollStatus | null {
  if (value === 'idle' || value === 'processed' || value === 'failed') {
    return value;
  }
  return null;
}

/**
 * Read-only operator view of the configured Stellar scope and the worker's
 * last reported ingestion state. Cursor telemetry is written only by the
 * worker; this service never calls RPC or mutates state.
 */
export class StatusService {
  private readonly db: DrizzleDatabase;
  private readonly config: StatusServiceDeps['config'];

  constructor({ database, config }: StatusServiceDeps) {
    this.db = database.db;
    this.config = config;
  }

  getStatus(): OperatorStatus {
    const streamKey = ingestionStreamKey(
      this.config.STELLAR_ASSET_CONTRACT_ID,
      this.config.STELLAR_CONTRACT_ID,
    );

    const row = this.db
      .select({
        streamKey: ingestionCursors.streamKey,
        nextLedger: ingestionCursors.nextLedger,
        updatedAt: ingestionCursors.updatedAt,
        lastPolledAt: ingestionCursors.lastPolledAt,
        lastPollStatus: ingestionCursors.lastPollStatus,
        lastPollErrorCode: ingestionCursors.lastPollErrorCode,
        latestLedger: ingestionCursors.latestLedger,
        oldestLedger: ingestionCursors.oldestLedger,
      })
      .from(ingestionCursors)
      .where(eq(ingestionCursors.streamKey, streamKey))
      .get();

    return {
      network: this.config.STELLAR_NETWORK,
      contractId: this.config.STELLAR_CONTRACT_ID,
      assetContractId: this.config.STELLAR_ASSET_CONTRACT_ID,
      rpcUrl: this.config.STELLAR_RPC_URL,
      ingestion: {
        enabled: this.config.INGESTION_ENABLED,
        pollIntervalMs: this.config.INGESTION_POLL_INTERVAL_MS,
        confirmationLag: this.config.INGESTION_CONFIRMATION_LAG,
        streamKey,
        cursor: row
          ? {
              streamKey: row.streamKey,
              nextLedger: row.nextLedger,
              updatedAt: row.updatedAt,
              lastPolledAt: row.lastPolledAt,
              lastStatus: parsePollStatus(row.lastPollStatus),
              lastErrorCode: row.lastPollErrorCode,
              latestLedger: row.latestLedger,
              oldestLedger: row.oldestLedger,
            }
          : null,
      },
    };
  }
}
