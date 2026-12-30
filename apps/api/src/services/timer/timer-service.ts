import type { SocketErrorCode, TimerState, TimerStateEvent } from '@nekostudy/shared';

import { prisma } from '../../lib/db.js';
import { redis } from '../../lib/redis.js';
import { presenceKeys } from '../presence/keys.js';
import { selectRoomHostId } from '../presence/room-presence.js';
import { acquireRoomLock } from '../rooms/room-lock.js';
import { pause, reset, resume, skip, start } from './timer-machine.js';
import type { TimerMachineResult } from './timer-machine.js';

export type TimerAction = 'start' | 'pause' | 'resume' | 'reset' | 'skip';

export class TimerError extends Error {
  constructor(
    public readonly code: SocketErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TimerError';
  }
}

function toTimerState(
  timer: {
    mode: string;
    startedAt: Date | null;
    durationMs: number | null;
    pausedAt: Date | null;
    accumulatedMs: number;
    cycleCount: number;
    version: number;
  },
  settings: TimerState['settings'],
): TimerState {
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

function runAction(action: TimerAction, timer: TimerState, now: Date): TimerMachineResult {
  switch (action) {
    case 'start':
      return start(timer, timer.settings, now);
    case 'pause':
      return pause(timer, timer.settings, now);
    case 'resume':
      return resume(timer, timer.settings, now);
    case 'reset':
      return reset(timer, timer.settings, now);
    case 'skip':
      return skip(timer, timer.settings, now);
  }
}

export async function applyTimerAction(
  userId: string,
  action: TimerAction,
  input: { roomId: string; expectedVersion: number },
): Promise<{ timer: TimerState; reason: TimerStateEvent['reason'] }> {
  return prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, input.roomId);

    const room = await tx.room.findUnique({
      where: { id: input.roomId },
      select: {
        ownerId: true,
        closedAt: true,
        focusMin: true,
        shortBreakMin: true,
        longBreakMin: true,
        cyclesBeforeLong: true,
      },
    });

    if (!room || room.closedAt) {
      throw new TimerError('NOT_FOUND', 'Room not found');
    }

    const timerRow = await tx.roomTimer.findUnique({
      where: { roomId: input.roomId },
      select: {
        mode: true,
        startedAt: true,
        durationMs: true,
        pausedAt: true,
        accumulatedMs: true,
        cycleCount: true,
        version: true,
      },
    });

    if (!timerRow) {
      throw new TimerError('INTERNAL', 'Timer state is unavailable');
    }

    const presentUserIds = await redis.zrange(presenceKeys.roomUsers(input.roomId), 0, -1);

    if (!presentUserIds.includes(userId)) {
      throw new TimerError('FORBIDDEN', 'You are not present in this room');
    }

    if (selectRoomHostId(room.ownerId, presentUserIds) !== userId) {
      throw new TimerError('FORBIDDEN', 'Only the current host can control the timer');
    }

    if (input.expectedVersion !== timerRow.version) {
      throw new TimerError('STALE_STATE', 'Timer state changed. Refresh to get the latest state.');
    }

    const settings = {
      focusMin: room.focusMin,
      shortBreakMin: room.shortBreakMin,
      longBreakMin: room.longBreakMin,
      cyclesBeforeLong: room.cyclesBeforeLong,
    };
    const timer = toTimerState(timerRow, settings);
    const result = runAction(action, timer, new Date());

    if (!result.ok) {
      throw new TimerError('INVALID_STATE', 'This timer action is not valid in the current state');
    }

    const nextTimer = result.state;

    await tx.roomTimer.update({
      where: { roomId: input.roomId },
      data: {
        mode: nextTimer.mode,
        startedAt: nextTimer.startedAt ? new Date(nextTimer.startedAt) : null,
        durationMs: nextTimer.durationMs,
        pausedAt: nextTimer.pausedAt ? new Date(nextTimer.pausedAt) : null,
        accumulatedMs: nextTimer.accumulatedMs,
        cycleCount: nextTimer.cycleCount,
        version: nextTimer.version,
      },
    });

    return { timer: nextTimer, reason: result.reason };
  });
}
