# LINKUP — Video Conferencing Web App

A full-stack video conferencing web application built with **Next.js (App Router, TypeScript, Tailwind CSS)**, **FastAPI + WebSockets**, **WebRTC**, and **SQLite (WAL + Foreign Keys)**.

---

## Tech Stack
- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Backend**: Python 3.13, FastAPI, SQLAlchemy 2.0, Uvicorn, WebSockets, Argon2 (`argon2-cffi`), PyJWT
- **Database**: SQLite (`SQLITE_PATH`, defaulting to `backend/linkup.db`, `PRAGMA foreign_keys=ON`, `PRAGMA journal_mode=WAL`) — see [docs/DATABASE.md](docs/DATABASE.md) for the ER diagram and schema design.
- **Testing**: `pytest` + `fastapi.testclient`

---

## Local Setup

### 1. Environment Variables
Copy the example files (never commit `.env` or secrets):
```powershell
copy backend\.env.example backend\.env
copy frontend\.env.example frontend\.env.local
```

**Backend (`backend/.env`):**
- `AUTH_SECRET`: Secret key for signing auth JWTs and WebSocket room tokens (**required in production**).
- `SQLITE_PATH`: Optional SQLite database file path (defaults to `backend/linkup.db`).
- `CORS_ORIGINS`: Comma-separated allowed frontend origins for CORS & WebSockets (e.g., `http://localhost:3000,http://127.0.0.1:3000`).
- `SEED_DATA` / `SEED_PASSWORD`: Set `SEED_DATA=true` and `SEED_PASSWORD=...` to optionally seed 3 sample users, meetings, participants, and chat on an empty database (or run `python -m backend.seed`).
- `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`: Optional generic TURN server credentials for WebRTC NAT traversal (STUN fallback is used when omitted).

**Frontend (`frontend/.env.local`):**
- `NEXT_PUBLIC_API_URL`: Backend base URL (use `https://...` in production; `wss://` is derived automatically).
- `NEXT_PUBLIC_APP_URL`: Optional deployed frontend URL for shareable `/join/{code}` invite links (defaults to `window.location.origin`).

### 2. Run Backend (FastAPI + SQLite)
Run from the **project root** (`Linkup/`):
```powershell
pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --reload --port 8000
```
- Note for Render: run **1 instance and 1 worker** (`uvicorn backend.main:app --host 0.0.0.0 --port $PORT`) because WebSocket room, screen share, and whiteboard states live in memory.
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

## Architecture Notes
- **Authentication**: FastAPI provides `/auth/signup`, `/auth/login`, `/auth/logout`, and `/auth/me` with Argon2 password hashing, case-insensitive unique emails, rate limiting, and revocable DB-backed JWT sessions.
- **Host & Co-Host Rights**: `meetings.host_id` is the sole meeting host (`end` and `cohost` assignment are host-only). Assigned co-hosts can moderate participants (mute, camera, chat, remove non-host participants, screen share, whiteboard) but cannot mute, remove, or block the host.
- **WebRTC Mesh**: Peer-to-peer WebRTC mesh supports up to 4 concurrent remote peers (`MAX_RTC_PEERS = 4`) using `sendrecv` transceivers and `replaceTrack`. Scaling to 50 concurrent audio/video participants requires an SFU.
