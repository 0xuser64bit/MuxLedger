'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

import { ui } from './ui';

export function SubmitButton({
  children,
  pendingText = 'Working…',
  variant = 'primary',
  small = false,
  fullWidth = false,
}: {
  readonly children: ReactNode;
  readonly pendingText?: string;
  readonly variant?: 'primary' | 'accent' | 'secondary' | 'ghost';
  readonly small?: boolean;
  readonly fullWidth?: boolean;
}) {
  const { pending } = useFormStatus();
  const variantClass =
    variant === 'accent'
      ? ui.btnAccent
      : variant === 'secondary'
        ? ui.btnSecondary
        : variant === 'ghost'
          ? ui.btnGhost
          : ui.btnPrimary;

  return (
    <button
      type="submit"
      className={`${ui.btn} ${variantClass ?? ''} ${small ? ui.btnSmall : ''} ${fullWidth ? ui.btnFull : ''}`}
      disabled={pending}
      aria-disabled={pending}
    >
      <span className={ui.btnLabels}>
        <span className={`${ui.btnLabel} ${pending ? ui.btnLabelHidden : ''}`}>{children}</span>
        <span className={`${ui.btnLabel} ${pending ? '' : ui.btnLabelHidden}`}>{pendingText}</span>
      </span>
    </button>
  );
}
