import type { RequestHandler } from 'express';

import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '../constants/auth.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

export const requireCsrf: RequestHandler = (req, _res, next) => {
  const origin = req.get('origin');
  const csrfHeader = req.get(CSRF_HEADER_NAME);

  if ((origin !== undefined && origin !== env.CLIENT_ORIGIN) || csrfHeader !== CSRF_HEADER_VALUE) {
    next(new AppError('FORBIDDEN', 403, 'CSRF validation failed.'));
    return;
  }

  next();
};
