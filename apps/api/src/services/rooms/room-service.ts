import { prisma } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { MAX_OWNED_ROOMS } from '@nekostudy/shared';
import { resolveAssetUrl } from '../scenes/scene-service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { acquireRoomLock } from './room-lock.js';
import { clearRoomPresence, leaveSpecificRoomPresence } from '../presence/room-presence.js';
import { getSocketServer } from '../../socket/runtime.js';
import { withUserLock } from '../presence/user-lock.js';
import { createHash, randomBytes } from 'node:crypto';

import { env } from '../../config/env.js';

export type RoomSettingsUpdate = {
  name?: string;
  focusMin?: number;
  shortBreakMin?: number;
  longBreakMin?: number;
  cyclesBeforeLong?: number;
};

async function assertCanManageRoom(
  tx: Prisma.TransactionClient,
  roomId: string,
  userId: string,
): Promise<void> {
  const room = await tx.room.findUnique({
    where: { id: roomId },
    select: {
      ownerId: true,
      members: {
        where: { userId },
        select: { bannedAt: true },
      },
    },
  });

  if (!room) {
    throw new AppError('NOT_FOUND', 404, 'Cottage not found.');
  }

  if (room.ownerId === userId) return;

  const membership = room.members[0];

  if (!membership || membership.bannedAt) {
    throw new AppError('NOT_FOUND', 404, 'Cottage not found.');
  }

  throw new AppError('FORBIDDEN', 403, 'Only the owner can manage this cottage.');
}

type RoomLifecycleEvent = 'room:closed' | 'room:deleted';

function evictRoomSockets(roomId: string, userIds: string[], event: RoomLifecycleEvent): void {
  const io = getSocketServer();
  if (!io) return;

  const roomChannel = `room:${roomId}`;

  io.to(roomChannel).emit(event, { roomId });

  for (const userId of userIds) {
    io.to(`user:${userId}`).emit('room:left', { roomId });
  }

  io.in(roomChannel).socketsLeave(roomChannel);
}

function notifyPresenceLeft(
  roomId: string,
  userId: string,
  hostChange: { hostId: string | null } | null,
): void {
  const io = getSocketServer();
  if (!io) return;

  const roomChannel = `room:${roomId}`;
  const userRoom = `user:${userId}`;

  io.to(roomChannel).except(userRoom).emit('presence:left', { userId });

  if (hostChange) {
    io.to(roomChannel).except(userRoom).emit('host:changed', {
      roomId,
      hostId: hostChange.hostId,
    });
  }
}

function evictUserFromRoom(roomId: string, userId: string): void {
  const io = getSocketServer();
  if (!io) return;

  const userRoom = `user:${userId}`;
  const roomChannel = `room:${roomId}`;

  io.to(userRoom).emit('room:left', { roomId });
  io.in(userRoom).socketsLeave(roomChannel);
}

const roomSummarySelect = {
  id: true,
  name: true,
  ownerId: true,
  sceneId: true,
  maxMembers: true,
  focusMin: true,
  shortBreakMin: true,
  longBreakMin: true,
  cyclesBeforeLong: true,
  createdAt: true,
  closedAt: true,
  scene: {
    select: {
      id: true,
      name: true,
      category: true,
      assetKey: true,
      thumbnailKey: true,
      ambientAudioUrl: true,
      licenseNote: true,
    },
  },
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
  _count: {
    select: {
      members: true,
    },
  },
} as const;

function withSceneUrls<T extends { scene: { assetKey: string; thumbnailKey: string } }>(room: T) {
  const { assetKey, thumbnailKey, ...scene } = room.scene;

  return {
    ...room,
    scene: {
      ...scene,
      assetUrl: resolveAssetUrl(assetKey),
      thumbnailUrl: resolveAssetUrl(thumbnailKey),
    },
  };
}

