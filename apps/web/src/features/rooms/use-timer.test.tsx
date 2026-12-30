import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TimerState } from '@nekostudy/shared';

import { useTimer } from './use-timer';

function createTimer(overrides: Partial<TimerState> = {}): TimerState {
  return {
    mode: 'focus',
    startedAt: '2026-12-22T12:00:00.000Z',
    durationMs: 60_000,
    pausedAt: null,
    accumulatedMs: 0,
    cycleCount: 0,
    version: 1,
    settings: {
      focusMin: 25,
      shortBreakMin: 5,
      longBreakMin: 15,
      cyclesBeforeLong: 4,
    },
    ...overrides,
  };
}

function TimerProbe({ timer, offsetMs }: { timer: TimerState; offsetMs: number }) {
  const value = useTimer(timer, offsetMs);
  return <output data-testid="remaining">{value.remainingMs}</output>;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useTimer', () => {
  it('ticks every 250ms using the server clock offset', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T11:59:55.000Z'));
    render(<TimerProbe timer={createTimer()} offsetMs={5_000} />);

    expect(screen.getByTestId('remaining').textContent).toBe('60000');
    void act(() => vi.advanceTimersByTime(2_500));

    expect(screen.getByTestId('remaining').textContent).toBe('57500');
  });

  it('keeps paused elapsed time frozen while time advances', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'));
    render(
      <TimerProbe
        timer={createTimer({
          pausedAt: '2026-12-22T12:00:05.000Z',
          accumulatedMs: 5_000,
        })}
        offsetMs={0}
      />,
    );

    expect(screen.getByTestId('remaining').textContent).toBe('55000');
    void act(() => vi.advanceTimersByTime(5_000));

    expect(screen.getByTestId('remaining').textContent).toBe('55000');
  });

  it('does not create a ticking interval while paused', () => {
    vi.useFakeTimers();
    const setIntervalSpy = vi.spyOn(window, 'setInterval');

    render(
      <TimerProbe
        timer={createTimer({
          pausedAt: '2026-12-22T12:00:05.000Z',
          accumulatedMs: 5_000,
        })}
        offsetMs={0}
      />,
    );

    expect(setIntervalSpy).not.toHaveBeenCalled();
  });
});
