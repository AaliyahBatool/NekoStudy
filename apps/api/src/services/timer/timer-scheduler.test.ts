import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { prisma } from '../../lib/db.js';
import { logger } from '../../lib/logger.js';
import { redis } from '../../lib/redis.js';
import { closeRoom } from '../rooms/room-service.js';
import { presenceKeys } from '../presence/keys.js';
import { applyTimerAction } from './timer-service.js';
import { cancelAllTimers, recoverTimers, scheduleTimer } from './timer-scheduler.js';

const sceneId = randomUUID();
const roomIds = new Set<string>();
const userIds = new Set<string>();
const baseTime = new Date('2026-12-22T12:00:00.000Z');

interface Fixture {
  roomId: string;
  ownerId: string;
}

async function createFixture(): Promise<Fixture> {
  const owner = await prisma.user.create({
    data: {
      email: `scheduler-${randomUUID()}@example.com`,
      passwordHash: 'timer-test-hash',
      displayName: 'Scheduler Owner',
      timezone: 'UTC',
    },
    select: { id: true },
  });
  userIds.add(owner.id);

  const room = await prisma.room.create({
    data: {
      ownerId: owner.id,
      sceneId,
      name: 'Scheduler Test Cottage',
      inviteCode: randomBytes(18).toString('base64url'),
      members: { create: { userId: owner.id } },
      timer: {
        create: {
          mode: 'idle',
          startedAt: null,
          durationMs: null,
          pausedAt: null,
          accumulatedMs: 0,
          cycleCount: 0,
          version: 0,
        },
      },
    },
    select: { id: true },
  });
  roomIds.add(room.id);

  return { roomId: room.id, ownerId: owner.id };
}

async function setFocusTimer(roomId: string, startedAt: Date, durationMs: number): Promise<void> {
  await prisma.roomTimer.update({
    where: { roomId },
    data: {
      mode: 'focus',
      startedAt,
      durationMs,
      pausedAt: null,
      accumulatedMs: 0,
      cycleCount: 0,
      version: 0,
    },
  });
}

async function setPresent(roomId: string, ...presentUserIds: string[]): Promise<void> {
  if (presentUserIds.length > 0) {
    await redis.zadd(
      presenceKeys.roomUsers(roomId),
      ...presentUserIds.flatMap((userId, index) => [String(index + 1), userId]),
    );
  }
}

async function waitForTimer(
  roomId: string,
  predicate: (timer: { mode: string; version: number }) => boolean,
): Promise<{ mode: string; version: number }> {
  let timer = await prisma.roomTimer.findUniqueOrThrow({
    where: { roomId },
    select: { mode: true, version: true },
  });

  for (let attempt = 0; attempt < 50 && !predicate(timer); attempt++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    timer = await prisma.roomTimer.findUniqueOrThrow({
      where: { roomId },
      select: { mode: true, version: true },
    });
  }

  return timer;
}

function useFakeClock(): void {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(baseTime);
}

beforeAll(async () => {
  await prisma.scene.create({
    data: {
      id: sceneId,
      name: 'Scheduler Test View',
      category: 'indoor',
      assetKey: 'scenes/scheduler-test.mp4',
      thumbnailKey: 'thumbnails/scheduler-test.jpg',
      licenseNote: 'Test fixture',
    },
  });
});

afterEach(async () => {
  cancelAllTimers();
  vi.useRealTimers();

  if (userIds.size > 0) {
    await prisma.studySession.deleteMany({ where: { userId: { in: [...userIds] } } });
  }
  if (roomIds.size > 0) {
    await redis.del(...[...roomIds].map((roomId) => presenceKeys.roomUsers(roomId)));
    await prisma.room.deleteMany({ where: { id: { in: [...roomIds] } } });
  }
  if (userIds.size > 0) {
    await prisma.user.deleteMany({ where: { id: { in: [...userIds] } } });
  }
  roomIds.clear();
  userIds.clear();
  vi.restoreAllMocks();
});

afterAll(async () => {
  cancelAllTimers();
  await prisma.scene.deleteMany({ where: { id: sceneId } });
});

