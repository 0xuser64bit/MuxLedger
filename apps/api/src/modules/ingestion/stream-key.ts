export function ingestionStreamKey(assetContractId: string, contractId: string): string {
  return `testnet:${assetContractId}:${contractId}`;
}
