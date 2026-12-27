# Data model

This diagram follows `apps/api/prisma/schema.prisma`. Presence, derived host state, and ephemeral chat are not database models. Door keys are stored as a unique `invite_code` on `rooms`; there is no `invite_links` table.

```mermaid
erDiagram
    USERS ||--o{ ROOMS : owns
    USERS ||--o{ ROOM_MEMBERS : joins
    ROOMS ||--o{ ROOM_MEMBERS : contains
    SCENES ||--o{ ROOMS : uses
    ROOMS ||--o| ROOM_TIMERS : has
    ROOMS ||--o{ AGENDA_ITEMS : has
    USERS ||--o{ STUDY_SESSIONS : records
    ROOMS o|--o{ STUDY_SESSIONS : references
    USERS ||--o| USER_SETTINGS : has
    USERS ||--o{ NOTES : writes
    USERS ||--o{ AUTH_SESSIONS : authenticates
    AUTH_SESSIONS o|--o| AUTH_SESSIONS : rotates

    USERS {
        uuid id PK
        string email UK
        string password_hash
        string display_name
        string timezone
        timestamptz created_at
    }
    USER_SETTINGS {
        uuid user_id PK, FK
        jsonb widget_layout
        bool ambient_enabled
        float ambient_volume
    }
    SCENES {
        uuid id PK
        string name
        string category
        string asset_key
        string thumbnail_key
        string ambient_audio_url
        string license_note
    }
    ROOMS {
        uuid id PK
        uuid owner_id FK
        uuid scene_id FK
        string name
        int max_members
        int focus_min
        int short_break_min
        int long_break_min
        int cycles_before_long
        timestamptz created_at
        timestamptz closed_at
        string invite_code UK
    }
    ROOM_MEMBERS {
        uuid room_id PK, FK
        uuid user_id PK, FK
        timestamptz joined_at
        timestamptz banned_at
    }
    ROOM_TIMERS {
        uuid room_id PK, FK
        string mode
        timestamptz started_at
        int duration_ms
        timestamptz paused_at
        int accumulated_ms
        int cycle_count
        int version
    }
    AGENDA_ITEMS {
        uuid id PK
        uuid room_id FK
        string text
        int position
        bool done
        timestamptz created_at
    }
    STUDY_SESSIONS {
        uuid id PK
        uuid user_id FK
        uuid room_id FK
        timestamptz started_at
        timestamptz ended_at
        int focused_seconds
    }
    NOTES {
        uuid id PK
        uuid user_id FK
        string body
        timestamptz updated_at
    }
    AUTH_SESSIONS {
        uuid id PK
        uuid user_id FK
        uuid family_id
        string token_hash UK
        uuid replaced_by_id FK
        timestamptz created_at
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz last_used_at
        string user_agent
        string ip_address
    }
```

## Schema notes

- `rooms.invite_code` is required and unique. It is the permanent door key code; no invite-link model or expiry field exists.
- `room_members` uses `(room_id, user_id)` as its composite primary key and stores `banned_at`.
- A room's owner relation and scene relation restrict deletion. Room members, timer, and agenda rows cascade when a room is deleted. Study sessions survive with `room_id` set to null.
- `room_timers`, `agenda_items`, `notes`, and `study_sessions` exist in the schema. Their product workflows are not all implemented; schema presence does not mean an endpoint or UI exists.
- User settings and notes are persisted models but have no current REST routes.
- Presence and the active cottage are held in Redis. Host is derived from present members and is not stored in Postgres.
- The five-owned-cottage limit is enforced by application logic, not a database constraint.
