'use client';

import { useEffect } from 'react';

import { StatusPage } from './status-page';
import ui from './ui.module.css';

export interface RouteErrorProps {
  readonly error: Error & { digest?: string };
  readonly retry: () => void;
}

export function RouteError({
  error,
  retry,
  insideConsole = false,
}: RouteErrorProps & { readonly insideConsole?: boolean }) {
  useEffect(() => {
    // The server logs the underlying failure; never render raw error details.
    console.error('MuxLedger render error', error.digest ?? 'no-digest');
  }, [error]);

  return (
    <StatusPage
      failed
      insideConsole={insideConsole}
      label="Something went wrong"
      title="This page did not load"
      description="Nothing was changed. This usually passes in a moment."
      action={
        <button type="button" className={`${ui.btn} ${ui.btnPrimary}`} onClick={retry}>
          Try again
        </button>
      }
    />
  );
}
