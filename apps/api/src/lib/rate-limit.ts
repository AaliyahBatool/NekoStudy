import { redis } from './redis.js';

const RATE_LIMIT_SCRIPT = `
  local count = redis.call('INCR', KEYS[1])

  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end

  return count
`;

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean }> {
  const count = Number(await redis.eval(RATE_LIMIT_SCRIPT, 1, key, String(windowSeconds)));
  return { allowed: count <= limit };
}
