'use client';

import { useEffect, useRef, useState } from 'react';

import { CheckIcon, CopyIcon } from './icons';
import { ui } from './ui';

type CopyState = 'idle' | 'copied' | 'error';

export function CopyButton({
  value,
  label = 'Copy',
  compact = false,
  className,
}: {
  readonly value: string;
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
      await navigator.clipboard.writeText(value);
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

  return (
    <button
      type="button"
      className={`${ui.copyButton} ${compact ? ui.copyButtonCompact : ''} ${className ?? ''}`}
      onClick={() => void handleCopy()}
      aria-label={compact ? accessibleLabel : undefined}
      title={accessibleLabel}
    >
      {state === 'copied' ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      {compact ? null : (
        <span>{state === 'copied' ? 'Copied' : state === 'error' ? 'Copy failed' : label}</span>
      )}
      <span className="srOnly" aria-live="polite">
        {state === 'copied' ? 'Copied to clipboard' : state === 'error' ? 'Copy failed' : ''}
      </span>
    </button>
  );
}
