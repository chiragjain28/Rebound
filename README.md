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

### Reset Local Transactional Data (Keep Logins, Tables, Menu & Inventory)
From `backend`:
```powershell
node clear_db.js
```
This truncates `Customer`, `Visit`, `TablePlay`, `Order`, `Payment`, `CreditRecord`, `TableBooking`, `LegacySession`, `InventoryTransaction`, and `CustomerFeedback`, resets all floor tables to `available`, and preserves `Staff`, `Table`, `MenuItem`, and `InventoryItem` (verified strictly against `localhost` / `rebound_local`).

---

## Sync Production Snapshot (Supabase) to Local DB

The repository includes two read-only snapshot scripts in [`backend/scripts/`](backend/scripts/) that pull the current live data from production Supabase (`SOURCE_DB_URL`) and replicate it into your local PostgreSQL database (`rebound_local` on `localhost:5432`). Neither script writes to production Supabase.

> **Important:** Run **only ONE** of the two options below — both truncate local transactional tables first, so running the second overwrites the first.

### Prerequisite
Make sure local PostgreSQL is running (and schema is synced if this is a fresh DB):
```powershell
# From project root (Rebound)
npm run db:start
npm run db:push
```

### Option 1 (Recommended): Archive Prod Sessions into `LegacySession` (`migrate_to_legacy_archive.js`)
Replaces your local database with an exact copy of production Supabase (`Staff`, `Table`, `MenuItem`, `Customer`, `Payment`, and `Udhar` → `CreditRecord`), keeps the active **`Visit`** table completely blank for new visits, and archives all live Supabase `Session` records (with itemized `orders`, `tablePlays`, and `payments`) into **`LegacySession`**.

From the project root (`Rebound`):
```powershell
cd backend
node scripts/migrate_to_legacy_archive.js
# Optional local-only extras afterward:
# node scripts/sync_inventory.js   # Re-generate InventoryItem rows from imported MenuItem
# node scripts/upsert_admin.js     # Add local admin (admin / admin123) if needed
```

### Option 2: Load Prod Sessions into Active `Visit` Table (`migrate_supabase_to_new_schema.js`)
Only use this if you want historical Supabase `Session` rows placed directly into **`Visit`** instead of `LegacySession`. It truncates `Staff` and `MenuItem CASCADE` before importing production rows, validates 11 integrity checks inside a transaction, and does not populate `LegacySession`.

From `backend`:
```powershell
node scripts/migrate_supabase_to_new_schema.js
node scripts/sync_inventory.js   # Optional: re-generate InventoryItem rows from imported MenuItem
node scripts/upsert_admin.js     # Optional: add local admin (admin / admin123)
```

> **Note:** You can override source or target connection strings via `SOURCE_DB_URL` and `TARGET_DB_URL` (or `DATABASE_URL`) environment variables; by default `TARGET_DB_URL` uses `postgresql://postgres:postgres@localhost:5432/rebound_local`.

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
Every future deploy (automatically snapshots **Customer Outstandings**, **Customer table**, **MenuItem table**, plus a full `.dump` into `./snapshots/<timestamp>/` before pulling & rebuilding):
```bash
cd /opt/rebound/Rebound
chmod +x deploy.sh
./deploy.sh
```
*(You can also take a manual snapshot anytime inside Docker: `docker exec rebound-backend node scripts/snapshot_prod.js`.)*

### Final Go-Live Cutover From Old Supabase (`cutover.sh` / `cutover_from_supabase.js`)
When you are ready to switch the cafe counter from the old Supabase app to the VPS:
```bash
cd /opt/rebound/Rebound
chmod +x cutover.sh
./cutover.sh
```
This takes a read-only screenshot of old Supabase at that exact minute (`supabase_customer_outstandings.csv`, `supabase_customers.csv`, `supabase_menu_items.csv`, `supabase_snapshot_summary.txt`, `supabase_snapshot.json`), syncs everything cleanly into VPS `rebound_prod` (keeping `admin`/`user` logins and any `PS4` tables intact, archiving sessions to `LegacySession`, leaving `Visit` empty), and verifies `Supabase Unpaid Total == VPS Credit Total`.

### Load Production Data Into the Docker PostgreSQL Container
Either run the Supabase legacy archive script inside the running backend container:
```bash
docker exec -it rebound-backend node scripts/migrate_to_legacy_archive.js
```
Or restore a `pg_dump` file from your local database:
```bash
docker exec -i rebound-postgres pg_restore -U rebound -d rebound_prod --clean --if-exists --no-owner --no-acl < rebound_prod.dump
```

---

## Local Database Safety
`backend/.env` and `backend/.env.local` point strictly to `postgresql://postgres:postgres@localhost:5432/rebound_local` (see [`SETUP.md`](SETUP.md) for environment details).
