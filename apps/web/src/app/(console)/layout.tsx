import type { ReactNode } from 'react';

import { ConsoleShell } from '../../components/console-shell';
import { assetBook } from '../../config/env';
import { requireOperatorSession } from '../../lib/server/auth';

export const dynamic = 'force-dynamic';

export default async function ConsoleLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { env, readOnly } = await requireOperatorSession();
  const { main, more } = assetBook(env);
  const assetLabel = [main?.code ?? 'base units', ...more.map(({ code }) => code)].join(', ');

  return (
    <ConsoleShell assetLabel={assetLabel} readOnly={readOnly}>
      {children}
    </ConsoleShell>
  );
}
