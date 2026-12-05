import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, getHealth, getScenes, getSession } from '../api-client';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API client', () => {
  it('fetches scenes with credentials and parses the response', async () => {
    const scenes = [
      {
        id: 'forest-cabin',
        name: 'Forest Cabin',
        category: 'Nature',
        thumbnailUrl: '/assets/forest-cabin.jpg',
        ambientAudioUrl: null,
      },
    ];

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(scenes), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    await expect(getScenes()).resolves.toEqual(scenes);

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/scenes', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  });

  it('converts API errors into ApiError instances', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'SERVICE_UNAVAILABLE',
              message: 'Database unavailable',
            },
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      ),
    );

    await expect(getHealth()).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Database unavailable',
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('refreshes once after a 401 and retries the original request', async () => {
    const session = {
      user: {
        id: 'user-1',
        email: 'test@example.com',
        displayName: 'Test Neighbour',
        timezone: 'Asia/Kolkata',
        createdAt: '2026-12-03T00:00:00.000Z',
      },
      ownedRoomCount: 1,
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'UNAUTHENTICATED', message: 'Unauthorized' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(session), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    vi.stubGlobal('fetch', fetchMock);

    await expect(getSession()).resolves.toEqual(session);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/me');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/auth/refresh');
    expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/me');
  });

  it('shares one refresh between simultaneous unauthorized requests', async () => {
    const session = {
      user: {
        id: 'user-1',
        email: 'test@example.com',
        displayName: 'Test Neighbour',
        timezone: 'Asia/Kolkata',
        createdAt: '2026-12-03T00:00:00.000Z',
      },
      ownedRoomCount: 1,
    };

    let meCalls = 0;
    let refreshCalls = 0;
    let resolveRefresh!: (response: Response) => void;
    let resolveBothInitialRequests!: () => void;

    const refreshResponse = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    const bothInitialRequests = new Promise<void>((resolve) => {
      resolveBothInitialRequests = resolve;
    });

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (input === '/api/v1/auth/refresh') {
        refreshCalls += 1;
        return refreshResponse;
      }

      if (input === '/api/v1/me') {
        meCalls += 1;

        if (meCalls <= 2) {
          if (meCalls === 2) {
            resolveBothInitialRequests();
          }

          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'UNAUTHENTICATED',
                  message: 'Unauthorized',
                },
              }),
              {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
              },
            ),
          );
        }

        return Promise.resolve(
          new Response(JSON.stringify(session), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }

      throw new Error('Unexpected request');
    });

    vi.stubGlobal('fetch', fetchMock);

    const requests = Promise.all([getSession(), getSession()]);

    await bothInitialRequests;
    resolveRefresh(new Response(null, { status: 204 }));

    await expect(requests).resolves.toEqual([session, session]);

    expect(refreshCalls).toBe(1);
    expect(meCalls).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('converts network failures into ApiError instances', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network failure')));

    await expect(getScenes()).rejects.toBeInstanceOf(ApiError);
    await expect(getScenes()).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });
});
