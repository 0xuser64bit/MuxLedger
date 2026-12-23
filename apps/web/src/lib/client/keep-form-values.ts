import type { FormEvent } from 'react';

/**
 * React resets a form after its action, even when the action returned an error.
 * That clears typed values and moves a controlled `<select>` back to its first
 * option while the state still holds the old one. Use as the form's `onReset`.
 */
export function keepFormValues(event: FormEvent<HTMLFormElement>): void {
  event.preventDefault();
}
