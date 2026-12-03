import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { useAuth } from './use-auth';

export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.isPending) {
    return (
      <main className="not-found" role="status">
        <p>Restoring your session…</p>
      </main>
    );
  }

  if (auth.isError) {
    return (
      <main className="not-found" role="alert">
        <p>We could not check your session. Please try again.</p>
        <button type="button" onClick={() => void auth.refetch()}>
          Try again
        </button>
      </main>
    );
  }

  if (!auth.data) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
