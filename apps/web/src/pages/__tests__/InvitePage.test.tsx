import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InvitePage } from '../InvitePage';

const { useAuthMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
}));

vi.mock('../../features/auth/use-auth', () => ({
  useAuth: useAuthMock,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function RedirectStateProbe() {
  const location = useLocation();
  const state = location.state as { from?: { pathname?: string } } | null;

  return <p data-testid="login-redirect-target">{state?.from?.pathname ?? ''}</p>;
}

function JoinedRoomProbe() {
  const { roomId = '' } = useParams();
  return <p data-testid="joined-room-id">{roomId}</p>;
}

describe('InvitePage', () => {
  beforeEach(() => {
    useAuthMock.mockReturnValue({
      data: null,
      isPending: false,
      isError: false,
    });
  });
  it('shows a valid invite preview and sign-in options to a visitor', async () => {
    const token = 'test-invite-token';
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url === `/api/v1/invites/${token}`) {
        return new Response(
          JSON.stringify({
            state: 'valid',
            roomName: 'Rainy Library',
            ownerName: 'Second Cottage Owner',
            sceneThumbnailUrl: '/assets/rainy-library.jpg',
            memberCount: 3,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      throw new Error(`Unexpected API request: ${url}`);
    });

    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/invite/${token}`]}>
          <Routes>
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route path="/login" element={<RedirectStateProbe />} />
            <Route path="/signup" element={<h1>Signup page</h1>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: /rainy library/i })).toBeTruthy();
    expect(screen.getByText(/second cottage owner/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
    expect(screen.getByRole('link', { name: 'Create an account' }).getAttribute('href')).toBe(
      '/signup',
    );
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));

    expect((await screen.findByTestId('login-redirect-target')).textContent).toBe(
      `/invite/${token}`,
    );

    queryClient.clear();
  });

  it('accepts an invite for a signed-in visitor', async () => {
    useAuthMock.mockReturnValue({
      data: {
        user: {
          id: 'user-1',
          email: 'study@example.com',
          displayName: 'Test Neighbour',
          timezone: 'Asia/Kolkata',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        ownedRoomCount: 1,
      },
      isPending: false,
      isError: false,
    });

    const token = 'test-invite-token';
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url === `/api/v1/invites/${token}`) {
        return new Response(
          JSON.stringify({
            state: 'valid',
            roomName: 'Rainy Library',
            ownerName: 'Second Cottage Owner',
            sceneThumbnailUrl: '/assets/rainy-library.jpg',
            memberCount: 3,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === `/api/v1/invites/${token}/accept` && init?.method === 'POST') {
        return new Response(JSON.stringify({ roomId: 'room-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      throw new Error(`Unexpected API request: ${url}`);
    });

    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/invite/${token}`]}>
          <Routes>
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route path="/rooms/:roomId" element={<JoinedRoomProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Join cottage' }));

    expect((await screen.findByTestId('joined-room-id')).textContent).toBe('room-123');

    const acceptCall = fetchMock.mock.calls.find(([input]) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return url === `/api/v1/invites/${token}/accept`;
    });

    expect(acceptCall).toBeDefined();

    if (!acceptCall) throw new Error('Invite acceptance request was not made');

    expect(acceptCall[1]?.method).toBe('POST');
    expect(new Headers(acceptCall[1]?.headers).get('x-csrf-protection')).toBe('1');

    queryClient.clear();
  });

  it.each([
    ['revoked', 'This invite has been turned off.'],
    ['expired', 'This invite has expired.'],
    ['full', 'This cottage is full.'],
  ] as const)('explains when an invite is %s', async (state, expectedMessage) => {
    const token = 'test-invite-token';

    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Response(
            JSON.stringify({
              state,
              roomName: 'Rainy Library',
              ownerName: 'Second Cottage Owner',
              sceneThumbnailUrl: '/assets/rainy-library.jpg',
              memberCount: 3,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/invite/${token}`]}>
          <Routes>
            <Route path="/invite/:token" element={<InvitePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect((await screen.findByRole('alert')).textContent).toBe(expectedMessage);
    expect(screen.queryByRole('button', { name: 'Join cottage' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();

    queryClient.clear();
  });
});
