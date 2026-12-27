# WebSocket events

Socket.IO is used for authenticated live presence. The API and browser use the same origin in production. Event types are defined in `packages/shared/src/socket.ts`; runtime behavior is implemented under `apps/api/src/socket` and the room services.

## Implementation status

| Event                                                                            | Direction            | Status                                                    |
| -------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------- |
| `time:sync`                                                                      | Client → server      | Implemented                                               |
| `room:join`                                                                      | Client → server      | Implemented                                               |
| `room:leave`                                                                     | Client → server      | Implemented                                               |
| `room:snapshot`                                                                  | Server → user's tabs | Implemented                                               |
| `presence:joined`                                                                | Server → room        | Implemented                                               |
| `presence:left`                                                                  | Server → room        | Implemented                                               |
| `host:changed`                                                                   | Server → room        | Implemented                                               |
| `room:left`                                                                      | Server → user's tabs | Implemented                                               |
| `room:closed`                                                                    | Server → room        | Implemented                                               |
| `room:deleted`                                                                   | Server → room        | Implemented                                               |
| `error`                                                                          | Server → client      | Typed in shared contract; not emitted by current handlers |
| Scene changes, timer actions, agenda, chat, member status, and moderation events | Various              | Planned                                                   |

## Connection and authentication

The server authenticates the HTTP-only access-token cookie during the Socket.IO handshake. The browser does not read or send the token in a socket `auth` payload. Each authenticated socket joins `user:{userId}` so the server can address all tabs for one user. A cottage channel is `room:{roomId}`.

The server registers socket presence and schedules a short disconnect grace period after the user's final socket disconnects. A reconnect cancels that deadline. On server startup, stale presence is cleared because sockets cannot survive a process restart.

## Implemented events

| Event             | Direction            | Payload                                     | Behavior                                                                                                                                 |
| ----------------- | -------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `time:sync`       | Client → server      | `{ clientSentAt }`                          | Acknowledges the client's timestamp and current server time.                                                                             |
| `room:join`       | Client → server      | `{ roomId }`                                | Checks access, ban status, closed state, and capacity, updates presence, moves every tab for the user, and acknowledges with a snapshot. |
| `room:snapshot`   | Server → user's tabs | `RoomSnapshot`                              | Sent after a successful join to every tab of that user. A reconnecting page must emit `room:join` again to receive fresh state.          |
| `presence:joined` | Server → room        | `{ userId, displayName, status, joinedAt }` | Sent to other occupants for a new presence entry. The initial status is `focusing`; there is no status-change flow yet.                  |
| `presence:left`   | Server → room        | `{ userId }`                                | Sent when a neighbour leaves, moves to another cottage, or passes the disconnect grace period.                                           |
| `host:changed`    | Server → room        | `{ roomId, hostId }`                        | Sent when presence changes the derived host. The owner is host while present; otherwise the earliest present neighbour is host.          |
| `room:leave`      | Client → server      | `{}`                                        | Removes the user's active presence from the current cottage across all tabs. Acknowledges `{ ok: true }`.                                |
| `room:left`       | Server → user's tabs | `{ roomId }`                                | Sent after explicit leave and when close/delete evicts active users.                                                                     |
| `room:closed`     | Server → room        | `{ roomId }`                                | Emitted after the close transaction commits, before room-channel sockets are removed.                                                    |
| `room:deleted`    | Server → room        | `{ roomId }`                                | Emitted after deletion commits, before room-channel sockets are removed.                                                                 |

The owner closes, reopens, and deletes a cottage through REST. There is no socket close or delete command. The browser handles `room:closed`, `room:deleted`, and `room:left` by returning to Home.

## Room snapshot

The `room:snapshot` payload contains the room identity, current present neighbours, derived `hostId`, persisted timer fields and settings, agenda items, chat array, and `serverTime`. The timer, agenda, and chat fields are part of the shared snapshot type and persistence model, but their user-facing feature flows are not implemented in v1. There are no socket events that mutate those features today.

## Planned events

The following are design targets only. They are not registered in the current socket handlers:

- `scene:change` / `scene:changed`
- `timer:start`, `timer:pause`, `timer:resume`, `timer:reset`, `timer:skip`, `timer:settings`, `timer:state`, and `timer:completed`
- `agenda:add`, `agenda:update`, `agenda:toggle`, `agenda:reorder`, `agenda:remove`, and `agenda:changed`
- `chat:send` and `chat:message`
- `presence:status`
- `member:kick` and `member:kicked`

## Host and active-cottage rules

- A user may be a member of several cottages but has presence in at most one at a time.
- Joining another cottage moves all of that user's tabs and removes their presence from the old cottage.
- Host is derived from current presence; it is not stored as a room field.
- Room changes and leave/close/delete events are sent after the related database operation succeeds.
- The current deployment is a single server instance. Per-user locks are in-process, and this design needs a distributed coordination strategy before horizontal scaling.
