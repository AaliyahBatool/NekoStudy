# UI glossary

NekoStudy uses a friendly study-space vocabulary in user-facing text.

This glossary is the source for product copy. The permanent door key is a stable cottage link; closing a cottage temporarily disables it, and reopening restores it.

| Technical concept | UI wording         |
| ----------------- | ------------------ |
| room              | cottage            |
| member            | neighbour          |
| invite link       | permanent door key |
| scene             | window view        |
| break             | tea break          |

## Implementation rules

- These mappings apply to UI wording only.
- Code identifiers, API routes, database tables, and socket events retain their technical names.
- Room routes remain `/rooms/:id`; socket events remain `room:*`.
- The database stores the door key as `rooms.invite_code`; it does not use an `invite_links` table.
- All user-facing UI copy should be centralized in `apps/web/src/copy.ts`.
- Use plain wording for validation errors, Save, Cancel, Delete, and accessibility labels where clarity requires it.
- Other terms such as host, agenda, chat, notes, streak, and stats retain their ordinary wording.
