import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import app from '../app.js';
import { DEFAULT_SCENE_ID } from '../constants/auth.js';
import { prisma } from '../lib/db.js';
import { redis } from '../lib/redis.js';

type SignupResponse = {
  user: {
    id: string;
  };
};

type RoomSummary = {
  id: string;
  isOwner: boolean;
  memberCount: number;
  scene: {
    id: string;
    name: string;
    category: string;
    assetUrl: string;
    thumbnailUrl: string;
    ambientAudioUrl: string | null;
    licenseNote: string | null;
  };
};

type ApiErrorResponse = {
  error: {
    code: string;
    message: string;
  };
};

type RoomsListResponse = {
  rooms: RoomSummary[];
};

type RoomResponse = {
  room: RoomSummary;
};

const testEmail = `cottage-race-${Date.now()}@example.com`;

const signupRateLimitKey = `nekostudy:auth-rate-limit:${createHash('sha256')
  .update('signup:127.0.0.1')
  .digest('hex')}`;

let userId: string;
let accessToken: string;
let secondUserId: string;
let secondUserRoomId: string;
let closedRoomId: string;
let bannedRoomId: string;
let privateRoomId: string;

describe('Cottage creation concurrency', () => {
  beforeAll(async () => {
    await redis.del(signupRateLimitKey);

    await prisma.scene.upsert({
      where: { id: DEFAULT_SCENE_ID },
      create: {
        id: DEFAULT_SCENE_ID,
        name: 'Rainy Library',
        category: 'indoor',
        assetKey: 'scenes/rainy-library.mp4',
        thumbnailKey: 'thumbnails/rainy-library.jpg',
        ambientAudioUrl: null,
        licenseNote: 'Test fixture',
      },
      update: {},
    });

    const signup = await request(app).post('/api/v1/auth/signup').send({
      email: testEmail,
      password: 'SecurePassword123!',
      displayName: 'Cottage Race Tester',
      timezone: 'Asia/Kolkata',
    });

    expect(signup.status).toBe(201);

    const signupBody = signup.body as SignupResponse;
    userId = signupBody.user.id;

    const rawSetCookie: unknown = signup.headers['set-cookie'];

    const cookieList: string[] =
      typeof rawSetCookie === 'string'
        ? [rawSetCookie]
        : Array.isArray(rawSetCookie)
          ? rawSetCookie.filter((cookie: unknown): cookie is string => typeof cookie === 'string')
          : [];

    const accessCookie = cookieList.find((cookie) => cookie.startsWith('access_token='));

    if (!accessCookie) {
      throw new Error('Signup response did not include an access token');
    }

    const accessTokenValue = accessCookie.split(';', 1)[0];

    if (!accessTokenValue) {
      throw new Error('Signup response contained an invalid access token cookie');
    }

    accessToken = accessTokenValue;

    // The signup-created cottage is the first owned cottage.
    // Create three more so the owner has four before the race test.
    for (let index = 2; index <= 4; index += 1) {
      await prisma.room.create({
        data: {
          ownerId: userId,
          sceneId: DEFAULT_SCENE_ID,
          name: `Existing Cottage ${index}`,
          members: {
            create: { userId },
          },
          timer: {
            create: {
              mode: 'idle',
              startedAt: null,
              durationMs: null,
              pausedAt: null,
              accumulatedMs: 0,
              cycleCount: 0,
              version: 0,
            },
          },
        },
      });
    }

    expect(await prisma.room.count({ where: { ownerId: userId } })).toBe(4);

    const secondSignup = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        email: `cottage-owner-${Date.now()}@example.com`,
        password: 'SecurePassword123!',
        displayName: 'Second Cottage Owner',
        timezone: 'Asia/Kolkata',
      });

    expect(secondSignup.status).toBe(201);

    const secondSignupBody = secondSignup.body as SignupResponse;
    secondUserId = secondSignupBody.user.id;

    const secondDefaultRoom = await prisma.room.findFirst({
      where: { ownerId: secondUserId },
      select: { id: true },
    });

    if (!secondDefaultRoom) {
      throw new Error('Second user default cottage was not created.');
    }

    secondUserRoomId = secondDefaultRoom.id;

    // First user joins the second user's cottage.
    await prisma.roomMember.create({
      data: {
        roomId: secondUserRoomId,
        userId,
      },
    });

    // A closed cottage with an otherwise valid membership.
    const closedRoom = await prisma.room.create({
      data: {
        ownerId: secondUserId,
        sceneId: DEFAULT_SCENE_ID,
        name: 'Closed Cottage',
        closedAt: new Date(),
        members: {
          create: [{ userId: secondUserId }, { userId }],
        },
        timer: {
          create: {
            mode: 'idle',
            startedAt: null,
            durationMs: null,
            pausedAt: null,
            accumulatedMs: 0,
            cycleCount: 0,
            version: 0,
          },
        },
      },
    });

    closedRoomId = closedRoom.id;

    // A cottage where the first user has been banned.
    const bannedRoom = await prisma.room.create({
      data: {
        ownerId: secondUserId,
        sceneId: DEFAULT_SCENE_ID,
        name: 'Banned Cottage',
        members: {
          create: [{ userId: secondUserId }, { userId }],
        },
        timer: {
          create: {
            mode: 'idle',
            startedAt: null,
            durationMs: null,
            pausedAt: null,
            accumulatedMs: 0,
            cycleCount: 0,
            version: 0,
          },
        },
      },
    });

    bannedRoomId = bannedRoom.id;

    await prisma.roomMember.update({
      where: {
        roomId_userId: {
          roomId: bannedRoomId,
          userId,
        },
      },
      data: { bannedAt: new Date() },
    });

    // A private cottage with no membership for the first user.
    const privateRoom = await prisma.room.create({
      data: {
        ownerId: secondUserId,
        sceneId: DEFAULT_SCENE_ID,
        name: 'Private Cottage',
        members: {
          create: { userId: secondUserId },
        },
        timer: {
          create: {
            mode: 'idle',
            startedAt: null,
            durationMs: null,
            pausedAt: null,
            accumulatedMs: 0,
            cycleCount: 0,
            version: 0,
          },
        },
      },
    });

    privateRoomId = privateRoom.id;
  });

  afterAll(async () => {
    if (userId) {
      await prisma.room.deleteMany({ where: { ownerId: userId } });
    }

    if (secondUserId) {
      await prisma.room.deleteMany({ where: { ownerId: secondUserId } });
    }

    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }

    if (secondUserId) {
      await prisma.user.deleteMany({ where: { id: secondUserId } });
    }

    await redis.del(signupRateLimitKey);
  });

  it('allows only one concurrent creation when the owner has four cottages', async () => {
    const createCottage = (name: string) =>
      request(app)
        .post('/api/v1/rooms')
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1')
        .send({
          name,
          sceneId: DEFAULT_SCENE_ID,
        });

    const responses = await Promise.all([
      createCottage('Race Cottage A'),
      createCottage('Race Cottage B'),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);

    const cottages = await prisma.room.findMany({
      where: { ownerId: userId },
      include: {
        members: true,
        timer: true,
      },
    });

    expect(cottages).toHaveLength(5);

    const createdCottages = cottages.filter((cottage) =>
      ['Race Cottage A', 'Race Cottage B'].includes(cottage.name),
    );

    expect(createdCottages).toHaveLength(1);

    expect(createdCottages[0].members).toEqual(
      expect.arrayContaining([expect.objectContaining({ userId })]),
    );

    expect(createdCottages[0].timer).toEqual(
      expect.objectContaining({
        mode: 'idle',
        startedAt: null,
        durationMs: null,
        accumulatedMs: 0,
        cycleCount: 0,
        version: 0,
      }),
    );
  });

  it('lists owned and joined cottages with correct ownership and member counts', async () => {
    const response = await request(app).get('/api/v1/rooms').set('Cookie', accessToken);

    expect(response.status).toBe(200);

    const roomsResponse = response.body as RoomsListResponse;
    const rooms = roomsResponse.rooms;

    expect(rooms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: secondUserRoomId,
          isOwner: false,
          memberCount: 2,
        }),
      ]),
    );

    expect(rooms.some((room) => room.id === closedRoomId)).toBe(false);
    expect(rooms.some((room) => room.id === bannedRoomId)).toBe(false);
    expect(rooms.some((room) => room.id === privateRoomId)).toBe(false);

    const ownedRooms = rooms.filter((room) => room.isOwner);

    expect(ownedRooms).toHaveLength(5);
    expect(ownedRooms[0].scene.assetUrl).toContain('/scenes/rainy-library.mp4');
    expect(ownedRooms[0].scene.thumbnailUrl).toContain('/thumbnails/rainy-library.jpg');
    expect(ownedRooms[0].scene).not.toHaveProperty('assetKey');
    expect(ownedRooms[0].scene).not.toHaveProperty('thumbnailKey');
  });

  it('gets an accessible joined cottage', async () => {
    const response = await request(app)
      .get(`/api/v1/rooms/${secondUserRoomId}`)
      .set('Cookie', accessToken);

    expect(response.status).toBe(200);

    const roomResponse = response.body as RoomResponse;

    expect(roomResponse.room).toEqual(
      expect.objectContaining({
        id: secondUserRoomId,
        isOwner: false,
        memberCount: 2,
      }),
    );
    expect(roomResponse.room.scene.assetUrl).toContain('/scenes/rainy-library.mp4');
    expect(roomResponse.room.scene.thumbnailUrl).toContain('/thumbnails/rainy-library.jpg');
    expect(roomResponse.room.scene).not.toHaveProperty('assetKey');
    expect(roomResponse.room.scene).not.toHaveProperty('thumbnailKey');
  });

  it.each([
    ['closed cottage', () => closedRoomId],
    ['banned cottage', () => bannedRoomId],
    ['private cottage', () => privateRoomId],
    ['nonexistent cottage', () => '00000000-0000-4000-8000-000000000099'],
  ])('returns 404 when accessing an unavailable %s', async (_description, getId) => {
    const response = await request(app).get(`/api/v1/rooms/${getId()}`).set('Cookie', accessToken);

    expect(response.status).toBe(404);
  });

  it('rejects creating a sixth owned cottage', async () => {
    const response = await request(app)
      .post('/api/v1/rooms')
      .set('Cookie', accessToken)
      .set('x-csrf-protection', '1')
      .send({
        name: 'Sixth Cottage',
        sceneId: DEFAULT_SCENE_ID,
      });

    expect(response.status).toBe(409);
    const errorResponse = response.body as ApiErrorResponse;

    expect(errorResponse.error.code).toBe('ROOM_LIMIT');

    expect(await prisma.room.count({ where: { ownerId: userId } })).toBe(5);
  });

  it('rejects invalid cottage creation input', async () => {
    const response = await request(app)
      .post('/api/v1/rooms')
      .set('Cookie', accessToken)
      .set('x-csrf-protection', '1')
      .send({
        name: '   ',
        sceneId: DEFAULT_SCENE_ID,
      });

    expect(response.status).toBe(422);
  });

  it('rejects an invalid cottage ID', async () => {
    const response = await request(app).get('/api/v1/rooms/not-a-uuid').set('Cookie', accessToken);

    expect(response.status).toBe(422);
  });
});
