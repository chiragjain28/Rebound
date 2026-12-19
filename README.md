# Rebound ERP — Lounge & Cafe POS

Local billing, table timer, customer passbook, credit ledger, inventory, and analytics management system for Rebound.

## Tech Stack
- **Frontend:** Next.js 13 (`http://localhost:3000`)
- **Backend:** Express + TypeScript + Prisma ORM + WebSocket (`http://localhost:3001`)
- **Database:** Local PostgreSQL 16 (`localhost:5432/rebound_local`)

---

## Quick Start (Step-by-Step)

### 1. Install Dependencies *(first time only)*
From the project root (`Rebound`):
```powershell
npm run install:all
```

### 2. Start Local PostgreSQL
From the project root (`Rebound`):
```powershell
npm run db:start
```
*(Starts PostgreSQL on `localhost:5432` via `scripts/start-db.ps1`.)*

### 3. Push Schema & Seed Database *(fresh DB / after clearing everything)*
If starting with an empty schema, push the Prisma schema first:
```powershell
npm run db:push
```

Seed staff logins, tables, menu items, and inventory:
```powershell
cd backend
npm run seed
```
*(Or from project root: `npm run db:seed`.)*

What `npm run seed` (`backend/prisma/seed.ts` + `backend/prisma/seed-snapshot.json`) loads:
- **2 Staff Logins:** `admin` (`owner`) and `user` (`staff`)
- **4 Floor Tables:** `JBS - Mid Snooker`, `Sharma - Mid Snooker`, `Pool`, `PS4`
- **117 Menu Items** and **97 Inventory Items**

### 4. Start Backend & Frontend Servers
Open **two terminals** in the project root (`Rebound`):

**Terminal 1 — Backend (`http://localhost:3001`):**
```powershell
cd backend
npm run dev
```
*(Or from root: `npm run dev:backend`, which starts PostgreSQL + backend together.)*

**Terminal 2 — Frontend (`http://localhost:3000`):**
```powershell
npm run dev:frontend
```
*(Or `cd frontend` then `npm run dev`.)*

---

## Login Credentials & Access Roles

Open `http://localhost:3000/login`:

| Username | Password | Role | Access |
| :--- | :--- | :--- | :--- |
| `admin` | `admin@123` | `owner` | Full access (including **Business Analytics**) |
| `user` | `user@123` | `staff` | POS operations (`Floor Plan`, `Customers`, `Credits`, `Inventory`, Setup); **Business Analytics** is hidden and blocked (`403`) |

---

## Useful Commands

From the project root (`Rebound`):

| Command | Purpose |
| :--- | :--- |
| `npm run db:start` | Start local PostgreSQL on port `5432` |
| `npm run db:stop` | Stop local PostgreSQL cleanly |
| `npm run db:push` | Sync `backend/prisma/schema.prisma` to `rebound_local` |
| `npm run db:seed` | Seed `admin`/`user`, 4 tables, 117 menu items, and 97 inventory items |
| `npm run dev:backend` | Start PostgreSQL + backend API (`http://localhost:3001`) |
| `npm run dev:frontend` | Start frontend app (`http://localhost:3000`) |

### Reset Local Transactional Data
Sync a fresh copy from your local snapshot or re-sync production (read-only on VPS) into your local Windows database (`rebound_local`):
```powershell
npm run db:sync-prod
```

---

## Sync Live Production Data (VPS) to Local Windows DB *(Read-Only on VPS)*

To pull an exact copy of your live VPS PostgreSQL (`rebound_prod` — customers, balances, updated menu, tables, and sessions) into your local Windows PostgreSQL (`rebound_local` on `localhost:5432`) for safe feature testing:

```powershell
# From project root (Rebound)
npm run db:sync-prod
```

This runs a read-only `pg_dump` export from VPS into a temporary file, downloads it via `scp`, and restores strictly into local `localhost:5432/rebound_local`. It never modifies the VPS database.

---

## Docker Production Deployment (`www.reboundclubs.tech`)

The repo includes [`docker-compose.yml`](docker-compose.yml), [`backend/Dockerfile`](backend/Dockerfile), [`frontend/Dockerfile`](frontend/Dockerfile), [`Caddyfile`](Caddyfile), and [`.env.docker.example`](.env.docker.example) to run **PostgreSQL + Backend + Frontend + Caddy (auto-HTTPS)** in containers with `TZ=Asia/Kolkata`.

### Option A: Build & Push Images on Your PC, Then Pull & Run on VPS (No Code Clone on VPS)
1. On your **PC** (with Docker Desktop installed), copy `.env.docker.example` to `.env` and fill in `DOCKER_REGISTRY`, `POSTGRES_PASSWORD`, and `JWT_SECRET`:
   ```powershell
   docker compose build
   docker compose push backend frontend
   ```
2. On your **India VPS** (with Docker installed and DNS `@` + `www` pointing to the VPS IP), copy only `docker-compose.yml`, `Caddyfile`, and your `.env` into `/opt/rebound`, then run:
   ```bash
   docker compose pull
   docker compose up -d
   ```

### Option B: Build Directly on the VPS (and Recommended 1-Command Updates)
First time:
```bash
git clone -b Production <YOUR_REPO_URL> /opt/rebound/Rebound && cd /opt/rebound/Rebound
cp .env.docker.example .env   # edit passwords & JWT_SECRET
docker compose up -d --build
```
Every future code deploy (takes a read-only pre-deploy snapshot of **Customer Outstandings**, **Customer table**, **MenuItem table**, plus a full `.dump` into `./snapshots/<timestamp>/` before pulling & rebuilding containers — zero row edits):
```bash
cd /opt/rebound/Rebound
chmod +x deploy.sh
./deploy.sh
```
*(You can also take a manual read-only snapshot anytime inside Docker: `docker exec rebound-backend node scripts/snapshot_prod.js`.)*

---

## Local Database Safety
`backend/.env` and `backend/.env.local` point strictly to `postgresql://postgres:postgres@localhost:5432/rebound_local` (see [`SETUP.md`](SETUP.md) for environment details).
