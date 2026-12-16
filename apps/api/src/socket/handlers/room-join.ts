import type { AppSocket, AppSocketServer } from '../../types/socket.js';

import { logger } from '../../lib/logger.js';
import { getRoomSnapshot } from '../../services/rooms/room-snapshot.js';
import { getRoomJoinContext, RoomJoinError } from '../../services/rooms/room-join.js';
import { joinRoomPresence } from '../../services/presence/room-presence.js';
import { roomJoinSchema } from '../schemas/room-join.js';
import { withUserLock } from '../../services/presence/user-lock.js';
import { prisma } from '../../lib/db.js';
import { acquireRoomLock } from '../../services/rooms/room-lock.js';

export function registerRoomJoinHandler(io: AppSocketServer, socket: AppSocket): void {
  socket.on('room:join', (payload, ack) => {
    if (typeof ack !== 'function') return;

    void (async () => {
      const result = roomJoinSchema.safeParse(payload);

      if (!result.success) {
        ack({
          ok: false,
          error: {
            code: 'INVALID_PAYLOAD',
            message: 'Invalid room join payload',
          },
        });
        return;
      }

      const userId = socket.data.userId;

      if (!userId) {
        ack({
          ok: false,
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Authentication required',
          },
        });
        return;
      }

      try {
        await withUserLock(userId, async () => {
          await prisma.$transaction(async (tx) => {
            await acquireRoomLock(tx, result.data.roomId);

            const context = await getRoomJoinContext(tx, result.data.roomId, userId);

            const presence = await joinRoomPresence({
              roomId: context.room.id,
              userId,
              ownerId: context.room.ownerId,
              maxMembers: context.room.maxMembers,
            });

            if (presence.status === 'room_full') {
              ack({
                ok: false,
                error: {
                  code: 'ROOM_FULL',
                  message: 'This room has reached its member limit',
                },
              });
              return;
            }

            if (presence.status === 'not_connected') {
              ack({
                ok: false,
                error: {
                  code: 'UNAUTHENTICATED',
                  message: 'Socket presence is not registered',
                },
              });
              return;
            }

            const userRoom = `user:${userId}`;
            const targetRoom = `room:${context.room.id}`;

            // Move every tab belonging to this user when necessary.
            if (presence.status === 'joined' && presence.previousRoomId) {
              io.in(userRoom).socketsLeave(`room:${presence.previousRoomId}`);
            }

            // Also handles a newly connected tab joining an existing room.
            io.in(userRoom).socketsJoin(targetRoom);

            // Notify the previous room when this user moved.
            if (presence.status === 'joined' && presence.previousRoomId) {
              io.to(`room:${presence.previousRoomId}`).emit('presence:left', {
                userId,
              });
            }

            // Notify the target room only for a genuine new presence entry.
            if (presence.status === 'joined') {
              io.to(targetRoom).except(userRoom).emit('presence:joined', {
                userId,
                displayName: context.displayName,
                status: 'focusing',
                joinedAt: presence.joinedAt.toISOString(),
              });
            }

            // Broadcast each host transition exactly once,
            // after all of the user's sockets have moved.
            for (const change of presence.hostChanges) {
              io.to(`room:${change.roomId}`).emit('host:changed', {
                roomId: change.roomId,
                hostId: change.hostId,
              });
            }

            // Build the authoritative room state.
            const snapshot = await getRoomSnapshot(context.room.id);

            // Update all tabs belonging to this user.
            io.to(userRoom).emit('room:snapshot', snapshot);

            // Return the snapshot to the requesting tab.
            ack({
              ok: true,
              snapshot,
            });
          });
        });
      } catch (error) {
        if (error instanceof RoomJoinError) {
          ack({
            ok: false,
            error: {
              code: error.code,
              message: error.message,
            },
          });
          return;
        }

        logger.error({ err: error, userId, socketId: socket.id }, 'Room join failed');

        ack({
          ok: false,
          error: {
            code: 'INTERNAL',
            message: 'An unexpected error occurred',
          },
        });
      }
    })();
  });
}
