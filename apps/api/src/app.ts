import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { AppError } from './lib/errors.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import { errorHandler } from './middleware/error-handler.js';
import healthRouter from './routes/health.js';
import scenesRouter from './routes/scenes.js';
import authRouter from './routes/auth.js';
import meRouter from './routes/me.js';
import roomsRouter from './routes/rooms.js';
import invitesRouter from './routes/invites.js';

const app: Express = express();

// Render's reverse proxy is the first trusted hop.
app.set('trust proxy', 1);

// 1. Assign a unique ID to every incoming request.
app.use(requestIdMiddleware);

// 2. Log incoming HTTP requests and their responses.
app.use(
  pinoHttp({
    logger,
    customProps: (_req, res) => {
      const locals = res.locals as { requestId: string };

      return {
        requestId: locals.requestId,
      };
    },
  }),
);

// 3. Add security-related HTTP headers.
const assetOrigin = new URL(env.ASSET_BASE_URL).origin;
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'img-src': ["'self'", 'data:', assetOrigin],
        'media-src': ["'self'", assetOrigin],
        'connect-src': ["'self'"],
        'style-src': ["'self'", 'https://fonts.googleapis.com'],
        'style-src-elem': ["'self'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com'],
      },
    },
  }),
);

// 4. Allow requests only from our configured frontend origin.
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
  }),
);

// 5. Parse JSON request bodies, with a size limit.
app.use(express.json({ limit: '100kb' }));

// 6. Serve local scene assets during development and tests only.
const sceneAssetsDirectory = fileURLToPath(new URL('../public/scenes-assets/', import.meta.url));

if (env.NODE_ENV !== 'production') {
  app.use(
    '/assets',
    helmet.crossOriginResourcePolicy({
      policy: 'cross-origin',
    }),
    express.static(sceneAssetsDirectory, {
      dotfiles: 'deny',
      index: false,
      fallthrough: false,
      maxAge: 0,
    }),
  );
}

// 7. API routes.
app.use('/api/v1/health', healthRouter);
app.use('/api/v1/scenes', scenesRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/me', meRouter);
app.use('/api/v1/rooms', roomsRouter);
app.use('/api/v1/invites', invitesRouter);

// 8. Serve the web app from the same origin in production.
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url));

if (env.NODE_ENV === 'production' && fs.existsSync(webDist)) {
  app.use(express.static(webDist, { index: false, maxAge: '1h' }));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) return next();
    res.sendFile('index.html', { root: webDist });
  });
}

// 9. Unknown routes become standard 404 errors.
app.use((_req, _res, next) => {
  next(new AppError('NOT_FOUND', 404, 'Route not found'));
});

// 10. Error handler must be registered last.
app.use(errorHandler);

export default app;