describe('timer scheduler', () => {
  it('fires completion when a scheduled block reaches its duration', async () => {
    const fixture = await createFixture();
    useFakeClock();
    await setFocusTimer(fixture.roomId, baseTime, 1_000);
    await setPresent(fixture.roomId, fixture.ownerId);

    await scheduleTimer(fixture.roomId);

    await vi.advanceTimersByTimeAsync(1_000);

    const timer = await waitForTimer(fixture.roomId, (value) => value.version === 1);
    expect(timer.mode).toBe('short_break');
    expect(timer.version).toBe(1);
  });

  it('does not write sessions for users who are not present', async () => {
    const fixture = await createFixture();
    const neighbour = await prisma.user.create({
      data: {
        email: `scheduler-${randomUUID()}@example.com`,
        passwordHash: 'timer-test-hash',
        displayName: 'Present Neighbour',
        timezone: 'UTC',
      },
      select: { id: true },
    });
    const absentUser = await prisma.user.create({
      data: {
        email: `scheduler-${randomUUID()}@example.com`,
        passwordHash: 'timer-test-hash',
        displayName: 'Absent Neighbour',
        timezone: 'UTC',
      },
      select: { id: true },
    });
    userIds.add(neighbour.id);
    userIds.add(absentUser.id);
    await prisma.roomMember.createMany({
      data: [neighbour.id, absentUser.id].map((userId) => ({ roomId: fixture.roomId, userId })),
    });
    useFakeClock();
    await setFocusTimer(fixture.roomId, new Date(baseTime.getTime() - 2_000), 1_000);
    await setPresent(fixture.roomId, fixture.ownerId, neighbour.id);

    await scheduleTimer(fixture.roomId);

    const sessions = await prisma.studySession.findMany({
      where: { roomId: fixture.roomId },
      select: { userId: true, focusedSeconds: true },
      orderBy: { userId: 'asc' },
    });
    expect(sessions.map((session) => session.userId).sort()).toEqual(
      [fixture.ownerId, neighbour.id].sort(),
    );
    expect(sessions.every((session) => session.focusedSeconds === 1)).toBe(true);
  });

  it('completes an overdue timer only once when completion is requested again', async () => {
    const fixture = await createFixture();
    useFakeClock();
    await setFocusTimer(fixture.roomId, new Date(baseTime.getTime() - 2_000), 1_000);
    await setPresent(fixture.roomId, fixture.ownerId);

    await scheduleTimer(fixture.roomId);
    await scheduleTimer(fixture.roomId);

    expect(
      await prisma.studySession.count({
        where: { roomId: fixture.roomId, userId: fixture.ownerId },
      }),
    ).toBe(1);
    expect(
      (await prisma.roomTimer.findUniqueOrThrow({ where: { roomId: fixture.roomId } })).version,
    ).toBe(1);
  });

  it('retries a failed completion after two seconds and completes only once', async () => {
    const fixture = await createFixture();
    useFakeClock();
    await setFocusTimer(fixture.roomId, baseTime, 1_000);
    await redis.set(presenceKeys.roomUsers(fixture.roomId), 'temporary-wrong-type');

    await scheduleTimer(fixture.roomId);
    await vi.advanceTimersByTimeAsync(1_000);
    await redis.del(presenceKeys.roomUsers(fixture.roomId));
    await setPresent(fixture.roomId, fixture.ownerId);
    await vi.advanceTimersByTimeAsync(2_000);

    const timer = await waitForTimer(fixture.roomId, (value) => value.version === 1);
    expect(timer.mode).toBe('short_break');
    expect(timer.version).toBe(1);
    expect(
      await prisma.studySession.count({
        where: { roomId: fixture.roomId, userId: fixture.ownerId },
      }),
    ).toBe(1);
  });

  it('cancels the scheduled callback when the host pauses', async () => {
    const fixture = await createFixture();
    useFakeClock();
    await setFocusTimer(fixture.roomId, baseTime, 5_000);
    await setPresent(fixture.roomId, fixture.ownerId);
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    await scheduleTimer(fixture.roomId);

    await applyTimerAction(fixture.ownerId, 'pause', {
      roomId: fixture.roomId,
      expectedVersion: 0,
    });

    expect(clearTimeoutSpy).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(
      (await prisma.roomTimer.findUniqueOrThrow({ where: { roomId: fixture.roomId } })).mode,
    ).toBe('focus');
  });

  it('recovers overdue timers immediately and schedules timers that are still running', async () => {
    const overdue = await createFixture();
    const running = await createFixture();
    useFakeClock();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    await setFocusTimer(overdue.roomId, new Date(baseTime.getTime() - 2_000), 1_000);
    await setFocusTimer(running.roomId, baseTime, 5_000);

    await recoverTimers();

    const overdueTimer = await prisma.roomTimer.findUniqueOrThrow({
      where: { roomId: overdue.roomId },
    });
    expect(overdueTimer.mode).toBe('short_break');
    expect(
      (await prisma.roomTimer.findUniqueOrThrow({ where: { roomId: running.roomId } })).mode,
    ).toBe('focus');
    expect(setTimeoutSpy.mock.calls.some((call) => call[1] === 5_000)).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await waitForTimer(running.roomId, (timer) => timer.version === 1)).version).toBe(1);
  });

  it('continues recovering other rooms when one overdue completion fails', async () => {
    const failing = await createFixture();
    const recoverable = await createFixture();
    useFakeClock();
    await setFocusTimer(failing.roomId, new Date(baseTime.getTime() - 2_000), 1_000);
    await setFocusTimer(recoverable.roomId, new Date(baseTime.getTime() - 2_000), 1_000);
    await redis.set(presenceKeys.roomUsers(failing.roomId), 'temporary-wrong-type');
    await setPresent(recoverable.roomId, recoverable.ownerId);
    const errorSpy = vi.spyOn(logger, 'error');

    await recoverTimers();

    const failedTimer = await prisma.roomTimer.findUniqueOrThrow({
      where: { roomId: failing.roomId },
    });
    const recoveredTimer = await prisma.roomTimer.findUniqueOrThrow({
      where: { roomId: recoverable.roomId },
    });
    expect(failedTimer.mode).toBe('focus');
    expect(failedTimer.version).toBe(0);
    expect(recoveredTimer.mode).toBe('short_break');
    expect(recoveredTimer.version).toBe(1);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: failing.roomId }),
      'Timer recovery failed for room',
    );
  });

  it('cancels a scheduled callback when the cottage closes', async () => {
    const fixture = await createFixture();
    useFakeClock();
    await setFocusTimer(fixture.roomId, baseTime, 5_000);
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    await scheduleTimer(fixture.roomId);

    await closeRoom(fixture.roomId, fixture.ownerId);

    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(
      (await prisma.roomTimer.findUniqueOrThrow({ where: { roomId: fixture.roomId } })).mode,
    ).toBe('idle');
  });

  it('a skipped focus block does not write a study session', async () => {
    const fixture = await createFixture();
    useFakeClock();
    await setFocusTimer(fixture.roomId, baseTime, 5_000);
    await setPresent(fixture.roomId, fixture.ownerId);

    await applyTimerAction(fixture.ownerId, 'skip', { roomId: fixture.roomId, expectedVersion: 0 });

    expect(await prisma.studySession.count({ where: { roomId: fixture.roomId } })).toBe(0);
  });
});
