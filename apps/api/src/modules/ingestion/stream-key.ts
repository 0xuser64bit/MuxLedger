/**
 * Stable key identifying one ingestion stream. The single-contract scope is
 * testnet-only, so the network prefix is fixed and independent of log/config
 * formatting.
 */
export function ingestionStreamKey(assetContractId: string, contractId: string): string {
  return `testnet:${assetContractId}:${contractId}`;
}
