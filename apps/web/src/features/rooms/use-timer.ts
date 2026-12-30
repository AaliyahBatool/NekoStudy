import { useEffect, useState } from 'react';
import type { TimerMode, TimerState } from '@nekostudy/shared';

function getRemainingMs(timer: TimerState, serverOffsetMs: number, now: number): number {
  if (timer.mode === 'idle' || timer.durationMs === null) return 0;

  const elapsed =
    timer.pausedAt !== null
      ? timer.accumulatedMs
      : timer.accumulatedMs +
        (timer.startedAt === null
          ? 0
          : Math.max(0, now + serverOffsetMs - Date.parse(timer.startedAt)));

  return Math.max(0, timer.durationMs - elapsed);
}

export function useTimer(timer: TimerState | null, serverOffsetMs: number) {
  const [now, setNow] = useState(() => Date.now());
  const isRunning =
    timer !== null && timer.mode !== 'idle' && timer.startedAt !== null && timer.pausedAt === null;

  useEffect(() => {
    if (!isRunning) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [isRunning]);

  const mode: TimerMode = timer?.mode ?? 'idle';

  return {
    remainingMs: timer ? getRemainingMs(timer, serverOffsetMs, now) : 0,
    mode,
    isRunning,
    isPaused: timer !== null && timer.mode !== 'idle' && timer.pausedAt !== null,
    version: timer?.version ?? 0,
  };
}
