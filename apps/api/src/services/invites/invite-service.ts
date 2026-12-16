import { createHash } from 'node:crypto';

import { prisma } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { resolveAssetUrl } from '../scenes/scene-service.js';
import { acquireRoomLock } from '../rooms/room-lock.js';

export async function acceptInvite(token: string, userId: string): Promise<{ roomId: string }> {
  const tokenHash = createHash('sha256').update(token).digest('hex');

  return prisma.$transaction(async (tx) => {
    const inviteRef = await tx.inviteLink.findUnique({
      where: { tokenHash },
      select: { roomId: true },
    });

    if (!inviteRef) {
      throw new AppError('INVITE_INVALID', 410, 'This invite link is invalid.');
    }

    await acquireRoomLock(tx, inviteRef.roomId);

    const invite = await tx.inviteLink.findUnique({
      where: { tokenHash },
      select: {
        expiresAt: true,
        revokedAt: true,
        room: {
          select: {
            id: true,
            closedAt: true,
            maxMembers: true,
          },
        },
      },
    });

    const now = new Date();

    if (!invite || invite.revokedAt || invite.expiresAt <= now || invite.room.closedAt) {
      throw new AppError('INVITE_INVALID', 410, 'This invite link is invalid.');
    }

    const membership = await tx.roomMember.findUnique({
      where: {
        roomId_userId: {
          roomId: invite.room.id,
          userId,
        },
      },
      select: { bannedAt: true },
    });

    if (membership?.bannedAt) {
      throw new AppError('BANNED', 403, 'You have been banned from this cottage.');
    }

    if (membership) {
      return { roomId: invite.room.id };
    }

    const memberCount = await tx.roomMember.count({
      where: {
        roomId: invite.room.id,
        bannedAt: null,
      },
    });

    if (memberCount >= invite.room.maxMembers) {
      throw new AppError('ROOM_FULL', 409, 'This cottage has reached its member limit.');
    }

    await tx.roomMember.create({
      data: {
        roomId: invite.room.id,
        userId,
      },
    });

    return { roomId: invite.room.id };
  });
}

export async function getInvitePreview(token: string) {
  const tokenHash = createHash('sha256').update(token).digest('hex');

  const invite = await prisma.inviteLink.findUnique({
    where: { tokenHash },
    select: {
      expiresAt: true,
      revokedAt: true,
      room: {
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
      },
    },
  });

  if (!invite) {
    throw new AppError('INVITE_INVALID', 410, 'This invite link is invalid.');
  }

  const { room } = invite;
  const memberCount = await prisma.roomMember.count({
    where: {
      roomId: room.id,
      bannedAt: null,
    },
  });
  const now = new Date();

  const state =
    invite.revokedAt || room.closedAt
      ? 'revoked'
      : invite.expiresAt <= now
        ? 'expired'
        : memberCount >= room.maxMembers
          ? 'full'
          : 'valid';

  return {
    state,
    roomName: room.name,
    ownerName: room.owner.displayName,
    sceneThumbnailUrl: resolveAssetUrl(room.scene.thumbnailKey),
    memberCount,
  };
}
