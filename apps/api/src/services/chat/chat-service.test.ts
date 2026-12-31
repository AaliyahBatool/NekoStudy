import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@nekostudy/shared';

const { state, zscoreMock, evalMock, multiMock, userFindUniqueMock } = vi.hoisted(() => ({
  state: { messages: [] as string[], ttl: 0 },
  zscoreMock: vi.fn(),
  evalMock: vi.fn(),
  multiMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
}));

vi.mock('../../lib/redis.js', () => ({
  redis: { zscore: zscoreMock, eval: evalMock, multi: multiMock },
}));
vi.mock('../../lib/db.js', () => ({ prisma: { user: { findUnique: userFindUniqueMock } } }));

import { presenceKeys } from '../presence/keys.js';
import { ChatError } from './chat-service-error.js';
import { sendChatMessage } from './chat-service.js';

const roomId = '31d7ebec-706a-40ed-8861-48fabf53ae94';

beforeEach(() => {
  state.messages = [];
  state.ttl = 0;
  zscoreMock.mockReset().mockResolvedValue('1');
  userFindUniqueMock.mockReset().mockResolvedValue({ displayName: 'Mina' });

  const rateCounts = new Map<string, number>();
  evalMock.mockReset().mockImplementation((_script: string, _numKeys: number, key: string) => {
    const count = (rateCounts.get(key) ?? 0) + 1;
    rateCounts.set(key, count);
    return Promise.resolve(count);
  });

  multiMock.mockReset().mockImplementation(() => {
    let key = '';
    let message = '';
    let trimStart = 0;
    let ttl = 0;
    const transaction = {
      rpush: vi.fn((nextKey: string, value: string) => {
        key = nextKey;
        message = value;
        return transaction;
      }),
      ltrim: vi.fn((_nextKey: string, start: number) => {
        trimStart = start;
        return transaction;
      }),
      expire: vi.fn((_nextKey: string, seconds: number) => {
        ttl = seconds;
        return transaction;
      }),
      exec: vi.fn(() => {
        state.messages.push(message);
        state.messages = state.messages.slice(trimStart);
        state.ttl = ttl;
        expect(key).toBe(presenceKeys.roomChat(roomId));
        return Promise.resolve([]);
      }),
    };
    return transaction;
  });
});

describe('sendChatMessage', () => {
  it('rejects a user who is not present in the cottage', async () => {
    zscoreMock.mockResolvedValueOnce(null);

    await expect(sendChatMessage('user-1', { roomId, text: 'hello' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(evalMock).not.toHaveBeenCalled();
    expect(multiMock).not.toHaveBeenCalled();
  });

  it('trims, stores a message, and applies a three-hour TTL', async () => {
    const message = await sendChatMessage('user-1', { roomId, text: '  hello cottage  ' });

    expect(message).toMatchObject({
      userId: 'user-1',
      displayName: 'Mina',
      text: 'hello cottage',
    });
    expect(message.id).toEqual(expect.any(String));
    expect(message.createdAt).toEqual(expect.any(String));
    expect(JSON.parse(state.messages[0] ?? 'null')).toEqual(message);
    expect(state.ttl).toBe(10_800);
    expect(userFindUniqueMock).toHaveBeenCalledTimes(1);
  });

  it('keeps no more than the most recent 100 messages', async () => {
    for (let index = 0; index < 105; index++) {
      await sendChatMessage(`user-${index}`, { roomId, text: `message ${index}` });
    }

    expect(state.messages).toHaveLength(100);
    expect((JSON.parse(state.messages[0] ?? 'null') as ChatMessage).text).toBe('message 5');
    expect((JSON.parse(state.messages.at(-1) ?? 'null') as ChatMessage).text).toBe('message 104');
  });

  it('blocks the sixth message in a ten-second window without storing it', async () => {
    for (let index = 0; index < 5; index++) {
      await sendChatMessage('user-limited', { roomId, text: `message ${index}` });
    }

    const error = await sendChatMessage('user-limited', { roomId, text: 'message 5' }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ChatError);
    expect(error).toMatchObject({ code: 'RATE_LIMITED' });
    expect(state.messages).toHaveLength(5);
  });
});
