# NekoStudy

A real-time study app built around calm window views and small study cottages. The first deployed version includes account access, cottage creation and management, permanent door keys, and a live neighbour list.

> **Status: deployed v1.** The Home, Cottage, Invite, and Auth pages are available in the [live demo](https://nekostudy.onrender.com/). This is a free-tier deployment; after 15 minutes without traffic, the first request can take about a minute while the service wakes.

## Implemented

- Sign up, sign in, refresh, and sign out with rotating refresh tokens
- Browse window views and create up to five owned cottages
- List, view, update, close, reopen, delete, and leave cottages
- Permanent door keys with a preview and join flow
- Live presence, neighbour list, and host handoff over Socket.IO
- Ephemeral cottage chat with per-user rate limiting
- Shared timer with host controls, synchronized countdowns, and focus-session logging
- Reduced-motion handling for scene video
- React pages for Home, Cottage, Invite, and Auth

## Roadmap

- Agenda, notes, focus statistics, and streaks
- Neighbour status controls and moderation
- Production asset domain and deployment improvements

## Live demo

[Open NekoStudy](https://nekostudy.onrender.com/)

The Render free web service sleeps after 15 minutes without inbound traffic. Its first request after sleeping can take about a minute.

## Screenshots

<!-- TODO: Add a Home page screenshot. -->

<!-- TODO: Add a Cottage page screenshot. -->

<!-- TODO: Add an Invite page screenshot. -->

## Architecture

```mermaid
flowchart LR
    B[Browser: React web app] --> R[Render free web service<br/>Express API + Socket.IO + static web]
    R --> N[Neon Postgres]
    R --> K[Render Key Value<br/>Redis-compatible]
    B --> O[Cloudflare R2<br/>scene videos and thumbnails]
```

The Node process serves the API, Socket.IO, and built web app from one origin. Scene media is served directly from the public R2 bucket through `ASSET_BASE_URL`.

## Tech stack

TypeScript · pnpm workspaces · React + Vite · Node + Express + Socket.IO · PostgreSQL + Prisma · Redis-compatible Key Value · zod · Vitest · ESLint + Prettier · pino · Docker Compose · GitHub Actions

## Repository layout

```text
apps/
  web/        React + Vite frontend
  api/        Express + Socket.IO backend
packages/
  shared/     shared schemas and socket types
docs/         requirements, data model, API specs, and ADRs
```

## Getting started

Requirements: Node 22 (see `.nvmrc`) and pnpm 10.

```powershell
Copy-Item .env.example .env
docker compose up -d
pnpm install
pnpm --filter @nekostudy/shared build
pnpm --filter @nekostudy/api exec prisma migrate deploy
pnpm --filter @nekostudy/api exec prisma db seed
pnpm dev
```

For local Docker Compose, Postgres is published on host port `5433`. Set the local `DATABASE_URL` port to `5433` before running migrations. The committed example currently uses `5432`; see the [local configuration note](docs/deployment.md#local-configuration-note).

The API and web app run on their configured local ports. The API readiness endpoint is `/api/v1/health`; it checks Postgres and Redis. To create a production build locally, run `pnpm build`.

## Tests

Start Postgres and Redis, copy `.env.test.example` to `.env.test`, apply the test database migrations, then run:

```powershell
pnpm test
pnpm typecheck
pnpm lint
pnpm format:check
```

## Documentation

| Doc                                                   | Contents                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| [Deployment runbook](docs/deployment.md)              | Deployed services, environment variables, operations, and troubleshooting |
| [SRS](docs/srs.md)                                    | Product requirements and current implementation status                    |
| [Data model](docs/er-diagram.md)                      | Prisma data model                                                         |
| [REST API](docs/rest-api.md)                          | Implemented and planned endpoints                                         |
| [WebSocket events](docs/websocket-events.md)          | Implemented and planned socket events                                     |
| [UI glossary](docs/glossary.md)                       | User-facing terminology                                                   |
| [Asset licences](LICENSES.md)                         | Sources and licences to record for media, fonts, and branding             |
| [ADRs](docs/adr/README.md)                            | Architecture decisions                                                    |
| [Historical setup checklist](docs/setup-checklist.md) | Original build-order checklist                                            |

## Known limits

- The Render service runs as a single instance.
- Render's free web service sleeps after 15 minutes without inbound traffic; waking takes about a minute.
- Render Key Value free data is in-memory and can be lost when the service restarts. Presence is cleared at startup; it is not durable storage.
- The public `r2.dev` endpoint is rate-limited and intended for development traffic.
- Agenda, notes, focus statistics, and tea break status flow are not implemented yet.

## Deployment

See the [deployment runbook](docs/deployment.md).

## License

TBD.
