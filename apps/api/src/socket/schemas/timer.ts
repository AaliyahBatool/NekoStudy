import { z } from 'zod';

export const timerActionSchema = z
  .object({
    roomId: z.string().uuid(),
    expectedVersion: z.number().int().nonnegative().safe(),
  })
  .strict();
