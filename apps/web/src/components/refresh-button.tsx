'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { RefreshIcon } from './icons';
import ui from './ui.module.css';

export function RefreshButton({ label = 'Refresh' }: { readonly label?: string | undefined }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      className={`${ui.btn} ${ui.btnSecondary ?? ''}`}
      aria-disabled={pending}
      onClick={() => {
        if (!pending) {
          startTransition(() => router.refresh());
        }
      }}
    >
      <RefreshIcon size={15} className={pending ? ui.spin : undefined} />
      {label}
    </button>
  );
}
