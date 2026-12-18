'use client';

import { useEffect } from 'react';

import type { ActionState } from '../action-state';

/**
 * Moves keyboard and screen-reader focus to the first invalid field after a
 * failed form submission, falling back to the form-level error summary.
 *
 * Without this, focus stays on <body> because useActionState re-renders the
 * form without restoring focus, leaving validation failures invisible to
 * keyboard and screen-reader users (WCAG 2.4.3 / 3.3.1).
 */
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
