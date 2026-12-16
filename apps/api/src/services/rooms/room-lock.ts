import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Acquire a transaction-scoped lock for a cottage.
 *
 * Every operation that changes cottage lifecycle state or validates
 * access before joining must use this same lock.
 */
export async function acquireRoomLock(tx: Prisma.TransactionClient, roomId: string): Promise<void> {
  await tx.$queryRaw`
  SELECT pg_advisory_xact_lock(
    hashtextextended('nekostudy:room:' || ${roomId}::text, 0)
  )::text AS "lock"
`;
}
