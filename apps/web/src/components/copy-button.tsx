'use client';

import { useEffect, useRef, useState } from 'react';

import { AlertIcon, CheckIcon, CopyIcon } from './icons';
import ui from './ui.module.css';

type CopyState = 'idle' | 'copied' | 'error';

export function CopyButton({
  value,
  asUrl = false,
  label = 'Copy',
  compact = false,
  className,
}: {
  readonly value: string;
  /** Copies `value`, a path on this site, as a full link. */
  readonly asUrl?: boolean | undefined;
  readonly label?: string | undefined;
  readonly compact?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(
        asUrl ? new URL(value, window.location.origin).href : value,
      );
      setState('copied');
    } catch {
      setState('error');
    }
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => setState('idle'), 1800);
  }

  const accessibleLabel =
    state === 'copied' ? 'Copied to clipboard' : state === 'error' ? 'Copy failed' : label;
  const statusText =
    state === 'copied' ? 'Copied to clipboard' : state === 'error' ? 'Copy failed' : '';
  const icon =
    state === 'copied' ? (
      <CheckIcon size={14} />
    ) : state === 'error' ? (
      <AlertIcon size={14} />
    ) : (
      <CopyIcon size={14} />
    );

  return (
    <>
      <button
        type="button"
        className={`${ui.copyButton} ${compact ? ui.copyButtonCompact : ''} ${
          state === 'copied' ? (ui.copyButtonCopied ?? '') : ''
        } ${state === 'error' ? (ui.copyButtonError ?? '') : ''} ${className ?? ''}`}
        onClick={() => void handleCopy()}
        aria-label={compact ? accessibleLabel : undefined}
        title={accessibleLabel}
      >
        {icon}
        {compact ? null : (
          <span className={ui.copyLabels}>
            <span className={`${ui.copyLabel} ${state === 'idle' ? '' : ui.copyLabelHidden}`}>
              {label}
            </span>
            <span className={`${ui.copyLabel} ${state === 'copied' ? '' : ui.copyLabelHidden}`}>
              Copied
            </span>
            <span className={`${ui.copyLabel} ${state === 'error' ? '' : ui.copyLabelHidden}`}>
              Copy failed
            </span>
          </span>
        )}
      </button>
      <span className="srOnly" aria-live="polite">
        {statusText}
      </span>
    </>
  );
}
