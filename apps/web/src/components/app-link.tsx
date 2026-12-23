'use client';

import Link, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';

import { PendingBar } from './pending-bar';

type NextLinkProps = ComponentProps<typeof Link>;

export type AppLinkProps = Omit<NextLinkProps, 'href' | 'prefetch'> & {
  readonly href: string;
};

function PendingNavigation() {
  return useLinkStatus().pending ? <PendingBar /> : null;
}

/**
 * Internal link that disables eager prefetching. Dynamic console routes are
 * rendered per request, so automatic prefetching would execute full server
 * page queries for every visible link without populating the route cache.
 * Without a prefetch a slow page would leave a click unanswered, so a bar at the
 * top of the window shows until the page arrives.
 */
export function AppLink({ children, ...props }: AppLinkProps) {
  return (
    <Link {...props} prefetch={false}>
      {children}
      <PendingNavigation />
    </Link>
  );
}

export { AppLink as Link };
