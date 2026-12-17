import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { copy } from '../copy';
import { DoorKeyPanel } from './DoorKeyPanel';

let clipboardDescriptor: PropertyDescriptor | undefined;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (clipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    clipboardDescriptor = undefined;
  } else {
    Reflect.deleteProperty(navigator, 'clipboard');
  }
});

describe('DoorKeyPanel', () => {
  it('creates a one-time URL, copies it, and revokes the active door key', async () => {
    let inviteIsActive = false;
    const inviteUrl = 'https://nekostudy.example/invite/secret-token';
    const expiresAt = '2030-01-08T12:00:00.000Z';
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url.endsWith('/invites/active') && init?.method === 'DELETE') {
        inviteIsActive = false;
        return Promise.resolve(new Response(null, { status: 204 }));
      }

      if (url.endsWith('/invites/active')) {
        return Promise.resolve(
          inviteIsActive
            ? new Response(JSON.stringify({ createdAt: expiresAt, expiresAt }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              })
            : new Response(
                JSON.stringify({
                  error: { code: 'NOT_FOUND', message: 'No active invite.' },
                }),
                {
                  status: 404,
                  headers: { 'Content-Type': 'application/json' },
                },
              ),
        );
      }

      if (url.endsWith('/invites') && init?.method === 'POST') {
        inviteIsActive = true;
        return Promise.resolve(
          new Response(JSON.stringify({ url: inviteUrl, expiresAt }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }

      return Promise.reject(new Error('Unexpected API request: ' + url));
    });
    vi.stubGlobal('fetch', fetchMock);

    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <DoorKeyPanel roomId="cottage-123" />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: copy.home.createDoorKey }));

    const urlInput = await screen.findByLabelText<HTMLInputElement>(copy.home.doorKeyUrl);
    expect(urlInput.value).toBe(inviteUrl);
    expect(screen.getByText(new Date(expiresAt).toLocaleString())).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: copy.home.copyDoorKey }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(inviteUrl));
    expect(await screen.findByText(copy.home.doorKeyCopied)).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: copy.home.turnOffDoorKey }));
    expect(await screen.findByRole('button', { name: copy.home.createDoorKey })).toBeTruthy();

    queryClient.clear();
  });
});
