'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { RefreshIcon } from './icons';
import { ui } from './ui';

export function RefreshButton({ label = 'Refresh' }: { readonly label?: string | undefined }) {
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
      <span>{pending ? 'Refreshing…' : label}</span>
    </button>
  );
}
