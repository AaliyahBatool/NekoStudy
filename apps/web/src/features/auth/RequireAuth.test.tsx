import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequireAuth } from './RequireAuth';

const mocks = vi.hoisted(() => ({
  authState: {
    isPending: false,
    isError: false,
    data: null as { user: { id: string } } | null,
    refetch: vi.fn(),
  },
}));

vi.mock('./use-auth', () => ({
  useAuth: () => mocks.authState,
}));

function renderProtectedRoute() {
  return render(
    <MemoryRouter initialEntries={['/private']}>
      <Routes>
        <Route element={<RequireAuth />}>
          <Route path="/private" element={<p>Protected dashboard</p>} />
        </Route>
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
});

describe('RequireAuth', () => {
  beforeEach(() => {
    mocks.authState = {
      isPending: false,
      isError: false,
      data: null,
      refetch: vi.fn(),
    };
  });

  it('redirects unauthenticated users to login', () => {
    renderProtectedRoute();

    expect(screen.getByText('Login page')).toBeTruthy();
    expect(screen.queryByText('Protected dashboard')).toBeNull();
  });

  it('allows authenticated users to access the protected route', () => {
    mocks.authState.data = {
      user: { id: 'user-123' },
    };

    renderProtectedRoute();

    expect(screen.getByText('Protected dashboard')).toBeTruthy();
    expect(screen.queryByText('Login page')).toBeNull();
  });
});
