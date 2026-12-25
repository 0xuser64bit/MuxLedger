'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

import { ButtonLabel } from './button-label';
import ui from './ui.module.css';

/** `disabled` would drop keyboard focus, so a second submit is stopped here. */
export function SubmitButton({
  children,
  pendingText,
  variant = 'primary',
}: {
  readonly children: ReactNode;
  readonly pendingText: string;
  readonly variant?: 'primary' | 'secondary';
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={`${ui.btn} ${variant === 'primary' ? ui.btnPrimary : ui.btnSecondary}`}
      aria-disabled={pending}
      onClick={(event) => {
        if (pending) {
          event.preventDefault();
        }
      }}
    >
      <ButtonLabel pending={pending} pendingText={pendingText}>
        {children}
      </ButtonLabel>
    </button>
  );
}
