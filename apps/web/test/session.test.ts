import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  safeNextPath,
  sessionCookieOptions,
  signSessionToken,
  verifyOperatorPassword,
  verifySessionToken,
} from '../src/lib/server/session.js';
import { describe, expect, it } from 'vitest';

const SECRET = 'test-session-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const NOW = Date.parse('2026-12-16T12:00:00.000Z');

describe('operator session tokens', () => {
  it('signs and verifies a session payload with expiry and subject metadata', () => {
    const token = signSessionToken({ secret: SECRET, nowMs: NOW, jti: 'session-1' });
    expect(token.startsWith('v1.')).toBe(true);
    expect(token.split('.')).toHaveLength(3);

    const payload = verifySessionToken(token, { secret: SECRET, nowMs: NOW + 1000 });
    expect(payload).toEqual({
      v: 1,
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + SESSION_TTL_SECONDS,
      jti: 'session-1',
    });
  });

  it('signs and verifies anonymous read-only demo sessions', () => {
    const token = signSessionToken({
      secret: SECRET,
      nowMs: NOW,
      jti: 'demo-1',
      readOnly: true,
    });
    expect(verifySessionToken(token, { secret: SECRET, nowMs: NOW + 1000 })).toEqual({
      v: 1,
      iat: Math.floor(NOW / 1000),
      exp: Math.floor(NOW / 1000) + SESSION_TTL_SECONDS,
      jti: 'demo-1',
      readOnly: true,
    });
  });

  it('rejects forged or malformed read-only claims', () => {
    const token = signSessionToken({ secret: SECRET, nowMs: NOW });
    const [version, payload, signature] = token.split('.') as [string, string, string];
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    for (const badReadOnly of ['yes', 1, false, null]) {
      const tampered = Buffer.from(
        JSON.stringify({ ...decoded, readOnly: badReadOnly }),
        'utf8',
      ).toString('base64url');
      expect(
        verifySessionToken(`${version}.${tampered}.${signature}`, {
          secret: SECRET,
          nowMs: NOW,
        }),
      ).toBeNull();
    }
  });

  it('rejects tokens after expiry', () => {
    const token = signSessionToken({ secret: SECRET, nowMs: NOW });
    expect(
      verifySessionToken(token, { secret: SECRET, nowMs: NOW + SESSION_TTL_SECONDS * 1000 }),
    ).toBeNull();
    expect(
      verifySessionToken(token, { secret: SECRET, nowMs: NOW + SESSION_TTL_SECONDS * 1000 - 1000 }),
    ).not.toBeNull();
  });

  it('rejects tampered payloads, signatures, wrong secrets, and malformed values', () => {
    const token = signSessionToken({ secret: SECRET, nowMs: NOW });
    const [version, payload, signature] = token.split('.') as [string, string, string];

    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const forgedPayload = Buffer.from(JSON.stringify({ ...decoded, exp: 9999999999 })).toString(
      'base64url',
    );
    expect(
      verifySessionToken(`${version}.${forgedPayload}.${signature}`, {
        secret: SECRET,
        nowMs: NOW,
      }),
    ).toBeNull();
    expect(
      verifySessionToken(`${version}.${payload}.${signature.slice(0, -2)}aa`, {
        secret: SECRET,
        nowMs: NOW,
      }),
    ).toBeNull();
    expect(verifySessionToken(token, { secret: `${SECRET}-other`, nowMs: NOW })).toBeNull();

    for (const bad of [
      undefined,
      '',
      'not-a-token',
      'v2.a.b',
      'v1..sig',
      `v1.${payload}.`,
      `v1.${Buffer.from('not-json').toString('base64url')}.${signature}`,
      'a'.repeat(5000),
    ]) {
      expect(verifySessionToken(bad, { secret: SECRET, nowMs: NOW })).toBeNull();
    }
  });

  it('verifies the operator password in constant time semantics', () => {
    expect(
      verifyOperatorPassword('correct horse battery staple', 'correct horse battery staple'),
    ).toBe(true);
    expect(verifyOperatorPassword('wrong password value', 'correct horse battery staple')).toBe(
      false,
    );
    expect(verifyOperatorPassword('', 'correct horse battery staple')).toBe(false);
    expect(verifyOperatorPassword(undefined, 'correct horse battery staple')).toBe(false);
    expect(verifyOperatorPassword('anything', '')).toBe(false);
  });

  it('only accepts same-origin absolute paths as post-login destinations', () => {
    expect(safeNextPath('/invoices')).toBe('/invoices');
    expect(safeNextPath('/invoices?status=partial')).toBe('/invoices?status=partial');
    expect(safeNextPath('https://evil.example')).toBe('/overview');
    expect(safeNextPath('//evil.example')).toBe('/overview');
    expect(safeNextPath('/\\evil.example')).toBe('/overview');
    expect(safeNextPath('/\nset-cookie')).toBe('/overview');
    expect(safeNextPath('')).toBe('/overview');
    expect(safeNextPath(undefined)).toBe('/overview');
    expect(safeNextPath(`/${'a'.repeat(600)}`)).toBe('/overview');
    expect(safeNextPath('/login')).toBe('/overview');
    expect(safeNextPath('/login?next=/invoices')).toBe('/overview');
    expect(safeNextPath('/login/extra')).toBe('/overview');
  });

  it('produces hardened cookie options', () => {
    expect(SESSION_COOKIE_NAME).toBe('muxledger_session');
    expect(sessionCookieOptions(true)).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });
    expect(sessionCookieOptions(false, 0)).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      maxAge: 0,
    });
  });
});
