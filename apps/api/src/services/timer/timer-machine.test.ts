import { describe, expect, it } from 'vitest';
import type { TimerState } from '@nekostudy/shared';

import { complete, pause, remainingMs, reset, resume, skip, start } from './timer-machine.js';
import type { TimerMachineResult, TimerSettings } from './timer-machine.js';

const settings: TimerSettings = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  cyclesBeforeLong: 4,
};

const startTime = new Date('2026-12-22T12:00:00.000Z');
const laterTime = new Date('2026-12-22T12:03:00.000Z');

function makeState(overrides: Partial<TimerState> = {}): TimerState {
  return {
    mode: 'idle',
    startedAt: null,
    durationMs: null,
    pausedAt: null,
    accumulatedMs: 0,
    cycleCount: 0,
    version: 0,
    settings,
    ...overrides,
  };
}

function runningState(
  mode: TimerState['mode'] = 'focus',
  overrides: Partial<TimerState> = {},
): TimerState {
  const durationMs =
    mode === 'focus'
      ? settings.focusMin * 60_000
      : mode === 'short_break'
        ? settings.shortBreakMin * 60_000
        : settings.longBreakMin * 60_000;

  return makeState({
    mode,
    startedAt: startTime.toISOString(),
    durationMs,
    pausedAt: null,
    ...overrides,
  });
}

function stateOf(result: TimerMachineResult): TimerState {
  if (!result.ok) throw new Error('Expected a successful timer transition');
  return result.state;
}

