import type { SocketErrorCode } from '@nekostudy/shared';

import type { TimerState } from '@nekostudy/shared';

export class TimerError extends Error {
  constructor(
    public readonly code: SocketErrorCode,
    message: string,
    public readonly completedTimer?: TimerState,
  ) {
    super(message);
    this.name = 'TimerError';
  }
}
