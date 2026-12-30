import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { prisma } from '../../lib/db.js';
import { redis } from '../../lib/redis.js';
import { presenceKeys } from '../presence/keys.js';
import { cancelTimer } from './timer-scheduler.js';
import { applyTimerAction } from './timer-service.js';
import { TimerError } from './timer-service-error.js';

const roomIds = new Set<string>();
const userIds = new Set<string>();
let sceneId: string;

interface Fixture {
  roomId: string;
  ownerId: string;
}

async function createFixture(options: { closed?: boolean } = {}): Promise<Fixture> {
  const user = await prisma.user.create({
    data: {
      email: `timer-${randomUUID()}@example.com`,
      passwordHash: 'timer-test-hash',
      displayName: 'Timer Owner',
      timezone: 'UTC',
    },
    select: { id: true },
  });
  userIds.add(user.id);

  const room = await prisma.room.create({
    data: {
      ownerId: user.id,
      sceneId,
      name: 'Timer Test Cottage',
      inviteCode: randomBytes(18).toString('base64url'),
      closedAt: options.closed ? new Date() : null,
      members: { create: { userId: user.id } },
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

  return { roomId: room.id, ownerId: user.id };
}

async function setPresent(roomId: string, ...userIdsInRoom: string[]): Promise<void> {
  if (userIdsInRoom.length > 0) {
    await redis.zadd(
      presenceKeys.roomUsers(roomId),
      ...userIdsInRoom.flatMap((userId, index) => [String(index + 1), userId]),
    );
  }
}

async function setTimer(
  roomId: string,
  data: {
    mode: string;
    startedAt: Date | null;
    durationMs: number | null;
    pausedAt: Date | null;
    accumulatedMs?: number;
    cycleCount?: number;
    version?: number;
  },
): Promise<void> {
  await prisma.roomTimer.update({
    where: { roomId },
    data: {
      mode: data.mode,
      startedAt: data.startedAt,
      durationMs: data.durationMs,
      pausedAt: data.pausedAt,
      accumulatedMs: data.accumulatedMs ?? 0,
      cycleCount: data.cycleCount ?? 0,
      version: data.version ?? 0,
    },
  });
}

beforeAll(async () => {
  sceneId = randomUUID();
  await prisma.scene.create({
    data: {
      id: sceneId,
      name: 'Timer Test View',
      category: 'indoor',
      assetKey: 'scenes/timer-test.mp4',
      thumbnailKey: 'thumbnails/timer-test.jpg',
      licenseNote: 'Test fixture',
    },
  });
});

afterAll(async () => {
  await prisma.scene.deleteMany({ where: { id: sceneId } });
});

afterEach(async () => {
  for (const roomId of roomIds) cancelTimer(roomId);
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
});

describe('timer service', () => {
  it('rejects a present non-host', async () => {
    const fixture = await createFixture();
    const neighbour = await prisma.user.create({
      data: {
        email: `timer-${randomUUID()}@example.com`,
        passwordHash: 'timer-test-hash',
        displayName: 'Timer Neighbour',
        timezone: 'UTC',
      },
      select: { id: true },
    });
    userIds.add(neighbour.id);
    await setPresent(fixture.roomId, fixture.ownerId, neighbour.id);

    await expect(
      applyTimerAction(neighbour.id, 'start', { roomId: fixture.roomId, expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects a user who is not present', async () => {
    const fixture = await createFixture();

    await expect(
      applyTimerAction(fixture.ownerId, 'start', { roomId: fixture.roomId, expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects a stale timer version', async () => {
    const fixture = await createFixture();
    await setPresent(fixture.roomId, fixture.ownerId);

    await expect(
      applyTimerAction(fixture.ownerId, 'start', { roomId: fixture.roomId, expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: 'STALE_STATE' });
  });

  it('hides a closed cottage from timer actions', async () => {
    const fixture = await createFixture({ closed: true });
    await setPresent(fixture.roomId, fixture.ownerId);

    await expect(
      applyTimerAction(fixture.ownerId, 'start', { roomId: fixture.roomId, expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('completes an overdue focus block before applying the requested action', async () => {
    const fixture = await createFixture();
    const neighbour = await prisma.user.create({
      data: {
        email: `timer-${randomUUID()}@example.com`,
        passwordHash: 'timer-test-hash',
        displayName: 'Timer Neighbour',
        timezone: 'UTC',
      },
      select: { id: true },
    });
    userIds.add(neighbour.id);
    await prisma.roomMember.create({ data: { roomId: fixture.roomId, userId: neighbour.id } });
    await setPresent(fixture.roomId, fixture.ownerId, neighbour.id);
    await setTimer(fixture.roomId, {
      mode: 'focus',
      startedAt: new Date(Date.now() - 26 * 60_000),
      durationMs: 25 * 60_000,
      pausedAt: null,
    });
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    const actionError: unknown = await applyTimerAction(fixture.ownerId, 'pause', {
      roomId: fixture.roomId,
      expectedVersion: 0,
    }).catch((error: unknown) => error);
    expect(actionError).toBeInstanceOf(TimerError);
    if (!(actionError instanceof TimerError))
      throw new Error('Expected an overdue completion error');
    expect(actionError.code).toBe('STALE_STATE');
    expect(actionError.message).toBe('The block just finished. Refresh to get the latest state.');
    expect(actionError.completedTimer).toEqual(
      expect.objectContaining({ mode: 'short_break', pausedAt: null, version: 1 }),
    );
    const timer = await prisma.roomTimer.findUniqueOrThrow({ where: { roomId: fixture.roomId } });

    expect(timer.mode).toBe('short_break');
    expect(timer.pausedAt).toBeNull();
    expect(timer.version).toBe(1);
    const sessions = await prisma.studySession.findMany({
      where: { roomId: fixture.roomId },
      select: { userId: true, focusedSeconds: true },
      orderBy: { userId: 'asc' },
    });
    expect(sessions.map((session) => session.userId).sort()).toEqual(
      [fixture.ownerId, neighbour.id].sort(),
    );
    expect(sessions.every((session) => session.focusedSeconds === 1_500)).toBe(true);
    expect(
      setTimeoutSpy.mock.calls.some(
        (call) => typeof call[1] === 'number' && call[1] >= 299_000 && call[1] <= 300_000,
      ),
    ).toBe(true);
  });

  it.each([
    { action: 'start', mode: 'idle', startedAt: null, durationMs: null, pausedAt: null },
    {
      action: 'pause',
      mode: 'focus',
      startedAt: new Date(Date.now() - 60_000),
      durationMs: 25 * 60_000,
      pausedAt: null,
    },
    {
      action: 'resume',
      mode: 'focus',
      startedAt: new Date(Date.now() - 60_000),
      durationMs: 25 * 60_000,
      pausedAt: new Date(Date.now() - 30_000),
      accumulatedMs: 30_000,
    },
    {
      action: 'reset',
      mode: 'focus',
      startedAt: new Date(Date.now() - 60_000),
      durationMs: 25 * 60_000,
      pausedAt: null,
    },
    {
      action: 'skip',
      mode: 'focus',
      startedAt: new Date(Date.now() - 60_000),
      durationMs: 25 * 60_000,
      pausedAt: null,
    },
  ] as const)('persists a successful $action action', async ({ action, ...timer }) => {
    const fixture = await createFixture();
    await setPresent(fixture.roomId, fixture.ownerId);
    await setTimer(fixture.roomId, timer);

    const result = await applyTimerAction(fixture.ownerId, action, {
      roomId: fixture.roomId,
      expectedVersion: 0,
    });
    const persisted = await prisma.roomTimer.findUniqueOrThrow({
      where: { roomId: fixture.roomId },
    });

    expect(result.timer.version).toBe(1);
    expect(persisted.version).toBe(1);
    expect(result.reason).toMatch(/^(started|paused|resumed|reset|skipped)$/);
  });

  it('allows only one of two concurrent starts with the same version', async () => {
    const fixture = await createFixture();
    await setPresent(fixture.roomId, fixture.ownerId);

    const results = await Promise.allSettled([
      applyTimerAction(fixture.ownerId, 'start', { roomId: fixture.roomId, expectedVersion: 0 }),
      applyTimerAction(fixture.ownerId, 'start', { roomId: fixture.roomId, expectedVersion: 0 }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const failure = results.find((result) => result.status === 'rejected');
    expect(failure?.status).toBe('rejected');
    if (failure?.status === 'rejected') {
      const reason: unknown = failure.reason;
      expect(reason).toBeInstanceOf(TimerError);
      if (reason instanceof TimerError) {
        expect(reason.code).toBe('STALE_STATE');
      }
    }
    expect(
      (await prisma.roomTimer.findUniqueOrThrow({ where: { roomId: fixture.roomId } })).version,
    ).toBe(1);
  });
});
