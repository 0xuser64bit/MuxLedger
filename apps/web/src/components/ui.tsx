import Link from 'next/link';
import type { ReactNode } from 'react';

import type { InvoiceStatus } from '../lib/api-client';
import { AlertIcon, ArrowRightIcon, InboxIcon } from './icons';
import styles from './ui.module.css';

const INVOICE_STATUS_LABELS: Readonly<Record<InvoiceStatus, string>> = {
  unpaid: 'Unpaid',
  partial: 'Partial',
  paid: 'Paid',
  overpaid: 'Overpaid',
};

const INVOICE_STATUS_CLASSES: Readonly<Record<InvoiceStatus, string>> = {
  unpaid: styles.badgeUnpaid ?? '',
  partial: styles.badgePartial ?? '',
  paid: styles.badgePaid ?? '',
  overpaid: styles.badgeOverpaid ?? '',
};

export function InvoiceStatusBadge({ status }: { readonly status: InvoiceStatus }) {
  return (
    <span className={`${styles.badge} ${INVOICE_STATUS_CLASSES[status]}`}>
      {INVOICE_STATUS_LABELS[status]}
    </span>
  );
}

export type AttributionKind = 'invoice' | 'customer' | 'unmatched';

const ATTRIBUTION_LABELS: Readonly<Record<AttributionKind, string>> = {
  invoice: 'Attributed to invoice',
  customer: 'Customer account',
  unmatched: 'Unmatched',
};

const ATTRIBUTION_CLASSES: Readonly<Record<AttributionKind, string>> = {
  invoice: styles.attributionInvoice ?? '',
  customer: styles.attributionCustomer ?? '',
  unmatched: styles.attributionUnmatched ?? '',
};

export function AttributionBadge({ kind }: { readonly kind: AttributionKind }) {
  return (
    <span className={`${styles.badge} ${ATTRIBUTION_CLASSES[kind]}`}>
      {ATTRIBUTION_LABELS[kind]}
    </span>
  );
}

export function StatusPill({
  tone,
  children,
}: {
  readonly tone: 'neutral' | 'danger';
  readonly children: ReactNode;
}) {
  return (
    <span
      className={`${styles.badge} ${tone === 'danger' ? styles.badgeDanger : styles.badgeNeutral}`}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly actions?: ReactNode | undefined;
}) {
  return (
    <header className={styles.pageHeader}>
      <div className={styles.pageHeading}>
        <h1 className={styles.pageTitle}>{title}</h1>
        {description ? <p className={styles.pageDescription}>{description}</p> : null}
      </div>
      {actions ? <div className={styles.pageActions}>{actions}</div> : null}
    </header>
  );
}

export function Panel({
  children,
  className,
  as: Tag = 'section',
}: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
  readonly as?: 'section' | 'article' | 'div' | 'aside' | undefined;
}) {
  return <Tag className={`${styles.panel} ${className ?? ''}`}>{children}</Tag>;
}

export function PanelHeader({
  title,
  subtitle,
  action,
}: {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly action?: ReactNode | undefined;
}) {
  return (
    <div className={styles.panelHeader}>
      <div>
        <h2 className={styles.panelTitle}>{title}</h2>
        {subtitle ? <p className={styles.panelSubtitle}>{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function PanelBody({
  children,
  flush = false,
}: {
  readonly children: ReactNode;
  readonly flush?: boolean;
}) {
  return (
    <div className={`${styles.panelBody} ${flush ? styles.panelBodyFlush : ''}`}>{children}</div>
  );
}

export function SectionHeader({
  title,
  action,
}: {
  readonly title: string;
  readonly action?: ReactNode | undefined;
}) {
  return (
    <div className={styles.sectionHeader}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {action}
    </div>
  );
}

export function TextLink({
  href,
  children,
  className,
}: {
  readonly href: string;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <Link href={href} className={`${styles.sectionLink} ${className ?? ''}`}>
      {children}
      <ArrowRightIcon size={14} />
    </Link>
  );
}

export function ErrorPanel({
  message,
  title = 'Could not load this view',
  action,
}: {
  readonly message: string;
  readonly title?: string | undefined;
  readonly action?: ReactNode | undefined;
}) {
  return (
    <div className={styles.errorPanel} role="alert">
      <AlertIcon size={19} className={styles.errorPanelIcon} />
      <div>
        <p className={styles.errorPanelTitle}>{title}</p>
        <p className={styles.errorPanelMessage}>{message}</p>
        {action ? <div className={styles.errorPanelActions}>{action}</div> : null}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode | undefined;
}) {
  return (
    <div className={styles.emptyState}>
      <span className={styles.emptyIcon}>
        <InboxIcon size={20} />
      </span>
      <p className={styles.emptyTitle}>{title}</p>
      <p className={styles.emptyDescription}>{description}</p>
      {action ? <div className={styles.emptyAction}>{action}</div> : null}
    </div>
  );
}

export function FormError({ message }: { readonly message: string }) {
  return (
    <p data-form-error className={styles.formError} role="alert" tabIndex={-1}>
      <AlertIcon size={16} />
      <span>{message}</span>
    </p>
  );
}

export function FormSuccess({ message }: { readonly message: string }) {
  return (
    <p className={styles.formSuccess} role="status">
      <span>{message}</span>
    </p>
  );
}

export const ui = styles;
