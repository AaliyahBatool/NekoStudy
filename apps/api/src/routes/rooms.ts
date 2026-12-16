import { Router, type Request, type Router as ExpressRouter } from 'express';
import { z } from 'zod';

import { AppError } from '../lib/errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireCsrf } from '../middleware/require-csrf.js';
import {
  createRoom,
  getRoom,
  listRooms,
  updateRoomSettings,
  closeRoom,
  deleteRoom,
  leaveRoom,
  createRoomInvite,
  getActiveRoomInvite,
  revokeActiveRoomInvite,
} from '../services/rooms/room-service.js';
import { limitInviteCreation } from '../middleware/auth-rate-limit.js';

const router: ExpressRouter = Router();

const createRoomSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
    sceneId: z.string().uuid(),
  })
  .strict();

const createInviteSchema = z
  .object({
    expiresInDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

const updateRoomSchema = z
  .object({
    name: z.string().trim().min(1).max(50).optional(),
    focusMin: z.number().int().min(1).max(180).optional(),
    shortBreakMin: z.number().int().min(1).max(30).optional(),
    longBreakMin: z.number().int().min(1).max(60).optional(),
    cyclesBeforeLong: z.number().int().min(1).max(8).optional(),
  })
  .strict();

const roomIdSchema = z.string().uuid();

function presentRoom<T extends { ownerId: string; _count: { members: number } }>(
  room: T,
  userId: string,
) {
  const { _count, ...data } = room;

  return {
    ...data,
    isOwner: room.ownerId === userId,
    memberCount: _count.members,
  };
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.userId) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
  }

  return req.userId;
}

// POST /api/v1/rooms
router.post('/', authenticate, requireCsrf, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const { name, sceneId } = createRoomSchema.parse(req.body);
  const room = await createRoom(userId, name, sceneId);

  res.status(201).json({
    room: presentRoom(room, userId),
  });
});

// GET /api/v1/rooms
router.get('/', authenticate, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const rooms = await listRooms(userId);

  res.status(200).json({
    rooms: rooms.map((room) => presentRoom(room, userId)),
  });
});

// GET /api/v1/rooms/:roomId
router.get('/:roomId', authenticate, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);
  const room = await getRoom(roomId, userId);

  if (!room) {
    throw new AppError('NOT_FOUND', 404, 'Room not found.');
  }

  res.status(200).json({
    room: presentRoom(room, userId),
  });
});

// PATCH /api/v1/rooms/:roomId
router.patch('/:roomId', authenticate, requireCsrf, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);
  const updates = updateRoomSchema.parse(req.body);
  const room = await updateRoomSettings(roomId, userId, updates);

  res.status(200).json({
    room: presentRoom(room, userId),
  });
});

router.post('/:roomId/close', authenticate, requireCsrf, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);
  const room = await closeRoom(roomId, userId);

  res.status(200).json({
    room: presentRoom(room, userId),
  });
});

router.delete('/:roomId', authenticate, requireCsrf, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);

  await deleteRoom(roomId, userId);

  res.status(204).end();
});

router.delete('/:roomId/members/me', authenticate, requireCsrf, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);

  await leaveRoom(roomId, userId);

  res.status(204).end();
});

router.post(
  '/:roomId/invites',
  authenticate,
  requireCsrf,
  limitInviteCreation,
  async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    const roomId = roomIdSchema.parse(req.params.roomId);
    const { expiresInDays } = createInviteSchema.parse(req.body);

    const invite = await createRoomInvite(roomId, userId, expiresInDays ?? 7);

    res.status(201).json(invite);
  },
);

router.get('/:roomId/invites/active', authenticate, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);
  const invite = await getActiveRoomInvite(roomId, userId);

  res.status(200).json(invite);
});

router.delete('/:roomId/invites/active', authenticate, requireCsrf, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);

  await revokeActiveRoomInvite(roomId, userId);

  res.status(204).end();
});

export default router;
