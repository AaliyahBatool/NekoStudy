import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { hashRefreshToken } from '../../lib/auth.js';
import { prisma } from '../../lib/db.js';
import { createAuthSession, revokeAuthSession, rotateRefreshToken } from './session-service.js';

describe('auth session lifecycle', () => {
  let userId: string;

  beforeEach(async () => {
    const user = await prisma.user.create({
      data: {
        email: `session-${randomUUID()}@example.test`,
        passwordHash: 'integration-test-hash',
        displayName: 'Session Test',
        timezone: 'UTC',
      },
    });

    userId = user.id;
  });

  afterEach(async () => {
    if (userId) {
      await prisma.user.deleteMany({
        where: { id: userId },
      });
    }
  });

  it('stores only a hash of the refresh token', async () => {
    const result = await createAuthSession(userId, {
      userAgent: 'Vitest',
      ipAddress: '127.0.0.1',
    });

    const session = await prisma.authSession.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(result.refreshToken) },
    });

    expect(session.userId).toBe(userId);
    expect(session.tokenHash).not.toBe(result.refreshToken);
    expect(session.userAgent).toBe('Vitest');
    expect(session.ipAddress).toBe('127.0.0.1');
    expect(session.revokedAt).toBeNull();
    expect(session.expiresAt.getTime()).toBe(result.expiresAt.getTime());
  });

  it('rotates a valid token and invalidates the previous token', async () => {
    const initial = await createAuthSession(userId);

    const rotated = await rotateRefreshToken(initial.refreshToken, {
      userAgent: 'Updated client',
    });

    expect(rotated.userId).toBe(userId);
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);

    const oldSession = await prisma.authSession.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(initial.refreshToken) },
    });

    const newSession = await prisma.authSession.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(rotated.refreshToken) },
    });

    expect(oldSession.replacedById).toBe(newSession.id);
    expect(oldSession.lastUsedAt).not.toBeNull();
    expect(newSession.familyId).toBe(oldSession.familyId);
    expect(newSession.userAgent).toBe('Updated client');

    await expect(rotateRefreshToken(initial.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      httpStatus: 401,
    });

    const family = await prisma.authSession.findMany({
      where: { familyId: oldSession.familyId },
    });

    expect(family.length).toBe(2);
    expect(family.every((session) => session.revokedAt !== null)).toBe(true);
  });

  it('rejects expired refresh tokens', async () => {
    const initial = await createAuthSession(userId);

    await prisma.authSession.update({
      where: { tokenHash: hashRefreshToken(initial.refreshToken) },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    await expect(rotateRefreshToken(initial.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      httpStatus: 401,
    });

    const session = await prisma.authSession.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(initial.refreshToken) },
    });

    expect(session.revokedAt).not.toBeNull();
  });

  it('revokes every token in a session family on logout', async () => {
    const initial = await createAuthSession(userId);
    const rotated = await rotateRefreshToken(initial.refreshToken);

    await revokeAuthSession(rotated.refreshToken);

    const family = await prisma.authSession.findMany({
      where: { userId },
    });

    expect(family).toHaveLength(2);
    expect(family.every((session) => session.revokedAt !== null)).toBe(true);

    await expect(rotateRefreshToken(rotated.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      httpStatus: 401,
    });
  });

  it('revokes the family when two requests reuse the same token concurrently', async () => {
    const initial = await createAuthSession(userId);

    const results = await Promise.allSettled([
      rotateRefreshToken(initial.refreshToken),
      rotateRefreshToken(initial.refreshToken),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);

    const family = await prisma.authSession.findMany({
      where: { userId },
    });

    expect(family).toHaveLength(2);
    expect(family.every((session) => session.revokedAt !== null)).toBe(true);
  });

  it('does not fail when logging out with an unknown token', async () => {
    await expect(revokeAuthSession('unknown-refresh-token')).resolves.toBeUndefined();
  });

  it('revokes the entire family when an old token is reused during descendant rotation', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const initial = await createAuthSession(userId);
      const current = await rotateRefreshToken(initial.refreshToken);

      const originalSession = await prisma.authSession.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(initial.refreshToken) },
      });

      const results = await Promise.allSettled([
        rotateRefreshToken(initial.refreshToken),
        rotateRefreshToken(current.refreshToken),
      ]);

      expect(results.some((result) => result.status === 'rejected')).toBe(true);

      const family = await prisma.authSession.findMany({
        where: { familyId: originalSession.familyId },
      });

      expect(family.length).toBeGreaterThanOrEqual(2);
      expect(family.length).toBeLessThanOrEqual(3);
      expect(family.every((session) => session.revokedAt !== null)).toBe(true);
    }
  });
});
