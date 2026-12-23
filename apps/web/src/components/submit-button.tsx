'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

import { ButtonLabel } from './button-label';
import ui from './ui.module.css';

/** `disabled` would drop keyboard focus, so a second submit is stopped here. */
export function SubmitButton({
  children,
  pendingText,
}: {
  readonly children: ReactNode;
  readonly pendingText: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={`${ui.btn} ${ui.btnPrimary}`}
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
