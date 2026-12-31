import { beforeEach, describe, expect, it, vi } from 'vitest';

const { roomFindUniqueMock, userFindManyMock, zrangeMock, hgetallMock, getMock, lrangeMock } =
  vi.hoisted(() => ({
    roomFindUniqueMock: vi.fn(),
    userFindManyMock: vi.fn(),
    zrangeMock: vi.fn(),
    hgetallMock: vi.fn(),
    getMock: vi.fn(),
    lrangeMock: vi.fn(),
  }));

vi.mock('../../lib/db.js', () => ({
  prisma: { room: { findUnique: roomFindUniqueMock }, user: { findMany: userFindManyMock } },
}));
vi.mock('../../lib/redis.js', () => ({
  redis: { zrange: zrangeMock, hgetall: hgetallMock, get: getMock, lrange: lrangeMock },
}));

import { getRoomSnapshot } from './room-snapshot.js';

describe('getRoomSnapshot', () => {
  beforeEach(() => {
    roomFindUniqueMock.mockResolvedValue({
      id: 'room-1',
      name: 'Test Cottage',
      ownerId: 'owner-1',
      sceneId: 'scene-1',
      maxMembers: 50,
      focusMin: 25,
      shortBreakMin: 5,
      longBreakMin: 15,
      cyclesBeforeLong: 4,
      timer: null,
      agendaItems: [],
    });
    userFindManyMock.mockResolvedValue([]);
    zrangeMock.mockResolvedValue([]);
    hgetallMock.mockResolvedValue({});
    getMock.mockResolvedValue(null);
    lrangeMock.mockResolvedValue([
      JSON.stringify({
        id: 'message-1',
        userId: 'user-1',
        displayName: 'Mina',
        text: 'hello',
        createdAt: '2026-12-22T12:00:00.000Z',
      }),
      '{invalid json',
    ]);
  });

  it('includes valid recent chat messages from Redis', async () => {
    const snapshot = await getRoomSnapshot('room-1');

    expect(snapshot.chat).toEqual([
      {
        id: 'message-1',
        userId: 'user-1',
        displayName: 'Mina',
        text: 'hello',
        createdAt: '2026-12-22T12:00:00.000Z',
      },
    ]);
  });
});