describe('timer state machine', () => {
  describe('start', () => {
    it('starts focus from idle using the current focus setting', () => {
      const result = start(makeState({ cycleCount: 2 }), settings, startTime);

      expect(result).toMatchObject({ ok: true, reason: 'started' });
      expect(stateOf(result)).toEqual({
        mode: 'focus',
        startedAt: startTime.toISOString(),
        durationMs: 25 * 60_000,
        pausedAt: null,
        accumulatedMs: 0,
        cycleCount: 2,
        version: 1,
        settings,
      });
    });

    it.each([
      runningState(),
      runningState('focus', { pausedAt: laterTime.toISOString() }),
      runningState('short_break'),
      runningState('short_break', { pausedAt: laterTime.toISOString() }),
      runningState('long_break'),
      runningState('long_break', { pausedAt: laterTime.toISOString() }),
    ])('rejects starting from a non-idle state', (state) => {
      expect(start(state, settings, laterTime)).toEqual({
        ok: false,
        code: 'INVALID_STATE',
      });
    });
  });

  describe('pause and resume', () => {
    it('accumulates elapsed time on pause and keeps startedAt', () => {
      const state = runningState('focus', { accumulatedMs: 40_000 });
      const result = pause(state, settings, laterTime);

      expect(result).toMatchObject({ ok: true, reason: 'paused' });
      expect(stateOf(result)).toMatchObject({
        startedAt: startTime.toISOString(),
        pausedAt: laterTime.toISOString(),
        accumulatedMs: 40_000 + 3 * 60_000,
        durationMs: state.durationMs,
        version: 1,
      });
    });

    it('does not subtract time when the clock is earlier than startedAt', () => {
      const state = runningState('focus', { accumulatedMs: 40_000 });
      const result = pause(state, settings, new Date(startTime.getTime() - 60_000));

      expect(stateOf(result)).toMatchObject({
        pausedAt: new Date(startTime.getTime() - 60_000).toISOString(),
        accumulatedMs: 40_000,
      });
    });

    it.each([
      makeState(),
      runningState('focus', { pausedAt: laterTime.toISOString() }),
      runningState('short_break', { pausedAt: laterTime.toISOString() }),
      runningState('long_break', { pausedAt: laterTime.toISOString() }),
    ])('rejects pause unless the timer is running', (state) => {
      expect(pause(state, settings, laterTime)).toEqual({
        ok: false,
        code: 'INVALID_STATE',
      });
    });

    it.each(['focus', 'short_break', 'long_break'] as const)(
      'pauses a running %s timer',
      (mode) => {
        const result = pause(runningState(mode), settings, laterTime);

        expect(result).toMatchObject({ ok: true, reason: 'paused' });
        expect(stateOf(result).pausedAt).toBe(laterTime.toISOString());
      },
    );

    it('resumes a paused timer from now without losing accumulated time', () => {
      const state = runningState('focus', {
        accumulatedMs: 3 * 60_000,
        pausedAt: laterTime.toISOString(),
        version: 2,
      });
      const result = resume(state, settings, new Date('2026-12-22T12:10:00.000Z'));

      expect(result).toMatchObject({ ok: true, reason: 'resumed' });
      expect(stateOf(result)).toMatchObject({
        startedAt: '2026-12-22T12:10:00.000Z',
        pausedAt: null,
        accumulatedMs: 3 * 60_000,
        durationMs: state.durationMs,
        version: 3,
      });
    });

    it.each([makeState(), runningState(), runningState('short_break'), runningState('long_break')])(
      'rejects resume unless the timer is paused',
      (state) => {
        expect(resume(state, settings, laterTime)).toEqual({
          ok: false,
          code: 'INVALID_STATE',
        });
      },
    );

    it.each(['focus', 'short_break', 'long_break'] as const)(
      'resumes a paused %s timer',
      (mode) => {
        const state = runningState(mode, { pausedAt: laterTime.toISOString() });
        const resumedAt = new Date('2026-12-22T12:10:00.000Z');
        const result = resume(state, settings, resumedAt);

        expect(result).toMatchObject({ ok: true, reason: 'resumed' });
        expect(stateOf(result)).toMatchObject({
          startedAt: resumedAt.toISOString(),
          pausedAt: null,
        });
      },
    );
  });

  describe('reset', () => {
    it.each([
      runningState(),
      runningState('focus', { pausedAt: laterTime.toISOString() }),
      runningState('short_break'),
      runningState('short_break', { pausedAt: laterTime.toISOString() }),
      runningState('long_break'),
      runningState('long_break', { pausedAt: laterTime.toISOString() }),
    ])('resets a non-idle timer to idle and clears the cycle count', (state) => {
      const result = reset({ ...state, cycleCount: 3, version: 4 }, settings, laterTime);

      expect(result).toMatchObject({ ok: true, reason: 'reset' });
      expect(stateOf(result)).toMatchObject({
        mode: 'idle',
        startedAt: null,
        durationMs: null,
        pausedAt: null,
        accumulatedMs: 0,
        cycleCount: 0,
        version: 5,
      });
    });

    it('rejects resetting an idle timer', () => {
      expect(reset(makeState(), settings, laterTime)).toEqual({
        ok: false,
        code: 'INVALID_STATE',
      });
    });
  });

  describe('skip', () => {
    it.each([
      { state: runningState(), expectedMode: 'short_break', expectedDuration: 5 * 60_000 },
      {
        state: runningState('focus', { pausedAt: laterTime.toISOString(), cycleCount: 3 }),
        expectedMode: 'long_break',
        expectedDuration: 15 * 60_000,
      },
    ] as const)(
      'skips focus to the next break without counting a cycle or logging a session',
      ({ state, expectedMode, expectedDuration }) => {
        const result = skip(state, settings, laterTime);

        expect(result).toMatchObject({ ok: true, reason: 'skipped' });
        expect(stateOf(result)).toMatchObject({
          mode: expectedMode,
          startedAt: laterTime.toISOString(),
          durationMs: expectedDuration,
          pausedAt: null,
          accumulatedMs: 0,
          cycleCount: state.cycleCount,
          version: state.version + 1,
        });
        expect(result.ok && result.logSessions).toBeUndefined();
      },
    );

    it.each([
      runningState('short_break', { cycleCount: 4 }),
      runningState('short_break', { pausedAt: laterTime.toISOString(), cycleCount: 4 }),
      runningState('long_break', { cycleCount: 4 }),
      runningState('long_break', { pausedAt: laterTime.toISOString(), cycleCount: 4 }),
    ])('skips a break to idle and updates the cycle count for that break', (state) => {
      const result = skip(state, settings, laterTime);

      expect(result).toMatchObject({ ok: true, reason: 'skipped' });
      expect(stateOf(result)).toMatchObject({
        mode: 'idle',
        startedAt: null,
        durationMs: null,
        pausedAt: null,
        accumulatedMs: 0,
        cycleCount: state.mode === 'long_break' ? 0 : 4,
        version: 1,
      });
    });

    it('rejects skipping an idle timer', () => {
      expect(skip(makeState(), settings, laterTime)).toEqual({
        ok: false,
        code: 'INVALID_STATE',
      });
    });
  });

  describe('complete', () => {
    it.each(['focus', 'short_break', 'long_break'] as const)(
      'rejects completing a running %s before its duration is reached',
      (mode) => {
        const state = runningState(mode);

        expect(complete(state, settings, laterTime)).toEqual({
          ok: false,
          code: 'INVALID_STATE',
        });
      },
    );

    it.each([
      makeState(),
      runningState('focus', { pausedAt: laterTime.toISOString() }),
      runningState('short_break', { pausedAt: laterTime.toISOString() }),
      runningState('long_break', { pausedAt: laterTime.toISOString() }),
    ])('rejects completion unless the timer is running', (state) => {
      expect(complete(state, settings, new Date('2026-12-22T13:00:00.000Z'))).toEqual({
        ok: false,
        code: 'INVALID_STATE',
      });
    });

    it('completes focus into a short break, increments the cycle, and asks to log the block', () => {
      const state = runningState('focus', {
        durationMs: 25 * 60_000,
        cycleCount: 2,
        version: 8,
      });
      const finishedAt = new Date(startTime.getTime() + 25 * 60_000);
      const result = complete(state, settings, finishedAt);

      expect(result).toMatchObject({
        ok: true,
        reason: 'completed',
        logSessions: { focusedSeconds: 25 * 60 },
      });
      expect(stateOf(result)).toMatchObject({
        mode: 'short_break',
        startedAt: finishedAt.toISOString(),
        durationMs: 5 * 60_000,
        pausedAt: null,
        accumulatedMs: 0,
        cycleCount: 3,
        version: 9,
      });
    });

    it('completes the fourth focus into a long break', () => {
      const state = runningState('focus', {
        durationMs: 25 * 60_000,
        cycleCount: 3,
      });
      const result = complete(state, settings, new Date(startTime.getTime() + 25 * 60_000));

      expect(stateOf(result)).toMatchObject({
        mode: 'long_break',
        durationMs: 15 * 60_000,
        cycleCount: 4,
        version: 1,
      });
    });

    it('applies updated settings to the next block without changing the running block duration', () => {
      const nextSettings = { ...settings, shortBreakMin: 7 };
      const state = runningState('focus', {
        durationMs: 25 * 60_000,
        cycleCount: 0,
      });
      const result = complete(state, nextSettings, new Date(startTime.getTime() + 25 * 60_000));

      expect(stateOf(result)).toMatchObject({
        mode: 'short_break',
        durationMs: 7 * 60_000,
        settings: nextSettings,
      });
      expect(state.durationMs).toBe(25 * 60_000);
    });

    it('completes a short break to idle and preserves the cycle count', () => {
      const state = runningState('short_break', {
        durationMs: 5 * 60_000,
        cycleCount: 2,
      });
      const result = complete(state, settings, new Date(startTime.getTime() + 5 * 60_000));

      expect(stateOf(result)).toMatchObject({
        mode: 'idle',
        startedAt: null,
        durationMs: null,
        pausedAt: null,
        accumulatedMs: 0,
        cycleCount: 2,
        version: 1,
      });
      expect(result.ok && result.logSessions).toBeUndefined();
    });

    it('completes a long break to idle and resets the cycle count', () => {
      const state = runningState('long_break', {
        durationMs: 15 * 60_000,
        cycleCount: 4,
      });
      const result = complete(state, settings, new Date(startTime.getTime() + 15 * 60_000));

      expect(stateOf(result)).toMatchObject({
        mode: 'idle',
        cycleCount: 0,
        version: 1,
      });
      expect(result.ok && result.logSessions).toBeUndefined();
    });
  });

  describe('remainingMs', () => {
    it('subtracts stored and running elapsed time', () => {
      const state = runningState('focus', { accumulatedMs: 2 * 60_000 });

      expect(remainingMs(state, laterTime)).toBe(20 * 60_000);
    });

    it('does not add time after a timer is paused', () => {
      const state = runningState('focus', {
        accumulatedMs: 2 * 60_000,
        pausedAt: laterTime.toISOString(),
      });

      expect(remainingMs(state, new Date(laterTime.getTime() + 30 * 60_000))).toBe(23 * 60_000);
    });

    it('returns zero for idle and clamps elapsed timers at zero', () => {
      expect(remainingMs(makeState(), laterTime)).toBe(0);
      expect(
        remainingMs(
          runningState('focus', { durationMs: 60_000 }),
          new Date(startTime.getTime() + 2 * 60_000),
        ),
      ).toBe(0);
    });
  });
});
