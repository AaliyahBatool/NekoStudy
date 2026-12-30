import type { TimerState } from '@nekostudy/shared';

import { TimerError } from './timer-service-error.js';

export type TimerSettings = TimerState['settings'];

export interface TimerRow {
  mode: string;
  startedAt: Date | null;
  durationMs: number | null;
  pausedAt: Date | null;
  accumulatedMs: number;
  cycleCount: number;
  version: number;
}

export function toTimerState(timer: TimerRow, settings: TimerSettings): TimerState {
  if (
    timer.mode !== 'idle' &&
    timer.mode !== 'focus' &&
    timer.mode !== 'short_break' &&
    timer.mode !== 'long_break'
  ) {
    throw new TimerError('INTERNAL', 'The stored timer mode is invalid');
  }

  return {
    mode: timer.mode,
    startedAt: timer.startedAt?.toISOString() ?? null,
    durationMs: timer.durationMs,
    pausedAt: timer.pausedAt?.toISOString() ?? null,
    accumulatedMs: timer.accumulatedMs,
    cycleCount: timer.cycleCount,
    version: timer.version,
    settings,
  };
}
