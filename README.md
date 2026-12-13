# LINKUP — Video Conferencing Web App

LINKUP is a full-stack real-time video conferencing web application built with **Next.js (App Router, TypeScript, Tailwind CSS)**, **FastAPI + WebSockets**, **WebRTC (mesh + STUN/TURN)**, and **PostgreSQL / SQLite**. It supports authenticated meetings, instant & scheduled rooms, host/co-host moderation, live chat, screen sharing (with host approval), and a collaborative host whiteboard.

---

## Deployed Links
- **Frontend (Vercel):** https://zoom-clone-linkup.vercel.app
- **Backend (Render):** https://linkup-backend-3d9x.onrender.com
- **API Docs (Swagger):** https://linkup-backend-3d9x.onrender.com/docs

---

## Tech Stack
- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Backend**: Python 3.13+, FastAPI, SQLAlchemy 2.0, Uvicorn, WebSockets, Argon2 (`argon2-cffi`), PyJWT
- **Database**: PostgreSQL (`DATABASE_URL` via `psycopg2-binary`) in production, SQLite (`SQLITE_PATH`, defaulting to `backend/linkup.db`, `PRAGMA foreign_keys=ON`, `PRAGMA journal_mode=WAL`) for local development — see [docs/DATABASE.md](docs/DATABASE.md) for the ER diagram and schema design.
- **Testing**: `pytest` + `fastapi.testclient`

---

## Local Setup & Start Commands

### 1. Environment Variables
Copy the example files (never commit `.env` or secrets):
```powershell
copy backend\.env.example backend\.env
copy frontend\.env.example frontend\.env.local
```

**Backend (`backend/.env`):**
- `AUTH_SECRET`: Secret key for signing auth JWTs and WebSocket room tokens (**required in production**).
- `DATABASE_URL`: PostgreSQL connection string (e.g. `postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require`). **Required in production** so data persists across restarts; when unset locally, SQLite is used.
- `SQLITE_PATH`: Optional SQLite database file path (defaults to `backend/linkup.db`).
- `CORS_ORIGINS`: Comma-separated allowed frontend origins for CORS & WebSockets (e.g., `http://localhost:3000,http://127.0.0.1:3000`).
- `SEED_DATA` / `SEED_PASSWORD`: Set `SEED_DATA=true` and `SEED_PASSWORD=...` to optionally seed 3 sample users, meetings, participants, and chat on an empty database (or run `python -m backend.seed`).
- `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`: TURN server credentials for cross-network WebRTC NAT traversal (STUN fallback is used when omitted).

**Frontend (`frontend/.env.local`):**
- `NEXT_PUBLIC_API_URL`: Backend base URL (use `https://...` in production; `wss://` is derived automatically).
- `NEXT_PUBLIC_APP_URL`: Deployed frontend URL for shareable `/join/{code}` invite links (defaults to `window.location.origin`).

### 2. Start Backend (FastAPI)
Run from the **project root** (`Linkup/`):
```powershell
pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --reload --port 8000
```
- Production (Render, **1 instance and 1 worker**): `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
- Health check: `http://127.0.0.1:8000/health`
- API docs: `http://127.0.0.1:8000/docs`

Run backend tests:
```powershell
python -m pytest backend/tests/test_api.py -v
```

### 3. Start Frontend (Next.js)
Run from `Linkup/frontend/`:
```powershell
npm install
npm run dev
```
- App URL: `http://localhost:3000`
- Production check: `npx tsc --noEmit`, `npm run lint`, and `npm run build`.

---

## Database
- **Tables**: `users`, `sessions`, `meetings`, `participants`, `chat_messages` (created automatically on startup via `Base.metadata.create_all(bind=engine)`).
- **Production**: Set `DATABASE_URL` to a managed PostgreSQL instance (`postgresql://...` is normalized to `postgresql+psycopg2://...`, with `pool_pre_ping=True`, `pool_recycle=300`, and `SET TIME ZONE 'UTC'`).
- **Local Dev**: Falls back to SQLite (`backend/linkup.db`) when `DATABASE_URL` is unset.

---

## Architecture
- **Authentication**: FastAPI provides `/auth/signup`, `/auth/login`, `/auth/logout`, and `/auth/me` with Argon2 password hashing, case-insensitive unique emails, rate limiting, and revocable DB-backed JWT sessions.
- **Host & Co-Host Rights**: `meetings.host_id` is the sole meeting host (`end` and `cohost` assignment are host-only). Assigned co-hosts can moderate participants (mute, camera, chat, remove non-host participants, screen share, whiteboard) but cannot mute, remove, or block the host.
- **WebSocket Signaling & Room State**: `/ws/meetings/{meeting_code}` handles live participant presence, chat broadcasts, screen-share permissions, whiteboard strokes, and WebRTC SDP/ICE signaling.
- **WebRTC Mesh**: Peer-to-peer WebRTC mesh (`useWebRtcMesh.ts`) uses `sendrecv` transceivers, `replaceTrack`, offer retry, DTLS fingerprint mismatch recovery, and STUN/TURN ICE servers (`?debug=1` for live stats, `?relay=1` to force TURN relay).

---

## Limitations
- **Mesh Topology Cap**: WebRTC mesh supports up to 4 concurrent remote peers (`MAX_RTC_PEERS = 4`) due to client upload bandwidth and CPU constraints.
- **In-Memory Live Room State**: Active WebSocket connections, screen-share state, and whiteboard strokes live in backend memory, so the backend must run as **1 instance with 1 worker** and live room state resets on server restart.
- **Cold Starts**: Free-tier Render instances sleep after inactivity, causing an initial wake-up delay on the first request.

---

## Future Scope
- **SFU Media Server**: Migrate from peer-to-peer mesh to an SFU (e.g., LiveKit or mediasoup) to support 50+ concurrent participants.
- **Persistent Room & Whiteboard State**: Move WebSocket pub/sub and whiteboard state to Redis/PostgreSQL to support multi-worker scaling and restart resilience.
- **Additional Meeting Features**: Cloud recording, waiting rooms, breakout rooms, and reactions/hand-raise.
