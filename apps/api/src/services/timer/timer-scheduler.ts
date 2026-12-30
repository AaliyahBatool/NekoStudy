import type { TimerState } from '@nekostudy/shared';

import { prisma } from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { getSocketServer } from '../../socket/runtime.js';
import { acquireRoomLock } from '../rooms/room-lock.js';
import { completeTimerInTransaction } from './timer-completion.js';
import { remainingMs } from './timer-machine.js';
import { toTimerState } from './timer-state.js';

const MAX_TIMEOUT_MS = 2_147_483_647;
const timers = new Map<string, NodeJS.Timeout>();

function isRunning(timer: TimerState): boolean {
  return timer.mode !== 'idle' && timer.startedAt !== null && timer.pausedAt === null;
}

function emitCompleted(roomId: string, timer: TimerState): void {
  getSocketServer()?.to(`room:${roomId}`).emit('timer:state', {
    roomId,
    timer,
    reason: 'completed',
    serverTime: new Date().toISOString(),
  });
}

export function cancelTimer(roomId: string): void {
  const scheduled = timers.get(roomId);
  if (scheduled) clearTimeout(scheduled);
  timers.delete(roomId);
}

export function cancelAllTimers(): void {
  for (const roomId of timers.keys()) cancelTimer(roomId);
}

async function runCompletion(roomId: string): Promise<void> {
  cancelTimer(roomId);

  const result = await prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, roomId);
    return completeTimerInTransaction(tx, roomId, new Date());
  });

  if (result.status === 'completed') {
    emitCompleted(roomId, result.timer);
    if (isRunning(result.timer)) {
      await scheduleTimer(roomId);
    } else {
      cancelTimer(roomId);
    }
    return;
  }

  if (result.status === 'not_due') {
    await scheduleTimer(roomId);
    return;
  }

  cancelTimer(roomId);
}

export async function scheduleTimer(roomId: string): Promise<void> {
  cancelTimer(roomId);

  const room = await prisma.room.findUnique({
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

  if (!room || room.closedAt || !room.timer) return;

  const timer = toTimerState(room.timer, {
    focusMin: room.focusMin,
    shortBreakMin: room.shortBreakMin,
    longBreakMin: room.longBreakMin,
    cyclesBeforeLong: room.cyclesBeforeLong,
  });

  if (!isRunning(timer)) return;

  const remaining = remainingMs(timer, new Date());

  if (remaining <= 0) {
    await runCompletion(roomId);
    return;
  }

  const delay = Math.min(Math.ceil(remaining), MAX_TIMEOUT_MS);
  const handle = setTimeout(() => {
    if (timers.get(roomId) === handle) timers.delete(roomId);

    void runCompletion(roomId).catch((error: unknown) => {
      logger.error({ err: error, roomId }, 'Timer completion failed');
    });
  }, delay);
  timers.set(roomId, handle);
}

export async function recoverTimers(): Promise<void> {
  cancelAllTimers();

  const runningTimers = await prisma.roomTimer.findMany({
    where: {
      startedAt: { not: null },
      pausedAt: null,
      room: { is: { closedAt: null } },
    },
    select: {
      roomId: true,
      mode: true,
      startedAt: true,
      durationMs: true,
      pausedAt: true,
      accumulatedMs: true,
      cycleCount: true,
      version: true,
      room: {
        select: {
          focusMin: true,
          shortBreakMin: true,
          longBreakMin: true,
          cyclesBeforeLong: true,
        },
      },
    },
  });

  for (const row of runningTimers) {
    const timer = toTimerState(row, {
      focusMin: row.room.focusMin,
      shortBreakMin: row.room.shortBreakMin,
      longBreakMin: row.room.longBreakMin,
      cyclesBeforeLong: row.room.cyclesBeforeLong,
    });

    if (!isRunning(timer)) continue;

    if (remainingMs(timer, new Date()) <= 0) {
      await runCompletion(row.roomId);
    } else {
      await scheduleTimer(row.roomId);
    }
  }
}
