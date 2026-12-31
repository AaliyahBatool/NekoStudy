import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { evalMock } = vi.hoisted(() => ({ evalMock: vi.fn() }));

vi.mock('./redis.js', () => ({ redis: { eval: evalMock } }));

import { consumeRateLimit } from './rate-limit.js';

describe('consumeRateLimit', () => {
  const counts = new Map<string, { count: number; expiresAt: number }>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'));
    counts.clear();
    evalMock.mockImplementation(
      (_script: string, _keyCount: number, key: string, windowSeconds: string) => {
        let entry = counts.get(key);
        if (!entry || entry.expiresAt <= Date.now()) {
          entry = { count: 0, expiresAt: Date.now() + Number(windowSeconds) * 1000 };
        }
        entry.count++;
        counts.set(key, entry);
        return Promise.resolve(entry.count);
      },
    );
  });

  afterEach(() => vi.useRealTimers());

  it('allows requests up to the limit, then blocks', async () => {
    await expect(consumeRateLimit('test:chat', 2, 10)).resolves.toEqual({ allowed: true });
    await expect(consumeRateLimit('test:chat', 2, 10)).resolves.toEqual({ allowed: true });
    await expect(consumeRateLimit('test:chat', 2, 10)).resolves.toEqual({ allowed: false });
  });

  it('allows requests again after the window expires', async () => {
    await consumeRateLimit('test:login', 1, 10);
    await expect(consumeRateLimit('test:login', 1, 10)).resolves.toEqual({ allowed: false });

    vi.advanceTimersByTime(10_000);

    await expect(consumeRateLimit('test:login', 1, 10)).resolves.toEqual({ allowed: true });
  });
});
