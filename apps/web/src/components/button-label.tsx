import type { ReactNode } from 'react';

import ui from './ui.module.css';

/** Both labels share one cell, so a button keeps its width while it works. */
export function ButtonLabel({
  pending,
  pendingText,
  children,
}: {
  readonly pending: boolean;
  readonly pendingText: string;
  readonly children: ReactNode;
}) {
  return (
    <span className={ui.btnLabels}>
      <span className={`${ui.btnLabel} ${pending ? ui.btnLabelHidden : ''}`}>{children}</span>
      <span className={`${ui.btnLabel} ${pending ? '' : ui.btnLabelHidden}`}>{pendingText}</span>
    </span>
  );
}
