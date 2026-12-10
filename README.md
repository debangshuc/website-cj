# Retro Chibi Inventory

## What is this project

An internal inventory and sales management system for Retro Chibi. The owner and a small staff
team manage products and stock, record sales, and track revenue, cost of goods sold and gross
profit. Accounts are invite-only; this is not a public or commercial SaaS product.

## Tech stack

- **Web:** Next.js App Router, TypeScript, Tailwind CSS, Radix UI, TanStack Query, Recharts
- **API:** FastAPI, SQLAlchemy, PostgreSQL (Supabase), Supabase Auth and Storage
- **Hosting:** Vercel for the web app, Render for the API, Supabase for the database

## How to run this project locally

**Prerequisites:** Node.js 22, pnpm, Python 3.12, uv, and PostgreSQL 18 binaries.

1. Install dependencies:
   ```powershell
   pnpm install
   ```
2. Start a disposable local PostgreSQL cluster and apply the schema:
   ```powershell
   scripts/dev-db.ps1 start
   scripts/dev-db.ps1 apply
   ```
3. Create the local environment files and fill in the new Supabase project values:
   ```powershell
   Copy-Item apps/api/.env.example apps/api/.env
   Copy-Item apps/web/.env.example apps/web/.env.local
   ```
4. Run the API:
   ```powershell
   cd apps/api
   uv sync
   uv run uvicorn app.main:app --reload --port 8000
   ```
5. Run the web app:
   ```powershell
   pnpm dev
   ```

Run checks with `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and
`cd apps/api && uv run pytest -q`. No Docker is required.
