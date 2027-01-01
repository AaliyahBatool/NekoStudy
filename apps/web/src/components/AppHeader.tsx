import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import nekoAvatar from '../assets/neko-avatar.png';
import catBooks from '../assets/art/cat-books.png.png';
import { copy } from '../copy';
import { useAuth, useLogout } from '../features/auth/use-auth';
import { ChevronDownIcon, CottageIcon, HomeIcon, SignOutIcon, WindowViewsIcon } from './icons';
import styles from './AppHeader.module.css';

export function AppHeader() {
  const auth = useAuth();
  const logoutMutation = useLogout();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const user = auth.data?.user ?? null;
  const initial = user?.displayName.trim().charAt(0).toUpperCase() ?? '';

  function handleLogout() {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        void navigate('/login', { replace: true });
      },
    });
  }

  return (
    <header className={styles.header}>
      <div className={styles.sidebar}>
        <Link aria-label={copy.brand.name} className={styles.brand} to="/">
          <img className={styles.logo} src={nekoAvatar} alt="" />
          <span className={styles.wordmark}>{copy.brand.name}</span>
        </Link>

        <nav aria-label={copy.navigation.primaryLabel} className={styles.nav}>
          <Link
            aria-current={pathname === '/' ? 'page' : undefined}
            className={pathname === '/' ? `${styles.navLink} ${styles.active}` : styles.navLink}
            to="/"
            title={copy.navigation.home}
          >
            <HomeIcon width={19} height={19} />
            <span>{copy.navigation.home}</span>
          </Link>
          <a className={styles.navLink} href="#cottages" title={copy.navigation.cottages}>
            <CottageIcon width={19} height={19} />
            <span>{copy.navigation.cottages}</span>
          </a>
          <a className={styles.navLink} href="#window-views" title={copy.navigation.windowViews}>
            <WindowViewsIcon width={19} height={19} />
            <span>{copy.navigation.windowViews}</span>
          </a>
        </nav>

        <img aria-hidden="true" className={styles.sidebarArtwork} src={catBooks} alt="" />

        {user && (
          <div className={styles.account}>
            <button
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label={copy.navigation.accountMenu}
              className={styles.accountTrigger}
              onClick={() => setMenuOpen((open) => !open)}
              type="button"
            >
              <span aria-hidden="true" className={styles.avatar}>
                {initial}
              </span>
              <ChevronDownIcon className={styles.accountChevron} width={16} height={16} />
            </button>
            {menuOpen && (
              <div className={styles.accountMenu} role="menu">
                <span className={styles.menuName}>{user.displayName}</span>
                <span className={styles.menuEmail}>{user.email}</span>
                <span aria-hidden="true" className={styles.menuDivider} />
                <button
                  className={styles.signOut}
                  disabled={logoutMutation.isPending}
                  onClick={handleLogout}
                  role="menuitem"
                  type="button"
                >
                  <SignOutIcon width={16} height={16} />
                  {logoutMutation.isPending ? copy.auth.loggingOut : copy.auth.logoutButton}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {logoutMutation.isError && (
        <p className={styles.error} role="alert">
          {copy.auth.logoutError}
        </p>
      )}
    </header>
  );
}
