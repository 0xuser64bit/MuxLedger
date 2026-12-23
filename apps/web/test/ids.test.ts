import { describe, expect, it } from 'vitest';

import { isUuid, uuidParam } from '../src/lib/ids.js';

describe('isUuid', () => {
  it('accepts canonical UUIDs and rejects malformed route ids', () => {
    expect(isUuid('00000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid('')).toBe(false);
    expect(isUuid('00000000-0000-4000-8000-00000000000')).toBe(false);
    expect(isUuid('%2e%2e%2fetc')).toBe(false);
  });
});

describe('uuidParam', () => {
  it('ignores anything but one valid ID', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(uuidParam(id)).toBe(id);
    expect(uuidParam([id, id])).toBeUndefined();
    expect(uuidParam('nope')).toBeUndefined();
    expect(uuidParam(undefined)).toBeUndefined();
  });
});
