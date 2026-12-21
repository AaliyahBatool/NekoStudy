import { randomBytes } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.js';

import { DEFAULT_SCENE_ID } from '../../constants/auth.js';
import { hashPassword, verifyPassword } from '../../lib/auth.js';
import { prisma } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { createAuthSession } from './session-service.js';

interface SessionMetadata {
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface SignupInput {
  email: string;
  password: string;
  displayName: string;
  timezone: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

const safeUserSelect = {
  id: true,
  email: true,
  displayName: true,
  timezone: true,
  createdAt: true,
} as const;

function invalidCredentials(): AppError {
  return new AppError('INVALID_CREDENTIALS', 401, 'Invalid email or password.');
}

export async function signup(input: SignupInput, metadata: SessionMetadata) {
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);

  let user;

  try {
    user = await prisma.$transaction(async (tx) => {
      const defaultScene = await tx.scene.findUnique({
        where: { id: DEFAULT_SCENE_ID },
        select: { id: true },
      });

      if (!defaultScene) {
        throw new AppError('INTERNAL', 500, 'Default scene is not configured.');
      }

      const createdUser = await tx.user.create({
        data: {
          email,
          passwordHash,
          displayName: input.displayName.trim(),
          timezone: input.timezone,
        },
        select: safeUserSelect,
      });

      await tx.userSettings.create({
        data: {
          userId: createdUser.id,
        },
      });

      const room = await tx.room.create({
        data: {
          ownerId: createdUser.id,
          sceneId: DEFAULT_SCENE_ID,
          name: 'My Cottage',
          inviteCode: randomBytes(18).toString('base64url'),
        },
        select: { id: true },
      });

      await tx.roomMember.create({
        data: {
          roomId: room.id,
          userId: createdUser.id,
        },
      });

      await tx.roomTimer.create({
        data: {
          roomId: room.id,
          mode: 'idle',
          startedAt: null,
          durationMs: null,
          pausedAt: null,
          accumulatedMs: 0,
          cycleCount: 0,
          version: 0,
        },
      });

      return createdUser;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError('EMAIL_TAKEN', 409, 'An account with this email already exists.');
    }

    throw error;
  }

  const session = await createAuthSession(user.id, metadata);

  return {
    user,
    refreshToken: session.refreshToken,
    refreshExpiresAt: session.expiresAt,
  };
}

export async function login(input: LoginInput, metadata: SessionMetadata) {
  const email = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      ...safeUserSelect,
      passwordHash: true,
    },
  });

  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    throw invalidCredentials();
  }

  const session = await createAuthSession(user.id, metadata);

  const { passwordHash: _passwordHash, ...safeUser } = user;

  return {
    user: safeUser,
    refreshToken: session.refreshToken,
    refreshExpiresAt: session.expiresAt,
  };
}
