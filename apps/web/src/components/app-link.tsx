'use client';

import Link, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';

type NextLinkProps = ComponentProps<typeof Link>;

export type AppLinkProps = Omit<NextLinkProps, 'href' | 'prefetch'> & {
  readonly href: string;
};

function PendingAnnouncement() {
  const { pending } = useLinkStatus();
  if (!pending) {
    return null;
  }
  return (
    <span className="srOnly" role="status">
      {' '}
      Loading…
    </span>
  );
}

/**
 * Internal link that disables eager prefetching. Dynamic console routes are
 * rendered per request, so automatic prefetching would execute full server
 * page queries for every visible link without populating the route cache.
 * Pending navigations are announced to assistive technology instead.
 */
export function AppLink({ children, ...props }: AppLinkProps) {
  return (
    <Link {...props} prefetch={false}>
      {children}
      <PendingAnnouncement />
    </Link>
  );
}

export { AppLink as Link };
