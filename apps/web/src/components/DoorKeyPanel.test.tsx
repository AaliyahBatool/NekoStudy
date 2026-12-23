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
  it('shows the permanent URL, its state, and copies it', async () => {
    const inviteUrl = 'https://nekostudy.example/invite/room-code-1234567890';
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(<DoorKeyPanel inviteUrl={inviteUrl} closedAt={null} />);

    const urlInput = screen.getByLabelText<HTMLInputElement>(copy.home.doorKeyUrl);
    expect(urlInput.value).toBe(inviteUrl);
    expect(screen.getByText(copy.home.doorKeyOpen)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: copy.home.copyDoorKey }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(inviteUrl));
    expect(await screen.findByText(copy.home.doorKeyCopied)).toBeTruthy();
  });

  it('keeps showing the same URL when the cottage is closed', () => {
    const inviteUrl = 'https://nekostudy.example/invite/room-code-1234567890';

    render(<DoorKeyPanel inviteUrl={inviteUrl} closedAt="2026-12-18T00:00:00.000Z" />);

    expect(screen.getByLabelText<HTMLInputElement>(copy.home.doorKeyUrl).value).toBe(inviteUrl);
    expect(screen.getByText(copy.home.doorKeyClosed)).toBeTruthy();
  });
});
