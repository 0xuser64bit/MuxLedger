import type { Metadata } from 'next';

import { Link } from '../../components/app-link';
import { StatusPage } from '../../components/status-page';
import ui from '../../components/ui.module.css';

export const metadata: Metadata = { title: 'Not found' };

export default function ConsoleNotFound() {
  return (
    <StatusPage
      insideConsole
      label="404"
      title="That record could not be found"
      description="There is no invoice, customer or address behind this link. Check it, or start again from the overview."
      action={
        <Link href="/overview" className={`${ui.btn} ${ui.btnPrimary}`}>
          Back to overview
        </Link>
      }
    />
  );
}
