'use client';

import { RouteError, type RouteErrorProps } from '../../components/route-error';

/** Keeps the navigation on screen when one page fails. */
export default function ConsoleError({ error, retry }: RouteErrorProps) {
  return <RouteError error={error} retry={retry} insideConsole />;
}
