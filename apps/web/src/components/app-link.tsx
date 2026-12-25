'use client';

import NextLink, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';

import { PendingBar } from './pending-bar';

type LinkProps = Omit<ComponentProps<typeof NextLink>, 'href' | 'prefetch'> & {
  readonly href: string;
};

function PendingNavigation() {
  return useLinkStatus().pending ? <PendingBar /> : null;
}

/** Internal link with prefetching off and a top bar while the page loads. */
export function Link({ children, ...props }: LinkProps) {
  return (
    <NextLink {...props} prefetch={false}>
      {children}
      <PendingNavigation />
    </NextLink>
  );
}
