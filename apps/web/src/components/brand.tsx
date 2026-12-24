'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';

import styles from './brand.module.css';

const WORDMARK = 'MuxLedger';

/**
 * The mark is two equal bars: ink for what the ledger recorded, white for what
 * the chain holds. Each bar is split into the shared contract and the invoice's
 * own suffix, so the same seam runs through both counts.
 */
function Mark({ size, bare }: { readonly size: number; readonly bare: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ink = bare ? '#14161f' : `url(#${uid}-ink)`;
  const paper = bare ? '#ffffff' : `url(#${uid}-white)`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={styles.mark}
    >
      {bare ? null : (
        <defs>
          <linearGradient id={`${uid}-tile`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffe047" />
            <stop offset="0.48" stopColor="#fdda24" />
            <stop offset="1" stopColor="#f5cf0c" />
          </linearGradient>
          <linearGradient id={`${uid}-ink`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#222532" />
            <stop offset="1" stopColor="#12141c" />
          </linearGradient>
          <linearGradient id={`${uid}-white`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#eef0f4" />
          </linearGradient>
          <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.7" />
            <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="1" stopColor="#7a5a00" stopOpacity="0.22" />
          </linearGradient>
        </defs>
      )}
      {bare ? null : (
        <>
          <rect width="64" height="64" rx="15" fill={`url(#${uid}-tile)`} />
          <rect
            x="1.25"
            y="1.25"
            width="61.5"
            height="61.5"
            rx="13.9"
            fill="none"
            stroke={`url(#${uid}-rim)`}
            strokeWidth="1.4"
          />
          <rect
            x="0.4"
            y="0.4"
            width="63.2"
            height="63.2"
            rx="14.65"
            fill="none"
            stroke="#14161f"
            strokeOpacity="0.1"
            strokeWidth="0.8"
          />
        </>
      )}
      <rect x="14" y="19" width="27" height="11" rx="1.25" fill={ink} />
      <rect x="43" y="19" width="7" height="11" rx="1.25" fill={ink} />
      <rect x="14" y="34" width="27" height="11" rx="1.25" fill={paper} />
      <rect x="43" y="34" width="7" height="11" rx="1.25" fill={paper} />
    </svg>
  );
}

function Lockup({
  size,
  bare,
  mark,
  className,
}: {
  readonly size: number;
  readonly bare: boolean;
  readonly mark: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <span
      className={`${styles.brand} ${bare ? styles.bare : ''} ${className ?? ''}`}
      style={{ '--brand-size': `${size}px` } as CSSProperties}
    >
      {mark}
      <span>{WORDMARK}</span>
    </span>
  );
}

export interface BrandProps {
  readonly size?: number;
  /** No yellow tile, for placing the mark directly on a yellow surface. */
  readonly bare?: boolean;
  readonly className?: string | undefined;
}

/** The static logo: mark and wordmark, sized as one unit. */
export function Brand({ size = 28, bare = false, className }: BrandProps) {
  return (
    <Lockup size={size} bare={bare} className={className} mark={<Mark size={size} bare={bare} />} />
  );
}
