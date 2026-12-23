import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'muxledger_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
const SESSION_TOKEN_VERSION = 'v1';

export interface SessionPayload {
  readonly v: 1;
  readonly iat: number;
  readonly exp: number;
  readonly jti: string;
  /** Present only for anonymous read-only demo sessions. */
  readonly readOnly?: true;
}

export interface SignSessionOptions {
  readonly secret: string;
  readonly nowMs?: number;
  readonly ttlSeconds?: number;
  readonly jti?: string;
  readonly readOnly?: boolean;
}

export interface VerifySessionOptions {
  readonly secret: string;
  readonly nowMs?: number;
}

function signPayload(encodedPayload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(`${SESSION_TOKEN_VERSION}.${encodedPayload}`).digest();
}

/** Creates a stateless, HMAC-authenticated operator session token. */
export function signSessionToken({
  secret,
  nowMs = Date.now(),
  ttlSeconds = SESSION_TTL_SECONDS,
  jti,
  readOnly = false,
}: SignSessionOptions): string {
  if (secret.length === 0) {
    throw new Error('Session signing secret is required');
  }
  const issuedAt = Math.floor(nowMs / 1000);
  const payload: SessionPayload = {
    v: 1,
    iat: issuedAt,
    exp: issuedAt + ttlSeconds,
    jti: jti ?? randomBytes(16).toString('base64url'),
    ...(readOnly ? { readOnly: true } : {}),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(encodedPayload, secret).toString('base64url');
  return `${SESSION_TOKEN_VERSION}.${encodedPayload}.${signature}`;
}

function parsePayload(encodedPayload: string): SessionPayload | null {
  try {
    const decoded = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const raw: unknown = JSON.parse(decoded);
    if (typeof raw !== 'object' || raw === null) {
      return null;
    }
    const candidate = raw as Record<string, unknown>;
    if (
      candidate.v !== 1 ||
      typeof candidate.iat !== 'number' ||
      !Number.isInteger(candidate.iat) ||
      typeof candidate.exp !== 'number' ||
      !Number.isInteger(candidate.exp) ||
      typeof candidate.jti !== 'string' ||
      candidate.jti.length === 0 ||
      candidate.jti.length > 128 ||
      candidate.exp <= candidate.iat ||
      (candidate.readOnly !== undefined && candidate.readOnly !== true)
    ) {
      return null;
    }
    return {
      v: 1,
      iat: candidate.iat,
      exp: candidate.exp,
      jti: candidate.jti,
      ...(candidate.readOnly === true ? { readOnly: true } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Verifies token structure, HMAC signature (constant-time), and expiry.
 * Any malformed or expired token returns `null`.
 */
export function verifySessionToken(
  token: string | undefined,
  { secret, nowMs = Date.now() }: VerifySessionOptions,
): SessionPayload | null {
  if (
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > 4096 ||
    secret.length === 0
  ) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_TOKEN_VERSION) {
    return null;
  }
  const encodedPayload = parts[1] as string;
  const providedSignature = parts[2] as string;
  if (encodedPayload.length === 0 || providedSignature.length === 0) {
    return null;
  }

  const expected = signPayload(encodedPayload, secret);
  const provided = Buffer.from(providedSignature, 'base64url');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null;
  }

  const payload = parsePayload(encodedPayload);
  if (!payload) {
    return null;
  }
  const nowSeconds = Math.floor(nowMs / 1000);
  if (payload.exp <= nowSeconds) {
    return null;
  }
  return payload;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** Constant-time password comparison using fixed-length SHA-256 digests. */
export function verifyOperatorPassword(provided: unknown, expected: string): boolean {
  if (typeof provided !== 'string' || provided.length === 0 || expected.length === 0) {
    return false;
  }
  return timingSafeEqual(digest(provided), digest(expected));
}

export const CONSOLE_HOME = '/overview';

/**
 * Only same-origin absolute paths are valid post-login destinations. Protocol
 * relative URLs, backslashes, control characters, and the login route itself
 * are rejected.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
    return CONSOLE_HOME;
  }
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return CONSOLE_HOME;
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return CONSOLE_HOME;
    }
  }
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login/')) {
    return CONSOLE_HOME;
  }
  return value;
}

export interface SessionCookieOptions {
  readonly httpOnly: true;
  readonly sameSite: 'lax';
  readonly secure: boolean;
  readonly path: '/';
  readonly maxAge: number;
}

export function sessionCookieOptions(
  secure: boolean,
  maxAge: number = SESSION_TTL_SECONDS,
): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge,
  };
}
