'use client';

import { Link } from './app-link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';

import { logoutAction } from '../app/login/actions';
import {
  BooksIcon,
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
}

const NAV_ITEMS: readonly NavItemDefinition[] = [
  { href: '/overview', label: 'Overview', icon: OverviewIcon },
  { href: '/invoices', label: 'Invoices', icon: InvoiceIcon },
  { href: '/customers', label: 'Customers', icon: CustomersIcon },
  { href: '/destinations', label: 'Addresses', icon: DestinationIcon },
  { href: '/payments', label: 'Payments', icon: PaymentsIcon },
  { href: '/books', label: 'Books', icon: BooksIcon },
  { href: '/network', label: 'System', icon: NetworkIcon },
];

function isActive(pathname: string, item: NavItemDefinition): boolean {
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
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
      <Icon size={18} />
      <span>{item.label}</span>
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
    // Wider than this the sidebar is always visible, so it must stop being modal.
    const wide = window.matchMedia('(min-width: 961px)');
    const handleWiden = () => setMenuOpen(false);
    wide.addEventListener('change', handleWiden);
    window.addEventListener('keydown', handleKeyDown);
    sidebarRef.current?.addEventListener('focusout', handleFocusOut);
    return () => {
      document.body.style.overflow = previousOverflow;
      wide.removeEventListener('change', handleWiden);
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
        <Link href="/overview" className={`${styles.brand} ${styles.mobileBrand ?? ''}`}>
          <BrandGlyph size={26} />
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
          <Link href="/overview" className={styles.brand} onClick={() => closeMenu(false)}>
            <BrandGlyph size={26} />
            <span className={styles.brandName}>MuxLedger</span>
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
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              pathname={pathname}
              onNavigate={() => closeMenu(false)}
            />
          ))}
        </nav>

        <div className={styles.sidebarFooter}>
          <div className={styles.scopeCard}>Stellar testnet, {assetLabel}</div>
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
              <strong>Read-only demo.</strong> This is a live testnet treasury. You can look at
              everything and settle it, but not change records.
            </span>
            <Link href="/login" className={styles.demoBannerLink}>
              Operator sign in
            </Link>
          </div>
        ) : null}
        <main id="main-content" className={styles.main}>
          {children}
        </main>
      </div>
    </div>
  );
}
