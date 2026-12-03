import type { RequestHandler } from 'express';
import { parseCookie } from 'cookie';

import { ACCESS_TOKEN_COOKIE_NAME } from '../constants/auth.js';
import { verifyToken } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';

export const authenticate: RequestHandler = async (req, _res, next) => {
  try {
    const cookies = parseCookie(req.headers.cookie ?? '');
    const token = cookies[ACCESS_TOKEN_COOKIE_NAME];

    if (!token) {
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication is required.');
    }

    const payload = await verifyToken(token);

    if (!payload) {
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid or expired access token.');
    }

    req.userId = payload.userId;
    next();
  } catch (error) {
    next(error);
  }
};
