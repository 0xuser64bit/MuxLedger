import type { ReactNode } from 'react';

import { ConsoleShell } from '../../components/console-shell';
import { assetDisplayConfig } from '../../config/env';
import { requireOperatorEnv } from '../../lib/server/auth';

export const dynamic = 'force-dynamic';

export default async function ConsoleLayout({ children }: Readonly<{ children: ReactNode }>) {
  const env = await requireOperatorEnv();
  const asset = assetDisplayConfig(env);
  const assetLabel =
    asset === null
      ? 'Exact base units'
      : `${asset.code} · ${asset.decimals} decimal${asset.decimals === 1 ? '' : 's'}`;

  return <ConsoleShell assetLabel={assetLabel}>{children}</ConsoleShell>;
}
