# REST API

Base path: `/api/v1`. This document distinguishes endpoints implemented in the current code from planned endpoints. Route handlers and validation in `apps/api/src/routes` are the source of truth.

## Conventions

- Authenticated HTTP requests use the access-token cookie. Refresh tokens are rotated by the refresh endpoint.
- State-changing authenticated requests require the CSRF header `x-csrf-protection: 1`.
- IDs are UUIDs. Timestamps are ISO 8601 strings.
- JSON validation errors and application errors use the API's standard `{ error: { code, message } }` response shape.
- Window view asset URLs are resolved from stored asset keys using `ASSET_BASE_URL`.

## Implemented endpoints

### Health

| Method | Path           | Auth | Behavior                                                                 |
| ------ | -------------- | ---- | ------------------------------------------------------------------------ |
| GET    | `/health/live` | No   | Returns 200 when the process responds.                                   |
| GET    | `/health`      | No   | Checks Postgres and Redis; returns 200 when both respond, otherwise 503. |

### Authentication and account

| Method | Path            | Auth                  | Behavior                                                                                                                                  |
| ------ | --------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/signup`  | No                    | Creates the account, default cottage, settings, and initial timer; sets access and refresh cookies. Returns 201 and the safe user object. |
| POST   | `/auth/login`   | No                    | Checks credentials, creates a refresh session, and sets cookies. Returns 200 and the safe user object.                                    |
| POST   | `/auth/refresh` | Refresh cookie + CSRF | Rotates the refresh token and access cookie. Returns 204.                                                                                 |
| POST   | `/auth/logout`  | CSRF                  | Revokes the presented refresh session when present and clears auth cookies. Returns 204.                                                  |
| GET    | `/me`           | Yes                   | Returns the safe user object and owned cottage count.                                                                                     |

Signup is limited to 5 requests per IP per hour. Login is limited to 5 requests per IP and normalized email per minute.

### Window views

| Method | Path                | Auth | Behavior                                             |
| ------ | ------------------- | ---- | ---------------------------------------------------- |
| GET    | `/scenes?category=` | No   | Lists window views, optionally filtered by category. |
| GET    | `/scenes/:id`       | No   | Returns one window view or 404.                      |

### Cottages

`MAX_OWNED_ROOMS` is 5. A signup-created default cottage counts toward the owner's limit.

| Method | Path                        | Auth          | Behavior                                                                                                                                                              |
| ------ | --------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/rooms`                    | Yes + CSRF    | Creates a cottage from `{ name, sceneId }`, with membership, timer record, and permanent door key. Returns 201. Returns `ROOM_LIMIT` when the owner already has five. |
| GET    | `/rooms`                    | Yes           | Lists owned cottages and open cottages the user belongs to. Closed cottages and banned memberships are omitted for non-owners.                                        |
| GET    | `/rooms/:roomId`            | Yes           | Returns an owned or actively joined cottage. The owner response includes `inviteUrl`; other members do not receive it.                                                |
| PATCH  | `/rooms/:roomId`            | Owner + CSRF  | Updates cottage name or timer settings. Bounds: focus 1–180, short break 1–30, long break 1–60, cycles before long break 1–8.                                         |
| POST   | `/rooms/:roomId/close`      | Owner + CSRF  | Closes idempotently, stops the persisted timer, clears live presence, and disables joining with the door key. Membership and the same key remain.                     |
| POST   | `/rooms/:roomId/reopen`     | Owner + CSRF  | Reopens the cottage and restores the same permanent door key.                                                                                                         |
| DELETE | `/rooms/:roomId`            | Owner + CSRF  | Deletes the cottage. Study sessions remain with their `roomId` set to null. Returns 204.                                                                              |
| DELETE | `/rooms/:roomId/members/me` | Member + CSRF | Removes the caller from the cottage and active presence. Owners receive 409; non-members and banned users receive 404. Returns 204.                                   |

Room responses include the scene's `assetUrl` and `thumbnailUrl`. Raw `assetKey` and `thumbnailKey` fields are not returned. Closed cottages remain viewable to their owner and existing members; non-members do not gain access through this endpoint.

### Permanent door keys

Each cottage has one unique random code stored on its room. It has no expiration and is not rotated. Closing disables it; reopening enables the same code.

| Method | Path                    | Auth       | Behavior                                                                                                                                                                     |
| ------ | ----------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/invites/:code`        | No         | Returns a safe preview with state `valid`, `closed`, or `full`. Limited to 30 requests per IP per minute. Invalid codes return `INVITE_INVALID`.                             |
| POST   | `/invites/:code/accept` | Yes + CSRF | Adds membership if allowed; is idempotent for an existing member. Checks closed state, bans, and capacity. Limited to 10 requests per user per minute. Returns `{ roomId }`. |

After acceptance, the client joins the cottage over Socket.IO with `room:join`.

## Planned endpoints

These endpoints are in the product plan or older API design. They are not implemented in the current route files.

| Feature                      | Planned endpoints                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------- |
| Account profile and settings | `PATCH /me`, `GET /me/settings`, `PATCH /me/settings`                             |
| Personal notes               | `GET /notes`, `POST /notes`, `PATCH /notes/:id`, `DELETE /notes/:id`              |
| Shared timer                 | `GET /rooms/:roomId/timer` and timer start, pause, resume, reset, and skip routes |
| Focus statistics             | `GET /me/stats`                                                                   |
| Cottage scene changes        | An endpoint or socket command to change a cottage's window view                   |

No REST routes currently implement shared timer actions, agenda editing, notes, focus statistics, or streaks.

## Error and rate-limit notes

Routes use application error codes such as `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`, `ROOM_LIMIT`, `ROOM_FULL`, `ROOM_CLOSED`, `BANNED`, `INVITE_INVALID`, and `RATE_LIMITED`. The route and service code determines the HTTP status for each failure.

Door key preview and acceptance limits are listed above. Auth limits are listed in the authentication section. Cottage creation has an ownership limit of five but no request rate limiter in the current route code.
