# LINKUP Database Design (`SQLite`)

LINKUP uses SQLite (`SQLITE_PATH`, defaulting to `backend/linkup.db`) with `PRAGMA foreign_keys=ON` and `PRAGMA journal_mode=WAL` enabled on every connection.

## ER Diagram

```mermaid
erDiagram
    users ||--o{ sessions : has
    users ||--o{ meetings : hosts
    users ||--o{ participants : joins
    meetings ||--o{ participants : has
    meetings ||--o{ chat_messages : contains
    participants ||--o{ chat_messages : sends

    users {
        string id PK "UUID"
        string name
        string email UK "COLLATE NOCASE"
        string password_hash "Argon2"
        datetime created_at
    }

    sessions {
        string id PK "UUID"
        string user_id FK
        datetime expires_at
        datetime revoked_at
        datetime created_at
    }

    meetings {
        string id PK "UUID"
        string code UK "11 digits CHECK"
        string host_id FK
        string title
        string description
        string status "scheduled|live|ended"
        datetime scheduled_start
        int duration_minutes "> 0"
        datetime started_at
        datetime ended_at
        bool chat_enabled
        datetime created_at
    }

    participants {
        int id PK "autoincrement"
        string meeting_id FK
        string user_id FK
        string role "cohost|participant"
        bool is_muted
        bool is_video_on
        bool can_video
        bool can_chat
        datetime joined_at
        datetime left_at
        datetime removed_at
    }

    chat_messages {
        int id PK "autoincrement"
        string meeting_id FK
        int participant_id FK
        string body "1..1000 chars"
        datetime created_at
    }
```

## Design Decisions

1. **UUIDs for `users`, `sessions`, and `meetings`**: Prevents enumeration of user accounts, session IDs, or meeting records. Meetings also have a human-friendly 11-digit `code` (`CHECK`ed for exact length and digits) for invite links.
2. **Case-insensitive unique emails (`COLLATE NOCASE`)**: Enforced at the SQLite schema level so `Alice@example.com` and `alice@example.com` cannot create duplicate accounts.
3. **Revocable `sessions` table**: JWTs carry a `sid` claim referencing `sessions.id`. Logging out sets `revoked_at`, immediately invalidating the token without waiting for JWT expiration.
4. **Host = `meetings.host_id` only**: `participants.role` is restricted to `'cohost' | 'participant'` via a `CHECK` constraint. Host identity is never duplicated into `participants.role`, ensuring there is a single source of truth for meeting ownership.
5. **One participant row per user per meeting (`UNIQUE(meeting_id, user_id)`)**: Prevents duplicate tiles on refresh/reconnect and makes `removed_at` permanent per user per meeting.
6. **Composite foreign key on `chat_messages`**: `UNIQUE(meeting_id, id)` on `participants` allows `FOREIGN KEY (meeting_id, participant_id) REFERENCES participants(meeting_id, id) ON DELETE CASCADE`, guaranteeing a chat message cannot reference a participant from a different meeting.
7. **SQLite WAL + Foreign Keys**: `WAL` mode improves concurrent read/write throughput for FastAPI + WebSocket updates, and `foreign_keys=ON` ensures all cascades and `CHECK`s are enforced.
