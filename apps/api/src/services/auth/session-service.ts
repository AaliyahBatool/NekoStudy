import { generateRefreshToken, hashRefreshToken } from '../../lib/auth.js';
import { REFRESH_TOKEN_TTL_MS } from '../../constants/auth.js';
import { prisma } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';

interface SessionMetadata {
  userAgent?: string | null;
  ipAddress?: string | null;
}

interface LockedAuthSession {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  replacedById: string | null;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  userAgent: string | null;
  ipAddress: string | null;
}

interface RotatedSession {
  status: 'rotated';
  userId: string;
  refreshToken: string;
  expiresAt: Date;
}

type RotationOutcome = RotatedSession | { status: 'invalid' } | { status: 'reused' };

function unauthenticated(): AppError {
  return new AppError('UNAUTHENTICATED', 401, 'Invalid or expired session.');
}

function normalizeMetadata(metadata: SessionMetadata) {
  return {
    userAgent: metadata.userAgent?.slice(0, 512) ?? null,
    ipAddress: metadata.ipAddress?.slice(0, 64) ?? null,
  };
}

/**
 * Creates a new device/session family.
 * Only the SHA-256 hash of the refresh token is persisted.
 */
export async function createAuthSession(
  userId: string,
  metadata: SessionMetadata = {},
): Promise<{ refreshToken: string; expiresAt: Date }> {
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await prisma.authSession.create({
    data: {
      userId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt,
      ...normalizeMetadata(metadata),
    },
  });

  return { refreshToken, expiresAt };
}

/**
 * Atomically rotates a refresh token.
 * A transaction-level advisory lock serializes mutations across the
 * entire session family, including operations using different tokens.
 */
export async function rotateRefreshToken(
  refreshToken: string,
  metadata: SessionMetadata = {},
): Promise<{
  userId: string;
  refreshToken: string;
  expiresAt: Date;
}> {
  const tokenHash = hashRefreshToken(refreshToken);

  // familyId is immutable. Resolve it before taking the transaction lock.
  const token = await prisma.authSession.findUnique({
    where: { tokenHash },
    select: { familyId: true },
  });

  if (!token) {
    throw unauthenticated();
  }

  const now = new Date();

  const outcome = await prisma.$transaction<RotationOutcome>(async (tx) => {
    // The lock key is derived from the UUID of this session family.
    // Cast the void result to text for Prisma raw-query deserialization.
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(
        hashtextextended(${token.familyId}::text, 0)
      )::text AS "lock"
    `;

    // Re-read after locking so this transaction sees preceding mutations.
    const sessions = await tx.$queryRaw<LockedAuthSession[]>`
      SELECT
        id,
        user_id AS "userId",
        family_id AS "familyId",
        token_hash AS "tokenHash",
        replaced_by_id AS "replacedById",
        created_at AS "createdAt",
        expires_at AS "expiresAt",
        revoked_at AS "revokedAt",
        last_used_at AS "lastUsedAt",
        user_agent AS "userAgent",
        ip_address AS "ipAddress"
      FROM auth_sessions
      WHERE token_hash = ${tokenHash}
        AND family_id = ${token.familyId}::uuid
      FOR UPDATE
    `;

    const session = sessions[0];

    if (!session) {
      return { status: 'invalid' };
    }

    // A rotated token is a replay, even if another operation has
    // already revoked its family.
    if (session.replacedById !== null) {
      await tx.authSession.updateMany({
        where: {
          familyId: session.familyId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      return { status: 'reused' };
    }

    if (session.revokedAt !== null) {
      return { status: 'invalid' };
    }

    if (session.expiresAt <= now) {
      await tx.authSession.updateMany({
        where: {
          id: session.id,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      return { status: 'invalid' };
    }

    const nextRefreshToken = generateRefreshToken();
    const nextExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

    const replacement = await tx.authSession.create({
      data: {
        userId: session.userId,
        familyId: session.familyId,
        tokenHash: hashRefreshToken(nextRefreshToken),
        expiresAt: nextExpiresAt,
        ...normalizeMetadata(metadata),
      },
    });

    await tx.authSession.update({
      where: { id: session.id },
      data: {
        replacedById: replacement.id,
        lastUsedAt: now,
      },
    });

    return {
      status: 'rotated',
      userId: session.userId,
      refreshToken: nextRefreshToken,
      expiresAt: nextExpiresAt,
    };
  });

  // Throw outside the transaction so replay-triggered revocation commits.
  if (outcome.status !== 'rotated') {
    throw unauthenticated();
  }

  return {
    userId: outcome.userId,
    refreshToken: outcome.refreshToken,
    expiresAt: outcome.expiresAt,
  };
}

/**
 * Revokes the entire device/session family associated with this token.
 * Unknown tokens are intentionally treated as a no-op.
 */
export async function revokeAuthSession(refreshToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(refreshToken);

  const token = await prisma.authSession.findUnique({
    where: { tokenHash },
    select: { familyId: true },
  });

  if (!token) {
    return;
  }

  const now = new Date();

  await prisma.$transaction(async (tx) => {
    // Keep lock ordering consistent with refresh-token rotation.
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(
        hashtextextended(${token.familyId}::text, 0)
      )::text AS "lock"
    `;

    const sessions = await tx.$queryRaw<LockedAuthSession[]>`
      SELECT
        id,
        user_id AS "userId",
        family_id AS "familyId",
        token_hash AS "tokenHash",
        replaced_by_id AS "replacedById",
        created_at AS "createdAt",
        expires_at AS "expiresAt",
        revoked_at AS "revokedAt",
        last_used_at AS "lastUsedAt",
        user_agent AS "userAgent",
        ip_address AS "ipAddress"
      FROM auth_sessions
      WHERE token_hash = ${tokenHash}
        AND family_id = ${token.familyId}::uuid
      FOR UPDATE
    `;

    const session = sessions[0];

    if (!session) {
      return;
    }

    await tx.authSession.updateMany({
      where: {
        familyId: session.familyId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
  });
}
