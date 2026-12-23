import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { copy, text } from '../../copy';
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

function createDashboardFetchMock(options: { roomLimit?: boolean } = {}) {
  const implementation: FetchMock = (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (requestUrl === '/api/v1/rooms' && init?.method === 'POST') {
      if (options.roomLimit) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: 'ROOM_LIMIT',
                message: 'You can own up to five cottages.',
              },
            }),
            {
              status: 409,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
        );
      }

      return Promise.resolve(
        new Response(
          JSON.stringify({
            room: {
              id: 'created-cottage',
              name: 'Quiet Study Nook',
              isOwner: true,
              memberCount: 1,
              closedAt: null,
              scene: {
                name: 'Ocean View',
                assetUrl: '/assets/ocean-view.mp4',
                thumbnailUrl: '/assets/ocean-view.jpg',
                ambientAudioUrl: null,
              },
            },
          }),
          {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    }

    if (requestUrl === '/api/v1/scenes') {
      return Promise.resolve(
        new Response(JSON.stringify(scenes), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }

    if (requestUrl === '/api/v1/rooms') {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            rooms: [
              {
                id: 'owned-cottage',
                name: 'My Quiet Cottage',
                isOwner: true,
                memberCount: 2,
                closedAt: null,
                scene: {
                  name: 'Forest Cabin',
                  assetUrl: '/assets/forest-cabin.mp4',
                  thumbnailUrl: '/assets/forest-cabin.jpg',
                  ambientAudioUrl: null,
                },
              },
              {
                id: 'joined-cottage',
                name: 'Study Friends Cottage',
                isOwner: false,
                memberCount: 3,
                closedAt: null,
                scene: {
                  name: 'Rainy Library',
                  assetUrl: '/assets/rainy-library.mp4',
                  thumbnailUrl: '/assets/rainy-library.jpg',
                  ambientAudioUrl: null,
                },
              },
            ],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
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

  it('splits owned and joined cottages into their sections', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const ownedHeading = await screen.findByRole('heading', {
      name: copy.home.myRooms,
    });
    const joinedHeading = screen.getByRole('heading', {
      name: copy.home.joinedRooms,
    });
    const ownedSection = ownedHeading.closest('section');
    const joinedSection = joinedHeading.closest('section');

    if (!(ownedSection instanceof HTMLElement) || !(joinedSection instanceof HTMLElement)) {
      throw new Error('Could not find the cottage sections.');
    }

    const ownedCard = await within(ownedSection).findByRole('link', {
      name: /My Quiet Cottage/,
    });
    const joinedCard = await within(joinedSection).findByRole('link', {
      name: /Study Friends Cottage/,
    });

    expect(ownedCard.getAttribute('href')).toBe('/rooms/owned-cottage');
    expect(joinedCard.getAttribute('href')).toBe('/rooms/joined-cottage');

    expect(within(ownedSection).queryByRole('link', { name: /Study Friends Cottage/ })).toBeNull();
    expect(within(joinedSection).queryByRole('link', { name: /My Quiet Cottage/ })).toBeNull();

    queryClient.clear();
  });

  it('creates a cottage with the selected window view and opens it', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);
    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/rooms/:roomId" element={<h1>Cottage opened</h1>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const createButton = await screen.findByRole('button', { name: text.createRoom });
    await waitFor(() => expect(createButton.hasAttribute('disabled')).toBe(false));
    fireEvent.click(createButton);
    const dialog = await screen.findByRole('dialog', { name: copy.home.createCottageTitle });
    fireEvent.change(within(dialog).getByLabelText(copy.home.cottageName), {
      target: { value: 'Quiet Study Nook' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ocean View' }));
    fireEvent.click(within(dialog).getByRole('button', { name: text.createRoom }));

    expect(await screen.findByRole('heading', { name: 'Cottage opened' })).toBeTruthy();

    const createCall = fetchMock.mock.calls.find(([input, init]) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return url === '/api/v1/rooms' && init?.method === 'POST';
    });

    expect(createCall).toBeDefined();
    if (!createCall) throw new Error('Create cottage request was not made.');
    expect(createCall[1]?.body).toBe(
      JSON.stringify({
        name: 'Quiet Study Nook',
        sceneId: 'ocean-view',
      }),
    );
    expect(new Headers(createCall[1]?.headers).get('x-csrf-protection')).toBe('1');
    queryClient.clear();
  });

  it('opens the create modal with a clicked window view selected', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);
    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole('button', {
        name: copy.home.createWithView('Ocean View'),
      }),
    );

    const dialog = await screen.findByRole('dialog', { name: copy.home.createCottageTitle });
    const oceanViewButton = within(dialog).getByRole('button', { name: 'Ocean View' });
    expect(oceanViewButton.getAttribute('aria-pressed')).toBe('true');

    queryClient.clear();
  });

  it('shows a helpful message when the cottage limit is reached', async () => {
    const fetchMock = createDashboardFetchMock({ roomLimit: true });
    vi.stubGlobal('fetch', fetchMock);
    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const createButton = await screen.findByRole('button', { name: text.createRoom });
    await waitFor(() => expect(createButton.hasAttribute('disabled')).toBe(false));
    fireEvent.click(createButton);
    const dialog = await screen.findByRole('dialog', { name: copy.home.createCottageTitle });
    fireEvent.change(within(dialog).getByLabelText(copy.home.cottageName), {
      target: { value: 'One More Cottage' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: text.createRoom }));

    expect((await within(dialog).findByRole('alert')).textContent).toBe(copy.home.roomLimitReached);
    queryClient.clear();
  });
});
