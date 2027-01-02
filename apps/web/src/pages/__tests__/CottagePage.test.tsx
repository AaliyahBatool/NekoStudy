import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomSnapshot } from '@nekostudy/shared';

import { copy } from '../../copy';
import { CottagePage } from '../CottagePage';

import { io } from 'socket.io-client';

const { ioMock } = vi.hoisted(() => ({
  ioMock: vi.fn(),
}));

vi.mock('socket.io-client', () => ({
  io: ioMock,
}));

type SocketListener = (...args: unknown[]) => void;

interface CottageFixture {
  room: {
    id: string;
    name: string;
    ownerName: string;
    isOwner: boolean;
    memberCount: number;
    closedAt: string | null;
    focusMin: number;
    shortBreakMin: number;
    longBreakMin: number;
    cyclesBeforeLong: number;
    inviteUrl?: string;
    scene: {
      name: string;
      assetUrl: string;
      thumbnailUrl: string;
      ambientAudioUrl: string | null;
    };
  };
  snapshot: RoomSnapshot;
}

const queryClients: QueryClient[] = [];

function createFixture(
  roomId = 'cottage-123',
  name = 'Rainy Library Cottage',
  sceneName = 'Rainy Library',
  assetUrl = '/assets/rainy-library.mp4',
  thumbnailUrl = '/assets/rainy-library.jpg',
): CottageFixture {
  const room = {
    id: roomId,
    name,
    ownerName: 'Mina',
    isOwner: true,
    memberCount: 2,
    closedAt: null,
    focusMin: 25,
    shortBreakMin: 5,
    longBreakMin: 15,
    cyclesBeforeLong: 4,
    inviteUrl: 'https://nekostudy.example/invite/room-code-1234567890',
    scene: {
      name: sceneName,
      assetUrl,
      thumbnailUrl,
      ambientAudioUrl: null,
    },
  };

  return {
    room,
    snapshot: {
      room: {
        id: roomId,
        name,
        ownerId: 'owner-1',
        sceneId: 'scene-1',
        maxMembers: 50,
      },
      members: [
        {
          userId: 'owner-1',
          displayName: 'Mina',
          status: 'focusing',
          joinedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          userId: 'user-2',
          displayName: 'Ari',
          status: 'break',
          joinedAt: '2026-01-01T00:01:00.000Z',
        },
      ],
      chat: [],
      hostId: 'owner-1',
      timer: {
        mode: 'idle',
        startedAt: null,
        durationMs: null,
        pausedAt: null,
        accumulatedMs: 0,
        cycleCount: 0,
        version: 0,
        settings: {
          focusMin: 25,
          shortBreakMin: 5,
          longBreakMin: 15,
          cyclesBeforeLong: 4,
        },
      },
      agenda: { items: [], version: 0 },
      serverTime: '2026-01-01T00:02:00.000Z',
    },
  };
}

function TestHomeRoute() {
  const location = useLocation();
  const state = location.state as { notice?: unknown } | null;

  return (
    <main>
      <h1>Home</h1>
      {typeof state?.notice === 'string' && <p role="status">{state.notice}</p>}
    </main>
  );
}

