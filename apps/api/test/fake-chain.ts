import type { SorobanRpcClient, StellarContractEvent, StellarTreasury } from '@muxledger/stellar';

/** A chain read through an RPC node that scans `scanLimit` ledgers per request. */
export class FakeChain {
  latestLedger = 100;
  /** The node that answers event requests can be behind the one asked for its health. */
  eventsLedger: number | null = null;
  scanLimit = 400;
  eventRequests = 0;
  /** Runs before each answer, while the worker is in the middle of a scan. */
  onRequest: () => Promise<void> = async () => undefined;
  balance: StellarTreasury | Error = {
    balanceMinor: '0',
    lastModifiedLedger: null,
    asOfLedger: 100,
    terms: null,
  };
  readonly lookups: string[] = [];
  private readonly events: StellarContractEvent[] = [];

  add(...events: StellarContractEvent[]): void {
    this.events.push(...events);
  }

  readonly rpc: SorobanRpcClient = {
    getHealth: async () => ({
      status: 'healthy',
      latestLedger: this.latestLedger,
      oldestLedger: 1,
      ledgerRetentionWindow: 120_960,
    }),
    getEvents: async (request) => {
      await this.onRequest();
      this.eventRequests += 1;
      const latestLedger = this.eventsLedger ?? this.latestLedger;
      const first = request.startLedger;
      const last = Math.min(latestLedger, request.endLedger - 1, first + this.scanLimit - 1);
      return {
        events: this.events.filter(
          ({ contractId, ledger }) =>
            (contractId === request.assetContractId || contractId === request.treasuryContractId) &&
            ledger >= first &&
            ledger <= last,
        ),
        completeThroughLedger: last,
        latestLedger,
        oldestLedger: 1,
      };
    },
    getTransaction: async (txHash) => {
      await this.onRequest();
      this.lookups.push(txHash);
      return {
        status: 'SUCCESS',
        txHash,
        ledger: this.events.find((event) => event.txHash === txHash)?.ledger ?? null,
      };
    },
    getTreasury: async () => {
      await this.onRequest();
      if (this.balance instanceof Error) {
        throw this.balance;
      }
      return this.balance;
    },
  };
}
