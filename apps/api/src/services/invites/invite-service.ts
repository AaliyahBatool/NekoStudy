import { prisma } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { resolveAssetUrl } from '../scenes/scene-service.js';
import { acquireRoomLock } from '../rooms/room-lock.js';

export async function acceptInvite(code: string, userId: string): Promise<{ roomId: string }> {
  return prisma.$transaction(async (tx) => {
    const initialRoom = await tx.room.findUnique({
      where: { inviteCode: code },
      select: { id: true },
    });

    if (!initialRoom) {
      throw new AppError('INVITE_INVALID', 410, 'This invite link is invalid.');
    }

    await acquireRoomLock(tx, initialRoom.id);

    const room = await tx.room.findUnique({
      where: { inviteCode: code },
      select: {
        id: true,
        closedAt: true,
        maxMembers: true,
      },
    });

    if (!room) {
      throw new AppError('INVITE_INVALID', 410, 'This invite link is invalid.');
    }

    if (room.closedAt) {
      throw new AppError('ROOM_CLOSED', 409, 'This cottage is closed.');
    }

    const membership = await tx.roomMember.findUnique({
      where: {
        roomId_userId: {
          roomId: room.id,
          userId,
        },
      },
      select: { bannedAt: true },
    });

    if (membership?.bannedAt) {
      throw new AppError('BANNED', 403, 'You have been banned from this cottage.');
    }

    if (membership) {
      return { roomId: room.id };
    }

    const memberCount = await tx.roomMember.count({
      where: {
        roomId: room.id,
        bannedAt: null,
      },
    });

    if (memberCount >= room.maxMembers) {
      throw new AppError('ROOM_FULL', 409, 'This cottage has reached its member limit.');
    }

    await tx.roomMember.create({
      data: {
        roomId: room.id,
        userId,
      },
    });

    return { roomId: room.id };
  });
}

export async function getInvitePreview(code: string) {
  const room = await prisma.room.findUnique({
    where: { inviteCode: code },
    select: {
      id: true,
      name: true,
      closedAt: true,
      maxMembers: true,
      owner: {
        select: { displayName: true },
      },
      scene: {
        select: { thumbnailKey: true },
      },
    },
  });

  if (!room) {
    throw new AppError('INVITE_INVALID', 410, 'This invite link is invalid.');
  }

  const memberCount = await prisma.roomMember.count({
    where: {
      roomId: room.id,
      bannedAt: null,
    },
  });

  const state = room.closedAt ? 'closed' : memberCount >= room.maxMembers ? 'full' : 'valid';

  return {
    state,
    roomName: room.name,
    ownerName: room.owner.displayName,
    sceneThumbnailUrl: resolveAssetUrl(room.scene.thumbnailKey),
    memberCount,
  };
}
