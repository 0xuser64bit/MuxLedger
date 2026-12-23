'use client';

import { useEffect, useState } from 'react';

/** Turns true once `active` has been true for `ms` without a break. */
export function useDelayed(active: boolean, ms: number): boolean {
  const [delayed, setDelayed] = useState(false);

  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = setTimeout(() => setDelayed(true), ms);
    return () => {
      clearTimeout(timer);
      setDelayed(false);
    };
  }, [active, ms]);

  return delayed;
}