function renderCottagePage(
  fixtures: Record<string, CottageFixture>,
  initialRoomId: string,
  authUserId = 'owner-1',
) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url.endsWith('/api/v1/me')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            user: {
              id: authUserId,
              email: 'timer@example.com',
              displayName: 'Timer Neighbour',
              timezone: 'UTC',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
            ownedRoomCount: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }

    const requestedRoomId = decodeURIComponent(url.split('/').at(-1) ?? '');
    const fixture = fixtures[requestedRoomId];

    if (!fixture) {
      throw new Error('Unexpected API request: ' + url);
    }

    if (init?.method === 'PATCH') {
      if (typeof init.body !== 'string') throw new Error('PATCH body was not serialized');
      Object.assign(fixture.room, JSON.parse(init.body) as Partial<CottageFixture['room']>);
    }

    return Promise.resolve(
      new Response(JSON.stringify({ room: fixture.room }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });

  vi.stubGlobal('fetch', fetchMock);

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  queryClients.push(queryClient);

  const sockets: Array<{
    listeners: Map<string, SocketListener>;
    emit: ReturnType<typeof vi.fn>;
    fire: (event: string, payload?: unknown) => void;
    setNextTimerAck: (response: unknown) => void;
    suppressNextTimerAck: () => void;
    setNextChatAck: (response: unknown) => void;
  }> = [];

  ioMock.mockImplementation(() => {
    const listeners = new Map<string, SocketListener>();
    let nextTimerAck: unknown;
    let suppressTimerAck = false;
    let nextChatAck: unknown;
    const emit = vi.fn((event: string, payload?: unknown, ack?: (response: unknown) => void) => {
      if (event === 'time:sync') {
        const clientSentAt = (payload as { clientSentAt: number }).clientSentAt;
        ack?.({ ok: true, clientSentAt, serverTime: new Date().toISOString() });
      }
      if (event === 'room:join') {
        const joinedRoomId = (payload as { roomId: string }).roomId;
        const fixture = fixtures[joinedRoomId];
        if (!fixture) throw new Error('Unexpected socket join: ' + joinedRoomId);
        ack?.({ ok: true, snapshot: fixture.snapshot });
      }
      if (event.startsWith('timer:')) {
        const joinedRoomId = (payload as { roomId: string }).roomId;
        if (!suppressTimerAck) {
          ack?.(nextTimerAck ?? { ok: true, timer: fixtures[joinedRoomId]?.snapshot.timer });
        }
        suppressTimerAck = false;
        nextTimerAck = undefined;
      }
      if (event === 'chat:send') {
        ack?.(nextChatAck ?? { ok: true });
        nextChatAck = undefined;
      }
    });
    const timeoutEmit = vi.fn(
      (
        event: string,
        payload?: unknown,
        ack?: (error: Error | null, response?: unknown) => void,
      ) => {
        emit(event, payload, (response) => ack?.(null, response));
      },
    );

    const socket = {
      connected: true,
      timeout: vi.fn(() => ({ emit: timeoutEmit })),
      on: vi.fn((event: string, listener: SocketListener) => {
        listeners.set(event, listener);
      }),
      emit,
      disconnect: vi.fn(),
    };

    const record = {
      listeners,
      emit,
      fire(event: string, payload?: unknown) {
        const listener = listeners.get(event);
        if (!listener) throw new Error('Socket listener was not registered: ' + event);
        listener(payload);
      },
      setNextTimerAck(response: unknown) {
        nextTimerAck = response;
      },
      suppressNextTimerAck() {
        suppressTimerAck = true;
      },
      setNextChatAck(response: unknown) {
        nextChatAck = response;
      },
    };

    sockets.push(record);
    return socket as never;
  });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/rooms/' + initialRoomId]}>
        <Routes>
          <Route path="/" element={<TestHomeRoute />} />
          <Route path="/rooms/:roomId" element={<CottagePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { fetchMock, sockets };
}

afterEach(() => {
  cleanup();
  queryClients.forEach((queryClient) => queryClient.clear());
  queryClients.length = 0;
  vi.unstubAllGlobals();
  ioMock.mockReset();
});

describe('CottagePage', () => {
  it('uses the owner name for a joined cottage heading', async () => {
    const fixture = createFixture();
    fixture.room.isOwner = false;
    renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);

    expect(
      await screen.findByRole('heading', { name: copy.room.ownedBy(fixture.room.ownerName) }),
    ).toBeTruthy();
    expect(screen.queryByLabelText(copy.home.doorKeyUrl)).toBeNull();
  });

  it('keeps the chosen cottage name for its owner', async () => {
    const fixture = createFixture();
    renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);

    expect(await screen.findByRole('heading', { name: fixture.room.name })).toBeTruthy();
  });

  it('shows the permanent door key to the owner', async () => {
    const fixture = createFixture();
    renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);

    fireEvent.click(await screen.findByRole('button', { name: copy.cottage.inviteButton }));
    expect(await screen.findByLabelText(copy.home.doorKeyUrl)).toBeTruthy();
    expect(screen.getByText(copy.home.doorKeyOpen)).toBeTruthy();
  });

  it('shows a closed message to an existing non-owner member without connecting a socket', async () => {
    const fixture = createFixture();
    fixture.room.isOwner = false;
    fixture.room.closedAt = '2026-12-18T00:00:00.000Z';

    renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);

    expect(await screen.findByRole('heading', { name: copy.home.closedCottageTitle })).toBeTruthy();
    expect(screen.getByRole('link', { name: copy.home.homeButton })).toBeTruthy();
    expect(io).not.toHaveBeenCalled();
  });

  it('shows timer controls to the current host', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));

    expect(await screen.findByRole('button', { name: copy.timer.start })).toBeTruthy();
    expect(screen.getByText(copy.timer.ready)).toBeTruthy();
  });

  it('shows the countdown and host note to a non-host neighbour', async () => {
    const fixture = createFixture();
    fixture.snapshot.hostId = 'owner-1';
    const { sockets } = renderCottagePage(
      { [fixture.room.id]: fixture },
      fixture.room.id,
      'user-2',
    );
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));

    expect(await screen.findByRole('timer')).toBeTruthy();
    expect(screen.getByText(copy.timer.hostControls)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.timer.start })).toBeNull();
  });

  it('swaps timer controls when host:changed arrives', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    expect(await screen.findByRole('button', { name: copy.timer.start })).toBeTruthy();

    act(() => socket.fire('host:changed', { roomId: fixture.room.id, hostId: 'user-2' }));

    expect(await screen.findByText(copy.timer.hostControls)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.timer.start })).toBeNull();
  });

  it('sends the current version and shows the stale-state acknowledgement notice', async () => {
    const fixture = createFixture();
    fixture.snapshot.timer = { ...fixture.snapshot.timer, version: 4 };
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    socket.setNextTimerAck({
      ok: false,
      error: { code: 'STALE_STATE', message: 'Timer state changed. Refresh.' },
    });
    fireEvent.click(await screen.findByRole('button', { name: copy.timer.start }));

    const actionCall = socket.emit.mock.calls.find(([event]) => event === 'timer:start');
    expect(actionCall?.[1]).toEqual({ roomId: fixture.room.id, expectedVersion: 4 });
    expect(await screen.findByText(copy.timer.staleState)).toBeTruthy();

    socket.setNextTimerAck({
      ok: false,
      error: { code: 'FORBIDDEN', message: 'Only the host can control the timer.' },
    });
    fireEvent.click(screen.getByRole('button', { name: copy.timer.start }));

    expect(await screen.findByText('Only the host can control the timer.')).toBeTruthy();
  });

  it('clears a pending timer action when the socket disconnects without an acknowledgement', async () => {
    const fixture = createFixture();
    fixture.snapshot.timer = {
      ...fixture.snapshot.timer,
      mode: 'focus',
      startedAt: fixture.snapshot.serverTime,
      durationMs: 60_000,
      version: 2,
    };
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    const pauseButton = await screen.findByRole('button', { name: copy.timer.pause });
    socket.suppressNextTimerAck();
    fireEvent.click(pauseButton);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: copy.timer.pause }).disabled).toBe(
      true,
    );
    act(() => socket.fire('disconnect'));

    expect(screen.getByRole<HTMLButtonElement>('button', { name: copy.timer.pause }).disabled).toBe(
      false,
    );
  });

  it('ignores timer state events with a stale version', async () => {
    const fixture = createFixture();
    fixture.snapshot.timer = {
      ...fixture.snapshot.timer,
      mode: 'focus',
      startedAt: '2026-01-01T00:00:00.000Z',
      durationMs: 25 * 60_000,
      version: 2,
    };
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    expect(await screen.findByText(copy.timer.focus)).toBeTruthy();

    act(() =>
      socket.fire('timer:state', {
        roomId: fixture.room.id,
        timer: { ...fixture.snapshot.timer, mode: 'idle', version: 1 },
        reason: 'reset',
        serverTime: fixture.snapshot.serverTime,
      }),
    );

    expect(screen.getByText(copy.timer.focus)).toBeTruthy();
    expect(screen.queryByText(copy.timer.ready)).toBeNull();
  });

  it('shows a completion notice from a completed timer state event', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    await screen.findByRole('button', { name: copy.timer.start });

    act(() =>
      socket.fire('timer:state', {
        roomId: fixture.room.id,
        timer: {
          ...fixture.snapshot.timer,
          mode: 'short_break',
          startedAt: fixture.snapshot.serverTime,
          durationMs: 5 * 60_000,
          version: 1,
        },
        reason: 'completed',
        serverTime: fixture.snapshot.serverTime,
      }),
    );

    expect(await screen.findByText(copy.timer.focusDone)).toBeTruthy();
  });

  it('keeps the timer state from the reconnect snapshot', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    await screen.findByRole('button', { name: copy.timer.start });
    act(() => socket.fire('disconnect'));
    fixture.snapshot.timer = {
      ...fixture.snapshot.timer,
      mode: 'short_break',
      startedAt: '2026-01-01T00:00:00.000Z',
      durationMs: 5 * 60_000,
      pausedAt: '2026-01-01T00:01:00.000Z',
      accumulatedMs: 60_000,
      version: 3,
    };

    act(() => socket.fire('connect'));

    expect(await screen.findByText(copy.timer.shortBreak)).toBeTruthy();
    expect(await screen.findByRole('button', { name: copy.timer.resume })).toBeTruthy();
    expect(screen.getByText('04:00')).toBeTruthy();
    expect(socket.emit.mock.calls.filter(([event]) => event === 'time:sync')).toHaveLength(2);
  });

  it('loads the cottage video and joins with the live snapshot', async () => {
    const fixture = createFixture();
    const { fetchMock, sockets } = renderCottagePage(
      { [fixture.room.id]: fixture },
      fixture.room.id,
    );

    await waitFor(() => expect(io).toHaveBeenCalledWith({ withCredentials: true }));
    expect(sockets).toHaveLength(1);

    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));

    expect(await screen.findByText('2 here · 2 neighbours')).toBeTruthy();
    expect(screen.getByText('Mina')).toBeTruthy();
    expect(screen.getByText('Ari')).toBeTruthy();

    const joinCall = socket.emit.mock.calls.find(([event]) => event === 'room:join');
    expect(joinCall?.[1]).toEqual({ roomId: fixture.room.id });
    expect(typeof joinCall?.[2]).toBe('function');

    const video = document.querySelector('video');
    expect(video?.getAttribute('src')).toBe(fixture.room.scene.assetUrl);
    expect(video?.getAttribute('poster')).toBe(fixture.room.scene.thumbnailUrl);
    expect(video?.autoplay).toBe(true);
    expect(video?.muted).toBe(true);
    expect(video?.loop).toBe(true);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/rooms/' + fixture.room.id,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('renders chat messages from the room snapshot', async () => {
    const fixture = createFixture();
    fixture.snapshot.chat = [
      {
        id: 'chat-1',
        userId: 'user-2',
        displayName: 'Ari',
        text: 'Hello from the cottage',
        createdAt: '2026-01-01T12:34:00.000Z',
      },
    ];
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));

    expect(await screen.findByText('Hello from the cottage')).toBeTruthy();
  });

  it('appends matching chat messages, ignores another cottage, and dedupes ids', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');
    act(() => socket.fire('connect'));
    await screen.findByRole('log', { name: copy.chat.title });

    const event = {
      roomId: fixture.room.id,
      message: {
        id: 'chat-live-1',
        userId: 'user-2',
        displayName: 'Ari',
        text: 'A live message',
        createdAt: '2026-01-01T12:35:00.000Z',
      },
    };
    act(() => {
      socket.fire('chat:message', { ...event, roomId: 'another-cottage' });
      socket.fire('chat:message', event);
      socket.fire('chat:message', event);
    });

    expect(screen.getAllByText('A live message')).toHaveLength(1);
  });

  it('sends trimmed text on Enter, clears the input, restores focus, and scrolls to the latest message', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');
    act(() => socket.fire('connect'));

    const input = await screen.findByRole('textbox', { name: copy.chat.placeholder });
    const log = screen.getByRole('log', { name: copy.chat.title });
    Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 1_000 });
    Object.defineProperty(log, 'clientHeight', { configurable: true, value: 100 });
    log.scrollTop = 0;
    fireEvent.scroll(log);
    fireEvent.change(input, { target: { value: '  hello there  ' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    const form = input.closest('form');
    if (!form) throw new Error('Chat form was not rendered');
    fireEvent.submit(form);

    await waitFor(() => expect(input).toHaveProperty('value', ''));
    expect(document.activeElement).toBe(input);
    await waitFor(() => expect(log.scrollTop).toBe(1_000));
    const chatCall = socket.emit.mock.calls.find(([event]) => event === 'chat:send');
    expect(chatCall?.[1]).toEqual({ roomId: fixture.room.id, text: 'hello there' });
  });

  it('renders message markup as literal text without creating an image element', async () => {
    const fixture = createFixture();
    const unsafeText = '<img src=x onerror=alert(1)>';
    fixture.snapshot.chat = [
      {
        id: 'literal-markup',
        userId: 'user-2',
        displayName: 'Ari',
        text: unsafeText,
        createdAt: '2026-01-01T12:35:00.000Z',
      },
    ];
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));

    const log = await screen.findByRole('log', { name: copy.chat.title });
    expect(log.textContent).toContain(unsafeText);
    expect(log.querySelector('img')).toBeNull();
  });

  it('keeps text and shows a rate-limit notice after a RATE_LIMITED acknowledgement', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');
    act(() => socket.fire('connect'));
    socket.setNextChatAck({
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'You are sending messages too quickly.' },
    });

    const input = await screen.findByRole('textbox', { name: copy.chat.placeholder });
    fireEvent.change(input, { target: { value: 'please keep this' } });
    fireEvent.click(screen.getByRole('button', { name: copy.chat.send }));

    expect(await screen.findByText(copy.chat.rateLimited)).toBeTruthy();
    expect(input).toHaveProperty('value', 'please keep this');
  });

  it('disables chat input and send button until the socket is connected', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    const input = await screen.findByRole('textbox', { name: copy.chat.placeholder });
    const sendButton = screen.getByRole('button', { name: copy.chat.send });
    expect((input as HTMLInputElement).disabled).toBe(true);
    expect((sendButton as HTMLButtonElement).disabled).toBe(true);

    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');
    act(() => socket.fire('connect'));

    await waitFor(() => expect((input as HTMLInputElement).disabled).toBe(false));
  });

  it('replaces chat messages with the reconnect snapshot', async () => {
    const fixture = createFixture();
    fixture.snapshot.chat = [
      {
        id: 'before-reconnect',
        userId: 'user-2',
        displayName: 'Ari',
        text: 'Old message',
        createdAt: '2026-01-01T12:00:00.000Z',
      },
    ];
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');
    act(() => socket.fire('connect'));
    expect(await screen.findByText('Old message')).toBeTruthy();

    act(() => socket.fire('disconnect'));
    fixture.snapshot.chat = [
      {
        id: 'after-reconnect',
        userId: 'owner-1',
        displayName: 'Mina',
        text: 'Fresh snapshot message',
        createdAt: '2026-01-01T12:10:00.000Z',
      },
    ];
    act(() => socket.fire('connect'));

    expect(await screen.findByText('Fresh snapshot message')).toBeTruthy();
    expect(screen.queryByText('Old message')).toBeNull();
  });

  it('lets the owner update the timer settings', async () => {
    const fixture = createFixture();
    const { fetchMock } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);

    fireEvent.click(await screen.findByRole('button', { name: copy.cottage.settingsButton }));
    const focusInput = await screen.findByRole('spinbutton', { name: copy.timerSettings.focus });
    const shortBreakInput = screen.getByRole('spinbutton', {
      name: copy.timerSettings.shortBreak,
    });
    const longBreakInput = screen.getByRole('spinbutton', { name: copy.timerSettings.longBreak });
    fireEvent.change(focusInput, { target: { value: '30' } });
    fireEvent.change(shortBreakInput, { target: { value: '6' } });
    fireEvent.change(longBreakInput, { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: copy.timerSettings.save }));

    expect(await screen.findByText(copy.timerSettings.saved)).toBeTruthy();
    const patchCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(patchCall?.[0]).toBe('/api/v1/rooms/' + fixture.room.id);
    const patchBody = patchCall?.[1]?.body;
    expect(typeof patchBody).toBe('string');
    expect(JSON.parse(patchBody as string)).toEqual({
      focusMin: 30,
      shortBreakMin: 6,
      longBreakMin: 20,
    });
    expect(patchCall?.[1]?.headers).toEqual(expect.objectContaining({ 'x-csrf-protection': '1' }));
  });

  it('does not show timer settings to a neighbour', async () => {
    const fixture = createFixture();
    fixture.room.isOwner = false;
    renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id, 'user-2');

    await screen.findByRole('heading', { name: copy.room.ownedBy(fixture.room.ownerName) });
    fireEvent.click(screen.getByRole('button', { name: copy.cottage.settingsButton }));
    expect(screen.queryByRole('heading', { name: copy.timerSettings.title })).toBeNull();
  });

  it('adds a neighbour after presence:joined', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    await screen.findByText('Ari');

    act(() =>
      socket.fire('presence:joined', {
        userId: 'user-3',
        displayName: 'Ren',
        status: 'focusing',
        joinedAt: '2026-01-01T00:03:00.000Z',
      }),
    );

    expect(screen.getByText('Ren')).toBeTruthy();
  });

  it('removes a neighbour after presence:left', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    expect(await screen.findByText('Ari')).toBeTruthy();

    act(() => socket.fire('presence:left', { userId: 'user-2' }));

    expect(screen.queryByText('Ari')).toBeNull();
    expect(screen.getByText('Mina')).toBeTruthy();
  });

  it('updates the visible host after host:changed', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    expect(await screen.findByText(copy.member.hostLabel)).toBeTruthy();
    expect(screen.getByText(copy.member.hostLabel).parentElement?.textContent).toBe('Mina Host');

    act(() => socket.fire('host:changed', { roomId: fixture.room.id, hostId: 'user-2' }));

    expect(screen.getByText(copy.member.hostLabel).parentElement?.textContent).toBe('Ari Host');
  });

  it('navigates Home after room:left', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    await screen.findByRole('heading', { name: fixture.room.name });

    act(() => socket.fire('room:left'));

    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy();
  });

  it.each([
    ['room:closed', copy.home.cottageClosedNotice],
    ['room:deleted', copy.home.cottageDeletedNotice],
  ] as const)('shows a Home notice for %s', async (event, notice) => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    await screen.findByRole('heading', { name: fixture.room.name });

    act(() => {
      socket.fire(event);
      socket.fire('room:left');
    });

    expect(await screen.findByText(notice)).toBeTruthy();
  });

  it('shows reconnecting on disconnect and updates to the new snapshot on reconnect', async () => {
    const fixture = createFixture();
    const { sockets } = renderCottagePage({ [fixture.room.id]: fixture }, fixture.room.id);
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    expect(await screen.findByText('Ari')).toBeTruthy();

    act(() => socket.fire('disconnect'));
    expect(await screen.findByText('Connection lost. Reconnecting…')).toBeTruthy();

    fixture.snapshot = {
      ...fixture.snapshot,
      members: [
        ...fixture.snapshot.members,
        {
          userId: 'user-3',
          displayName: 'Ren',
          status: 'focusing',
          joinedAt: '2026-01-01T00:03:00.000Z',
        },
      ],
    };

    act(() => socket.fire('connect'));

    expect(await screen.findByText('Ren')).toBeTruthy();
    expect(screen.queryByText('Connection lost. Reconnecting…')).toBeNull();
    expect(socket.emit.mock.calls.filter(([event]) => event === 'room:join')).toHaveLength(2);
  });

  it('navigates to a snapshot cottage instead of displaying it in the current cottage', async () => {
    const cottageA = createFixture(
      'cottage-a',
      'Rainy Library Cottage',
      'Rainy Library',
      '/assets/rainy-library.mp4',
    );
    const cottageB = createFixture(
      'cottage-b',
      'Sunroom Cottage',
      'Sunroom',
      '/assets/sunroom.mp4',
      '/assets/sunroom.jpg',
    );
    const { sockets } = renderCottagePage(
      {
        [cottageA.room.id]: cottageA,
        [cottageB.room.id]: cottageB,
      },
      cottageA.room.id,
    );
    await waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    if (!socket) throw new Error('Socket was not created');

    act(() => socket.fire('connect'));
    expect(await screen.findByRole('heading', { name: cottageA.room.name })).toBeTruthy();

    act(() => socket.fire('room:snapshot', cottageB.snapshot));

    expect(await screen.findByRole('heading', { name: cottageB.room.name })).toBeTruthy();
    expect(document.querySelector('video')?.getAttribute('src')).toBe(cottageB.room.scene.assetUrl);
    expect(sockets).toHaveLength(2);
  });
});
