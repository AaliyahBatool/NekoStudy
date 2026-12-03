import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import app from '../app.js';
import { DEFAULT_SCENE_ID, REFRESH_TOKEN_COOKIE_NAME } from '../constants/auth.js';
import { hashRefreshToken } from '../lib/auth.js';
import { prisma } from '../lib/db.js';
import { redis } from '../lib/redis.js';

const testEmail = `auth-test-${Date.now()}@example.com`;
const password = 'SecurePassword123!';
const sceneId = DEFAULT_SCENE_ID;

const signupBody = {
  email: testEmail,
  password,
  displayName: 'Test Neighbour',
  timezone: 'Asia/Kolkata',
};

function getCookie(setCookies: string[] | undefined, name: string): string {
  const cookie = setCookies?.find((value) => value.startsWith(`${name}=`));

  if (!cookie) {
    throw new Error(`${name} cookie was not set.`);
  }

  return cookie.split(';')[0].slice(name.length + 1);
}

function getCookieHeader(accessToken: string, refreshToken?: string): string {
  return [
    `access_token=${accessToken}`,
    ...(refreshToken ? [`${REFRESH_TOKEN_COOKIE_NAME}=${refreshToken}`] : []),
  ].join('; ');
}

function getSetCookies(response: request.Response): string[] {
  const header = response.headers['set-cookie'];

  if (Array.isArray(header)) {
    return header;
  }

  if (typeof header === 'string') {
    return [header];
  }

  return [];
}

type JsonObject = Record<string, unknown>;

