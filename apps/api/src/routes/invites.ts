import { Router, type Router as RouterType } from 'express';
import { z } from 'zod';

import { authenticate } from '../middleware/authenticate.js';
import { requireCsrf } from '../middleware/require-csrf.js';
import { limitInviteAccept, limitInvitePreview } from '../middleware/auth-rate-limit.js';
import { acceptInvite, getInvitePreview } from '../services/invites/invite-service.js';
import { AppError } from '../lib/errors.js';

const router: RouterType = Router();

const inviteCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{16,32}$/);

// GET /api/v1/invites/:code
router.get('/:code', limitInvitePreview, async (req, res) => {
  const code = inviteCodeSchema.parse(req.params.code);
  const preview = await getInvitePreview(code);

  res.status(200).json(preview);
});

router.post('/:code/accept', authenticate, requireCsrf, limitInviteAccept, async (req, res) => {
  const code = inviteCodeSchema.parse(req.params.code);

  if (!req.userId) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authentication required.');
  }

  const result = await acceptInvite(code, req.userId);

  res.status(200).json(result);
});

export default router;
