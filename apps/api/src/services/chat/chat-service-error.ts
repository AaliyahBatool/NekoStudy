import type { SocketErrorCode } from '@nekostudy/shared';

export class ChatError extends Error {
  constructor(
    public readonly code: SocketErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ChatError';
  }
}
