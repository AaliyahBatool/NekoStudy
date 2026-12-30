import type { TimerState } from '@nekostudy/shared';

import { prisma } from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { getSocketServer } from '../../socket/runtime.js';
import { acquireRoomLock } from '../rooms/room-lock.js';
import { completeTimerInTransaction } from './timer-completion.js';
import { remainingMs } from './timer-machine.js';
import { toTimerState } from './timer-state.js';

const MAX_TIMEOUT_MS = 2_147_483_647;
const RETRY_DELAY_MS = 2_000;
const MAX_COMPLETION_ATTEMPTS = 3;
const timers = new Map<string, NodeJS.Timeout>();
const generations = new Map<string, number>();
let nextGeneration = 0;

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
  generations.delete(roomId);
}

export function cancelAllTimers(): void {
  const roomIds = new Set([...timers.keys(), ...generations.keys()]);
  for (const roomId of roomIds) cancelTimer(roomId);
}

async function runCompletion(roomId: string): Promise<void> {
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
  const generation = ++nextGeneration;
  generations.set(roomId, generation);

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
    await runCompletionWithRetries(roomId, generation);
    return;
  }

  const delay = Math.min(Math.ceil(remaining), MAX_TIMEOUT_MS);
  const handle = setTimeout(() => {
    if (timers.get(roomId) === handle) timers.delete(roomId);
    void runCompletionWithRetries(roomId, generation);
  }, delay);
  timers.set(roomId, handle);
}

async function runCompletionWithRetries(
  roomId: string,
  generation: number,
  attempt = 1,
): Promise<void> {
  if (generations.get(roomId) !== generation) return;

  try {
    await runCompletion(roomId);
  } catch (error) {
    if (generations.get(roomId) !== generation) return;

    if (attempt >= MAX_COMPLETION_ATTEMPTS) {
      logger.error({ err: error, roomId, attempt }, 'Timer completion failed after retries');
      generations.delete(roomId);
      return;
    }

    const handle = setTimeout(() => {
      if (timers.get(roomId) !== handle || generations.get(roomId) !== generation) return;
      timers.delete(roomId);
      void runCompletionWithRetries(roomId, generation, attempt + 1);
    }, RETRY_DELAY_MS);
    timers.set(roomId, handle);
  }
}

export async function recoverTimers(): Promise<void> {
  try {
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
      try {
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
      } catch (error) {
        logger.error({ err: error, roomId: row.roomId }, 'Timer recovery failed for room');
      }
    }
  } catch (error) {
    logger.error({ err: error }, 'Timer recovery failed');
  }
}
