'use client';

import { RouteError, type RouteErrorProps } from '../components/route-error';

export default function AppError({ error, retry }: RouteErrorProps) {
  return <RouteError error={error} retry={retry} />;
}
