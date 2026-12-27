# Deployment runbook

This runbook describes the deployed NekoStudy v1 setup. Provider limits were checked on 2026-12-22 and can change.

## Live service

The app is available at [https://nekostudy.onrender.com/](https://nekostudy.onrender.com/). One Render free web service runs the Node process. It serves Express API routes, Socket.IO, and the built React app from the same origin.

```mermaid
flowchart LR
    B[Browser] --> R[Render web service<br/>Express + Socket.IO + static web]
    R --> N[Neon Postgres]
    R --> K[Render Key Value<br/>Redis-compatible]
    B --> C[Cloudflare R2 public bucket<br/>scene videos and thumbnails]
```

The browser loads scene assets directly from the public R2 bucket. `ASSET_BASE_URL` supplies the bucket base URL. The API's content security policy allows that configured asset origin for images and media.

## Accounts and services

| Service                     | Use                                           | Configuration source                                            |
| --------------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| Render free web service     | Runs the API, Socket.IO, and built web app    | Render dashboard                                                |
| Neon free Postgres          | Application database                          | Neon dashboard; use the direct connection string for migrations |
| Render Key Value free       | Redis-compatible presence and ephemeral state | Render dashboard; use the service's internal URL                |
| Cloudflare R2 public bucket | Scene videos and thumbnails                   | Cloudflare dashboard; `r2.dev` public development URL           |

Render's filesystem is ephemeral. Do not store persistent application data or uploaded media there.

## Render commands

The API package start script is `node dist/server.js`. Start the deployed service with:

```text
pnpm --filter @nekostudy/api start
```

The Render build command is not recorded in the repository or ADR-015. The deployed build runs Prisma migrations, but the full configured command must be confirmed in the Render dashboard before changing or recreating the service:

```text
TODO: Copy the exact Build Command from the Render service settings.
```

The repository build script is `pnpm build`. It builds the shared package, API, and web app; do not assume that it is the exact Render build command.

## Local configuration note

There is a mismatch in the local development files: `.env.example` uses Postgres host port `5432`, while `docker-compose.yml` publishes the container on host port `5433`. For local use, set `DATABASE_URL` to port `5433`. The configuration files were not changed in this documentation update.

## Environment variables

Set these in Render's environment settings. Never commit actual values.

| Name             | Purpose                                        | Example format                                                     | Source                                               |
| ---------------- | ---------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------- |
| `NODE_ENV`       | Enables production behavior                    | `production`                                                       | Set in Render                                        |
| `PORT`           | HTTP listen port                               | Integer, for example `10000`                                       | Supplied by Render                                   |
| `CLIENT_ORIGIN`  | Allowed browser origin and cookie origin       | `https://<service>.onrender.com`                                   | Render service URL                                   |
| `DATABASE_URL`   | Postgres connection used by app and migrations | `postgresql://<user>:<password>@<host>/<database>?sslmode=require` | Neon connection string; direct string for migrations |
| `REDIS_URL`      | Redis-compatible connection                    | `redis://<internal-host>:<port>`                                   | Render Key Value internal URL                        |
| `JWT_SECRET`     | Signs access tokens                            | At least 32 characters, generated randomly                         | Generate a secret and store in Render                |
| `COOKIE_SECRET`  | Signs cookies                                  | At least 32 characters, generated randomly                         | Generate a separate secret and store in Render       |
| `ASSET_BASE_URL` | Base URL used to resolve scene asset keys      | `https://<bucket>.r2.dev`                                          | Cloudflare R2 public development URL                 |

`DEFAULT_SCENE_ID` is not an environment variable. It is a code constant in `apps/api/src/constants/auth.ts` and currently points to the Rainy Library seed row.

## One-time setup and asset operations

### Database migrations

Use the direct Neon connection string when running migrations. The deployment build runs `prisma migrate deploy`; the exact complete Render build command remains a dashboard TODO above.

To apply migrations manually from the developer machine, set `DATABASE_URL` to the Neon direct connection string and run:

```powershell
pnpm --filter @nekostudy/api exec prisma migrate deploy
```

### Seed scenes

Run the seed once from the developer's PC after migrations. The seed is an upsert: it inserts missing scene rows and updates matching IDs; it does not delete rows that are absent from the seed.

```powershell
pnpm --filter @nekostudy/api exec prisma db seed
```

### Upload scene assets

The seed's keys are relative paths in the R2 bucket. Upload each video and thumbnail with these exact key forms:

```text
scenes/<name>.mp4
thumbnails/<name>.jpg
```

Current key names are:

| Window view      | Video key                  | Thumbnail key                  |
| ---------------- | -------------------------- | ------------------------------ |
| Rainy Library    | `scenes/rainy-library.mp4` | `thumbnails/rainy-library.jpg` |
| Forest Cabin     | `scenes/forest-cabin.mp4`  | `thumbnails/forest-cabin.jpg`  |
| Ocean View       | `scenes/ocean-view.mp4`    | `thumbnails/ocean-view.jpg`    |
| Quiet Cafe       | `scenes/quiet-cafe.mp4`    | `thumbnails/quiet-cafe.jpg`    |
| Beach            | `scenes/beach.mp4`         | `thumbnails/beach.jpg`         |
| Butterfly Meadow | `scenes/butterfly.mp4`     | `thumbnails/butterfly.jpg`     |
| Flower Field     | `scenes/flowers.mp4`       | `thumbnails/flowers.jpg`       |
| Underwater Ocean | `scenes/ocean.mp4`         | `thumbnails/ocean.jpg`         |
| Cloudy Sky       | `scenes/sky.mp4`           | `thumbnails/sky.jpg`           |

### Add a window view

1. Add a scene entry to `apps/api/prisma/seed.ts`, including a unique ID, name, category, video key, and thumbnail key.
2. Upload the video to `scenes/<name>.mp4` and its thumbnail to `thumbnails/<name>.jpg` using the exact keys in the seed entry.
3. Run `pnpm --filter @nekostudy/api exec prisma db seed` against the target database. The upsert updates matching IDs and keeps existing rows not mentioned in the seed.
4. Check that the scene API returns the expected thumbnail and video URLs and that the assets load in the browser.

## Smoke test

- Open the live service and allow time for a sleeping Render service to wake.
- Confirm the Home page loads and window views show their thumbnails.
- Create an account, then create a cottage.
- Copy the permanent door key, open it in a signed-out browser, and confirm the preview loads.
- Sign in or create an account in the second browser and accept the door key.
- Confirm both browsers show the live neighbour list and host.
- Close and reopen the cottage as its owner; check that joining is disabled while closed and the same door key works after reopening.
- Check `/api/v1/health` for Postgres and Redis readiness.

## Troubleshooting

| Symptom                                               | Check                                                                                                                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Startup reports an invalid `CLIENT_ORIGIN`            | It must be a valid URL, including `https://`, and must match the browser origin used by the app.                                                              |
| Browser blocks scene media or thumbnails              | Check `ASSET_BASE_URL`, confirm the R2 objects are public, and confirm the configured origin is allowed by the API content security policy.                   |
| Refresh returns 403 when origins differ               | Set `CLIENT_ORIGIN` to the same origin that serves the web app, then redeploy. The app uses credentialed same-origin cookies and CSRF checks.                 |
| The first page load is slow or shows a loading screen | Render free web services sleep after 15 minutes without inbound traffic. Wait for the service to wake; this commonly takes about a minute.                    |
| R2 assets return 429 or load slowly                   | The `r2.dev` endpoint is rate-limited and may throttle requests. Check the public bucket URL and provider status; use a custom domain for production traffic. |
| Presence is empty after a service restart             | Render Key Value free data is in-memory. The app clears stale presence on startup, so users need to reconnect and rejoin.                                     |

## Free-tier caveats

Checked on 2026-12-22. Recheck provider limits before relying on them.

- [Render free services](https://render.com/docs/free): free web services sleep after 15 minutes without inbound traffic and take about a minute to wake. Their filesystem is ephemeral. Free Key Value is in-memory and can lose all data on restart. Render says free instances are for testing, hobby projects, and previews, not production workloads.
- [Neon plans](https://neon.com/docs/introduction/plans): the free plan has usage and storage limits, and compute suspends after inactivity. The first database query after suspension can be slower.
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/): free operation and storage allowances are limited. [The public `r2.dev` endpoint](https://developers.cloudflare.com/r2/buckets/public-buckets/) is for non-production traffic and is rate-limited; Cloudflare recommends a custom domain for production use.

The current service is a single instance. Redis presence and chat-like ephemeral state are not durable. Shared timer, agenda, notes, chat, focus statistics, and tea break status flow are not implemented.
