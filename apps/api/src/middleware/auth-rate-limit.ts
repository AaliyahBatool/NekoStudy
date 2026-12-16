import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';

import { AppError } from '../lib/errors.js';
import { redis } from '../lib/redis.js';

const RATE_LIMIT_SCRIPT = `
  local count = redis.call('INCR', KEYS[1])

  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end

  return count
`;

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function getClientIp(req: Parameters<RequestHandler>[0]): string {
  return req.ip ?? 'unknown';
}

function createRateLimiter(
  limit: number,
  windowSeconds: number,
  getIdentifier: (req: Parameters<RequestHandler>[0]) => string,
): RequestHandler {
  return async (req, _res, next) => {
    try {
      const identifier = getIdentifier(req);
      const key = `nekostudy:auth-rate-limit:${hash(identifier)}`;

      const count = Number(await redis.eval(RATE_LIMIT_SCRIPT, 1, key, String(windowSeconds)));

      if (count > limit) {
        next(
          new AppError(
            'RATE_LIMITED',
            429,
            'Too many authentication attempts. Please try again later.',
          ),
        );
        return;
      }

      next();
    } catch {
      next(new AppError('INTERNAL', 503, 'Authentication is temporarily unavailable.'));
    }
  };
}

export const limitSignup: RequestHandler = createRateLimiter(
  5,
  60 * 60,
  (req) => `signup:${getClientIp(req)}`,
);

export const limitLogin: RequestHandler = createRateLimiter(5, 60, (req) => {
  const body: unknown = req.body;
  const emailValue =
    typeof body === 'object' && body !== null && 'email' in body ? body.email : undefined;

  const email = typeof emailValue === 'string' ? emailValue.trim().toLowerCase() : 'invalid-email';

  return `login:${getClientIp(req)}:${email}`;
});

export const limitInvitePreview: RequestHandler = createRateLimiter(
  30,
  60,
  (req) => `invite-preview:${getClientIp(req)}`,
);

export const limitInviteAccept: RequestHandler = createRateLimiter(
  10,
  60,
  (req) => `invite-accept:${req.userId ?? 'anonymous'}`,
);

export const limitInviteCreation: RequestHandler = createRateLimiter(
  10,
  60 * 60,
  (req) => `invite-create:${req.userId ?? 'anonymous'}`,
);
