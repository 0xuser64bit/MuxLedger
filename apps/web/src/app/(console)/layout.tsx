import type { ReactNode } from 'react';

import { ConsoleShell } from '../../components/console-shell';
import { assetDisplayConfig } from '../../config/env';
import { requireOperatorSession } from '../../lib/server/auth';

export const dynamic = 'force-dynamic';

export default async function ConsoleLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { env, readOnly } = await requireOperatorSession();
  const asset = assetDisplayConfig(env);
  const assetLabel = asset === null ? 'base units' : asset.code;

  return (
    <ConsoleShell assetLabel={assetLabel} readOnly={readOnly}>
      {children}
    </ConsoleShell>
  );
}
