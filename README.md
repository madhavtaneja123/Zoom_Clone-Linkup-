# LINKUP — Video Conferencing Web App

A modern, full-stack video conferencing web application inspired by Zoom's UI/UX, built with **Next.js (App Router, TypeScript, Tailwind CSS)**, **FastAPI**, and **SQLite (SQLAlchemy)**.

## Tech Stack
- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Backend**: Python 3.13, FastAPI, SQLAlchemy 2.0, Uvicorn
- **Database**: SQLite (`backend/linkup.db`, auto-created and seeded on startup)
- **Testing**: `pytest` + `fastapi.testclient`

## Project Structure
```text
Linkup/
├── backend/
│   ├── database.py      # SQLAlchemy engine, session, Base
│   ├── deps.py          # get_current_user dependency (demo user)
│   ├── main.py          # FastAPI app, lifespan, API endpoints
│   ├── models.py        # User, Meeting, Participant ORM models
│   ├── schemas.py       # Pydantic v2 response schemas
│   ├── seed.py          # Idempotent mock data seeder
│   ├── requirements.txt
│   └── tests/
│       └── test_api.py
└── frontend/
    └── src/
        ├── app/         # App Router pages & layouts
        ├── components/  # Flat, reusable UI components
        └── lib/         # Typed API client & formatting helpers
```

## Setup & Running Locally

### 1. Backend (FastAPI + SQLite)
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

### 2. Frontend (Next.js)
Run from `Linkup/frontend/`:
```powershell
npm install
npm run dev
```
- App URL: `http://localhost:3000`

## Assumptions
- **No Login Required**: `get_current_user` returns the seeded demo user (`Alex Rivera`) so core meeting workflows can be used immediately.
- **Per-Meeting Roles**: Participant roles (`host` / `participant`) belong to each meeting participation record rather than globally to a user account.
- **Idempotent Seeding**: Restarting FastAPI refreshes mock timestamps and resets the live test room (`111 1111 1111`) without creating duplicate rows.
