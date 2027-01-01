import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MAX_OWNED_ROOMS } from '@nekostudy/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, type MemoryRouterProps } from 'react-router-dom';

import cardStyles from '../../components/CottageCard.module.css';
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

const session = {
  user: {
    id: 'user-1',
    email: 'student@example.com',
    displayName: 'Study Neighbour',
    timezone: 'UTC',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  ownedRoomCount: 2,
};

type FetchMock = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

interface FetchMockOptions {
  roomLimit?: boolean;
  ownedRoomCount?: number;
  joinedRoomCount?: number;
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

function roomScene(index: number) {
  const scene = scenes[index % scenes.length];

  return {
    name: scene.name,
    assetUrl: `/assets/${scene.id}.mp4`,
    thumbnailUrl: scene.thumbnailUrl,
    ambientAudioUrl: null,
  };
}

function createDashboardFetchMock(options: FetchMockOptions = {}) {
  const ownedRoomCount = options.ownedRoomCount ?? 2;
  const joinedRoomCount = options.joinedRoomCount ?? 1;

  // The API lists the newest cottage first, so the oldest owned cottage comes last.
  const ownedRooms = Array.from({ length: ownedRoomCount }, (_, index) => {
    const isOldest = index === ownedRoomCount - 1;

    return {
      id: isOldest ? 'owned-cottage' : `owned-cottage-${index + 1}`,
      name: isOldest ? 'My Quiet Cottage' : `Owned Cottage ${index + 1}`,
      isOwner: true,
      memberCount: index + 1,
      closedAt: null,
      scene: roomScene(index),
    };
  });

  const joinedRooms = Array.from({ length: joinedRoomCount }, (_, index) => ({
    id: index === 0 ? 'joined-cottage' : `joined-cottage-${index + 1}`,
    name: index === 0 ? 'Study Friends Cottage' : `Joined Cottage ${index + 1}`,
    isOwner: false,
    memberCount: 3,
    closedAt: null,
    scene: roomScene(3),
  }));

  const implementation: FetchMock = (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (requestUrl === '/api/v1/me') {
      return jsonResponse({ ...session, ownedRoomCount });
    }

    if (requestUrl === '/api/v1/rooms' && init?.method === 'POST') {
      if (options.roomLimit) {
        return jsonResponse(
          {
            error: {
              code: 'ROOM_LIMIT',
              message: 'You can own up to five cottages.',
            },
          },
          409,
        );
      }

      return jsonResponse(
        {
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
        },
        201,
      );
    }

    if (requestUrl === '/api/v1/scenes') {
      return jsonResponse(scenes);
    }

    if (requestUrl === '/api/v1/rooms') {
      return jsonResponse({ rooms: [...ownedRooms, ...joinedRooms] });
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

function renderHomePage(
  options: { initialEntries?: MemoryRouterProps['initialEntries']; withRoomRoute?: boolean } = {},
) {
  const queryClient = createQueryClient();
  const routes = options.withRoomRoute ? (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/rooms/:roomId" element={<h1>Cottage opened</h1>} />
    </Routes>
  ) : (
    <HomePage />
  );

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={options.initialEntries}>{routes}</MemoryRouter>
    </QueryClientProvider>,
  );

  return queryClient;
}

describe('HomePage', () => {
  it('renders the header, hero, cottages and window views from the API', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = renderHomePage();

    expect(await screen.findByText('Forest Cabin')).toBeTruthy();
    expect(screen.getByText('Ocean View')).toBeTruthy();
    expect(screen.getByText('Quiet Cafe')).toBeTruthy();
    expect(screen.getByText('Rainy Library')).toBeTruthy();
    expect(screen.getByText(copy.home.sceneCount(scenes.length))).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: copy.navigation.accountMenu }));
    expect(await screen.findByText(session.user.displayName)).toBeTruthy();
    expect(screen.getByText(session.user.email)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: copy.navigation.dashboard }).getAttribute('aria-current'),
    ).toBe('page');

    const windowViewsLink = screen.getByRole('link', { name: copy.navigation.windowViews });
    expect(windowViewsLink.getAttribute('href')).toBe('#window-views');
    expect(document.getElementById('window-views')).toBeTruthy();

    expect(screen.getByRole('heading', { name: 'Study' })).toBeTruthy();
    expect(screen.getByText(copy.home.heroSubtitle)).toBeTruthy();
    expect(Object.values(copy.home.greetings)).toContain(
      screen.getByText(/good (morning|afternoon|evening),/i).textContent,
    );
    expect(
      (await screen.findByRole('link', { name: copy.home.openCottage })).getAttribute('href'),
    ).toBe('/rooms/owned-cottage');

    queryClient.clear();
  });

  it('tints the oldest owned cottage as the default one', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = renderHomePage();

    const defaultCard = await screen.findByRole('link', { name: /My Quiet Cottage/ });
    const otherCard = screen.getByRole('link', { name: /Owned Cottage 1/ });

    expect(defaultCard.className.split(' ')).toContain(cardStyles.tinted);
    expect(otherCard.className.split(' ')).not.toContain(cardStyles.tinted);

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

    fireEvent.click(await screen.findByRole('button', { name: copy.navigation.accountMenu }));
    const signOutButton = await screen.findByRole('menuitem', {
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

      const queryClient = renderHomePage({
        initialEntries: [{ pathname: '/', state: { notice } }],
      });

      const noticeElement = await screen.findByText(notice);
      expect(noticeElement.parentElement?.getAttribute('role')).toBe('status');

      queryClient.clear();
    },
  );

  it('splits owned and joined cottages into their sections', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = renderHomePage();

    const ownedHeading = await screen.findByRole('heading', {
      name: copy.home.myRooms,
    });
    const joinedHeading = await screen.findByRole('heading', {
      name: copy.home.joinedRooms,
    });
    const ownedSection = ownedHeading.closest('section');
    const joinedSection = joinedHeading.closest('section');

    if (!(ownedSection instanceof HTMLElement) || !(joinedSection instanceof HTMLElement)) {
      throw new Error('Could not find the cottage sections.');
    }

    const defaultCard = await within(ownedSection).findByRole('link', {
      name: /My Quiet Cottage/,
    });
    const newestOwnedCard = within(ownedSection).getByRole('link', {
      name: /Owned Cottage 1/,
    });
    const joinedCard = within(joinedSection).getByRole('link', {
      name: /Study Friends Cottage/,
    });

    expect(defaultCard.getAttribute('href')).toBe('/rooms/owned-cottage');
    expect(newestOwnedCard.getAttribute('href')).toBe('/rooms/owned-cottage-1');
    expect(joinedCard.getAttribute('href')).toBe('/rooms/joined-cottage');

    expect(within(ownedSection).queryByRole('link', { name: /Study Friends Cottage/ })).toBeNull();
    expect(within(joinedSection).queryByRole('link', { name: /My Quiet Cottage/ })).toBeNull();

    queryClient.clear();
  });

  it('hides the hero button and shows empty states when the user has no cottages', async () => {
    const fetchMock = createDashboardFetchMock({ ownedRoomCount: 0, joinedRoomCount: 0 });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = renderHomePage();

    expect(await screen.findByText(copy.home.noRooms)).toBeTruthy();
    expect(screen.getByText(copy.home.noJoinedRooms)).toBeTruthy();
    expect(screen.queryByRole('link', { name: copy.home.openCottage })).toBeNull();

    queryClient.clear();
  });

  it('creates a cottage with the selected window view and opens it', async () => {
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = renderHomePage({ initialEntries: ['/'], withRoomRoute: true });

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

    const queryClient = renderHomePage();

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

    const queryClient = renderHomePage();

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

  it('disables the create button and explains why when the cottage limit is reached', async () => {
    const fetchMock = createDashboardFetchMock({ ownedRoomCount: MAX_OWNED_ROOMS });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = renderHomePage();

    const createButton = await screen.findByRole('button', { name: text.createRoom });
    await waitFor(() => expect(createButton.hasAttribute('disabled')).toBe(true));

    const limitMessage = screen.getByText(copy.home.roomLimitReached);
    expect(createButton.getAttribute('aria-describedby')).toBe(limitMessage.id);

    queryClient.clear();
  });
});
