# ADR-007: Rooms can be closed or deleted

**Status:** Accepted

## Context

Owners need to end a group session without losing the cottage setup, and they need a separate way to remove a cottage entirely. Each cottage has one permanent door key.

## Decision

A cottage can be closed, reopened, or deleted.

- **Close:** sets closed_at, keeps memberships and setup, clears live presence, and stops the timer. The permanent door key stays the same but cannot be used to join while closed.
- **Reopen:** clears closed_at. The existing door key becomes usable again.
- **Delete:** removes the cottage, memberships, door key, agenda, and timer. Study history remains with room_id set to null.

## Consequences

- (+) Closing can be undone without changing the link or losing setup.
- (+) Owners can share a stable link without regenerating or retrieving a secret.
- (+) Deleting remains a deliberate, separate action.
- (-) A closed cottage must be shown clearly to existing members who open it.

## Implementation status

The close, reopen, and delete REST workflows are implemented. Permanent invite-code migration and preview/accept behavior are implemented.
