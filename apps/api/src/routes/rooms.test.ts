import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import app from '../app.js';
import { DEFAULT_SCENE_ID } from '../constants/auth.js';
import { prisma } from '../lib/db.js';
import { redis } from '../lib/redis.js';
import { presenceKeys } from '../services/presence/keys.js';

type SignupResponse = {
  user: {
    id: string;
  };
};

type RoomSummary = {
  id: string;
  ownerName: string;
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

type InvitePreviewResponse = {
  state: 'valid' | 'closed' | 'full';
  roomName: string;
  ownerName: string;
  sceneThumbnailUrl: string;
  memberCount: number;
};

type RoomsListResponse = {
  rooms: RoomSummary[];
};

type RoomResponse = {
  room: RoomSummary;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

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
let secondAccessToken: string;

type CottageResponse = {
  room: {
    id: string;
    name: string;
    focusMin: number;
    shortBreakMin: number;
    longBreakMin: number;
    cyclesBeforeLong: number;
    closedAt: string | null;
  };
};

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
          inviteCode: randomBytes(18).toString('base64url'),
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

    const secondRawSetCookie: unknown = secondSignup.headers['set-cookie'];

    const secondCookieList: string[] =
      typeof secondRawSetCookie === 'string'
        ? [secondRawSetCookie]
        : Array.isArray(secondRawSetCookie)
          ? secondRawSetCookie.filter(
              (cookie: unknown): cookie is string => typeof cookie === 'string',
            )
          : [];

    const secondAccessCookie = secondCookieList.find((cookie) =>
      cookie.startsWith('access_token='),
    );

    if (!secondAccessCookie) {
      throw new Error('Second signup response did not include an access token');
    }

    secondAccessToken = secondAccessCookie.split(';', 1)[0]!;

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
        inviteCode: randomBytes(18).toString('base64url'),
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
        inviteCode: randomBytes(18).toString('base64url'),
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
        inviteCode: randomBytes(18).toString('base64url'),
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

    const roomResponse = response.body as unknown as RoomResponse;

    expect(roomResponse.room).toEqual(
      expect.objectContaining({
        id: secondUserRoomId,
        ownerName: 'Second Cottage Owner',
        isOwner: false,
        memberCount: 2,
      }),
    );
    expect(roomResponse.room.scene.assetUrl).toContain('/scenes/rainy-library.mp4');
    expect(roomResponse.room.scene.thumbnailUrl).toContain('/thumbnails/rainy-library.jpg');
    expect(roomResponse.room.scene).not.toHaveProperty('assetKey');
    expect(roomResponse.room.scene).not.toHaveProperty('thumbnailKey');
  });

  it('allows an active member to view a closed cottage', async () => {
    const response = await request(app)
      .get('/api/v1/rooms/' + closedRoomId)
      .set('Cookie', accessToken);

    expect(response.status).toBe(200);

    const responseBody: unknown = response.body;
    expect(isRecord(responseBody)).toBe(true);
    if (!isRecord(responseBody) || !isRecord(responseBody.room)) {
      throw new Error('The room response is missing its room object.');
    }

    expect(responseBody.room.id).toBe(closedRoomId);
    expect(responseBody.room.isOwner).toBe(false);
    expect(typeof responseBody.room.closedAt).toBe('string');
    expect(responseBody.room).not.toHaveProperty('inviteUrl');
  });
  it.each([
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

  describe('Cottage lifecycle authorization', () => {
    async function createOwnedCottage(name: string) {
      return prisma.room.create({
        data: {
          ownerId: secondUserId,
          sceneId: DEFAULT_SCENE_ID,
          name,
          inviteCode: randomBytes(18).toString('base64url'),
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
    }
    const ownerOnlyRequests = [
      {
        action: 'update',
        method: 'patch' as const,
        path: (id: string) => `/api/v1/rooms/${id}`,
        body: { name: 'Updated Cottage' },
      },
      {
        action: 'close',
        method: 'post' as const,
        path: (id: string) => `/api/v1/rooms/${id}/close`,
      },
      {
        action: 'delete',
        method: 'delete' as const,
        path: (id: string) => `/api/v1/rooms/${id}`,
      },
    ];

    it.each(ownerOnlyRequests)(
      'rejects a neighbour attempting to $action',
      async ({ method, path, body }) => {
        const response = await request(app)
          [method](path(secondUserRoomId))
          .set('Cookie', accessToken)
          .set('x-csrf-protection', '1')
          .send(body ?? {});

        expect(response.status).toBe(403);
      },
    );

    it.each(ownerOnlyRequests)(
      'hides a private cottage from a non-member attempting to $action',
      async ({ method, path, body }) => {
        const response = await request(app)
          [method](path(privateRoomId))
          .set('Cookie', accessToken)
          .set('x-csrf-protection', '1')
          .send(body ?? {});

        expect(response.status).toBe(404);
      },
    );

    it('prevents the owner from leaving their own cottage', async () => {
      const response = await request(app)
        .delete(`/api/v1/rooms/${secondUserRoomId}/members/me`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(response.status).toBe(409);
    });

    it('hides a private cottage when a non-member attempts to leave', async () => {
      const response = await request(app)
        .delete(`/api/v1/rooms/${privateRoomId}/members/me`)
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1');

      expect(response.status).toBe(404);
    });

    it('allows an active neighbour to leave a cottage', async () => {
      const response = await request(app)
        .delete(`/api/v1/rooms/${secondUserRoomId}/members/me`)
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1');

      expect(response.status).toBe(204);

      const membership = await prisma.roomMember.findUnique({
        where: {
          roomId_userId: {
            roomId: secondUserRoomId,
            userId,
          },
        },
      });

      expect(membership).toBeNull();
    });

    it('allows the owner to partially update cottage settings', async () => {
      const cottage = await createOwnedCottage('Before Update');

      const response = await request(app)
        .patch(`/api/v1/rooms/${cottage.id}`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1')
        .send({
          name: 'After Update',
          focusMin: 50,
        });

      expect(response.status).toBe(200);
      const responseBody = response.body as CottageResponse;

      expect(responseBody.room).toEqual(
        expect.objectContaining({
          id: cottage.id,
          name: 'After Update',
          focusMin: 50,
          shortBreakMin: 5,
          longBreakMin: 15,
          cyclesBeforeLong: 4,
        }),
      );

      const saved = await prisma.room.findUniqueOrThrow({
        where: { id: cottage.id },
      });

      expect(saved.name).toBe('After Update');
      expect(saved.focusMin).toBe(50);
      expect(saved.shortBreakMin).toBe(5);
    });

    it.each([
      ['focusMin', 0],
      ['focusMin', 181],
      ['shortBreakMin', 0],
      ['shortBreakMin', 31],
      ['longBreakMin', 0],
      ['longBreakMin', 61],
      ['cyclesBeforeLong', 0],
      ['cyclesBeforeLong', 9],
    ])('rejects invalid %s value %i', async (field, value) => {
      const cottage = await createOwnedCottage(`Invalid ${field}`);

      const response = await request(app)
        .patch(`/api/v1/rooms/${cottage.id}`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1')
        .send({ [field]: value });

      expect(response.status).toBe(422);
    });

    it('allows the owner to close a cottage idempotently', async () => {
      const cottage = await createOwnedCottage('Cottage to Close');

      const path = `/api/v1/rooms/${cottage.id}/close`;

      const firstResponse = await request(app)
        .post(path)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(firstResponse.status).toBe(200);

      const firstBody = firstResponse.body as CottageResponse;
      const firstClosedAt = firstBody.room.closedAt;
      expect(firstClosedAt).toBeTruthy();

      const secondResponse = await request(app)
        .post(path)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(secondResponse.status).toBe(200);
      const secondBody = secondResponse.body as CottageResponse;
      expect(secondBody.room.closedAt).toBe(firstClosedAt);
    });

    it('allows the owner to delete a cottage and preserves historical study sessions', async () => {
      const cottage = await createOwnedCottage('Cottage to Delete');
      const roomChatKey = presenceKeys.roomChat(cottage.id);
      await redis.rpush(roomChatKey, JSON.stringify({ id: 'ephemeral-message' }));

      await prisma.agendaItem.create({
        data: {
          roomId: cottage.id,
          text: 'Test agenda item',
          position: 0,
          done: false,
        },
      });

      const studySession = await prisma.studySession.create({
        data: {
          userId: secondUserId,
          roomId: cottage.id,
          startedAt: new Date(Date.now() - 60_000),
          endedAt: new Date(),
          focusedSeconds: 60,
        },
      });

      try {
        const response = await request(app)
          .delete(`/api/v1/rooms/${cottage.id}`)
          .set('Cookie', secondAccessToken)
          .set('x-csrf-protection', '1');

        expect(response.status).toBe(204);

        expect(await prisma.room.findUnique({ where: { id: cottage.id } })).toBeNull();
        expect(await prisma.roomMember.findMany({ where: { roomId: cottage.id } })).toHaveLength(0);
        expect(await prisma.roomTimer.findUnique({ where: { roomId: cottage.id } })).toBeNull();
        expect(await prisma.agendaItem.findMany({ where: { roomId: cottage.id } })).toHaveLength(0);
        expect(await redis.exists(roomChatKey)).toBe(0);

        const preservedSession = await prisma.studySession.findUniqueOrThrow({
          where: { id: studySession.id },
        });

        expect(preservedSession.roomId).toBeNull();
      } finally {
        await prisma.studySession.deleteMany({
          where: { id: studySession.id },
        });
      }
    });

    it.each([
      ['update', 'patch', (id: string) => `/api/v1/rooms/${id}`],
      ['close', 'post', (id: string) => `/api/v1/rooms/${id}/close`],
      ['delete', 'delete', (id: string) => `/api/v1/rooms/${id}`],
    ] as const)(
      'returns 404 when the owner attempts to %s a missing cottage',
      async (_, method, path) => {
        const response = await request(app)
          [method](path('00000000-0000-4000-8000-000000000099'))
          .set('Cookie', secondAccessToken)
          .set('x-csrf-protection', '1')
          .send({ name: 'Missing Cottage' });

        expect(response.status).toBe(404);
      },
    );

    it('returns a safe preview for a valid permanent invite', async () => {
      const cottage = await createOwnedCottage('Preview Cottage');
      const previewResponse = await request(app).get('/api/v1/invites/' + cottage.inviteCode);

      expect(previewResponse.status).toBe(200);
      const previewBody = previewResponse.body as InvitePreviewResponse;
      expect(previewBody.state).toBe('valid');
      expect(previewBody.roomName).toBe('Preview Cottage');
      expect(previewBody.ownerName).toBe('Second Cottage Owner');
      expect(previewBody.sceneThumbnailUrl.length).toBeGreaterThan(0);
      expect(previewBody.memberCount).toBe(1);
      expect(previewResponse.body).not.toHaveProperty('tokenHash');
      expect(previewResponse.body).not.toHaveProperty('ownerEmail');
    });

    it('shows a closed preview and rejects acceptance while closed', async () => {
      const cottage = await createOwnedCottage('Closed Invite Cottage');
      const closeResponse = await request(app)
        .post('/api/v1/rooms/' + cottage.id + '/close')
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(closeResponse.status).toBe(200);

      const previewResponse = await request(app).get('/api/v1/invites/' + cottage.inviteCode);
      expect(previewResponse.status).toBe(200);
      expect((previewResponse.body as InvitePreviewResponse).state).toBe('closed');

      const acceptResponse = await request(app)
        .post('/api/v1/invites/' + cottage.inviteCode + '/accept')
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(acceptResponse.status).toBe(409);
      expect((acceptResponse.body as ApiErrorResponse).error.code).toBe('ROOM_CLOSED');
    });

    it('reopens a cottage with the same permanent invite code', async () => {
      const cottage = await createOwnedCottage('Reopen Invite Cottage');

      const closeResponse = await request(app)
        .post('/api/v1/rooms/' + cottage.id + '/close')
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');
      expect(closeResponse.status).toBe(200);

      const reopenResponse = await request(app)
        .post('/api/v1/rooms/' + cottage.id + '/reopen')
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');
      expect(reopenResponse.status).toBe(200);

      const room = await prisma.room.findUniqueOrThrow({
        where: { id: cottage.id },
        select: { inviteCode: true, closedAt: true },
      });
      expect(room.inviteCode).toBe(cottage.inviteCode);
      expect(room.closedAt).toBeNull();

      const previewResponse = await request(app).get('/api/v1/invites/' + cottage.inviteCode);
      expect((previewResponse.body as InvitePreviewResponse).state).toBe('valid');
    });

    it('lets a signed-in user accept a permanent invite idempotently', async () => {
      const cottage = await createOwnedCottage('Accept Invite Cottage');
      const acceptInvite = () =>
        request(app)
          .post('/api/v1/invites/' + cottage.inviteCode + '/accept')
          .set('Cookie', accessToken)
          .set('x-csrf-protection', '1')
          .send({});

      const firstResponse = await acceptInvite();
      expect(firstResponse.status).toBe(200);
      expect(firstResponse.body).toEqual({ roomId: cottage.id });

      const secondResponse = await acceptInvite();
      expect(secondResponse.status).toBe(200);
      expect(secondResponse.body).toEqual({ roomId: cottage.id });

      expect(
        await prisma.roomMember.count({
          where: { roomId: cottage.id, userId },
        }),
      ).toBe(1);
    });

    it('rejects acceptance of an unknown permanent invite code', async () => {
      const response = await request(app)
        .post('/api/v1/invites/' + 'A'.repeat(24) + '/accept')
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(response.status).toBe(410);
      expect((response.body as ApiErrorResponse).error.code).toBe('INVITE_INVALID');
    });

    it('rejects permanent invite acceptance for banned users and full cottages', async () => {
      const bannedCottage = await createOwnedCottage('Banned Invite Cottage');
      await prisma.roomMember.create({
        data: {
          roomId: bannedCottage.id,
          userId,
          bannedAt: new Date(),
        },
      });

      const bannedResponse = await request(app)
        .post('/api/v1/invites/' + bannedCottage.inviteCode + '/accept')
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(bannedResponse.status).toBe(403);
      expect((bannedResponse.body as ApiErrorResponse).error.code).toBe('BANNED');

      const fullCottage = await createOwnedCottage('Full Invite Cottage');
      await prisma.room.update({
        where: { id: fullCottage.id },
        data: { maxMembers: 1 },
      });

      const fullPreview = await request(app).get('/api/v1/invites/' + fullCottage.inviteCode);
      expect((fullPreview.body as InvitePreviewResponse).state).toBe('full');

      const fullResponse = await request(app)
        .post('/api/v1/invites/' + fullCottage.inviteCode + '/accept')
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(fullResponse.status).toBe(409);
      expect((fullResponse.body as ApiErrorResponse).error.code).toBe('ROOM_FULL');

      expect(
        await prisma.roomMember.findUnique({
          where: {
            roomId_userId: {
              roomId: fullCottage.id,
              userId,
            },
          },
        }),
      ).toBeNull();
    });
  });
});
