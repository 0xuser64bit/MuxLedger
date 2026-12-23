import { safePageError } from '../lib/server/console';
import { RefreshButton } from './refresh-button';
import { BackLink, ErrorPanel, PageHeader } from './ui';

/** What a console page shows when the API could not give it its data. */
export function LoadError({
  title,
  error,
  back,
}: {
  readonly title: string;
  readonly error: unknown;
  readonly back?: { readonly href: string; readonly label: string } | undefined;
}) {
  return (
    <>
      {back ? <BackLink href={back.href}>{back.label}</BackLink> : null}
      <PageHeader title={title} />
      <ErrorPanel message={safePageError(error)} action={<RefreshButton label="Try again" />} />
    </>
  );
}
