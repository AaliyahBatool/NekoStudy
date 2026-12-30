import type { SocketAck, TimerActionPayload, TimerState } from '@nekostudy/shared';

import { logger } from '../../lib/logger.js';
import { applyTimerAction } from '../../services/timer/timer-service.js';
import type { TimerAction } from '../../services/timer/timer-service.js';
import { TimerError } from '../../services/timer/timer-service.js';
import type { AppSocket, AppSocketServer } from '../../types/socket.js';
import { timerActionSchema } from '../schemas/timer.js';

type TimerAck = (response: SocketAck<{ timer: TimerState }>) => void;

export function registerTimerHandler(io: AppSocketServer, socket: AppSocket): void {
  const handle = (action: TimerAction, payload: TimerActionPayload, ack: TimerAck): void => {
    const result = timerActionSchema.safeParse(payload);

    if (!result.success) {
      ack({
        ok: false,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Invalid timer action payload',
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

    void (async () => {
      let outcome: Awaited<ReturnType<typeof applyTimerAction>>;

      try {
        outcome = await applyTimerAction(userId, action, result.data);
      } catch (error) {
        try {
          if (error instanceof TimerError) {
            ack({
              ok: false,
              error: {
                code: error.code,
                message: error.message,
              },
            });
            return;
          }

          logger.error(
            { err: error, userId, roomId: result.data.roomId, socketId: socket.id, action },
            'Timer action failed',
          );
          ack({
            ok: false,
            error: {
              code: 'INTERNAL',
              message: 'An unexpected error occurred',
            },
          });
        } catch (ackError) {
          logger.error(
            { err: ackError, userId, roomId: result.data.roomId, socketId: socket.id, action },
            'Timer action error acknowledgement failed',
          );
        }
        return;
      }

      try {
        io.to(`room:${result.data.roomId}`).emit('timer:state', {
          roomId: result.data.roomId,
          timer: outcome.timer,
          reason: outcome.reason,
          serverTime: new Date().toISOString(),
        });
        ack({ ok: true, timer: outcome.timer });
      } catch (error) {
        logger.error(
          { err: error, userId, roomId: result.data.roomId, socketId: socket.id, action },
          'Timer action succeeded but its response could not be sent',
        );
      }
    })();
  };

  socket.on('timer:start', (payload, ack) => {
    if (typeof ack === 'function') handle('start', payload, ack);
  });
  socket.on('timer:pause', (payload, ack) => {
    if (typeof ack === 'function') handle('pause', payload, ack);
  });
  socket.on('timer:resume', (payload, ack) => {
    if (typeof ack === 'function') handle('resume', payload, ack);
  });
  socket.on('timer:reset', (payload, ack) => {
    if (typeof ack === 'function') handle('reset', payload, ack);
  });
  socket.on('timer:skip', (payload, ack) => {
    if (typeof ack === 'function') handle('skip', payload, ack);
  });
}
