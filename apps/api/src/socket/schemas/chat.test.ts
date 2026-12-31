import { describe, expect, it } from 'vitest';

import { chatSendSchema } from './chat.js';

const roomId = '5f43a79c-9656-4dc4-9f61-bc9b28bd34a7';

describe('chatSendSchema', () => {
  it('trims and accepts a valid message', () => {
    expect(chatSendSchema.parse({ roomId, text: '  hello  ' })).toEqual({ roomId, text: 'hello' });
  });

  it('rejects whitespace-only messages and messages over 500 characters', () => {
    expect(chatSendSchema.safeParse({ roomId, text: '   ' }).success).toBe(false);
    expect(chatSendSchema.safeParse({ roomId, text: 'x'.repeat(501) }).success).toBe(false);
  });

  it('rejects unknown fields', () => {
    expect(chatSendSchema.safeParse({ roomId, text: 'hello', extra: true }).success).toBe(false);
  });
});
