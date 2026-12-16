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

type InvitePreviewResponse = {
  state: 'valid' | 'revoked' | 'expired' | 'full';
  roomName: string;
  ownerName: string;
  sceneThumbnailUrl: string;
  memberCount: number;
};

type ActiveInviteResponse = {
  createdAt: string;
  expiresAt: string;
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

  describe('Cottage lifecycle authorization', () => {
    async function createOwnedCottage(name: string) {
      return prisma.room.create({
        data: {
          ownerId: secondUserId,
          sceneId: DEFAULT_SCENE_ID,
          name,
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

      await prisma.agendaItem.create({
        data: {
          roomId: cottage.id,
          text: 'Test agenda item',
          position: 0,
          done: false,
        },
      });

      await prisma.inviteLink.create({
        data: {
          roomId: cottage.id,
          tokenHash: createHash('sha256').update(cottage.id).digest('hex'),
          expiresAt: new Date(Date.now() + 60_000),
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
        expect(await prisma.inviteLink.findMany({ where: { roomId: cottage.id } })).toHaveLength(0);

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

    it('allows the owner to create an invite and rejects a joined non-owner', async () => {
      const cottage = await createOwnedCottage('Invite Test Cottage');

      await prisma.roomMember.create({
        data: { roomId: cottage.id, userId },
      });

      const ownerResponse = await request(app)
        .post(`/api/v1/rooms/${cottage.id}/invites`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(ownerResponse.status).toBe(201);

      const ownerBody = ownerResponse.body as {
        url: string;
        expiresAt: string;
      };

      expect(ownerBody.url).toBeTruthy();
      expect(Number.isNaN(Date.parse(ownerBody.expiresAt))).toBe(false);

      const nonOwnerResponse = await request(app)
        .post(`/api/v1/rooms/${cottage.id}/invites`)
        .set('Cookie', accessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(nonOwnerResponse.status).toBe(403);
    });

    it('returns a safe preview for a valid invite', async () => {
      const cottage = await createOwnedCottage('Preview Cottage');

      const createResponse = await request(app)
        .post(`/api/v1/rooms/${cottage.id}/invites`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(createResponse.status).toBe(201);

      const createBody = createResponse.body as { url: string };
      const token = new URL(createBody.url).pathname.split('/').filter(Boolean).at(-1);

      expect(token).toBeTruthy();

      const previewResponse = await request(app).get(`/api/v1/invites/${token}`);

      expect(previewResponse.status).toBe(200);
      const previewBody = previewResponse.body as InvitePreviewResponse;

      expect(previewBody.state).toBe('valid');
      expect(previewBody.roomName).toBe(cottage.name);
      expect(previewBody.ownerName).toBe('Second Cottage Owner');
      expect(previewBody.sceneThumbnailUrl.length).toBeGreaterThan(0);
      expect(previewBody.memberCount).toBe(1);
      expect(previewResponse.body).not.toHaveProperty('tokenHash');
      expect(previewResponse.body).not.toHaveProperty('ownerEmail');
    });

    it('revokes invites, removes guests, and stops the timer when closing', async () => {
      const cottage = await createOwnedCottage('Close Invite Cottage');

      await prisma.roomMember.create({
        data: { roomId: cottage.id, userId },
      });

      await prisma.inviteLink.create({
        data: {
          roomId: cottage.id,
          tokenHash: createHash('sha256').update(cottage.id).digest('hex'),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });

      await prisma.roomTimer.update({
        where: { roomId: cottage.id },
        data: {
          mode: 'focus',
          startedAt: new Date(),
          durationMs: 25 * 60 * 1000,
          accumulatedMs: 0,
        },
      });

      const response = await request(app)
        .post(`/api/v1/rooms/${cottage.id}/close`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(response.status).toBe(200);

      const members = await prisma.roomMember.findMany({
        where: { roomId: cottage.id },
        select: { userId: true },
      });
      expect(members).toHaveLength(2);
      expect(members.map((member) => member.userId)).toEqual(
        expect.arrayContaining([secondUserId, userId]),
      );

      const invite = await prisma.inviteLink.findFirstOrThrow({
        where: { roomId: cottage.id },
      });
      expect(invite.revokedAt).toBeInstanceOf(Date);

      const timer = await prisma.roomTimer.findUniqueOrThrow({
        where: { roomId: cottage.id },
      });
      expect(timer).toEqual(
        expect.objectContaining({
          mode: 'idle',
          startedAt: null,
          durationMs: null,
          pausedAt: null,
          accumulatedMs: 0,
        }),
      );
    });

    it('reopens a closed cottage with a fresh invite and keeps the old invite revoked', async () => {
      const cottage = await createOwnedCottage('Reopen Invite Cottage');

      const createInvite = async () => {
        const response = await request(app)
          .post(`/api/v1/rooms/${cottage.id}/invites`)
          .set('Cookie', secondAccessToken)
          .set('x-csrf-protection', '1')
          .send({});

        expect(response.status).toBe(201);

        const body = response.body as { url: string };
        const token = new URL(body.url).pathname.split('/').filter(Boolean).at(-1);
        if (!token) throw new Error('Invite URL did not contain a token');

        return token;
      };

      const oldToken = await createInvite();

      const closeResponse = await request(app)
        .post(`/api/v1/rooms/${cottage.id}/close`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(closeResponse.status).toBe(200);

      const newToken = await createInvite();

      const room = await prisma.room.findUniqueOrThrow({
        where: { id: cottage.id },
        select: { closedAt: true },
      });
      expect(room.closedAt).toBeNull();

      const oldInvite = await prisma.inviteLink.findUniqueOrThrow({
        where: { tokenHash: createHash('sha256').update(oldToken).digest('hex') },
      });
      expect(oldInvite.revokedAt).toBeInstanceOf(Date);

      const oldPreview = await request(app).get(`/api/v1/invites/${oldToken}`);
      const newPreview = await request(app).get(`/api/v1/invites/${newToken}`);

      const oldPreviewBody = oldPreview.body as InvitePreviewResponse;
      const newPreviewBody = newPreview.body as InvitePreviewResponse;

      expect(oldPreviewBody.state).toBe('revoked');
      expect(newPreviewBody.state).toBe('valid');
    });

    it('lets a signed-in user accept an invite idempotently', async () => {
      const cottage = await createOwnedCottage('Accept Invite Cottage');

      const createResponse = await request(app)
        .post(`/api/v1/rooms/${cottage.id}/invites`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(createResponse.status).toBe(201);

      const createBody = createResponse.body as { url: string };
      const token = new URL(createBody.url).pathname.split('/').filter(Boolean).at(-1);
      if (!token) throw new Error('Invite URL did not contain a token');

      const acceptInvite = () =>
        request(app)
          .post(`/api/v1/invites/${token}/accept`)
          .set('Cookie', accessToken)
          .set('x-csrf-protection', '1')
          .send({});

      const firstResponse = await acceptInvite();
      expect(firstResponse.status).toBe(200);
      expect(firstResponse.body).toEqual({ roomId: cottage.id });

      const membership = await prisma.roomMember.findUnique({
        where: {
          roomId_userId: {
            roomId: cottage.id,
            userId,
          },
        },
      });
      expect(membership).not.toBeNull();

      const secondResponse = await acceptInvite();
      expect(secondResponse.status).toBe(200);
      expect(secondResponse.body).toEqual({ roomId: cottage.id });

      expect(
        await prisma.roomMember.count({
          where: { roomId: cottage.id, userId },
        }),
      ).toBe(1);
    });

    it('lets the owner inspect and revoke the active invite', async () => {
      const cottage = await createOwnedCottage('Manage Invite Cottage');

      await prisma.roomMember.create({
        data: { roomId: cottage.id, userId },
      });

      const createResponse = await request(app)
        .post(`/api/v1/rooms/${cottage.id}/invites`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1')
        .send({});

      expect(createResponse.status).toBe(201);

      const createBody = createResponse.body as { url: string };
      const token = new URL(createBody.url).pathname.split('/').filter(Boolean).at(-1);
      if (!token) throw new Error('Invite URL did not contain a token');

      const activePath = `/api/v1/rooms/${cottage.id}/invites/active`;

      const ownerResponse = await request(app).get(activePath).set('Cookie', secondAccessToken);

      expect(ownerResponse.status).toBe(200);
      const activeInviteBody = ownerResponse.body as ActiveInviteResponse;

      expect(Number.isNaN(Date.parse(activeInviteBody.createdAt))).toBe(false);
      expect(Number.isNaN(Date.parse(activeInviteBody.expiresAt))).toBe(false);
      expect(ownerResponse.body).not.toHaveProperty('url');
      expect(ownerResponse.body).not.toHaveProperty('tokenHash');

      const nonOwnerResponse = await request(app).get(activePath).set('Cookie', accessToken);

      expect(nonOwnerResponse.status).toBe(403);

      const revokeResponse = await request(app)
        .delete(activePath)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(revokeResponse.status).toBe(204);

      const previewResponse = await request(app).get(`/api/v1/invites/${token}`);
      const previewBody = previewResponse.body as InvitePreviewResponse;
      expect(previewBody.state).toBe('revoked');

      const afterRevokeResponse = await request(app)
        .get(activePath)
        .set('Cookie', secondAccessToken);

      expect(afterRevokeResponse.status).toBe(404);
    });
    it('rejects acceptance of revoked and expired invites', async () => {
      const createInvite = async (roomId: string) => {
        const response = await request(app)
          .post(`/api/v1/rooms/${roomId}/invites`)
          .set('Cookie', secondAccessToken)
          .set('x-csrf-protection', '1')
          .send({});

        expect(response.status).toBe(201);

        const body = response.body as { url: string };
        const token = new URL(body.url).pathname.split('/').filter(Boolean).at(-1);
        if (!token) throw new Error('Invite URL did not contain a token');

        return token;
      };

      const acceptInvite = (token: string) =>
        request(app)
          .post(`/api/v1/invites/${token}/accept`)
          .set('Cookie', accessToken)
          .set('x-csrf-protection', '1')
          .send({});

      const revokedCottage = await createOwnedCottage('Revoked Invite Cottage');
      const revokedToken = await createInvite(revokedCottage.id);

      const revokeResponse = await request(app)
        .delete(`/api/v1/rooms/${revokedCottage.id}/invites/active`)
        .set('Cookie', secondAccessToken)
        .set('x-csrf-protection', '1');

      expect(revokeResponse.status).toBe(204);

      const revokedAccept = await acceptInvite(revokedToken);
      expect(revokedAccept.status).toBe(410);
      expect((revokedAccept.body as ApiErrorResponse).error.code).toBe('INVITE_INVALID');

      const expiredCottage = await createOwnedCottage('Expired Invite Cottage');
      const expiredToken = await createInvite(expiredCottage.id);

      await prisma.inviteLink.update({
        where: {
          tokenHash: createHash('sha256').update(expiredToken).digest('hex'),
        },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      });

      const expiredAccept = await acceptInvite(expiredToken);
      expect(expiredAccept.status).toBe(410);
      expect((expiredAccept.body as ApiErrorResponse).error.code).toBe('INVITE_INVALID');
    });

    it('rejects invite acceptance for banned users and full cottages', async () => {
      const createInviteToken = async (roomId: string) => {
        const response = await request(app)
          .post(`/api/v1/rooms/${roomId}/invites`)
          .set('Cookie', secondAccessToken)
          .set('x-csrf-protection', '1')
          .send({});

        expect(response.status).toBe(201);

        const body = response.body as { url: string };
        const token = new URL(body.url).pathname.split('/').filter(Boolean).at(-1);
        if (!token) throw new Error('Invite URL did not contain a token');

        return token;
      };

      const acceptInvite = (token: string) =>
        request(app)
          .post(`/api/v1/invites/${token}/accept`)
          .set('Cookie', accessToken)
          .set('x-csrf-protection', '1')
          .send({});

      const bannedCottage = await createOwnedCottage('Banned Invite Cottage');
      const bannedToken = await createInviteToken(bannedCottage.id);

      await prisma.roomMember.create({
        data: {
          roomId: bannedCottage.id,
          userId,
          bannedAt: new Date(),
        },
      });

      const bannedResponse = await acceptInvite(bannedToken);
      expect(bannedResponse.status).toBe(403);
      expect((bannedResponse.body as ApiErrorResponse).error.code).toBe('BANNED');

      const fullCottage = await createOwnedCottage('Full Invite Cottage');
      const fullToken = await createInviteToken(fullCottage.id);

      await prisma.room.update({
        where: { id: fullCottage.id },
        data: { maxMembers: 1 },
      });

      const fullResponse = await acceptInvite(fullToken);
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
    it('limits invite creation to 10 requests per hour per owner', async () => {
      const cottage = await createOwnedCottage('Invite Rate Limit Cottage');
      const rateLimitKey = `nekostudy:auth-rate-limit:${createHash('sha256')
        .update(`invite-create:${secondUserId}`)
        .digest('hex')}`;

      await redis.del(rateLimitKey);

      try {
        const statuses: number[] = [];

        for (let index = 0; index < 11; index += 1) {
          const response = await request(app)
            .post(`/api/v1/rooms/${cottage.id}/invites`)
            .set('Cookie', secondAccessToken)
            .set('x-csrf-protection', '1')
            .send({});

          statuses.push(response.status);
        }

        expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
        expect(statuses[10]).toBe(429);
      } finally {
        await redis.del(rateLimitKey);
      }
    });

    it('revokes the previous invite when the owner regenerates the link', async () => {
      const cottage = await createOwnedCottage('Regenerate Invite Cottage');

      const createInvite = async () => {
        const response = await request(app)
          .post(`/api/v1/rooms/${cottage.id}/invites`)
          .set('Cookie', secondAccessToken)
          .set('x-csrf-protection', '1')
          .send({});

        expect(response.status).toBe(201);

        const body = response.body as { url: string };
        const token = new URL(body.url).pathname.split('/').filter(Boolean).at(-1);
        if (!token) throw new Error('Invite URL did not contain a token');

        return token;
      };

      const previousToken = await createInvite();
      const replacementToken = await createInvite();

      const previousPreview = await request(app).get(`/api/v1/invites/${previousToken}`);
      const replacementPreview = await request(app).get(`/api/v1/invites/${replacementToken}`);

      const previousPreviewBody = previousPreview.body as InvitePreviewResponse;
      const replacementPreviewBody = replacementPreview.body as InvitePreviewResponse;

      expect(previousPreviewBody.state).toBe('revoked');
      expect(replacementPreviewBody.state).toBe('valid');
    });
  });
});
