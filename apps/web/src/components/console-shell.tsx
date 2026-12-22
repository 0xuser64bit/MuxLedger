'use client';

import { Link } from './app-link';
import { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';

import { logoutAction } from '../app/login/actions';
import {
  BrandGlyph,
  CloseIcon,
  CustomersIcon,
  DestinationIcon,
  InvoiceIcon,
  LogOutIcon,
  MenuIcon,
  NetworkIcon,
  OverviewIcon,
  PaymentsIcon,
  type IconProps,
} from './icons';
import styles from './console-shell.module.css';

interface NavItemDefinition {
  readonly href: string;
  readonly label: string;
  readonly icon: ComponentType<IconProps>;
  readonly exact?: boolean;
}

const WORKSPACE_ITEMS: readonly NavItemDefinition[] = [
  { href: '/', label: 'Overview', icon: OverviewIcon, exact: true },
  { href: '/invoices', label: 'Invoices', icon: InvoiceIcon },
  { href: '/customers', label: 'Customers', icon: CustomersIcon },
  { href: '/destinations', label: 'Destinations', icon: DestinationIcon },
  { href: '/payments', label: 'Payments', icon: PaymentsIcon },
];

const SYSTEM_ITEMS: readonly NavItemDefinition[] = [
  { href: '/network', label: 'Network & ingestion', icon: NetworkIcon },
];

function isActive(pathname: string, item: NavItemDefinition): boolean {
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavPendingIndicator() {
  const { pending } = useLinkStatus();
  if (!pending) {
    return null;
  }
  return <span className={styles.navPending} aria-hidden="true" />;
}

function NavLink({
  item,
  pathname,
  onNavigate,
}: {
  readonly item: NavItemDefinition;
  readonly pathname: string;
  readonly onNavigate: () => void;
}) {
  const active = isActive(pathname, item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={`${styles.navItem ?? ''} ${active ? (styles.navItemActive ?? '') : ''}`}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
    >
      <Icon size={18} className={styles.navIcon} />
      <span>{item.label}</span>
      <NavPendingIndicator />
    </Link>
  );
}

export function ConsoleShell({
  children,
  assetLabel,
  readOnly = false,
}: {
  readonly children: ReactNode;
  readonly assetLabel: string;
  readonly readOnly?: boolean;
}) {
  const pathname = usePathname() ?? '/';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const restoreFocusOnClose = useRef(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) {
      if (restoreFocusOnClose.current) {
        restoreFocusOnClose.current = false;
        menuButtonRef.current?.focus();
      }
      return;
    }

    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        restoreFocusOnClose.current = true;
        setMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const sidebar = sidebarRef.current;
      if (!sidebar) {
        return;
      }
      const focusable = Array.from(
        sidebar.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !sidebar.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const handleFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && !sidebarRef.current?.contains(next)) {
        restoreFocusOnClose.current = false;
        setMenuOpen(false);
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    sidebarRef.current?.addEventListener('focusout', handleFocusOut);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      sidebarRef.current?.removeEventListener('focusout', handleFocusOut);
    };
  }, [menuOpen]);

  const closeMenu = (restoreFocus = false) => {
    restoreFocusOnClose.current = restoreFocus;
    setMenuOpen(false);
  };

  return (
    <div className={styles.shell}>
      <a href="#main-content" className={styles.skipLink}>
        Skip to content
      </a>

      <header className={styles.mobileBar}>
        <Link href="/" className={`${styles.brand} ${styles.mobileBrand ?? ''}`}>
          <span className={styles.brandMark}>
            <BrandGlyph size={21} />
          </span>
          <span className={styles.brandName}>MuxLedger</span>
        </Link>
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.menuButton}
          aria-label="Open navigation"
          aria-expanded={menuOpen}
          aria-controls="console-navigation"
          aria-hidden={menuOpen ? true : undefined}
          tabIndex={menuOpen ? -1 : undefined}
          onClick={() => setMenuOpen(true)}
        >
          {menuOpen ? <CloseIcon size={19} /> : <MenuIcon size={19} />}
        </button>
      </header>

      {menuOpen ? (
        <div className={styles.mobileScrim} aria-hidden="true" onClick={() => closeMenu(true)} />
      ) : null}

      <aside
        ref={sidebarRef}
        id="console-navigation"
        aria-label="Console navigation"
        role={menuOpen ? 'dialog' : undefined}
        aria-modal={menuOpen ? true : undefined}
        className={`${styles.sidebar ?? ''} ${menuOpen ? (styles.sidebarOpen ?? '') : ''}`}
      >
        <div className={styles.sidebarTop}>
          <Link href="/" className={styles.brand} onClick={() => closeMenu(false)}>
            <span className={styles.brandMark}>
              <BrandGlyph size={23} />
            </span>
            <span>
              <span className={styles.brandName}>MuxLedger</span>
              <span className={styles.brandSub}>Operator console</span>
            </span>
          </Link>
          <button
            ref={closeButtonRef}
            type="button"
            className={styles.sidebarClose}
            aria-label="Close navigation"
            onClick={() => closeMenu(true)}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <nav className={styles.nav} aria-label="Primary">
          <p className={styles.navLabel}>Workspace</p>
          {WORKSPACE_ITEMS.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              pathname={pathname}
              onNavigate={() => closeMenu(false)}
            />
          ))}
          <p className={styles.navLabel}>System</p>
          {SYSTEM_ITEMS.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              pathname={pathname}
              onNavigate={() => closeMenu(false)}
            />
          ))}
        </nav>

        <div className={styles.sidebarFooter}>
          <div className={styles.scopeCard}>
            <div className={styles.scopeRow}>
              <span className={styles.scopeDot} aria-hidden="true" />
              <span>Stellar testnet</span>
            </div>
            <p className={styles.scopeMeta}>{assetLabel}</p>
          </div>
          <form action={logoutAction}>
            <button type="submit" className={styles.logoutButton}>
              <LogOutIcon size={16} />
              <span>{readOnly ? 'Exit demo' : 'Sign out'}</span>
            </button>
          </form>
        </div>
      </aside>

      <div className={styles.mainColumn}>
        {readOnly ? (
          <div className={styles.demoBanner} role="status">
            <span>
              <strong>Read-only demo</strong> · sample testnet workspace · changes are disabled.
            </span>
            <Link href="/login" className={styles.demoBannerLink}>
              Operator sign in
            </Link>
          </div>
        ) : null}
        <main id="main-content" className={styles.main}>
          {children}
        </main>
        <footer className={styles.footer}>
          <span>MuxLedger · off-chain attribution ledger</span>
          <span>CAP-84 · verified SAC events · exact integer accounting</span>
        </footer>
      </div>
    </div>
  );
}
