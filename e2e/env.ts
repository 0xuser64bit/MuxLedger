import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

export const E2E_ROOT = root;
export const E2E_DB_PATH = path.join(root, 'e2e', '.tmp', 'e2e.db');
export const E2E_API_PORT = 3001;
export const E2E_WEB_PORT = 3000;

/** Public testnet deployment IDs used by the deterministic demo seed. */
export const E2E_CONTRACT_ID = 'CBF2S5NQKKEKJJ2PO64PWBHQ6HKIFEADJFN7FDALO57KJCJPSIAHZ3Y2';
export const E2E_ASSET_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

export const E2E_USDC_CONTRACT_ID = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';

/** Turns on paying from Base. No test sends anything to it. */
export const E2E_CCTP_RECEIVER_ID = 'CAAF7CKK7NBG4HP4HUTKW6Q4NMCY4QZFQP5EPFIJCECOCKATBO6NICAN';

export const E2E_OPERATOR_PASSWORD = 'e2e-operator-password-123';

/** Seeded as given up, so the console has something to send again. */
export const E2E_FAILED_DELIVERY = 'msg_10000000-0000-4000-8000-000000000001';

/** Shared server-side environment for the hermetic E2E stack. */
export const E2E_ENV = {
  NODE_ENV: 'development',
  LOG_LEVEL: 'silent',
  API_ACCESS_TOKEN: 'e2e-api-token-0123456789abcdefghijklmnopqrstuvwxyz',
  DASHBOARD_PASSWORD: E2E_OPERATOR_PASSWORD,
  SESSION_SECRET: 'e2e-session-secret-0123456789abcdefghijklmnopqrstuvwxyz',
  STELLAR_NETWORK: 'testnet',
  STELLAR_RPC_URL: 'http://127.0.0.1:8000/rpc',
  STELLAR_CONTRACT_ID: E2E_CONTRACT_ID,
  STELLAR_ASSET_CONTRACT_ID: E2E_ASSET_CONTRACT_ID,
  STELLAR_MORE_ASSET_CONTRACT_IDS: E2E_USDC_CONTRACT_ID,
  INGESTION_ENABLED: 'false',
  INGESTION_POLL_INTERVAL_MS: '5000',
  INGESTION_CONFIRMATION_LAG: '1',
  // No worker runs here, so nothing is ever sent to it.
  WEBHOOK_URL: 'https://webhooks.example.test/',
  WEBHOOK_SECRET: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
  ASSET_CODE: 'XLM',
  ASSET_DECIMALS: '7',
  MORE_ASSETS: `USDC:7:${E2E_USDC_CONTRACT_ID}`,
  CCTP_RECEIVER_ID: E2E_CCTP_RECEIVER_ID,
  DEMO_READ_ONLY_ENABLED: 'true',
  SANDBOX_ENABLED: 'true',
  SITE_URL: 'https://muxledger.example',
  API_BASE_URL: `http://127.0.0.1:${E2E_API_PORT}`,
} as const;
