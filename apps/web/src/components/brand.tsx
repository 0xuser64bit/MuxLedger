'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';

import styles from './brand.module.css';

const WORDMARK = 'MuxLedger';

/**
 * The mark is two equal bars: ink for what the ledger recorded, white for what
 * the chain holds. Each bar is split into the shared contract and the invoice's
 * own suffix, so the same seam runs through both counts.
 */
function Mark({
  size,
  bare,
  loading = false,
}: {
  readonly size: number;
  readonly bare: boolean;
  readonly loading?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ink = bare ? '#14161f' : `url(#${uid}-ink)`;
  const paper = bare ? '#ffffff' : `url(#${uid}-white)`;
  const long = loading ? `${styles.seg ?? ''} ${styles.segLong ?? ''}` : undefined;
  const short = loading ? `${styles.seg ?? ''} ${styles.segShort ?? ''}` : undefined;
  const bottom = loading ? (styles.segBottom ?? '') : '';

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
          {loading ? (
            <>
              <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.5" />
                <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
              <clipPath id={`${uid}-clip`}>
                <rect width="64" height="64" rx="15" />
              </clipPath>
            </>
          ) : null}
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
      <rect className={long} x="14" y="19" width="27" height="11" rx="1.25" fill={ink} />
      <rect className={short} x="43" y="19" width="7" height="11" rx="1.25" fill={ink} />
      <rect
        className={long ? `${long} ${bottom}` : undefined}
        x="14"
        y="34"
        width="27"
        height="11"
        rx="1.25"
        fill={paper}
      />
      <rect
        className={short ? `${short} ${bottom}` : undefined}
        x="43"
        y="34"
        width="7"
        height="11"
        rx="1.25"
        fill={paper}
      />
      {loading && !bare ? (
        <g clipPath={`url(#${uid}-clip)`}>
          <g transform="skewX(-16)">
            <rect
              className={styles.sheen}
              x="-14"
              y="-8"
              width="14"
              height="80"
              fill={`url(#${uid}-sheen)`}
            />
          </g>
        </g>
      ) : null}
    </svg>
  );
}

function AnimatedMark({ size, bare }: { readonly size: number; readonly bare: boolean }) {
  return (
    <span className={styles.loader} style={{ '--brand-size': `${size}px` } as CSSProperties}>
      <span className={styles.pulse}>
        <Mark size={size} bare={bare} loading />
      </span>
    </span>
  );
}

function Lockup({
  size,
  bare,
  mark,
  hidden = false,
  className,
}: {
  readonly size: number;
  readonly bare: boolean;
  readonly mark: ReactNode;
  readonly hidden?: boolean;
  readonly className?: string | undefined;
}) {
  return (
    <span
      className={`${styles.brand} ${bare ? styles.bare : ''} ${className ?? ''}`}
      style={{ '--brand-size': `${size}px` } as CSSProperties}
      aria-hidden={hidden ? true : undefined}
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

export interface BrandLoaderProps {
  readonly size?: number;
  readonly bare?: boolean;
  /** Screen-reader text. Pass null where surrounding copy already announces progress. */
  readonly label?: string | null;
  readonly className?: string | undefined;
}

/**
 * The mark at work: both bars draw in from the left, settle level with one
 * another, then draw back and start again.
 */
export function BrandLoader({
  size = 44,
  bare = false,
  label = 'Loading',
  className,
}: BrandLoaderProps) {
  return (
    <span
      className={`${styles.status} ${className ?? ''}`}
      style={{ '--brand-size': `${size}px` } as CSSProperties}
      {...(label ? { role: 'status' } : { 'aria-hidden': true })}
    >
      <AnimatedMark size={size} bare={bare} />
      {label ? <span className="srOnly">{label}</span> : null}
    </span>
  );
}

export interface BrandSplashProps {
  /** Screen-reader text. Pass null for a decorative overlay that covers live content. */
  readonly label?: string | null;
  readonly className?: string | undefined;
}

/** The full-window loading screen, in the landing hero's yellow. */
export function BrandSplash({ label = 'Loading MuxLedger', className }: BrandSplashProps) {
  const decorative = label === null;
  return (
    <div
      className={`${styles.splash} ${className ?? ''}`}
      {...(decorative ? { 'aria-hidden': true } : { role: 'status' })}
    >
      <Lockup size={52} bare hidden mark={<AnimatedMark size={52} bare />} />
      {decorative ? null : <span className="srOnly">{label}</span>}
    </div>
  );
}
