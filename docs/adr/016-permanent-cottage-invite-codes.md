# ADR-016: Permanent cottage invite codes

**Status:** Accepted
**Supersedes:** the rotating invite design in ADR-007 and the REST API spec

## Context

Rotating, expiring hashed invite tokens required separate creation, inspection, and revocation flows. Owners wanted one stable link that works like a persistent room address.

## Decision

Each cottage stores one unique random 24-character base64url invite code. Its link does not expire or rotate. The owner can copy it from the room response. Closing the cottage disables joining through the link; reopening enables the same link. Invite preview reports valid, closed, or full, and acceptance returns ROOM_CLOSED for a closed cottage.

The invite_links table, hashed tokens, expiry, rotation, and invite-management endpoints are removed. Preview and acceptance remain rate-limited.

## Consequences

- (+) Owners can keep and reuse one link.
- (+) Closure is the single switch for temporarily disabling the link.
- (+) Invite handling has fewer records and endpoints.
- (-) A permanent link remains valid until its cottage is closed or deleted.
