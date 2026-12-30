import type { TimerState, TimerStateEvent } from '@nekostudy/shared';

import { prisma } from '../../lib/db.js';
import { redis } from '../../lib/redis.js';
import { presenceKeys } from '../presence/keys.js';
import { selectRoomHostId } from '../presence/room-presence.js';
import { acquireRoomLock } from '../rooms/room-lock.js';
import { completeTimerInTransaction } from './timer-completion.js';
import { pause, remainingMs, reset, resume, skip, start } from './timer-machine.js';
import { cancelTimer, scheduleTimer } from './timer-scheduler.js';
import { TimerError } from './timer-service-error.js';
import { toTimerState } from './timer-state.js';
import type { TimerMachineResult } from './timer-machine.js';

export type TimerAction = 'start' | 'pause' | 'resume' | 'reset' | 'skip';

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
): Promise<{
  timer: TimerState;
  reason: TimerStateEvent['reason'];
  completionTimer?: TimerState;
}> {
  const outcome = await prisma.$transaction(async (tx) => {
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

    const settings = {
      focusMin: room.focusMin,
      shortBreakMin: room.shortBreakMin,
      longBreakMin: room.longBreakMin,
      cyclesBeforeLong: room.cyclesBeforeLong,
    };
    const timer = toTimerState(timerRow, settings);
    const now = new Date();

    if (
      timer.mode !== 'idle' &&
      timer.startedAt !== null &&
      timer.pausedAt === null &&
      remainingMs(timer, now) <= 0
    ) {
      const completion = await completeTimerInTransaction(tx, input.roomId, now);
      if (completion.status === 'completed') {
        return { autoCompleted: true, completedTimer: completion.timer };
      }

      throw new TimerError('STALE_STATE', 'Timer state changed. Refresh to get the latest state.');
    }

    if (input.expectedVersion !== timerRow.version) {
      throw new TimerError('STALE_STATE', 'Timer state changed. Refresh to get the latest state.');
    }

    const result = runAction(action, timer, now);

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

  if ('autoCompleted' in outcome) {
    cancelTimer(input.roomId);
    const completedTimer = outcome.completedTimer;
    if (!completedTimer) {
      throw new TimerError('INTERNAL', 'Completed timer state is unavailable');
    }
    if (
      completedTimer.mode !== 'idle' &&
      completedTimer.startedAt !== null &&
      completedTimer.pausedAt === null
    ) {
      await scheduleTimer(input.roomId);
    }
    throw new TimerError(
      'STALE_STATE',
      'The block just finished. Refresh to get the latest state.',
      completedTimer,
    );
  }

  cancelTimer(input.roomId);
  if (
    outcome.timer.mode !== 'idle' &&
    outcome.timer.startedAt !== null &&
    outcome.timer.pausedAt === null
  ) {
    await scheduleTimer(input.roomId);
  }

  return outcome;
}
