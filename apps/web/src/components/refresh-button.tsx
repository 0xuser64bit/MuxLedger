'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { RefreshIcon } from './icons';
import { ui } from './ui';

export function RefreshButton({
  label = 'Refresh',
  pendingText = 'Refreshing…',
}: {
  readonly label?: string | undefined;
  readonly pendingText?: string | undefined;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      className={`${ui.btn} ${ui.btnSecondary ?? ''}`}
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      <RefreshIcon size={15} className={pending ? ui.spin : undefined} />
      <span className={ui.btnLabels}>
        <span className={`${ui.btnLabel} ${pending ? ui.btnLabelHidden : ''}`}>{label}</span>
        <span className={`${ui.btnLabel} ${pending ? '' : ui.btnLabelHidden}`}>{pendingText}</span>
      </span>
    </button>
  );
}
