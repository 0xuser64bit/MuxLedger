import type { Signer, StellarClient, SubmittedTransaction } from '@muxledger/stellar/client';

const TEST_ACCOUNT_KEY = 'muxledger.testAccount';

export type { SubmittedTransaction };

/** The Stellar SDK is large, so it loads only when someone starts a payment. */
const loadStellar = () => import('@muxledger/stellar/client');

export async function stellarClient(): Promise<StellarClient> {
  const { StellarClient } = await loadStellar();
  return new StellarClient();
}

/**
 * A throwaway testnet account, funded by Friendbot and kept for this tab so a
 * second payment does not wait for another one. It never holds real money.
 */
export async function testAccountSigner(): Promise<Signer> {
  const { Keypair, StellarClient, keypairSigner } = await loadStellar();
  const saved = sessionStorage.getItem(TEST_ACCOUNT_KEY);
  if (saved !== null) {
    return keypairSigner(Keypair.fromSecret(saved));
  }
  const keypair = await new StellarClient().createTestAccount();
  sessionStorage.setItem(TEST_ACCOUNT_KEY, keypair.secret());
  return keypairSigner(keypair);
}

/** Connects the Varial extension (Freighter until late 2026). The key never leaves the wallet. */
export async function varialSigner(): Promise<Signer> {
  const [varial, { TESTNET_PASSPHRASE }] = await Promise.all([
    import('@stellar/varial-sdk'),
    loadStellar(),
  ]);
  const { isConnected } = await varial.isConnected();
  if (!isConnected) {
    throw new Error('Varial is not installed in this browser.');
  }
  const { address, error } = await varial.requestAccess();
  if (error || address === '') {
    throw new Error('Varial did not share an account.');
  }
  const { networkPassphrase } = await varial.getNetwork();
  if (networkPassphrase !== TESTNET_PASSPHRASE) {
    throw new Error('Switch Varial to Test Net and try again.');
  }
  return {
    address,
    sign: async (unsignedXdr) => {
      const signed = await varial.signTransaction(unsignedXdr, { networkPassphrase, address });
      if (signed.error) {
        throw new Error('You declined the transaction in Varial.');
      }
      return signed.signedTxXdr;
    },
  };
}
