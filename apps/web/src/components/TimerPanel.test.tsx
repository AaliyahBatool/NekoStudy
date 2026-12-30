import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TimerState } from '@nekostudy/shared';

import { copy } from '../copy';
import { TimerPanel } from './TimerPanel';

function createTimer(mode: TimerState['mode'], pausedAt: string | null = null): TimerState {
  return {
    mode,
    startedAt: mode === 'idle' ? null : '2026-12-22T12:00:00.000Z',
    durationMs: mode === 'idle' ? null : 60_000,
    pausedAt,
    accumulatedMs: pausedAt ? 5_000 : 0,
    cycleCount: 1,
    version: 1,
    settings: {
      focusMin: 25,
      shortBreakMin: 5,
      longBreakMin: 15,
      cyclesBeforeLong: 4,
    },
  };
}

function renderPanel(timer: TimerState, pending = false) {
  const onAction = vi.fn();
  render(
    <TimerPanel
      timer={timer}
      serverOffsetMs={0}
      isHost
      pending={pending}
      notice={null}
      onAction={onAction}
    />,
  );
  return onAction;
}

afterEach(cleanup);

describe('TimerPanel controls', () => {
  it('shows Start when idle', () => {
    renderPanel(createTimer('idle'));

    expect(screen.getByRole('button', { name: copy.timer.start })).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.timer.pause })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.timer.resume })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.timer.skip })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.timer.reset })).toBeNull();
  });

  it('shows Pause, Skip, and Reset while running', () => {
    renderPanel(createTimer('focus'));

    expect(screen.getByRole('button', { name: copy.timer.pause })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.timer.skip })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.timer.reset })).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.timer.start })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.timer.resume })).toBeNull();
  });

  it('shows Resume, Skip, and Reset while paused', () => {
    renderPanel(createTimer('focus', '2026-12-22T12:00:05.000Z'));

    expect(screen.getByRole('button', { name: copy.timer.resume })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.timer.skip })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.timer.reset })).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.timer.start })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.timer.pause })).toBeNull();
  });

  it('disables every visible control while an action is pending', () => {
    renderPanel(createTimer('focus'), true);

    for (const label of [copy.timer.pause, copy.timer.skip, copy.timer.reset]) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: label }).disabled).toBe(true);
    }
  });
});
