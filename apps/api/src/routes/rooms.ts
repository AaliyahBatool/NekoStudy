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
  reopenRoom,
} from '../services/rooms/room-service.js';
import { env } from '../config/env.js';

const router: ExpressRouter = Router();

const createRoomSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
    sceneId: z.string().uuid(),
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

function presentRoom<
  T extends {
    ownerId: string;
    owner: { displayName: string };
    inviteCode?: string;
    _count: { members: number };
  },
>(room: T, userId: string) {
  const { _count, inviteCode, owner, ...data } = room;
  const isOwner = room.ownerId === userId;

  return {
    ...data,
    ownerName: owner.displayName,
    isOwner,
    memberCount: _count.members,
    ...(isOwner && inviteCode
      ? { inviteUrl: new URL(`/invite/${inviteCode}`, env.CLIENT_ORIGIN).toString() }
      : {}),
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

router.post('/:roomId/reopen', authenticate, requireCsrf, async (req, res) => {
  const userId = getAuthenticatedUserId(req);
  const roomId = roomIdSchema.parse(req.params.roomId);
  const room = await reopenRoom(roomId, userId);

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

export default router;
