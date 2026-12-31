import { randomUUID } from 'node:crypto';

import type { ChatMessage, ChatSendPayload } from '@nekostudy/shared';

import { prisma } from '../../lib/db.js';
import { redis } from '../../lib/redis.js';
import { consumeRateLimit } from '../../lib/rate-limit.js';
import { presenceKeys } from '../presence/keys.js';
import { ChatError } from './chat-service-error.js';

const DISPLAY_NAME_TTL_MS = 60_000;
const CHAT_TTL_SECONDS = 3 * 60 * 60;
const CHAT_MAX_MESSAGES = 100;

const displayNameCache = new Map<string, { displayName: string; expiresAt: number }>();

async function getDisplayName(userId: string): Promise<string> {
  const cached = displayNameCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.displayName;

  displayNameCache.delete(userId);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { displayName: true },
  });

  if (!user) throw new ChatError('UNAUTHENTICATED', 'Authentication required.');

  displayNameCache.set(userId, {
    displayName: user.displayName,
    expiresAt: Date.now() + DISPLAY_NAME_TTL_MS,
  });
  return user.displayName;
}

export async function sendChatMessage(
  userId: string,
  payload: ChatSendPayload,
): Promise<ChatMessage> {
  if (!(await redis.zscore(presenceKeys.roomUsers(payload.roomId), userId))) {
    throw new ChatError('FORBIDDEN', 'You must be in this cottage to send a message.');
  }

  const rateLimit = await consumeRateLimit(`nekostudy:rate:chat:${userId}`, 5, 10);
  if (!rateLimit.allowed) {
    throw new ChatError('RATE_LIMITED', 'You are sending messages too quickly.');
  }

  const message: ChatMessage = {
    id: randomUUID(),
    userId,
    displayName: await getDisplayName(userId),
    text: payload.text.trim(),
    createdAt: new Date().toISOString(),
  };

  // Chat is ephemeral Redis state, independent of room membership transactions and room locks.
  await redis
    .multi()
    .rpush(presenceKeys.roomChat(payload.roomId), JSON.stringify(message))
    .ltrim(presenceKeys.roomChat(payload.roomId), -CHAT_MAX_MESSAGES, -1)
    .expire(presenceKeys.roomChat(payload.roomId), CHAT_TTL_SECONDS)
    .exec();

  return message;
}

export async function clearRoomChat(roomId: string): Promise<void> {
  await redis.del(presenceKeys.roomChat(roomId));
}
