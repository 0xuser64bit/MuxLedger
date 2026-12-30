import type { FormEvent } from 'react';

/**
 * React resets a form after its action, even when the action returned an error.
 * That clears what was typed. Use as the form's `onReset`.
 */
export function keepFormValues(event: FormEvent<HTMLFormElement>): void {
  event.preventDefault();
}
