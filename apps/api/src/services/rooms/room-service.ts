import { prisma } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { MAX_OWNED_ROOMS } from '@nekostudy/shared';
import { resolveAssetUrl } from '../scenes/scene-service.js';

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