function asJsonObject(value: unknown, label: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Expected ${label} to be an object.`);
  }

  return value as JsonObject;
}

function getResponseBody(response: request.Response): JsonObject {
  const body: unknown = response.body;
  return asJsonObject(body, 'response body');
}

describe('Authentication API', () => {
  beforeAll(async () => {
    await prisma.scene.upsert({
      where: { id: sceneId },
      create: {
        id: sceneId,
        name: 'Rainy Library',
        category: 'indoor',
        assetKey: 'scenes/rainy-library.mp4',
        thumbnailKey: 'thumbnails/rainy-library.jpg',
        ambientAudioUrl: null,
        licenseNote: 'Test fixture',
      },
      update: {},
    });

    const keys = await redis.keys('nekostudy:auth-rate-limit:*');

    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: {
        email: { startsWith: 'auth-test-' },
      },
      select: { id: true },
    });

    const userIds = users.map((user) => user.id);

    if (userIds.length > 0) {
      // Delete owned cottages before deleting their owners.
      await prisma.room.deleteMany({
        where: { ownerId: { in: userIds } },
      });

      await prisma.user.deleteMany({
        where: { id: { in: userIds } },
      });
    }

    await prisma.scene.deleteMany({
      where: { id: sceneId },
    });
  });

  it('creates a user, settings, default cottage, membership and idle timer', async () => {
    const response = await request(app).post('/api/v1/auth/signup').send(signupBody);

    expect(response.status).toBe(201);

    const signupResponse = getResponseBody(response);
    const user = asJsonObject(signupResponse.user, 'signup user');

    expect(user).toEqual(
      expect.objectContaining({
        email: testEmail,
        displayName: 'Test Neighbour',
        timezone: 'Asia/Kolkata',
      }),
    );
    expect(user.passwordHash).toBeUndefined();

    const cookies = getSetCookies(response);

    expect(cookies.some((cookie) => cookie.startsWith('access_token='))).toBe(true);
    expect(cookies.some((cookie) => cookie.startsWith('refresh_token='))).toBe(true);

    const userId = user.id;

    if (typeof userId !== 'string') {
      throw new Error('Signup response did not contain a user ID.');
    }

    const room = await prisma.room.findFirst({
      where: { ownerId: userId },
      include: { members: true, timer: true },
    });

    expect(room).not.toBeNull();
    expect(room?.name).toBe('My Cottage');
    expect(room?.sceneId).toBe(sceneId);
    expect(room?.members).toHaveLength(1);
    expect(room?.members[0].userId).toBe(userId);

    expect(room?.timer).toEqual(
      expect.objectContaining({
        mode: 'idle',
        startedAt: null,
        durationMs: null,
        accumulatedMs: 0,
        cycleCount: 0,
        version: 0,
      }),
    );

    expect(
      await prisma.userSettings.findUnique({
        where: { userId },
      }),
    ).not.toBeNull();
  });

  it('rejects invalid credentials and allows a valid login', async () => {
    const email = `auth-test-login-${Date.now()}@example.com`;

    await request(app)
      .post('/api/v1/auth/signup')
      .send({ ...signupBody, email });

    const invalid = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'WrongPassword123!',
    });

    expect(invalid.status).toBe(401);
    expect(asJsonObject(getResponseBody(invalid).error, 'login error').code).toBe(
      'INVALID_CREDENTIALS',
    );

    const valid = await request(app).post('/api/v1/auth/login').send({ email, password });

    expect(valid.status).toBe(200);

    const validUser = asJsonObject(getResponseBody(valid).user, 'login user');

    expect(validUser.email).toBe(email);
    expect(validUser.passwordHash).toBeUndefined();
    expect(getSetCookies(valid).length).toBeGreaterThan(0);
  });

  it('rotates refresh tokens and rejects requests without the CSRF header', async () => {
    const email = `auth-test-refresh-${Date.now()}@example.com`;

    const signup = await request(app)
      .post('/api/v1/auth/signup')
      .send({ ...signupBody, email });

    const cookies = getSetCookies(signup);
    const oldRefreshToken = getCookie(cookies, 'refresh_token');
    const accessToken = getCookie(cookies, 'access_token');

    const rejected = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', getCookieHeader(accessToken, oldRefreshToken));

    expect(rejected.status).toBe(403);

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', getCookieHeader(accessToken, oldRefreshToken))
      .set('x-csrf-protection', '1');

    expect(refreshed.status).toBe(204);

    const newRefreshToken = getCookie(getSetCookies(refreshed), 'refresh_token');

    expect(newRefreshToken).not.toBe(oldRefreshToken);

    const oldSession = await prisma.authSession.findUnique({
      where: {
        tokenHash: hashRefreshToken(oldRefreshToken),
      },
    });

    expect(oldSession?.replacedById).not.toBeNull();
  });

  it('revokes the refresh-token family on logout', async () => {
    const email = `auth-test-logout-${Date.now()}@example.com`;

    const signup = await request(app)
      .post('/api/v1/auth/signup')
      .send({ ...signupBody, email });

    const cookies = getSetCookies(signup);
    const refreshToken = getCookie(cookies, 'refresh_token');
    const accessToken = getCookie(cookies, 'access_token');

    const response = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', getCookieHeader(accessToken, refreshToken))
      .set('x-csrf-protection', '1');

    expect(response.status).toBe(204);

    const session = await prisma.authSession.findUnique({
      where: {
        tokenHash: hashRefreshToken(refreshToken),
      },
    });

    expect(session?.revokedAt).not.toBeNull();
  });

  it('returns the authenticated user from GET /api/v1/me', async () => {
    const email = `auth-test-me-${Date.now()}@example.com`;

    const signup = await request(app)
      .post('/api/v1/auth/signup')
      .send({ ...signupBody, email });

    const accessToken = getCookie(getSetCookies(signup), 'access_token');

    const response = await request(app)
      .get('/api/v1/me')
      .set('Cookie', `access_token=${accessToken}`);

    expect(response.status).toBe(200);

    const meBody = getResponseBody(response);
    const meUser = asJsonObject(meBody.user, 'authenticated user');

    expect(meUser.email).toBe(email);
    expect(meBody.ownedRoomCount).toBe(1);
    expect(meUser.passwordHash).toBeUndefined();
  });

  it('rejects unauthenticated requests to GET /api/v1/me', async () => {
    const response = await request(app).get('/api/v1/me');

    expect(response.status).toBe(401);
  });
});
