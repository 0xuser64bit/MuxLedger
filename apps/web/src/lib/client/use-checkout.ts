'use client';

import { useEffect, useState } from 'react';

import type { Checkout } from '../api-client';

const POLL_MS = 3000;
const AWAITING_POLL_MS = 1000;
const REQUEST_TIMEOUT_MS = 10_000;
/** One lost request is normal. Three in a row means the page is out of date. */
const FAILURES_BEFORE_OFFLINE = 3;

/**
 * Keeps an open invoice up to date. The next request starts only after the last
 * one ended, so answers cannot pile up or arrive in the wrong order.
 */
export function useCheckout(
  initial: Checkout,
  /** A payment made from this page that the ledger may not have recorded yet. */
  sentHash: string | null,
): { readonly checkout: Checkout; readonly awaiting: boolean; readonly offline: boolean } {
  const [checkout, setCheckout] = useState(initial);
  const [failures, setFailures] = useState(0);

  const awaiting =
    sentHash !== null && !checkout.payments.some((payment) => payment.txHash === sentHash);
  const settled = checkout.status === 'paid' || checkout.status === 'overpaid';
  const pollMs = awaiting ? AWAITING_POLL_MS : settled ? null : POLL_MS;

  useEffect(() => {
    if (pollMs === null) {
      return;
    }
    const delay = pollMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | null = null;
    let stopped = false;

    async function poll() {
      const current = new AbortController();
      request = current;
      const timeout = setTimeout(() => current.abort(), REQUEST_TIMEOUT_MS);
      let next: Checkout | null = null;
      try {
        const response = await fetch(`/api/checkout/${initial.id}`, {
          cache: 'no-store',
          signal: current.signal,
        });
        next = response.ok ? ((await response.json()) as Checkout | null) : null;
      } catch {
        // Counted below: the next poll catches up.
      }
      clearTimeout(timeout);
      request = null;
      if (stopped) {
        return;
      }
      // A captive portal can answer 200 with something else entirely.
      if (next?.id === initial.id) {
        setCheckout(next);
        setFailures(0);
      } else {
        setFailures((count) => count + 1);
      }
      schedule();
    }

    function schedule() {
      clearTimeout(timer);
      if (!document.hidden) {
        timer = setTimeout(() => void poll(), delay);
      }
    }

    function handleVisibility() {
      clearTimeout(timer);
      if (!document.hidden && request === null) {
        void poll();
      }
    }

    schedule();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [initial.id, pollMs]);

  return { checkout, awaiting, offline: failures >= FAILURES_BEFORE_OFFLINE };
}
