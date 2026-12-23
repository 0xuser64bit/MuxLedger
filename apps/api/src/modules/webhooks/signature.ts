import { createHmac } from 'node:crypto';

const SECRET_PATTERN = /^whsec_([A-Za-z0-9+/]+={0,2})$/;

function secretKey(secret: string): Buffer | null {
  const encoded = SECRET_PATTERN.exec(secret)?.[1];
  if (encoded === undefined) {
    return null;
  }
  const key = Buffer.from(encoded, 'base64');
  return key.length >= 24 && key.length <= 64 ? key : null;
}

/** A Standard Webhooks secret: `whsec_` and 24 to 64 base64-encoded bytes. */
export function isWebhookSecret(value: string): boolean {
  return secretKey(value) !== null;
}

/** Signs a delivery as https://www.standardwebhooks.com specifies. */
export function signWebhook(
  secret: string,
  { id, timestamp, body }: { id: string; timestamp: number; body: string },
): string {
  const key = secretKey(secret);
  if (key === null) {
    throw new Error('Invalid webhook secret');
  }
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return `v1,${signature}`;
}
