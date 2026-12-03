import { Router, type Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { parseCookie } from 'cookie';

import {
  ACCESS_TOKEN_COOKIE_NAME,
  ACCESS_TOKEN_COOKIE_PATH,
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_PATH,
  REFRESH_TOKEN_TTL_MS,
} from '../constants/auth.js';
import { createAccessToken } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { requireCsrf } from '../middleware/require-csrf.js';
import { login, signup } from '../services/auth/auth-service.js';
import { revokeAuthSession, rotateRefreshToken } from '../services/auth/session-service.js';
import { env } from '../config/env.js';
import { limitLogin, limitSignup } from '../middleware/auth-rate-limit.js';

const router: ExpressRouter = Router();

const signupSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(128),
    displayName: z.string().trim().min(1).max(50),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, 'Invalid timezone.'),
  })
  .strict();

const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();

function getMetadata(
  req: Parameters<typeof router.post>[1] extends never ? never : import('express').Request,
) {
  return {
    userAgent: req.get('user-agent') ?? null,
    ipAddress: req.ip ?? null,
  };
}

function setAuthCookies(
  res: import('express').Response,
  accessToken: string,
  refreshToken: string,
) {
  const secure = env.NODE_ENV === 'production';

  res.cookie(ACCESS_TOKEN_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: ACCESS_TOKEN_COOKIE_PATH,
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(REFRESH_TOKEN_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: REFRESH_TOKEN_COOKIE_PATH,
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
}

function clearAuthCookies(res: import('express').Response) {
  const secure = process.env.NODE_ENV === 'production';
  const options = {
    httpOnly: true,
    secure,
    sameSite: 'lax' as const,
  };

  res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, {
    ...options,
    path: ACCESS_TOKEN_COOKIE_PATH,
  });

  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
    ...options,
    path: REFRESH_TOKEN_COOKIE_PATH,
  });
}

router.post('/signup', limitSignup, async (req, res) => {
  const input = signupSchema.parse(req.body);
  const result = await signup(input, getMetadata(req));
  const accessToken = await createAccessToken(result.user.id);

  setAuthCookies(res, accessToken, result.refreshToken);

  res.status(201).json({ user: result.user });
});

router.post('/login', limitLogin, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const result = await login(input, getMetadata(req));
  const accessToken = await createAccessToken(result.user.id);

  setAuthCookies(res, accessToken, result.refreshToken);

  res.status(200).json({ user: result.user });
});

router.post('/refresh', requireCsrf, async (req, res) => {
  const cookies = parseCookie(req.headers.cookie ?? '');
  const refreshToken = cookies[REFRESH_TOKEN_COOKIE_NAME];

  if (!refreshToken) {
    clearAuthCookies(res);
    throw new AppError('UNAUTHENTICATED', 401, 'Refresh token is missing.');
  }

  try {
    const result = await rotateRefreshToken(refreshToken, getMetadata(req));

    const accessToken = await createAccessToken(result.userId);

    setAuthCookies(res, accessToken, result.refreshToken);
    res.status(204).end();
  } catch (error) {
    clearAuthCookies(res);
    throw error;
  }
});

router.post('/logout', requireCsrf, async (req, res) => {
  const cookies = parseCookie(req.headers.cookie ?? '');
  const refreshToken = cookies[REFRESH_TOKEN_COOKIE_NAME];

  if (refreshToken) {
    await revokeAuthSession(refreshToken);
  }

  clearAuthCookies(res);
  res.status(204).end();
});

export default router;
