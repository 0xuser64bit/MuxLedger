import type { Metadata } from 'next';

import { Link } from '../components/app-link';
import { StatusPage } from '../components/status-page';
import ui from '../components/ui.module.css';

export const metadata: Metadata = { title: 'Page not found' };

export default function RootNotFound() {
  return (
    <StatusPage
      label="404"
      title="Page not found"
      description="Check the link. A checkout link stops working only if it was mistyped."
      action={
        <Link href="/" className={`${ui.btn} ${ui.btnSecondary}`}>
          Go to the start page
        </Link>
      }
    />
  );
}
