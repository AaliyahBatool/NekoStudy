import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';

import { authenticate } from '../middleware/authenticate.js';
import { requireCsrf } from '../middleware/require-csrf.js';
import { limitInviteAccept, limitInvitePreview } from '../middleware/auth-rate-limit.js';
import { acceptInvite, getInvitePreview } from '../services/invites/invite-service.js';
import { AppError } from '../lib/errors.js';

const router: RouterType = Router();

const inviteTokenSchema = z.string().min(1).max(128);

// GET /api/v1/invites/:token
router.get('/:token', limitInvitePreview, async (req, res) => {
  const token = inviteTokenSchema.parse(req.params.token);
  const preview = await getInvitePreview(token);

  res.status(200).json(preview);
});

router.post('/:token/accept', authenticate, requireCsrf, limitInviteAccept, async (req, res) => {
  const token = inviteTokenSchema.parse(req.params.token);

  if (!req.userId) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required.');
  }

  const result = await acceptInvite(token, req.userId);

  res.status(200).json(result);
});

export default router;
