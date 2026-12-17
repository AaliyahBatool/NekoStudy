import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { copy } from '../../copy';
import { HomePage } from '../HomePage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const scenes = [
  {
    id: 'forest-cabin',
    name: 'Forest Cabin',
    category: 'Nature',
    thumbnailUrl: '/assets/forest-cabin.jpg',
    ambientAudioUrl: null,
  },
  {
    id: 'ocean-view',
    name: 'Ocean View',
    category: 'Nature',
    thumbnailUrl: '/assets/ocean-view.jpg',
    ambientAudioUrl: null,
  },
  {
    id: 'quiet-cafe',
    name: 'Quiet Cafe',
    category: 'Cafe',
    thumbnailUrl: '/assets/quiet-cafe.jpg',
    ambientAudioUrl: null,
  },
  {
    id: 'rainy-library',
    name: 'Rainy Library',
    category: 'Library',
    thumbnailUrl: '/assets/rainy-library.jpg',
    ambientAudioUrl: null,
  },
];

type FetchMock = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function createDashboardFetchMock() {
  const implementation: FetchMock = (input, _init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (requestUrl === '/api/v1/scenes') {
      return Promise.resolve(
        new Response(JSON.stringify(scenes), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }

    if (requestUrl === '/api/v1/health') {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            status: 'ok',
            database: 'connected',
            redis: 'connected',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    }

    if (requestUrl === '/api/v1/auth/logout') {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    return Promise.reject(new Error(`Unexpected API request: ${requestUrl}`));
  };

  return vi.fn<FetchMock>(implementation);
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

describe('HomePage', () => {
  it('renders scenes and connected service status from the API', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = createQueryClient();

    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <HomePage />
        </QueryClientProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Forest Cabin')).toBeTruthy();
    expect(screen.getByText('Ocean View')).toBeTruthy();
    expect(screen.getByText('Quiet Cafe')).toBeTruthy();
    expect(screen.getByText('Rainy Library')).toBeTruthy();
    expect(screen.getByText(copy.status.connected)).toBeTruthy();

    expect(document.querySelectorAll('.scene-card')).toHaveLength(4);

    queryClient.clear();
  });

  it('signs out through the API and redirects to login', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<h1>{copy.auth.loginTitle}</h1>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const signOutButton = await screen.findByRole('button', {
      name: copy.auth.logoutButton,
    });

    fireEvent.click(signOutButton);

    expect(
      await screen.findByRole('heading', {
        name: copy.auth.loginTitle,
      }),
    ).toBeTruthy();

    const logoutCall = fetchMock.mock.calls.find(([input]) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      return url === '/api/v1/auth/logout';
    });

    expect(logoutCall).toBeDefined();

    if (!logoutCall) {
      throw new Error('Logout request was not made.');
    }

    const requestInit = logoutCall[1];

    expect(requestInit?.method).toBe('POST');
    expect(requestInit?.credentials).toBe('include');
    expect(new Headers(requestInit?.headers).get('x-csrf-protection')).toBe('1');

    queryClient.clear();
  });
  it.each([copy.home.cottageClosedNotice, copy.home.cottageDeletedNotice])(
    'shows a notice passed through router state on Home: %s',
    async (notice) => {
      const fetchMock = createDashboardFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const queryClient = createQueryClient();

      render(
        <MemoryRouter initialEntries={[{ pathname: '/', state: { notice } }]}>
          <QueryClientProvider client={queryClient}>
            <Routes>
              <Route path="/" element={<HomePage />} />
            </Routes>
          </QueryClientProvider>
        </MemoryRouter>,
      );

      const noticeElement = await screen.findByText(notice);
      expect(noticeElement.parentElement?.getAttribute('role')).toBe('status');

      queryClient.clear();
    },
  );
});
