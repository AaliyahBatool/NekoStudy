import type { TimerState, TimerStateEvent } from '@nekostudy/shared';

export type TimerSettings = TimerState['settings'];
export type TimerTransitionReason = TimerStateEvent['reason'];

export type TimerMachineResult =
  | {
      ok: true;
      state: TimerState;
      reason: TimerTransitionReason;
      logSessions?: { focusedSeconds: number };
    }
  | { ok: false; code: 'INVALID_STATE' };

function failed(): TimerMachineResult {
  return { ok: false, code: 'INVALID_STATE' };
}

function changed(
  state: TimerState,
  settings: TimerSettings,
  reason: TimerTransitionReason,
  changes: Partial<TimerState>,
  logSessions?: { focusedSeconds: number },
): TimerMachineResult {
  return {
    ok: true,
    state: {
      ...state,
      ...changes,
      settings,
      version: state.version + 1,
    },
    reason,
    ...(logSessions ? { logSessions } : {}),
  };
}

function isRunning(state: TimerState): boolean {
  return state.mode !== 'idle' && state.startedAt !== null && state.pausedAt === null;
}

function isPaused(state: TimerState): boolean {
  return state.mode !== 'idle' && state.startedAt !== null && state.pausedAt !== null;
}

function idleChanges(cycleCount: number): Partial<TimerState> {
  return {
    mode: 'idle',
    startedAt: null,
    durationMs: null,
    pausedAt: null,
    accumulatedMs: 0,
    cycleCount,
  };
}

export function start(state: TimerState, settings: TimerSettings, now: Date): TimerMachineResult {
  if (state.mode !== 'idle') return failed();

  return changed(state, settings, 'started', {
    mode: 'focus',
    startedAt: now.toISOString(),
    durationMs: settings.focusMin * 60_000,
    pausedAt: null,
    accumulatedMs: 0,
  });
}

export function pause(state: TimerState, settings: TimerSettings, now: Date): TimerMachineResult {
  if (!isRunning(state) || state.startedAt === null) return failed();

  const elapsedSinceStart = Math.max(0, now.getTime() - new Date(state.startedAt).getTime());

  return changed(state, settings, 'paused', {
    pausedAt: now.toISOString(),
    accumulatedMs: state.accumulatedMs + elapsedSinceStart,
  });
}

export function resume(state: TimerState, settings: TimerSettings, now: Date): TimerMachineResult {
  if (!isPaused(state)) return failed();

  return changed(state, settings, 'resumed', {
    startedAt: now.toISOString(),
    pausedAt: null,
  });
}

export function reset(state: TimerState, settings: TimerSettings, _now: Date): TimerMachineResult {
  if (state.mode === 'idle') return failed();

  return changed(state, settings, 'reset', idleChanges(0));
}

export function skip(state: TimerState, settings: TimerSettings, now: Date): TimerMachineResult {
  if (state.mode === 'focus') {
    const nextCycleCount = state.cycleCount + 1;
    const isLongBreak = nextCycleCount % settings.cyclesBeforeLong === 0;

    return changed(state, settings, 'skipped', {
      mode: isLongBreak ? 'long_break' : 'short_break',
      startedAt: now.toISOString(),
      durationMs: (isLongBreak ? settings.longBreakMin : settings.shortBreakMin) * 60_000,
      pausedAt: null,
      accumulatedMs: 0,
    });
  }

  if (state.mode === 'short_break' || state.mode === 'long_break') {
    const cycleCount = state.mode === 'long_break' ? 0 : state.cycleCount;
    return changed(state, settings, 'skipped', idleChanges(cycleCount));
  }

  return failed();
}

export function complete(
  state: TimerState,
  settings: TimerSettings,
  now: Date,
): TimerMachineResult {
  if (!isRunning(state) || state.startedAt === null || state.durationMs === null) {
    return failed();
  }

  const elapsedMs = state.accumulatedMs + now.getTime() - new Date(state.startedAt).getTime();

  if (elapsedMs < state.durationMs) return failed();

  if (state.mode === 'focus') {
    const cycleCount = state.cycleCount + 1;
    const isLongBreak = cycleCount % settings.cyclesBeforeLong === 0;
    const mode = isLongBreak ? 'long_break' : 'short_break';
    const breakDurationMin = isLongBreak ? settings.longBreakMin : settings.shortBreakMin;

    return changed(
      state,
      settings,
      'completed',
      {
        mode,
        startedAt: now.toISOString(),
        durationMs: breakDurationMin * 60_000,
        pausedAt: null,
        accumulatedMs: 0,
        cycleCount,
      },
      { focusedSeconds: state.durationMs / 1000 },
    );
  }

  const cycleCount = state.mode === 'long_break' ? 0 : state.cycleCount;

  return changed(state, settings, 'completed', idleChanges(cycleCount));
}

export function remainingMs(state: TimerState, now: Date): number {
  if (state.mode === 'idle' || state.durationMs === null) return 0;

  const elapsedMs =
    state.accumulatedMs +
    (state.pausedAt === null && state.startedAt !== null
      ? now.getTime() - new Date(state.startedAt).getTime()
      : 0);

  return Math.max(0, state.durationMs - elapsedMs);
}
