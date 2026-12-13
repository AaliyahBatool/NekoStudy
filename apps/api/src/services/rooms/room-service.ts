import { prisma } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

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

    if (ownedCount >= 5) {
      throw new AppError('CONFLICT', 409, 'You can own up to five cottages.');
    }

    return tx.room.create({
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
  });
}

export async function listRooms(userId: string) {
  return prisma.room.findMany({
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
}

export async function getRoom(roomId: string, userId: string) {
  return prisma.room.findFirst({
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
}
