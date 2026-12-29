import { LogOut } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import logoNeko from '../assets/logo-neko.png';
import { copy } from '../copy';
import { useAuth, useLogout } from '../features/auth/use-auth';
import styles from './AppHeader.module.css';

export function AppHeader() {
  const auth = useAuth();
  const logoutMutation = useLogout();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const user = auth.data?.user ?? null;
  const isDashboard = pathname === '/';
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
      <div className={styles.inner}>
        <Link className={styles.brand} to="/">
          <img className={styles.logo} src={logoNeko} alt={copy.brand.name} />
        </Link>

        <nav aria-label={copy.navigation.primaryLabel} className={styles.nav}>
          <Link
            aria-current={isDashboard ? 'page' : undefined}
            className={isDashboard ? `${styles.navLink} ${styles.active}` : styles.navLink}
            to="/"
          >
            {copy.navigation.dashboard}
          </Link>
          <a className={styles.navLink} href="#window-views">
            {copy.navigation.windowViews}
          </a>
        </nav>

        <div className={styles.account}>
          {user && (
            <span className={styles.user}>
              <span aria-hidden="true" className={styles.avatar}>
                {initial}
              </span>
              <span className={styles.userText}>
                <span className={styles.userName}>{user.displayName}</span>
                <span className={styles.userEmail}>{user.email}</span>
              </span>
            </span>
          )}
          <button
            className={styles.signOut}
            disabled={logoutMutation.isPending}
            onClick={handleLogout}
            type="button"
          >
            <LogOut aria-hidden="true" size={16} />
            {logoutMutation.isPending ? copy.auth.loggingOut : copy.auth.logoutButton}
          </button>
        </div>
      </div>

      {logoutMutation.isError && (
        <p className={styles.error} role="alert">
          {copy.auth.logoutError}
        </p>
      )}
    </header>
  );
}
