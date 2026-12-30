import type { TimerState } from '@nekostudy/shared';
import type { Prisma } from '../../generated/prisma/client.js';

import { redis } from '../../lib/redis.js';
import { presenceKeys } from '../presence/keys.js';
import { complete, remainingMs } from './timer-machine.js';
import { toTimerState } from './timer-state.js';

export type TimerCompletionResult =
  | { status: 'completed'; timer: TimerState }
  | { status: 'not_due' | 'not_running' | 'closed' | 'missing' };

export async function completeTimerInTransaction(
  tx: Prisma.TransactionClient,
  roomId: string,
  now: Date,
): Promise<TimerCompletionResult> {
  const room = await tx.room.findUnique({
    where: { id: roomId },
    select: {
      closedAt: true,
      focusMin: true,
      shortBreakMin: true,
      longBreakMin: true,
      cyclesBeforeLong: true,
      timer: {
        select: {
          mode: true,
          startedAt: true,
          durationMs: true,
          pausedAt: true,
          accumulatedMs: true,
          cycleCount: true,
          version: true,
        },
      },
    },
  });

  if (!room) return { status: 'missing' };
  if (room.closedAt) return { status: 'closed' };
  if (!room.timer) return { status: 'not_running' };

  const settings = {
    focusMin: room.focusMin,
    shortBreakMin: room.shortBreakMin,
    longBreakMin: room.longBreakMin,
    cyclesBeforeLong: room.cyclesBeforeLong,
  };
  const timer = toTimerState(room.timer, settings);

  if (timer.mode === 'idle' || timer.startedAt === null || timer.pausedAt !== null) {
    return { status: 'not_running' };
  }

  if (remainingMs(timer, now) > 0) return { status: 'not_due' };

  const result = complete(timer, settings, now);
  if (!result.ok) return { status: 'not_running' };

  const updated = await tx.roomTimer.updateMany({
    where: { roomId },
    data: {
      mode: result.state.mode,
      startedAt: result.state.startedAt ? new Date(result.state.startedAt) : null,
      durationMs: result.state.durationMs,
      pausedAt: result.state.pausedAt ? new Date(result.state.pausedAt) : null,
      accumulatedMs: result.state.accumulatedMs,
      cycleCount: result.state.cycleCount,
      version: result.state.version,
    },
  });

  if (updated.count === 0) return { status: 'missing' };

  if (result.logSessions && timer.durationMs !== null) {
    const presentUserIds = await redis.zrange(presenceKeys.roomUsers(roomId), 0, -1);
    const presentUsers = presentUserIds.length
      ? await tx.user.findMany({
          where: { id: { in: presentUserIds } },
          select: { id: true },
        })
      : [];
    const endedAt = now;
    const startedAt = new Date(endedAt.getTime() - timer.durationMs);

    if (presentUsers.length > 0) {
      await tx.studySession.createMany({
        data: presentUsers.map((user) => ({
          userId: user.id,
          roomId,
          startedAt,
          endedAt,
          focusedSeconds: result.logSessions!.focusedSeconds,
        })),
      });
    }
  }

  return { status: 'completed', timer: result.state };
}
