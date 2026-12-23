'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

import ui from './ui.module.css';

/** Both labels share one cell, so the button keeps its width while it works. */
export function SubmitButton({
  children,
  pendingText,
}: {
  readonly children: ReactNode;
  readonly pendingText: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`${ui.btn} ${ui.btnPrimary}`} disabled={pending}>
      <span className={ui.btnLabels}>
        <span className={`${ui.btnLabel} ${pending ? ui.btnLabelHidden : ''}`}>{children}</span>
        <span className={`${ui.btnLabel} ${pending ? '' : ui.btnLabelHidden}`}>{pendingText}</span>
      </span>
    </button>
  );
}
