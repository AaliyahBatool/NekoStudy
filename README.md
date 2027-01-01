<div align="center">

<img width="2000" height="570" alt="NekoStudy-cropped" src="https://github.com/user-attachments/assets/3f9a6771-174e-4d6b-a8b5-ef67c3bdbbb5" />


**A real-time study app built around calm window views and small shared study cottages.**

Join a cottage with a door key, share a synchronized focus timer with your neighbours, chat, and study together against a looping scene.

[![CI](https://github.com/AaliyahBatool/NekoStudy/actions/workflows/ci.yml/badge.svg)](https://github.com/AaliyahBatool/NekoStudy/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![Node](https://img.shields.io/badge/Node-22-339933?logo=node.js&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-realtime-010101?logo=socket.io&logoColor=white)
![Postgres](https://img.shields.io/badge/PostgreSQL-Prisma-4169e1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-presence%20%26%20limits-dc382d?logo=redis&logoColor=white)

### [▶ Live demo: nekostudy.onrender.com](https://nekostudy.onrender.com/)


</div>

<!--
Add after capturing (keep files small, ~1200px wide):
<p align="center"><img src="docs/images/demo.gif" alt="Two windows sharing a timer and chat" width="860"></p>
-->

---

## Contents

[Features](#features) · [Screenshots](#screenshots) · [Architecture](#architecture) · [How it works](#how-it-works) · [Engineering highlights](#engineering-highlights) · [Tech stack](#tech-stack) · [API overview](#api-overview) · [Getting started](#getting-started) · [Testing and CI](#testing-and-ci) · [Documentation](#documentation) · [Limits and roadmap](#known-limits-and-roadmap)

---

## Features

| Area                      | What you can do                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Accounts**              | Sign up, sign in, stay signed in with rotating refresh tokens, sign out                                                               |
| **Cottages**              | Create up to five cottages, pick a window view, rename, change timer lengths, close, reopen, delete, or leave                         |
| **Door keys**             | Every cottage has a permanent door key link. Anyone with it gets a preview (open, closed or full) and can join after signing in      |
| **Window views**          | Nine looping scene videos with poster images, served from Cloudflare R2, with reduced-motion support                                  |
| **Live neighbours**       | See who is in the cottage right now. Joins, leaves and host changes appear instantly, across every tab                                |
| **Shared timer**          | The host starts, pauses, resumes, skips or resets. Everyone sees the same countdown, and focus, tea break and long tea break cycle   |
| **Focus sessions**        | When a focus block completes, a study session is recorded for every neighbour who was present                                         |
| **Cottage chat**          | Ephemeral real-time chat (last 100 messages, 3-hour expiry, never stored in Postgres) with a per-user rate limit                      |
| **Resilient connections** | A "reconnecting" state, automatic re-join with a fresh snapshot, and timers that survive refreshes, second devices and server restarts |

> The UI uses a small vocabulary: cottage (room), neighbour (member), door key (invite link), window view (scene), tea break (break). Code, API and database keep the plain names; see the [glossary](docs/glossary.md).

## Screenshots

<!--
Uncomment after adding the files:

| Home | Cottage |
| --- | --- |
| ![Home](docs/images/home.png) | ![Cottage with timer and chat](docs/images/cottage.png) |

| Door key invite | Mobile |
| --- | --- |
| ![Invite](docs/images/invite.png) | ![Mobile cottage](docs/images/mobile.png) |
-->

_Screenshots coming soon. Meanwhile, try the [live demo](https://nekostudy.onrender.com/)._

---

## Architecture

One Node process serves the REST API, Socket.IO and the built React app from the same origin, so cookies, CORS and WebSocket upgrades stay simple. Postgres holds durable data, Redis holds fast, disposable state, and scene media comes straight from a public Cloudflare R2 bucket.

```mermaid
flowchart LR
    subgraph Browser
        W[React app<br/>Vite · TanStack Query]
    end

    subgraph Render["Render web service (one process)"]
        direction TB
        A[Express REST API<br/>/api/v1]
        S[Socket.IO server]
        T[Timer scheduler<br/>in-process setTimeout]
        ST[Static web build]
    end

    PG[(Neon Postgres<br/>users · cottages · timers<br/>auth sessions · study sessions)]
    RD[(Redis-compatible<br/>presence · chat<br/>rate-limit counters)]
    R2[(Cloudflare R2<br/>scene videos + thumbnails)]

    W -- "HTTPS + cookies" --> A
    W -- "WebSocket (cookie auth)" --> S
    W -- "static files" --> ST
    W -- "video and posters" --> R2
    A --> PG
    A --> RD
    S --> PG
    S --> RD
    T --> PG
    T --> S
```

### Where each kind of data lives

| Data                                                                      | Store           | Why                                                             |
| ------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------- |
| Users, cottages, memberships, timer state, auth sessions, study sessions  | **Postgres**    | Durable, relational, needs transactions and constraints         |
| Who is present, which cottage a user is active in, disconnect deadlines   | **Redis**       | Changes every few seconds and should vanish on disconnect       |
| Chat (last 100, 3 h TTL) and rate-limit counters                          | **Redis**       | Ephemeral by design (privacy), with expiry for free             |
| Scene videos and thumbnails                                               | **Cloudflare R2** | Cheap storage, no egress fees, loaded directly by the browser |
| The cottage host                                                          | _derived_       | Owner if present, otherwise the earliest-joined present neighbour. Never stored, so it cannot go stale |

### Data model

```mermaid
erDiagram
    USERS ||--o{ ROOMS : owns
    USERS ||--o{ ROOM_MEMBERS : joins
    ROOMS ||--o{ ROOM_MEMBERS : contains
    SCENES ||--o{ ROOMS : "is the view of"
    ROOMS ||--o| ROOM_TIMERS : has
    USERS ||--o{ STUDY_SESSIONS : records
    ROOMS o|--o{ STUDY_SESSIONS : "logged in"
    USERS ||--o{ AUTH_SESSIONS : "signs in with"

    ROOMS {
        uuid id PK
        string name
        string invite_code UK "permanent door key"
        int focus_min
        int short_break_min
        int long_break_min
        int cycles_before_long
        timestamptz closed_at
    }
    ROOM_TIMERS {
        uuid room_id PK
        string mode "idle | focus | short_break | long_break"
        timestamptz started_at
        int duration_ms
        timestamptz paused_at
        int accumulated_ms
        int cycle_count
        int version "guards stale updates"
    }
    STUDY_SESSIONS {
        uuid id PK
        int focused_seconds
        timestamptz started_at
        timestamptz ended_at
    }
    AUTH_SESSIONS {
        uuid id PK
        uuid family_id "one device or login"
        string token_hash UK
        timestamptz revoked_at
    }
```

<sub>Simplified. The full schema is in [docs/er-diagram.md](docs/er-diagram.md).</sub>

---

## How it works

### Joining a cottage

Authentication happens once, in the Socket.IO handshake, using the httpOnly cookie. The server never trusts a user id sent by the client. Every tab of a user joins a private `user:{id}` channel, so a join in one tab moves them in all tabs.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant S as Socket.IO server
    participant PG as Postgres
    participant R as Redis

    B->>S: connect (access-token cookie in handshake)
    S-->>B: connected, socket joins user:{id}
    B->>S: room:join {roomId}
    S->>PG: begin tx, take advisory lock for the cottage
    S->>PG: member? banned? closed? (join context)
    S->>R: add to presence sorted set, set active cottage
    S-->>B: presence:joined / host:changed to other neighbours
    S->>PG: load room, timer, settings
    S->>R: load present neighbours and recent chat
    S-->>B: room:snapshot (ack) including serverTime
```

### The shared timer

The timer is **stored as timestamps, not ticks**. No process counts seconds; clients compute `remaining = duration − elapsed` from the stored `startedAt` and a server clock offset measured with `time:sync`. That is why it survives refreshes, late joiners and restarts.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Idle
    Idle --> Focus: start
    Focus --> ShortBreak: time up (logs sessions)
    Focus --> LongBreak: time up on the last round (logs sessions)
    Focus --> ShortBreak: skip (no session)
    ShortBreak --> Idle: time up or skip
    LongBreak --> Idle: time up or skip
    Focus --> Idle: reset
    ShortBreak --> Idle: reset
    LongBreak --> Idle: reset

    note right of Focus
        pause and resume work in
        any running block
    end note
```

What happens when the host presses **Start**, and when the block ends:

```mermaid
sequenceDiagram
    autonumber
    participant H as Host browser
    participant S as Server
    participant PG as Postgres
    participant R as Redis
    participant N as Neighbours

    H->>S: timer:start {roomId, expectedVersion}
    S->>PG: tx + cottage lock
    S->>R: is caller present and the derived host?
    S->>PG: version matches? apply state machine, save, version+1
    S-->>N: timer:state {timer, reason: started} (after commit)
    S-->>H: ack {ok, timer}
    Note over S: schedule setTimeout for the remaining time

    Note over S: ...focus block ends...
    S->>PG: tx + cottage lock, re-read the timer (idempotent)
    S->>R: who is present right now?
    S->>PG: complete block, start the tea break, insert study_sessions
    S-->>N: timer:state {reason: completed}
    Note over S: schedule the break
```

Correctness details:

- **Version guard:** every action carries `expectedVersion`. A stale click, such as two tabs or a block that just finished, gets `STALE_STATE` instead of acting on the wrong block.
- **Locking:** a per-cottage Postgres advisory lock serialises actions, joins and completion.
- **Restart safety:** on boot the server reloads every running timer, reschedules it or completes it if overdue. Completion retries a few times on transient database errors.
- **Pure core:** all transitions live in one side-effect-free module with its own tests.

### Chat with a per-user rate limit

```mermaid
flowchart LR
    M[chat:send<br/>roomId, text] --> V{valid?<br/>1-500 chars}
    V -- no --> E1[INVALID_PAYLOAD]
    V -- yes --> P{present in<br/>the cottage?}
    P -- no --> E2[FORBIDDEN]
    P -- yes --> L{under 5 messages<br/>per 10 s?<br/>Redis counter}
    L -- no --> E3[RATE_LIMITED<br/>nothing stored]
    L -- yes --> ST[RPUSH + LTRIM 100 + EXPIRE 3 h]
    ST --> BC[broadcast chat:message<br/>to the cottage]
```

### Sessions and token rotation

```mermaid
flowchart TD
    Q[POST /auth/refresh<br/>httpOnly cookie + CSRF header] --> H[hash the token and look it up]
    H --> LK[lock the session family]
    LK --> C{token still the<br/>current one?}
    C -- yes --> RO[issue new access + refresh token<br/>mark old one replaced]
    C -- "no (already used)" --> RV[reuse detected:<br/>revoke the whole family]
    RV --> OUT[user must sign in again]
```

---

## Engineering highlights

- **Server-authoritative real time.** The timer, presence and host are decided on the server. Clients only render state and send intents, each carrying a version.
- **Concurrency control.** Postgres advisory locks serialise per-cottage actions and per-token-family refreshes. A per-user lock serialises each user's joins, and a user has presence in only one cottage at a time.
- **Redis for what is ephemeral.** Presence (a sorted set whose order gives the derived host), a grace period on disconnect, capped chat and rate-limit counters, all with expiry.
- **Security basics done properly.** argon2id password hashing, 15-minute access tokens, rotating refresh tokens with reuse detection, httpOnly SameSite cookies, a CSRF header plus an Origin check, rate limits on login, signup and invites, a content security policy, and strict zod validation on every REST and socket payload.
- **Failure handling.** Acks never fire twice, broadcasts happen only after commits, reconnects re-join and replace state from a fresh snapshot, and the server clears stale presence on boot.
- **Documented decisions.** [18 architecture decision records](docs/adr/README.md), each with trade-offs and a "be ready to answer" section.
- **Tested with real dependencies.** 180+ automated tests run against real Postgres and Redis, including concurrency cases such as two simultaneous timer starts. CI runs lint, formatting, typecheck, migrations, tests and the build on every push.

---

## Tech stack

| Layer      | Technology                                                                          |
| ---------- | ----------------------------------------------------------------------------------- |
| Language   | TypeScript everywhere (pnpm workspaces monorepo)                                    |
| Frontend   | React 19, Vite, React Router, TanStack Query, CSS Modules, Socket.IO client         |
| Backend    | Node 22, Express 5, Socket.IO, zod, pino                                            |
| Data       | PostgreSQL (Neon) with Prisma, Redis-compatible Key Value (ioredis)                 |
| Media      | Cloudflare R2 public bucket                                                         |
| Quality    | Vitest, ESLint, Prettier, Husky and lint-staged, GitHub Actions                     |
| Deployment | Render web service (API, sockets and static web in one process), Neon, R2           |

## API overview

REST routes live under `/api/v1`. Unsafe methods need the `x-csrf-protection: 1` header and a matching `Origin`.

| Method and path                              | Auth | Purpose                                          |
| -------------------------------------------- | ---- | ------------------------------------------------ |
| `POST /auth/signup` · `login`                | -    | Create an account or sign in (rate limited)      |
| `POST /auth/refresh` · `logout`              | cookie | Rotate the refresh token or end the session    |
| `GET /me`                                    | ✔    | Current user                                     |
| `GET /scenes` · `GET /scenes/:id`            | -    | Window views                                     |
| `POST /rooms` · `GET /rooms`                 | ✔    | Create (max 5 owned) and list your cottages      |
| `GET /rooms/:id` · `PATCH /rooms/:id`        | ✔    | Cottage details · owner updates name, view, timer lengths |
| `POST /rooms/:id/close` · `reopen`           | owner | Close or reopen a cottage                       |
| `DELETE /rooms/:id`                          | owner | Delete a cottage                                |
| `DELETE /rooms/:id/members/me`               | ✔    | Leave a cottage                                  |
| `GET /invites/:code`                         | -    | Door key preview: valid, closed or full          |
| `POST /invites/:code/accept`                 | ✔    | Join through a door key                          |
| `GET /health` · `/health/live`               | -    | Readiness (Postgres and Redis) and liveness      |

Socket.IO events:

| Event                                                                  | Direction        | Purpose                                      |
| ---------------------------------------------------------------------- | ---------------- | -------------------------------------------- |
| `time:sync`                                                            | client → server  | Measure the server clock offset              |
| `room:join` · `room:leave`                                             | client → server  | Enter or leave a cottage (ack with snapshot) |
| `timer:start` · `pause` · `resume` · `reset` · `skip`                  | client → server  | Host timer controls with `expectedVersion`   |
| `chat:send`                                                            | client → server  | Send a message                               |
| `room:snapshot`                                                        | server → client  | Full state after joining                     |
| `presence:joined` · `presence:left` · `host:changed`                   | server → cottage | Live neighbour list                          |
| `timer:state` · `chat:message`                                         | server → cottage | Timer changes and new messages               |
| `room:left` · `room:closed` · `room:deleted`                           | server → client  | Leaving, closing and deletion                |

Full details: [REST API](docs/rest-api.md) · [WebSocket events](docs/websocket-events.md).

---

## Getting started

**Requirements:** Node 22 (see `.nvmrc`), pnpm 10 and Docker.

```powershell
Copy-Item .env.example .env       # macOS/Linux: cp .env.example .env
docker compose up -d              # Postgres 16 and Redis 7
pnpm install
pnpm --filter @nekostudy/shared build
pnpm --filter @nekostudy/api exec prisma migrate deploy
pnpm --filter @nekostudy/api exec prisma db seed
pnpm dev
```

- Web app: <http://localhost:5173> · API: <http://localhost:4000> · readiness check: `/api/v1/health`
- Docker Compose publishes Postgres on host port **5433**. Set the port in your local `DATABASE_URL` to 5433 before migrating ([details](docs/deployment.md#local-configuration-note)).
- Production build: `pnpm build`.

### Environment variables

| Variable                          | Purpose                                                      |
| --------------------------------- | ------------------------------------------------------------ |
| `NODE_ENV`, `PORT`                | Runtime mode and listen port                                 |
| `CLIENT_ORIGIN`                   | Allowed browser origin (CORS, CSRF Origin check, cookies)    |
| `DATABASE_URL`                    | Postgres connection string                                   |
| `REDIS_URL`                       | Redis connection string                                      |
| `JWT_SECRET`, `COOKIE_SECRET`     | Random secrets of at least 32 characters                     |
| `ASSET_BASE_URL`                  | Base URL of the scene media bucket                           |

Never commit real values. Production setup is in the [deployment runbook](docs/deployment.md).

## Testing and CI

```powershell
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test          # needs Postgres and Redis; copy .env.test.example to .env.test first
pnpm build
```

Husky runs ESLint and Prettier on staged files before each commit, and GitHub Actions runs the whole list above against real Postgres and Redis service containers.

## Repository layout

```text
apps/
  api/        Express + Socket.IO backend
    src/routes/      REST routes
    src/socket/      socket handlers and payload schemas
    src/services/    auth, rooms, presence, timer, chat, invites, scenes
    prisma/          schema, migrations and seed
  web/        React + Vite frontend
    src/pages/       Home, Cottage, Invite, Auth
    src/components/  timer, chat, door key, header and more
packages/
  shared/     socket event types and constants shared by both apps
docs/         requirements, data model, API specs, deployment and ADRs
```

## Documentation

| Doc                                          | Contents                                                      |
| -------------------------------------------- | ------------------------------------------------------------- |
| [SRS](docs/srs.md)                           | Requirements and current implementation status                |
| [ADRs](docs/adr/README.md)                   | Architecture decisions with trade-offs                        |
| [Data model](docs/er-diagram.md)             | Full Prisma-aligned ER diagram                                |
| [REST API](docs/rest-api.md)                 | Implemented and planned endpoints                             |
| [WebSocket events](docs/websocket-events.md) | Implemented and planned socket events                         |
| [Deployment runbook](docs/deployment.md)     | Services, environment variables, operations, troubleshooting  |
| [UI glossary](docs/glossary.md)              | Cottage, neighbour, door key, window view and tea break       |
| [Asset licences](LICENSES.md)                | Sources and licences of media, fonts and branding             |

## Known limits and roadmap

**Limits**

- The service runs as a **single instance**. Per-user locks and the timer scheduler are in-process, so scaling out needs a distributed scheduler and the Socket.IO Redis adapter ([ADR-017](docs/adr/017-in-process-timer-scheduling.md)).
- Render's free tier sleeps after 15 minutes idle, and its free Key Value data can be lost on restart. Presence is rebuilt on boot and chat is ephemeral by design.
- Focus sessions are logged only for blocks that complete while the server is running; a block that ends during downtime completes on the next start without logging.
- The public `r2.dev` endpoint is rate-limited and intended for development traffic.

**Roadmap**

- Agenda, notes, focus statistics and streaks
- Neighbour status and moderation tools
- A production asset domain and a load test of the socket layer

## License

To be decided. Media assets and fonts are tracked in [LICENSES.md](LICENSES.md).

---

<div align="center">
<sub>Built by <a href="https://github.com/AaliyahBatool">Aaliyah Batool</a> as a real-time systems project.</sub>
</div>
