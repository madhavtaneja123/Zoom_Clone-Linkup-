# LINKUP — Video Conferencing Web App

A modern, full-stack video conferencing web application inspired by Zoom's UI/UX, built with **Next.js (App Router, TypeScript, Tailwind CSS)**, **FastAPI**, and **SQLite (SQLAlchemy)**.

---

## Tech Stack
- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Backend**: Python 3.13, FastAPI, SQLAlchemy 2.0, Uvicorn, WebSockets
- **Database**: SQLite (`backend/linkup.db`, auto-created and seeded on startup)
- **Auth / Room Tokens**: HMAC-SHA256 signed tokens (`backend/tokens.py`)
- **Testing**: `pytest` + `fastapi.testclient`

---

## Database Schema (SQLAlchemy / SQLite)

1. **`users`**
   - `id` (PK), `name`, `email` (unique), `password_hash` (nullable), `avatar_url` (nullable), `created_at`
2. **`meetings`**
   - `id` (PK), `meeting_code` (unique, 11 digits), `host_id` (FK → `users.id`), `title`, `description` (nullable), `type` (`instant` | `scheduled`), `status` (`scheduled` | `live` | `ended`), `scheduled_start` (UTC, nullable), `duration_minutes`, `started_at` (nullable), `ended_at` (nullable), `chat_enabled` (boolean, default `true`), `created_at`
3. **`participants`**
   - `id` (PK), `meeting_id` (FK → `meetings.id`), `user_id` (FK → `users.id`, nullable for guests), `display_name`, `role` (`host` | `cohost` | `participant`), `is_muted` (boolean), `is_mock` (boolean), `is_removed` (boolean), `can_chat` (boolean, default `true`), `joined_at`, `left_at` (nullable)
4. **`chat_messages`**
   - `id` (PK), `meeting_id` (FK → `meetings.id`), `participant_id` (FK → `participants.id`, nullable), `sender_name`, `sender_role`, `content`, `created_at`

---

## Local Setup

### 1. Environment Variables
Copy the example files (never commit `.env` or secrets):
```powershell
copy backend\.env.example backend\.env
copy frontend\.env.example frontend\.env.local
```

**Backend (`backend/.env`):**
- `LINKUP_TOKEN_SECRET`: Secret key used to sign room tokens.
- `CORS_ORIGINS`: Comma-separated allowed frontend origins for CORS & WebSockets (e.g., `http://localhost:3000,http://127.0.0.1:3000`).
- `DATABASE_URL`: Optional database URL override (defaults to `sqlite:///.../backend/linkup.db`).

**Frontend (`frontend/.env.local`):**
- `NEXT_PUBLIC_API_URL`: Backend base URL (use `https://...` in production; `wss://` is derived automatically).
- `NEXT_PUBLIC_APP_URL`: Optional deployed frontend URL for shareable `/join/{code}` invite links (defaults to `window.location.origin`).

### 2. Run Backend (FastAPI + SQLite)
Run from the **project root** (`Linkup/`):
```powershell
pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --reload --port 8000
```
- Health check: `http://127.0.0.1:8000/health`
- API docs: `http://127.0.0.1:8000/docs`

Run backend tests:
```powershell
python -m pytest backend/tests/test_api.py -v
```

### 3. Run Frontend (Next.js)
Run from `Linkup/frontend/`:
```powershell
npm install
npm run dev
```
- App URL: `http://localhost:3000`

---

## Assumptions & Limitations
- **No Login Required**: `get_current_user` returns the seeded demo user (`Alex Rivera`) so meeting creation, scheduling, and host controls work out of the box.
- **Per-Meeting Roles & Co-Host Handoff**: Roles (`host`, `cohost`, `participant`) are scoped per meeting. If the main host disconnects, an assigned co-host temporarily assumes host authority until the main host rejoins.
- **SQLite Ephemeral Storage (Render Free Tier)**: On free container hosts without a persistent disk, SQLite (`linkup.db`) resets whenever the service restarts or redeploys. On startup, `lifespan` recreates tables and idempotently seeds the demo user, live test room (`111 1111 1111`), upcoming meetings, and recent meetings without duplicates.
- **Cold-Start Wake-Up**: Free-tier backend instances sleep when idle and may take 30–50 seconds to wake up; the frontend displays a `"Starting server..."` banner during slow initial loads.
- **WebRTC Mesh Limit (~4 Participants) & No TURN Server**: Peer-to-peer WebRTC mesh topologies scale cleanly up to roughly 4 concurrent participants before client CPU/bandwidth degrades. Additionally, no dedicated TURN relay server is configured, so strict corporate firewalls or symmetric NATs may block media between remote networks (requires HTTPS in production for `getUserMedia`).
