# ADR-018: Per-user socket event rate limiting in Redis

**Status:** Accepted

## Context

Socket events that can be sent repeatedly need a shared limit across a user's tabs. An in-memory counter would reset on process restart and would not be shared if more than one API process were running. The auth routes also need rate limits, so both paths should use the same counter behavior.

## Decision

Use a fixed-window counter in Redis. A Lua script increments the key with `INCR` and sets its expiry with `EXPIRE` when the counter is first created. The shared `consumeRateLimit` helper is used by the auth rate-limit middleware and chat. Chat uses one key per user, with a limit of five messages per ten seconds.

## Consequences

- (+) One Redis counter is shared across all tabs and API handlers for a user.
- (+) Auth routes and chat use the same rate-limit implementation, with no added dependencies.
- (+) If Redis is unavailable, the operation is rejected rather than bypassing the limit. Auth middleware returns an unavailable error; socket chat acknowledges an internal error.
- (-) A fixed window can allow a burst of nearly twice the limit around a window boundary.
- (-) Rate limits depend on Redis availability.

## Be ready to answer

"Why use a fixed window instead of a sliding window?" The Lua counter is simple and atomic, and its cost is low for the v1 limits. A sliding window would smooth boundary bursts but needs more state and work per request.

"Why use Redis instead of an in-memory counter?" Redis shares counters across handlers and tabs and retains the active window across an API process restart. An in-memory counter would reset on restart and would not coordinate multiple processes.

"Why limit per user instead of per socket?" A user can open several tabs. A per-socket limit would let extra tabs multiply the allowance; a per-user key keeps the limit consistent across them.
