# Agent Instructions

> **Read [`state.md`](state.md) before doing anything else.** It is the project ledger: it says
> what is done, what is in progress, what is blocked and what comes next.

## Required reading order

1. `state.md`
2. If a local `docs/` folder exists, read `docs/implementation-plan.md` and the relevant specs.
   Specs, references and the implementation plan are intentionally local-only and are not part of
   the repository.
3. If `docs/` is absent, use the ticket ID/status in `state.md` and ask the Owner for the local plan
   before implementing.

## Non-negotiables

- One ticket at a time. Claim it in `state.md` before editing.
- Vertical slice only. Do not mix frontend and backend in one ticket.
- Do not start a ticket whose blockers are not `Done`.
- Frontend work must use the local design spec (`docs/specs/07-design-system.md`) and the local
  reference images in `docs/references/` when they are present. These are intentionally not
  versioned.
- Receipts are downloadable PDFs generated in the browser/device. No server-side PDF, no print
  dialog.
- Use the new Supabase project only. Never link or migrate the legacy project.
- **No Docker.** Local database tests use the installed PostgreSQL 18 binaries in a disposable temp
  cluster. Never start Docker, Docker Compose, or a local Supabase stack.
- **Database source of truth:** the new hosted Supabase project. Database tickets must be applied and
  verified in the Supabase SQL Editor (or an authorised linked CLI). Local PostgreSQL is a smoke
  check only.
- No secrets in the repo, logs, fixtures or browser bundle.
- **Never integrate worktrees with `robocopy /MIR` on `apps/api` or `apps/web`.** `/MIR` deletes
  untracked destination files, including `apps/api/.env` and `apps/web/.env.local`. Use `/E` without
  `/MIR`, or back up and restore `.env*` around any mirror. They stay untracked.
- No applied migration edits; add a new migration.
- Do not commit unless the user explicitly asks.
- Run the ticket’s verification commands and record actual results in `state.md`.

## Reporting

Report only: files changed, decisions, verification commands and actual results, blockers, and the
next ticket. Do not claim a test passed unless it was executed and observed.
