'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';

import { useDelayed } from './use-delayed';

const REFRESH_MS = 2000;
const SLOW_REFRESH_MS = 10_000;
const DELAYED_AFTER_MS = 30_000;

/**
 * Reloads the page data until the ledger has recorded something, one request at
 * a time and only while the tab is visible. Returns true when that is taking
 * unusually long, and slows down.
 */
export function useRefreshWhile(active: boolean): boolean {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const delayed = useDelayed(active, DELAYED_AFTER_MS);

  useEffect(() => {
    if (!active || refreshing) {
      return;
    }
    const timer = setInterval(
      () => {
        if (!document.hidden) {
          startTransition(() => router.refresh());
        }
      },
      delayed ? SLOW_REFRESH_MS : REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [active, refreshing, delayed, router]);

  return delayed;
}
