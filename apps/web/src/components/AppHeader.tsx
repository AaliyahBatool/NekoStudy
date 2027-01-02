import { ChevronDown, House, LogOut, PanelsTopLeft, Trees } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useState } from 'react';

import catBooks from '../assets/art/cat-books.png.png';
import vineLeft from '../assets/art/leaf-1.png';
import logoNeko from '../assets/logo-neko.png';
import { copy } from '../copy';
import { useAuth, useLogout } from '../features/auth/use-auth';
import styles from './AppHeader.module.css';

export function AppHeader() {
  const auth = useAuth();
  const logoutMutation = useLogout();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const user = auth.data?.user ?? null;
  const isDashboard = pathname === '/';
  const initial =
    user?.displayName.trim().slice(0, 1).toLocaleUpperCase() ||
    user?.email.trim().slice(0, 1).toLocaleUpperCase() ||
    'N';

  function handleLogout() {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        void navigate('/login', { replace: true });
      },
    });
  }

  return (
    <>
      <header className={styles.header}>
        <div className={styles.inner}>
          <Link aria-label={copy.brand.name} className={styles.brand} to="/">
            <img className={styles.logoImage} src={logoNeko} alt="" />
          </Link>

          <nav aria-label={copy.navigation.primaryLabel} className={styles.nav}>
            <Link
              aria-current={isDashboard ? 'page' : undefined}
              className={isDashboard ? `${styles.navLink} ${styles.active}` : styles.navLink}
              to="/"
            >
              <House aria-hidden="true" size={16} />
              <span>{copy.navigation.home}</span>
            </Link>
            <a className={styles.navLink} href="#cottages">
              <PanelsTopLeft aria-hidden="true" size={16} />
              <span>{copy.navigation.cottages}</span>
            </a>
            <a className={styles.navLink} href="#window-views">
              <Trees aria-hidden="true" size={16} />
              <span>{copy.navigation.windowViews}</span>
            </a>
          </nav>

          <div className={styles.account}>
            {user && (
              <>
                <button
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  aria-label={copy.navigation.accountMenu}
                  className={styles.accountButton}
                  onClick={() => setMenuOpen((open) => !open)}
                  type="button"
                >
                  <span aria-hidden="true" className={styles.avatar}>
                    {initial}
                  </span>
                  <ChevronDown aria-hidden="true" size={16} />
                </button>
                {menuOpen && (
                  <div className={styles.accountMenu} role="menu">
                    <span className={styles.userName}>{user.displayName}</span>
                    <span className={styles.userEmail}>{user.email}</span>
                    <button
                      className={styles.signOut}
                      disabled={logoutMutation.isPending}
                      onClick={handleLogout}
                      role="menuitem"
                      type="button"
                    >
                      <LogOut aria-hidden="true" size={16} />
                      {logoutMutation.isPending ? copy.auth.loggingOut : copy.auth.logoutButton}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <img aria-hidden="true" className={styles.sidebarArt} src={catBooks} alt="" />
          <img aria-hidden="true" className={styles.sidebarVine} src={vineLeft} alt="" />
        </div>

        {logoutMutation.isError && (
          <p className={styles.error} role="alert">
            {copy.auth.logoutError}
          </p>
        )}
      </header>
    </>
  );
}