export async function createRoom(ownerId: string, name: string, sceneId: string) {
  return prisma.$transaction(async (tx) => {
    const scene = await tx.scene.findUnique({
      where: { id: sceneId },
      select: { id: true },
    });

    if (!scene) {
      throw new AppError('NOT_FOUND', 404, 'Scene not found.');
    }

    // Serialize cottage creation for this owner across all API processes.
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(
        hashtextextended('nekostudy:room-owner:' || ${ownerId}::text, 0)
      )::text AS "lock"
    `;

    const ownedCount = await tx.room.count({
      where: { ownerId },
    });

    if (ownedCount >= MAX_OWNED_ROOMS) {
      throw new AppError('ROOM_LIMIT', 409, 'You can own up to five cottages.');
    }

    const room = await tx.room.create({
      data: {
        ownerId,
        name,
        sceneId,
        members: {
          create: { userId: ownerId },
        },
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
      select: roomSummarySelect,
    });

    return withSceneUrls(room);
  });
}

export async function listRooms(userId: string) {
  const rooms = await prisma.room.findMany({
    where: {
      OR: [
        { ownerId: userId },
        {
          closedAt: null,
          members: {
            some: {
              userId,
              bannedAt: null,
            },
          },
        },
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    select: roomSummarySelect,
  });

  return rooms.map(withSceneUrls);
}

export async function getRoom(roomId: string, userId: string) {
  const room = await prisma.room.findFirst({
    where: {
      id: roomId,
      OR: [
        { ownerId: userId },
        {
          closedAt: null,
          members: {
            some: {
              userId,
              bannedAt: null,
            },
          },
        },
      ],
    },
    select: roomSummarySelect,
  });

  return room ? withSceneUrls(room) : null;
}

export async function updateRoomSettings(
  roomId: string,
  userId: string,
  updates: RoomSettingsUpdate,
) {
  if (Object.keys(updates).length === 0) {
    throw new AppError('VALIDATION_ERROR', 422, 'At least one setting must be provided.');
  }

  return prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, roomId);
    await assertCanManageRoom(tx, roomId, userId);

    const room = await tx.room.update({
      where: { id: roomId },
      data: updates,
      select: roomSummarySelect,
    });

    return withSceneUrls(room);
  });
}

export async function closeRoom(roomId: string, userId: string) {
  const room = await prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, roomId);
    await assertCanManageRoom(tx, roomId, userId);

    const currentRoom = await tx.room.findUnique({
      where: { id: roomId },
      select: { ownerId: true, closedAt: true },
    });

    if (!currentRoom) {
      throw new AppError('NOT_FOUND', 404, 'Cottage not found.');
    }

    const closedAt = currentRoom.closedAt ?? new Date();

    if (!currentRoom.closedAt) {
      await tx.inviteLink.updateMany({
        where: { roomId, revokedAt: null },
        data: { revokedAt: closedAt },
      });

      await tx.roomTimer.updateMany({
        where: { roomId },
        data: {
          mode: 'idle',
          startedAt: null,
          durationMs: null,
          pausedAt: null,
          accumulatedMs: 0,
          version: { increment: 1 },
        },
      });
    }

    const updatedRoom = await tx.room.update({
      where: { id: roomId },
      data: { closedAt },
      select: roomSummarySelect,
    });

    return withSceneUrls(updatedRoom);
  });

  const affectedUserIds = await clearRoomPresence(roomId);
  evictRoomSockets(roomId, affectedUserIds, 'room:closed');
  return room;
}

export async function deleteRoom(roomId: string, userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, roomId);
    await assertCanManageRoom(tx, roomId, userId);
    await tx.room.delete({ where: { id: roomId } });
  });

  const affectedUserIds = await clearRoomPresence(roomId);
  evictRoomSockets(roomId, affectedUserIds, 'room:deleted');
}

export async function leaveRoom(roomId: string, userId: string): Promise<void> {
  await withUserLock(userId, async () => {
    await prisma.$transaction(async (tx) => {
      await acquireRoomLock(tx, roomId);

      const room = await tx.room.findUnique({
        where: { id: roomId },
        select: {
          ownerId: true,
          members: {
            where: { userId },
            select: { bannedAt: true },
          },
        },
      });

      if (!room) {
        throw new AppError('NOT_FOUND', 404, 'Cottage not found.');
      }

      if (room.ownerId === userId) {
        throw new AppError('CONFLICT', 409, 'The owner cannot leave their own cottage.');
      }

      const membership = room.members[0];
      if (!membership || membership.bannedAt) {
        throw new AppError('NOT_FOUND', 404, 'Cottage not found.');
      }

      await tx.roomMember.delete({
        where: { roomId_userId: { roomId, userId } },
      });
    });

    const presence = await leaveSpecificRoomPresence(roomId, userId);

    if (presence.status === 'left') {
      notifyPresenceLeft(roomId, userId, presence.hostChange);
    }

    evictUserFromRoom(roomId, userId);
  });
}

export async function createRoomInvite(roomId: string, userId: string, expiresInDays: number) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, roomId);
    await assertCanManageRoom(tx, roomId, userId);

    await tx.inviteLink.updateMany({
      where: { roomId, revokedAt: null },
      data: { revokedAt: now },
    });

    await tx.room.update({
      where: { id: roomId },
      data: { closedAt: null },
    });

    await tx.inviteLink.create({
      data: { roomId, tokenHash, expiresAt, createdAt: now },
    });
  });

  return {
    url: new URL(`/invite/${token}`, env.CLIENT_ORIGIN).toString(),
    expiresAt: expiresAt.toISOString(),
  };
}

export async function getActiveRoomInvite(roomId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, roomId);
    await assertCanManageRoom(tx, roomId, userId);

    const invite = await tx.inviteLink.findFirst({
      where: {
        roomId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        createdAt: true,
        expiresAt: true,
      },
    });

    if (!invite) {
      throw new AppError('NOT_FOUND', 404, 'No active invite exists for this cottage.');
    }

    return invite;
  });
}

export async function revokeActiveRoomInvite(roomId: string, userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await acquireRoomLock(tx, roomId);
    await assertCanManageRoom(tx, roomId, userId);

    await tx.inviteLink.updateMany({
      where: {
        roomId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date() },
    });
  });
}
