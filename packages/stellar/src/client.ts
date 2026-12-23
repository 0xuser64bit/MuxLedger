import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  type Account,
} from '@stellar/stellar-sdk';
import { Api, Server } from '@stellar/stellar-sdk/rpc';
import type { xdr } from '@stellar/stellar-sdk';

/**
 * Builds and submits testnet transactions. Runs in the browser (checkout) and
 * in scripts. The API and worker never import it: they only read the chain.
 */

export const TESTNET_PASSPHRASE = Networks.TESTNET;
export const TESTNET_RPC_URL = 'https://soroban-testnet.stellar.org';

const TIMEOUT_SECONDS = 60;
const FRIENDBOT_URL = 'https://friendbot.stellar.org';

export type SignTransaction = (unsignedXdr: string) => Promise<string>;

export interface Signer {
  readonly address: string;
  readonly sign: SignTransaction;
}

export interface SubmittedTransaction {
  readonly hash: string;
  readonly returnValue: unknown;
}

/** Messages for the numbered errors a contract call can fail with. */
type ContractErrors = Readonly<Record<number, string>>;

const TRANSFER_ERRORS: ContractErrors = {
  10: 'This account does not hold enough to pay that amount.',
};
const SETTLE_ERRORS: ContractErrors = {
  2: 'There is nothing above the reserve to settle right now.',
};
const REFUND_ERRORS: ContractErrors = {
  3: 'This payment was already refunded.',
  10: 'The treasury does not hold enough for this refund.',
};

export class StellarTransactionError extends Error {
  readonly code: 'NOT_FUNDED' | 'REJECTED' | 'TIMED_OUT';

  constructor(code: StellarTransactionError['code'], message: string) {
    super(message);
    this.name = 'StellarTransactionError';
    this.code = code;
  }
}

/** Signs in memory. For throwaway testnet keys and scripts only. */
export function keypairSigner(keypair: Keypair): Signer {
  return {
    address: keypair.publicKey(),
    sign: async (unsignedXdr) => {
      const transaction = TransactionBuilder.fromXDR(unsignedXdr, TESTNET_PASSPHRASE);
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}

export class StellarClient {
  private readonly server: Server;

  constructor(rpcUrl: string = TESTNET_RPC_URL) {
    this.server = new Server(rpcUrl);
  }

  /** Creates an account holding free testnet XLM. */
  async createTestAccount(): Promise<Keypair> {
    const keypair = Keypair.random();
    const response = await fetch(`${FRIENDBOT_URL}?addr=${keypair.publicKey()}`);
    if (response.ok) {
      // Friendbot answers before every RPC node has the new account.
      for (let attempt = 0; attempt < 15; attempt += 1) {
        try {
          await this.server.getAccount(keypair.publicKey());
          return keypair;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    }
    throw new StellarTransactionError('NOT_FUNDED', 'Friendbot could not fund a test account');
  }

  /** Pays any address, including a CAP-84 `W...` deposit address. */
  transfer(
    signer: Signer,
    args: { assetContractId: string; to: string; amountMinor: string },
  ): Promise<SubmittedTransaction> {
    return this.submit(
      signer,
      new Contract(args.assetContractId).call(
        'transfer',
        new Address(signer.address).toScVal(),
        new Address(args.to).toScVal(),
        nativeToScVal(args.amountMinor, { type: 'i128' }),
      ),
      TRANSFER_ERRORS,
    );
  }

  /** Sweeps the treasury to its settlement address. Any account may sign. */
  settle(
    signer: Signer,
    args: { treasuryId: string; assetContractId: string },
  ): Promise<SubmittedTransaction> {
    return this.submit(
      signer,
      new Contract(args.treasuryId).call('settle', new Address(args.assetContractId).toScVal()),
      SETTLE_ERRORS,
    );
  }

  /** Returns a payment. The treasury admin must sign. */
  refund(
    signer: Signer,
    args: {
      treasuryId: string;
      assetContractId: string;
      to: string;
      amountMinor: string;
      paymentRef: string;
    },
  ): Promise<SubmittedTransaction> {
    return this.submit(
      signer,
      new Contract(args.treasuryId).call(
        'refund',
        new Address(args.assetContractId).toScVal(),
        new Address(args.to).toScVal(),
        nativeToScVal(args.amountMinor, { type: 'i128' }),
        nativeToScVal(Buffer.from(args.paymentRef, 'hex'), { type: 'bytes' }),
      ),
      REFUND_ERRORS,
    );
  }

  /** Uploads and creates a treasury, and returns its `C...` ID. */
  async deployTreasury(
    signer: Signer,
    args: { wasm: Uint8Array; admin: string; settlementAddress: string },
  ): Promise<string> {
    const upload = await this.submit(
      signer,
      Operation.uploadContractWasm({ wasm: Buffer.from(args.wasm) }),
    );
    const create = await this.submit(
      signer,
      Operation.createCustomContract({
        address: new Address(signer.address),
        wasmHash: upload.returnValue as Buffer,
        constructorArgs: [
          new Address(args.admin).toScVal(),
          new Address(args.settlementAddress).toScVal(),
        ],
      }),
    );
    return create.returnValue as string;
  }

  async latestLedger(): Promise<number> {
    return (await this.server.getLatestLedger()).sequence;
  }

  private async submit(
    signer: Signer,
    operation: xdr.Operation,
    contractErrors: ContractErrors = {},
  ): Promise<SubmittedTransaction> {
    let source: Account;
    try {
      source = await this.server.getAccount(signer.address);
    } catch {
      throw new StellarTransactionError(
        'NOT_FUNDED',
        'This account does not exist on testnet yet. Fund it and try again.',
      );
    }

    const transaction = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: TESTNET_PASSPHRASE,
    })
      .addOperation(operation)
      .setTimeout(TIMEOUT_SECONDS)
      .build();

    // Simulation adds the resource footprint and fee, and catches most failures
    // before the payer is asked to sign.
    let prepared;
    try {
      prepared = await this.server.prepareTransaction(transaction);
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      const contractError = Number(/Error\(Contract, #(\d+)\)/.exec(detail)?.[1]);
      throw new StellarTransactionError(
        'REJECTED',
        contractErrors[contractError] ??
          `The network would reject this transaction. ${detail.split('\n')[0] ?? ''}`.trim(),
      );
    }

    const signed = await signer.sign(prepared.toXDR());
    const sent = await this.server.sendTransaction(
      TransactionBuilder.fromXDR(signed, TESTNET_PASSPHRASE),
    );
    if (sent.status === 'ERROR') {
      throw new StellarTransactionError('REJECTED', 'The network rejected this transaction.');
    }

    const result = await this.server.pollTransaction(sent.hash, {
      attempts: TIMEOUT_SECONDS,
      sleepStrategy: () => 1000,
    });
    if (result.status === Api.GetTransactionStatus.NOT_FOUND) {
      throw new StellarTransactionError(
        'TIMED_OUT',
        'The network has not confirmed this transaction yet.',
      );
    }
    if (result.status !== Api.GetTransactionStatus.SUCCESS) {
      throw new StellarTransactionError('REJECTED', 'The transaction failed on-chain.');
    }
    return {
      hash: sent.hash,
      returnValue: result.returnValue === undefined ? null : scValToNative(result.returnValue),
    };
  }
}

export { Keypair } from '@stellar/stellar-sdk';
