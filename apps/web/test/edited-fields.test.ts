import { describe, expect, it } from 'vitest';

import type { ActionState } from '../src/lib/action-state.js';
import { shouldShowFormError, visibleFieldErrors } from '../src/lib/client/use-edited-fields.js';

const ERROR_STATE: ActionState = {
  status: 'error',
  message: 'Check the highlighted fields.',
  fieldErrors: { name: 'Enter a customer name.', externalRef: 'Too long.' },
};

describe('edited-field error visibility', () => {
  it('hides only errors for fields edited since the last result', () => {
    expect(visibleFieldErrors(ERROR_STATE, new Set())).toEqual({
      name: 'Enter a customer name.',
      externalRef: 'Too long.',
    });
    expect(visibleFieldErrors(ERROR_STATE, new Set(['name']))).toEqual({
      externalRef: 'Too long.',
    });
    expect(visibleFieldErrors(ERROR_STATE, new Set(['name', 'externalRef']))).toEqual({});
  });

  it('hides the summary after edits only when no field errors remain', () => {
    const allErrors = visibleFieldErrors(ERROR_STATE, new Set());
    expect(shouldShowFormError(ERROR_STATE, new Set(), allErrors)).toBe(true);
    const afterName = visibleFieldErrors(ERROR_STATE, new Set(['name']));
    expect(shouldShowFormError(ERROR_STATE, new Set(['name']), afterName)).toBe(true);
    const afterAll = visibleFieldErrors(ERROR_STATE, new Set(['name', 'externalRef']));
    expect(shouldShowFormError(ERROR_STATE, new Set(['name', 'externalRef']), afterAll)).toBe(
      false,
    );
  });

  it('hides a server-only error as soon as any field is edited', () => {
    const serverOnly: ActionState = {
      status: 'error',
      message: 'A customer with that external reference already exists.',
    };
    expect(shouldShowFormError(serverOnly, new Set(), {})).toBe(true);
    expect(shouldShowFormError(serverOnly, new Set(['externalRef']), {})).toBe(false);
    expect(shouldShowFormError({ status: 'idle', message: null }, new Set(), {})).toBe(false);
  });
});
