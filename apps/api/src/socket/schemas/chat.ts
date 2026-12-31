import { z } from 'zod';

export const chatSendSchema = z
  .object({
    roomId: z.string().uuid(),
    text: z.string().trim().min(1).max(500),
  })
  .strict();
