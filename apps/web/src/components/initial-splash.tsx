'use client';

import { useEffect, useState } from 'react';

import { BrandSplash } from './brand';
import styles from './initial-splash.module.css';

/* The bars finish drawing at ~0.7s and settle by ~1.1s; start lifting at the peak. */
const HOLD_MS = 850;
const HOLD_REDUCED_MS = 350;
const FADE_MS = 260;
/** From hydration until the page can be seen. */
export const SPLASH_MS = HOLD_MS + FADE_MS;

type Phase = 'shown' | 'leaving' | 'gone';

/**
 * Covers the first paint of a full page load with the brand splash and lifts it
 * once the app has hydrated. It lives in the root layout, so soft navigations
 * never see it again; those keep the route rail and the in-shell loader.
 */
export function InitialSplash() {
  const [phase, setPhase] = useState<Phase>('shown');

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setPhase('leaving'), reduced ? HOLD_REDUCED_MS : HOLD_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (phase !== 'leaving') return undefined;
    const timer = window.setTimeout(() => setPhase('gone'), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'gone') return null;

  return (
    <BrandSplash
      label={null}
      className={`${styles.overlay} ${phase === 'leaving' ? (styles.leaving ?? '') : ''}`}
    />
  );
}
