'use client';

import { useEffect } from 'react';

import type { ActionState } from '../action-state';

/** React leaves the focus on <body>, where a screen reader hears nothing of the mistake. */
export function useFocusOnActionError(state: ActionState): void {
  useEffect(() => {
    if (state.status !== 'error') {
      return;
    }
    const firstInvalid = document.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }
    document.querySelector<HTMLElement>('[data-form-error]')?.focus();
  }, [state]);
}
