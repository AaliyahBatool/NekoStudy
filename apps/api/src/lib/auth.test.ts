import { describe, expect, it } from 'vitest';

import {
  createAccessToken,
  generateRefreshToken,
  hashPassword,
  hashRefreshToken,
  verifyPassword,
  verifyToken,
} from './auth.js';

const userId = 'b2000000-0000-4000-8000-000000000001';

describe('Authentication utilities', () => {
  it('hashes passwords using Argon2id and verifies the original password', async () => {
    const password = 'Correct-Horse-Battery-42!';
    const passwordHash = await hashPassword(password);

    expect(passwordHash).not.toBe(password);
    expect(passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(password, passwordHash)).toBe(true);
    expect(await verifyPassword('Wrong-Password!', passwordHash)).toBe(false);
  });

  it('creates and verifies access tokens', async () => {
    const token = await createAccessToken(userId);

    await expect(verifyToken(token)).resolves.toEqual({ userId });
  });

  it('rejects malformed access tokens', async () => {
    await expect(verifyToken('not-a-jwt')).resolves.toBeNull();
  });

  it('generates cryptographically random refresh tokens', () => {
    const first = generateRefreshToken();
    const second = generateRefreshToken();

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('stores a deterministic SHA-256 hash rather than the raw refresh token', () => {
    const token = generateRefreshToken();
    const hash = hashRefreshToken(token);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);
    expect(hashRefreshToken(token)).toBe(hash);
  });
});
