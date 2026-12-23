export type IngestionErrorCode =
  | 'INGESTION_CURSOR_AHEAD'
  | 'INGESTION_INVALID_CURSOR'
  | 'INGESTION_NO_PROGRESS'
  | 'INGESTION_RETENTION_GAP'
  | 'INGESTION_START_LEDGER_OUT_OF_RETENTION'
  | 'INGESTION_TRANSACTION_MISMATCH'
  | 'INGESTION_TRANSACTION_UNVERIFIED'
  | 'INGESTION_UNEXPECTED_LEDGER';

export class IngestionError extends Error {
  readonly code: IngestionErrorCode;

  constructor(code: IngestionErrorCode, message: string) {
    super(message);
    this.name = 'IngestionError';
    this.code = code;
  }
}

export class IngestionAbortedError extends Error {
  readonly code = 'INGESTION_ABORTED';

  constructor() {
    super('Ingestion was aborted');
    this.name = 'IngestionAbortedError';
  }
}
