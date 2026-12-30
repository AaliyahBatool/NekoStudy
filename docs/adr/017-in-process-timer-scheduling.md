# ADR-017: Timer completion is scheduled in-process

**Status:** Accepted

## Context

Timer completion must happen on the server so focus sessions are logged from authoritative state. ADR-003 makes timestamps in Postgres the source of truth. The current deployment runs one API process, as recorded in ADR-015.

## Decision

Use one in-process `setTimeout` for each running timer. Schedule completion when a timer starts or resumes, cancel the timeout when it pauses, resets, skips, closes, or is deleted, and recover running timers from Postgres when the server starts. If a timer is overdue at startup, process its completion immediately. The stored timestamps and timer state remain authoritative.

## Consequences

- (+) The process can restart without losing timer state; startup recovery schedules running timers and completes overdue ones.
- (+) No separate scheduler service is needed for the single-instance deployment.
- (+) A failed completion is retried after two seconds, for up to three attempts total. Startup recovery logs and skips a room that fails rather than blocking the server.
- (-) Horizontal scaling needs a distributed scheduler or another coordination design so timer completions have one owner.
- (-) Timer completion and its socket broadcast depend on the API process being available; reconnecting clients recover current state from the snapshot.
- (-) A block that finishes while the server is down is completed on the next startup, but no study sessions are logged for it, because presence is cleared at startup and nobody is present at recovery.

## Be ready to answer

"What happens if the process stops while a timer is running?" Postgres retains the timestamps and state. On startup, recovery schedules the remaining time or completes the overdue block.

"Are sessions logged if the server was down when the block ended?" No. State is recovered and the block completes, but sessions are only written for neighbours present at completion. Accepting this keeps recovery simple; the alternative is to store who joined the block, which v1 does not need.
