import type { ChatSendPayload, SocketAck } from '@nekostudy/shared';

import { logger } from '../../lib/logger.js';
import { ChatError } from '../../services/chat/chat-service-error.js';
import { sendChatMessage } from '../../services/chat/chat-service.js';
import type { AppSocket, AppSocketServer } from '../../types/socket.js';
import { chatSendSchema } from '../schemas/chat.js';

type ChatAck = (response: SocketAck) => void;

export function registerChatHandler(io: AppSocketServer, socket: AppSocket): void {
  socket.on('chat:send', (payload: ChatSendPayload, ack: ChatAck) => {
    if (typeof ack !== 'function') return;

    const result = chatSendSchema.safeParse(payload);
    if (!result.success) {
      ack({
        ok: false,
        error: { code: 'INVALID_PAYLOAD', message: 'Invalid chat message payload.' },
      });
      return;
    }

    const userId = socket.data.userId;
    if (!userId) {
      ack({ ok: false, error: { code: 'UNAUTHENTICATED', message: 'Authentication required.' } });
      return;
    }

    void (async () => {
      let message;
      try {
        message = await sendChatMessage(userId, result.data);
      } catch (error) {
        if (error instanceof ChatError) {
          ack({ ok: false, error: { code: error.code, message: error.message } });
          return;
        }

        logger.error(
          { err: error, userId, roomId: result.data.roomId, socketId: socket.id },
          'Chat message failed',
        );
        ack({
          ok: false,
          error: { code: 'INTERNAL', message: 'An unexpected error occurred.' },
        });
        return;
      }

      try {
        io.to(`room:${result.data.roomId}`).emit('chat:message', {
          roomId: result.data.roomId,
          message,
        });
      } catch (error) {
        logger.error(
          { err: error, userId, roomId: result.data.roomId, socketId: socket.id },
          'Stored chat message could not be broadcast',
        );
      }

      try {
        ack({ ok: true });
      } catch (error) {
        logger.error(
          { err: error, userId, roomId: result.data.roomId, socketId: socket.id },
          'Chat message acknowledgement failed',
        );
      }
    })();
  });
}
