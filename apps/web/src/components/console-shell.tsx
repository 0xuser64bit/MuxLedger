'use client';

import Link from 'next/link';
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
    </Link>
  );
}

export function ConsoleShell({
  children,
  assetLabel,
}: {
  readonly children: ReactNode;
  readonly assetLabel: string;
}) {
  const pathname = usePathname() ?? '/';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    const handleFocusOut = (event: FocusEvent) => {
      if (!sidebarRef.current?.contains(event.relatedTarget as Node | null)) {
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

  const closeMenu = () => setMenuOpen(false);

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
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={menuOpen}
          aria-controls="console-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <CloseIcon size={19} /> : <MenuIcon size={19} />}
        </button>
      </header>

      {menuOpen ? (
        <div className={styles.mobileScrim} aria-hidden="true" onClick={closeMenu} />
      ) : null}

      <aside
        ref={sidebarRef}
        id="console-navigation"
        className={`${styles.sidebar ?? ''} ${menuOpen ? (styles.sidebarOpen ?? '') : ''}`}
      >
        <div className={styles.sidebarTop}>
          <Link href="/" className={styles.brand} onClick={closeMenu}>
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
            onClick={closeMenu}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <nav className={styles.nav} aria-label="Primary">
          <p className={styles.navLabel}>Workspace</p>
          {WORKSPACE_ITEMS.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} onNavigate={closeMenu} />
          ))}
          <p className={styles.navLabel}>System</p>
          {SYSTEM_ITEMS.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} onNavigate={closeMenu} />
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
              <span>Sign out</span>
            </button>
          </form>
        </div>
      </aside>

      <div className={styles.mainColumn}>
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
