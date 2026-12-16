import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomSnapshot } from '@nekostudy/shared';

import { CottagePage } from '../CottagePage';

import { io } from 'socket.io-client';

const { ioMock } = vi.hoisted(() => ({
  ioMock: vi.fn(),
}));

vi.mock('socket.io-client', () => ({
  io: ioMock,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CottagePage', () => {
  it('loads the cottage and uses its scene video as the background', async () => {
    const roomId = 'cottage-123';
    const room = {
      id: roomId,
      name: 'Rainy Library Cottage',
      isOwner: true,
      memberCount: 2,
      closedAt: null,
      scene: {
        name: 'Rainy Library',
        assetUrl: '/assets/rainy-library.mp4',
        thumbnailUrl: '/assets/rainy-library.jpg',
        ambientAudioUrl: null,
      },
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url === `/api/v1/rooms/${roomId}`) {
        return new Response(JSON.stringify({ room }), {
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

    let connectListener: (() => void) | undefined;

    const snapshot: RoomSnapshot = {
      room: {
        id: roomId,
        name: room.name,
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
      chat: [],
      serverTime: '2026-01-01T00:02:00.000Z',
    };

    const emitMock = vi.fn<
      (event: string, payload?: unknown, ack?: (response: unknown) => void) => void
    >((event, _payload, ack) => {
      if (event === 'room:join') {
        ack?.({ ok: true, snapshot });
      }
    });

    const socket = {
      on: vi.fn((event: string, listener: () => void) => {
        if (event === 'connect') connectListener = listener;
      }),
      emit: emitMock,
      disconnect: vi.fn(),
    };

    vi.mocked(io).mockReturnValue(socket as never);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/rooms/${roomId}`]}>
          <Routes>
            <Route path="/rooms/:roomId" element={<CottagePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(io).toHaveBeenCalledWith({ withCredentials: true });

    if (!connectListener) throw new Error('Socket connect handler was not registered');

    connectListener();

    expect(await screen.findByText('2 here · 2 neighbours')).toBeTruthy();
    expect(screen.getByText('Mina')).toBeTruthy();
    expect(screen.getByText('Ari')).toBeTruthy();

    const joinCall = emitMock.mock.calls.find(([event]) => event === 'room:join');
    expect(joinCall?.[1]).toEqual({ roomId });
    expect(typeof joinCall?.[2]).toBe('function');

    expect(await screen.findByRole('heading', { name: 'Rainy Library Cottage' })).toBeTruthy();

    const video = document.querySelector('video');
    expect(video?.getAttribute('src')).toBe(room.scene.assetUrl);
    expect(video?.getAttribute('poster')).toBe(room.scene.thumbnailUrl);
    expect(video?.autoplay).toBe(true);
    expect(video?.muted).toBe(true);
    expect(video?.loop).toBe(true);

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/rooms/${roomId}`,
      expect.objectContaining({ method: 'GET' }),
    );

    queryClient.clear();
  });
});
