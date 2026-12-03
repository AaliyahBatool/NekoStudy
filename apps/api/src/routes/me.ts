import { Router, type Router as ExpressRouter } from 'express';

import { prisma } from '../lib/db.js';
import { AppError } from '../lib/errors.js';
import { authenticate } from '../middleware/authenticate.js';

const router: ExpressRouter = Router();

router.get('/', authenticate, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    select: {
      id: true,
      email: true,
      displayName: true,
      timezone: true,
      createdAt: true,
      _count: {
        select: {
          ownedRooms: true,
        },
      },
    },
  });

  if (!user) {
    throw new AppError('UNAUTHENTICATED', 401, 'User no longer exists.');
  }

  const { _count, ...safeUser } = user;

  res.status(200).json({
    user: safeUser,
    ownedRoomCount: _count.ownedRooms,
  });
});

export default router;
