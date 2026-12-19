# Retro Chibi Inventory — State & Ledger

> **STOP. READ THIS FILE FIRST.**
>
> Every agent, in every session, must read `state.md` before reading specs, running commands,
> editing files or claiming work. This file is the source of truth for what is done, what is in
> progress, what is blocked, and what comes next.
>
> If this file conflicts with a chat message, this file wins unless the user explicitly updates it.
> Update this file as part of every ticket.

**Last updated:** 2026-12-19
**Current phase:** Phase 3/5 - paused mid-pair
**Current focus:** QA-01 re-verification + FE-REP-01 completion (paused)
**Next up:** finish QA-01 re-verification, finish FE-REP-01, then FE-SET-03 + QA-04
**Pause:** paused by Owner on 2026-12-19; WIP preserved in worktrees and local WIP branches
**Application code:** dashboard, activity feed, reports and receipts integrated
**Resume QA-01:** worktree `C:\Users\Debangshu\.local\share\opencode\worktree\5b4cc9\qa-01-demo-seed`, branch `wip/qa-01-demo-seed` @ `7108b40`
**Resume FE-REP-01:** worktree `C:\Users\Debangshu\.local\share\opencode\worktree\5b4cc9\fe-rep-01-reports`, branch `wip/fe-rep-01-reports` @ `8b60472`
**Plan:** local-only `docs/implementation-plan.md` (intentionally not versioned)
**Specs:** local-only `docs/specs/README.md` (intentionally not versioned)

---

## 1. Mission

Build Retro Chibi Inventory: a warm, minimal, subtly neumorphic internal inventory and sales tool
for the Owner and a small Staff team. It uses Next.js on Vercel, FastAPI on Render, and the **new
Supabase project** for Postgres, Auth and Storage.

The first release is light mode only. Receipts are downloadable PDFs generated **on the
browser/device**; no server-side PDF renderer and no print dialog.

---

## 2. Non-negotiable rules

1. **Read this file first.** Then read the ticket's listed specs.
2. **One ticket at a time.** Claim it here; do not work two tickets in parallel in one session.
3. **Vertical slices only.** A ticket completes one capability in one layer. No horizontal
   “build all repositories” or “build all tables” work.
4. **Never mix frontend and backend in one ticket.** They are separate tickets connected by the
   API contract. QA/E2E tickets are test-only exceptions.
5. **Few deep modules, small interfaces.** Follow the module map in the plan. No deep imports
   across features/modules.
6. **Frontend tickets must use `docs/specs/07-design-system.md` and the reference images** in
   `docs/references/`. Inspiration only; never copy a reference wholesale.
7. **No server-side PDF.** Receipts are generated in the browser/device with
   `@react-pdf/renderer`; no PDF endpoint, no PDF storage, no WeasyPrint/Chromium on Render.
8. **Use the new Supabase project only.** Never link, migrate or reuse the legacy project.
9. **No secrets in the repo.** No service-role keys, database URLs, tokens or passwords in code,
   fixtures, logs, screenshots or examples.
10. **No destructive database operations** outside a disposable local environment.
11. **Never edit an applied migration.** Add a new timestamped migration.
12. **No commits** unless the user explicitly asks. Leave changes for review.
13. **Report honestly.** Never mark a test/check passed unless it was actually executed and observed.
14. **Update this ledger** when you claim, block, finish or hand off a ticket.

---

## 3. Locked decisions (summary)

| Area | Decision |
| --- | --- |
| Brand | Retro Chibi; logo at `docs/references/logo.jpeg`; pink is logo-only |
| Web | Next.js App Router + TypeScript strict, Vercel |
| API | FastAPI + SQLAlchemy 2 async, Render free tier |
| Data | New Supabase project; Postgres + Auth + Storage |
| Auth | Supabase Auth, invite-only, Owner/Staff |
| API auth | Browser sends Supabase JWT; FastAPI verifies via JWKS |
| Money | INR, integer paise; Asia/Kolkata business dates |
| Sales | Multi-line, cost snapshots, ledger stock, oversell blocked |
| Corrections | Owner-only void with reason; no in-place edit; no returns in v1 |
| Roles | Owner: financials, catalogue, restock, void, reports, settings, exports. Staff: sales, stock adjustment, product view without cost. |
| Products | Simple products, one image, manual/auto SKU, archive requires zero stock |
| Receipts | Downloadable PDF, A4 + 80 mm, browser/device-generated, no print dialog |
| Exports | Products/sales CSV, Owner-only, formula-safe |
| Settings | Business, inventory defaults, payments, receipt, alerts, users, data |
| Responsive | Fully responsive; WCAG 2.1 AA |
| Testing | pytest, Vitest, Playwright, GitHub Actions |
| Demo data | Guarded, idempotent demo seed; never production |

---

## 4. Ticket board

Status values: `Todo`, `In progress`, `Blocked`, `Review`, `Done`.

> Claiming a ticket means changing `Status` to `In progress`, filling `Claimed by` and `Started`,
> and adding your branch/worktree in Notes. Do not claim a ticket whose blockers are not `Done`
> unless you record why in Blockers.

| ID | Title | Type | Status | Blocked by | Claimed by | Started | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| FND-01 | Web scaffold | FE | Done | global | subagent FND-01 | 2026-12-08 | independent verified; 7 tests, build, 360/1440 viewport pass |
| FND-02 | API scaffold | BE | Done | global | subagent FND-02 | 2026-12-08 | verified independently; health-log fix passed (25 tests) |
| FND-03 | Database foundation | DATA | Done | global, remote SQL Editor | subagent FND-03 | 2026-12-08 | Owner ran bundle + verify in SQL Editor; output not pasted |
| FND-04 | Design system foundation | FE | Done | FND-01 | subagent FND-04 | 2026-12-08 | independently verified; 81 tests; 0 axe; merged into root workspace |
| FND-05 | API auth & identity | BE | Done | FND-02, FND-03 | subagent FND-05 | 2026-12-08 | alg/key mismatch fixed; independently re-verified; 64 tests |
| FND-06 | Frontend auth & API session | FE | Done | FND-01, FND-04, FND-05 | subagent FND-06 | 2026-12-08 | independently verified; 128 tests; Prettier clean; root integrated |
| FND-07 | App shell & navigation | FE | Done | FND-04, FND-06 | subagent FND-07 | 2026-12-09 | code complete; 146 tests; Owner waived visual/keyboard to QA-03 |
| FND-08 | CI, env & local dev docs | OPS | Done | FND-01, FND-02, FND-03 | subagent FND-08 | 2026-12-08 | independent verified; CI PG18 pinned; root workspace integrated |
| BE-CAT-01 | Categories backend | BE | Done | BE-CAT-02, FND-02, FND-03, FND-05 | subagent BE-CAT-01 | 2026-12-11 | independently verified; 187 tests + DB 189; integrated |
| BE-CAT-02 | Products backend | BE | Done | FND-02, FND-03, FND-05 | subagent BE-CAT-02 | 2026-12-11 | code+local verified; hosted migrations/checks passed |
| BE-CAT-03 | Product images backend | BE | Done | BE-CAT-02 | subagent BE-CAT-03 | 2026-12-11 | code+local verified; hosted bucket public-read policy confirmed |
| BE-INV-01 | Stock backend | BE | Done | BE-CAT-02 | subagent BE-INV-01 | 2026-12-11 | independently verified; 185 tests + DB 188; integrated |
| FE-CAT-01 | Categories page | FE | Done | FND-07, BE-CAT-01 | subagent FE-CAT-01 | 2026-12-11 | independently verified; 167 tests; browser visual to QA-03 |
| FE-INV-01 | Inventory list | FE | Done | FND-07, BE-CAT-02 | subagent FE-INV-01 | 2026-12-11 | independently verified; 213 tests; browser visual to QA-03 |
| FE-INV-02 | Product detail & form | FE | Done | FND-07, BE-CAT-02, BE-CAT-03 | subagent FE-INV-02 | 2026-12-11 | independently verified; 266 tests; aria-describedby fixed; browser visual to QA-03 |
| FE-INV-03 | Stock operations & history | FE | Done | FE-INV-02, BE-INV-01 | subagent FE-INV-03 | 2026-12-11 | independently verified; 288 tests; browser visual to QA-03 |
| BE-SAL-01 | Create sale backend | BE | Done | BE-CAT-02, BE-INV-01 | subagent BE-SAL-01 | 2026-12-11 | code+local verified; hosted sales migration/checks passed |
| BE-SAL-02 | Sales read & detail backend | BE | Done | BE-SAL-01 | subagent BE-SAL-02 | 2026-12-11 | independently verified; 335 tests + DB 345; integrated |
| BE-SAL-03 | Void sale backend | BE | Done | BE-SAL-01, BE-SAL-02 | subagent BE-SAL-03 | 2026-12-11 | independently verified; 349 tests + DB 364; integrated |
| FE-SAL-01 | Sales list | FE | Done | FND-07, BE-SAL-02 | subagent FE-SAL-01 | 2026-12-11 | independently verified; 389 tests; integrated |
| FE-SAL-02 | Record sale | FE | Done | FND-07, BE-SAL-01, BE-CAT-02 | subagent FE-SAL-02 | 2026-12-11 | independently verified; 436 tests; integrated |
| FE-SAL-03 | Sale detail & void | FE | Done | FND-07, BE-SAL-02, BE-SAL-03 | subagent FE-SAL-03 | 2026-12-12 | independently verified; 468 tests; integrated |
| FE-SAL-04 | Receipt PDF download | FE | Done | FE-SAL-03 | subagent FE-SAL-04 | 2026-12-12 | verified after fixes; 511 tests; integrated |
| BE-INS-01 | Dashboard aggregate backend | BE | Done | BE-SAL-01, BE-SAL-02 | subagent BE-INS-01 | 2026-12-12 | independently verified; 385 tests; integrated |
| BE-INS-02 | Reports financial backend | BE | Done | BE-SAL-01, BE-SAL-02, BE-CAT-02 | subagent BE-INS-02 | 2026-12-12 | independently verified; 404 tests; integrated |
| BE-INS-03 | Activity feed backend | BE | Done | BE-CAT-01, BE-CAT-02, BE-INV-01, BE-SAL-01, BE-SAL-03, BE-INS-02 | subagent BE-INS-03 | 2026-12-13 | independently verified; 416 tests; integrated |
| FE-DASH-01 | Dashboard page | FE | Done | FND-07, BE-INS-01 | subagent FE-DASH-01 | 2026-12-13 | independently verified; 548 tests; integrated |
| FE-REP-01 | Reports page | FE | In progress | FND-07, BE-INS-02, BE-INS-03 | subagent FE-REP-01 | 2026-12-19 | paused mid-implementation; WIP branch `wip/fe-rep-01-reports` @ `8b60472` |
| BE-ADM-01 | Settings, meta & payments backend | BE | Done | FND-02, FND-03, FND-05 | subagent BE-ADM-01 | 2026-12-11 | independently verified; 329 tests; last-active concurrency gap noted |
| BE-ADM-02 | Users backend | BE | Done | FND-03, FND-05 | subagent BE-ADM-02 | 2026-12-11 | independently verified; 118 tests; integrated |
| BE-ADM-03 | CSV exports backend | BE | Done | BE-CAT-02, BE-SAL-02 | subagent BE-ADM-03 | 2026-12-11 | independently verified; 374 DB tests; integrated |
| FE-SET-01 | Settings core | FE | Done | FND-07, BE-ADM-01 | subagent FE-SET-01 | 2026-12-11 | independently verified; 305 tests; browser visual to QA-03 |
| FE-SET-02 | Users management UI | FE | Done | FND-07, BE-ADM-02 | subagent FE-SET-02 | 2026-12-11 | independently verified; 347 tests; integrated |
| FE-SET-03 | Data, exports & storage | FE | Todo | FND-07, BE-ADM-01, BE-ADM-03 | — | — | — |
| QA-01 | Demo seed | DATA/QA | Review | all backend data tickets | subagent QA-01 | 2026-12-19 | timestamp fix applied (20 tests); re-verification interrupted; WIP branch `wip/qa-01-demo-seed` @ `7108b40` |
| QA-02 | Critical E2E flows | QA | Todo | all FE + BE | — | — | — |
| QA-03 | Accessibility & responsive audit | QA/FE | Todo | all FE | — | — | — |
| QA-04 | Reconciliation & performance | QA/BE | Todo | all BE | — | — | — |
| OPS-01 | Production deployment & runbook | OPS | Todo | QA-01..04 | — | — | — |

**Global blockers for every ticket:** see §5. A ticket is not claimable until the Owner has approved
starting implementation and the global prerequisites are true.

---

## 5. Global blockers and prerequisites

These are required before the first ticket can start:

- [x] **Owner approval to start Phase 0.** Granted by the implementation instruction.
- [x] **New Supabase project** exists (Owner-created). Production credentials are not needed in this
  session; local data/API testing uses PostgreSQL 18 and secrets stay with the Owner. The legacy
  project is not used.
- [x] **Supabase SQL Editor access** for database sign-off. The Owner has run both
  `foundation_bundle.sql` and `verify_foundation.sql` in the new project; the final verification
  output was not pasted into the ledger, so that detail is recorded as an evidence limitation.
- [x] **Node.js 22 + pnpm** installed (Node 22.23.4, pnpm 12.26.0).
- [x] **Python 3.12 + uv** installed (uv 0.13.13; Python 3.12.16 managed by uv).
- [x] **No Docker.** Local database testing uses the installed PostgreSQL 18 binaries in a
  disposable temp cluster. Docker is not used anywhere in this implementation.
- [x] **Supabase CLI** installed (3.5.0) for config/manifest and hosted-project commands only; no
  local Supabase stack.
- [x] **Design references** present: `docs/references/A.jpg`–`F.png` and `logo.jpeg`.
- [x] **Spec suite** present under `docs/specs/`.
- [x] **No application code** has been written; the old app was removed.
- [x] The `docs/references/` folder is read-only for agents.

External accounts needed later:

- Render account for the API (free tier).
- Vercel account for the web app.
- SMTP decision for Supabase Auth invites/resets (default email may be enough for 5–6 users).

---

## 6. Spec reading map

Read these before the ticket, in addition to the ticket’s own **Read first** list.

### Every ticket
- `state.md` (this file)
- `README.md`
- `docs/specs/README.md`
- `docs/specs/01-product-brief.md`
- `docs/specs/02-scope.md`
- `docs/specs/03-personas-and-permissions.md`
- `docs/specs/04-information-architecture.md`

### Backend tickets
- `05-data-model.md`
- `06-api-contract.md`
- `09-business-rules.md`
- `11-non-functional-requirements.md`
- `13-testing-strategy.md`
- The relevant screen spec (to understand the contract’s user-visible behaviour)

### Frontend tickets
- `07-design-system.md`
- The relevant file in `08-screens/`
- `04-information-architecture.md`
- `06-api-contract.md` (the endpoint/shape you consume)
- `03-personas-and-permissions.md` (role visibility)
- `10-acceptance-criteria.md`
- `docs/references/` images named in the ticket
- `11-non-functional-requirements.md` §6–7

### Data tickets
- `05-data-model.md`
- `09-business-rules.md`
- `12-deployment.md` §4–5
- `14-seed-data.md`

### QA tickets
- `10-acceptance-criteria.md`
- `13-testing-strategy.md`
- The relevant screen/API specs

### Ops tickets
- `12-deployment.md`
- `11-non-functional-requirements.md` §4, §8–9
- `13-testing-strategy.md`

---

## 7. Environment and commands (to be filled by FND-01/02/08)

These are placeholders until the scaffold lands. Update this section when the commands are real.

```bash
# Web
cd apps/web
pnpm install
pnpm dev
pnpm lint
pnpm typecheck
pnpm test
pnpm build

# API
cd apps/api
uv sync
uv run uvicorn app.main:app --reload --port 8000
uv run ruff check .
uv run ruff format --check .
uv run mypy app
uv run pytest -q

# Database (no Docker)
$env:Path = "C:\Program Files\PostgreSQL\18\bin;$env:Path"
# Local PostgreSQL is a syntax/API smoke check only, NOT database sign-off.
# Start/apply/stop a disposable temp cluster via scripts/dev-db.ps1 when FND-03/FND-08 land
#   scripts/dev-db.ps1 start
#   scripts/dev-db.ps1 apply
#   scripts/dev-db.ps1 stop
# Hosted Supabase (source of truth): paste supabase/foundation_bundle.sql in the SQL Editor,
# then run supabase/verify_foundation.sql. Or use an authorised linked CLI:
#   supabase db push        # new project only; never the legacy project

# E2E (later)
cd apps/web
pnpm exec playwright test
```

Environment files:

- `apps/web/.env.local` — public Supabase URL/anon key, API base URL.
- `apps/api/.env` — database URL, service-role key, JWKS/issuer/audience, CORS, bucket.
- `.env.example` files contain placeholders only.

Never point any environment at the legacy Supabase project.

---

## 8. Handoff protocol

### Claiming a ticket

1. Read this file and the ticket in `docs/implementation-plan.md`.
2. Confirm every blocker is `Done`.
3. Set the ticket `In progress`; add your agent name/session and date.
4. Add your branch/worktree in Notes. Use one branch per ticket where possible.
5. Announce the claim in the chat/session if the harness supports it.

### While working

- Stay inside the ticket scope. If you need another ticket’s behaviour, use the documented public
  interface or MSW fixture; do not implement the other ticket.
- Update this file if you discover a blocker, deviation or new dependency.
- Do not edit `docs/references/`, applied migrations, or the specs silently.
- **Preserve local env files when integrating worktrees.** `robocopy /MIR` deletes untracked
  destination files (including `apps/api/.env` and `apps/web/.env.local`). Copy with `/E` without
  `/MIR`, or back up `.env*` before any mirror and restore afterwards. Never commit them.

### Finishing

1. Run the ticket’s verification commands and capture **actual** output.
2. Check every acceptance criterion.
3. Set status `Review` if human review is expected, otherwise `Done` after verification.
4. Add a row to the Verification log.
5. Update `Current focus` / `Next up`.
6. Add a short handoff note: files changed, decisions, remaining risks, next ticket.

### Blocking

- Set status `Blocked`.
- Write the exact blocker (missing credential, failing dependency, ambiguous spec, environment
  limitation).
- Do not mark acceptance criteria as passed to unblock yourself.
- Do not call external services with guessed credentials.

---

## 9. Verification log

Append-only. Record actual commands and observed results, not intentions.

| Date | Ticket | Command / check | Result | Notes |
| --- | --- | --- | --- | --- |
| 2026-12-08 | — | Plan/spec link check | Pass | 27 markdown files; all local links resolve |
| 2026-12-08 | — | Implementation plan review | Pending | Waiting for Owner approval to start Phase 0 |
| 2026-12-08 | — | Plan/state ticket parity + required sections | Pass | 39 tickets in both; each has Blocked by, Read first, Acceptance criteria |
| 2026-12-08 | — | Ticket completeness check | Pass | All 39 include Preconditions, Out of scope, Verify, State update |
| 2026-12-08 | — | Markdown link check (whole repo) | Pass | 34 markdown files; all local links resolve |
| 2026-12-08 | — | No application code check | Pass | No `apps/`, `backend/`, `js/`, `css/` directories; docs/config only |
| 2026-12-08 | — | Docker removal sweep | Pass | Plan/specs/ledger now use local PostgreSQL 18; no Docker or local Supabase stack |
| 2026-12-08 | FND-02 | API scaffold verification (implementer) | Pass | uv sync, ruff, format, mypy, pytest 23 passed; /health and error envelope smoke-tested |
| 2026-12-08 | FND-03 | Remote SQL Editor verification | Pending | No Supabase access token/DB password in this environment; bundle + verify SQL prepared for Owner |
| 2026-12-08 | FND-03 | Local PostgreSQL smoke | Pass | config validate; bundle applied twice; 1/5/6 reference rows; verify script passed; RLS/anon/service_role checks; no Docker |
| 2026-12-08 | FND-03 | Independent local verification | Pass | stock PG 18, no search_path changes; found citext portability defect |
| 2026-12-08 | FND-03 | citext portability fix + re-verify | Pass | `extensions.citext`; bundle regenerated; stock PG apply twice; ALL FND-03 CHECKS PASSED |
| 2026-12-08 | FND-03 | Hosted SQL Editor run | Reported pass | Owner: both bundle and verification queries run in the new project; final output not captured |
| 2026-12-08 | FND-03 | FND-03 marked Done | Reported pass | Reopen if verification output later shows an error |
| 2026-12-08 | FND-05 | Implementer verification | Pass | 56 tests; JWT/JWKS/permissions/me covered |
| 2026-12-08 | FND-05 | Independent verification | Fail (1 defect) | alg/key-type mismatch returns 500 instead of 401; no bypass; fix + regression test in progress |
| 2026-12-08 | FND-05 | Defect fix + re-test | Pass (implementer) | key-type/alg check + TypeError mapping; 64 tests; mismatch 401; re-verification running |
| 2026-12-08 | FND-05 | Independent re-verification | Pass | 64 tests; mismatch 401; full JWT/profile/me regression green; no Docker/secrets |
| 2026-12-08 | FND-05 | FND-05 marked Done | Pass | Fixed apps/api integrated into main tree |
| 2026-12-08 | FND-08 | Implementer verification | Pass | root workspace, CI YAML, no-Docker DB scripts, env/docs; web + api checks; dev-db reset 1/5/6 |
| 2026-12-08 | FND-08 | Independent verification | Pass | root/web/api checks; dev-db reset/stop; YAML/shell/PowerShell parse; no Docker/secrets |
| 2026-12-08 | FND-08 | PG18 pin + whitespace fix | Pass | explicit `/usr/lib/postgresql/18/bin`; invalid PG_BIN fails clearly; syntax checks pass |
| 2026-12-08 | FND-08 | Root workspace integrated | Pass | root package/lock/workspace, CI, scripts, editorconfig, README; apps/web nested workspace removed |
| 2026-12-08 | FND-04 | Implementer verification | Pass | 81 tests; lint/typecheck/build; 0 axe violations; components and gallery |
| 2026-12-08 | FND-04 | Independent verification | Pass | 81 tests; tokens/table/dialog/keyboard/axe/viewport checks; 4 minor deviations to QA-03/FND-07 |
| 2026-12-08 | FND-04 | Root workspace integration | Pass | apps/web source merged, root lock regenerated; web 81 tests + build; API 64 tests |
| 2026-12-08 | FND-06 | Implementer verification | Pass | 128 tests; lint/typecheck/build; auth pages, proxy, 401 refresh, returnTo |
| 2026-12-08 | FND-06 | Root workspace integration | Pass | apps/web source merged, root lock regenerated; web 128 tests + build |
| 2026-12-08 | FND-06 | Independent verification | Pass (non-blocking gaps) | 128 tests; proxy/returnTo/401/inactive/sign-out verified; format:check failed on 11 files |
| 2026-12-08 | FND-06 | Prettier fix | In progress | Formatting-only pass + re-run tests |
| 2026-12-09 | FND-06 | Prettier fix complete | Pass | 11 files formatted; format/lint/typecheck/128 tests/build pass |
| 2026-12-09 | FND-06 | FND-06 marked Done | Pass | Formatted source integrated; root checks green |
| 2026-12-09 | FND-07 | Implementer verification | Pass | format/lint/typecheck/146 tests/build; nav matrix; drawer/axe; design-system 404 gate |
| 2026-12-09 | FND-07 | Root workspace integration | Pass | apps/web source merged; root format/lint/typecheck/146 tests/build green |
| 2026-12-09 | FND-07 | Independent verification | Partial | 146 tests, nav/guards/drawer/axe/design-system 404 pass; 4-width visual + real keyboard pass not observed |
| 2026-12-09 | FND-07 | Final API/link audit | Pass | API 64 tests, ruff/mypy clean; 51 markdown files links resolve |
| 2026-12-09 | — | Paused at FND-07 Review | Paused | Code complete; visual/keyboard evidence deferred to QA-03 or Owner waiver |
| 2026-12-11 | FND-07 | Owner waiver + blockers released | Accepted | `.env` and `.env.local` created locally; env-dependent visual/keyboard checks deferred to QA-03 |
| 2026-12-11 | FND-07 | FND-07 marked Done | Accepted | Owner waiver recorded; foundation complete |
| 2026-12-11 | BE-ADM-02 | Implementer verification | Pass | 118 tests; local PG smoke; owner guards/last owner/ban-resend covered |
| 2026-12-11 | BE-ADM-02 | Independent verification | Pass | 118 tests; endpoints/guards/activity/adapter/secret scan; 6 non-blocking gaps recorded |
| 2026-12-11 | BE-CAT-02 | Implementer verification | Pass | 108 tests + opt-in DB 109; local PG migrations/checks; redaction/archive/opening stock |
| 2026-12-11 | BE-CAT-02 | Independent verification | Pass | 108/109 tests; DB semantics/service round trip; contract/redaction review; hosted SQL pending |
| 2026-12-11 | BE-CAT-02 + BE-ADM-02 | Combined integration | Pass | API 163 tests incl local PG; web 146 tests + build; CI flags; admin+catalog routers |
| 2026-12-11 | BE-CAT-02 | Hosted SQL Editor migrations | Pending | Apply products + inventory_movements migrations, then be_cat_02_checks.sql |
| 2026-12-11 | BE-CAT-02 | SQL Editor compatibility fix | Pass | Removed `\echo` meta-commands from checks; local PG re-run printed `BE-CAT-02 checks passed` |
| 2026-12-11 | BE-CAT-02 | Hosted sign-off | Pass | Owner confirmed migrations + checks green in the new Supabase project |
| 2026-12-11 | BE-CAT-02 | BE-CAT-02 marked Done | Pass | Hosted and local verification complete |
| 2026-12-11 | BE-ADM-02 | BE-ADM-02 marked Done | Pass | Users API integrated; no migration required |
| 2026-12-11 | BE-CAT-01 | Independent verification | Pass | 187/189 tests; category counts/in-use/owner/activity verified; no migration |
| 2026-12-11 | BE-INV-01 | Independent verification | Pass | 185/188 tests; stock-in/adjustment/redaction/concurrency verified; no migration |
| 2026-12-11 | BE-CAT-01 + BE-INV-01 | Combined integration | Pass | API 214 tests; reconcile 0 rows; CAT/INV checks pass after deterministic check fix |
| 2026-12-11 | BE-INV-01 | Smoke-check determinism fix | Pass | Explicit created_at on same-transaction movements; `BE-INV-01 checks passed` |
| 2026-12-11 | BE-CAT-03 | Implementer verification | Pass | 244 tests; image pipeline/fake storage/quota/owner guards; local PG reset |
| 2026-12-11 | BE-CAT-03 | Independent verification | Pass (code) | 244 tests; pipeline/EXIF/resize/WebP/quota/delete/secret scan; hosted bucket pending |
| 2026-12-11 | BE-CAT-03 | Integration + config cap | Pass | 248 API tests; MAX_IMAGE_BYTES upper bound tightened to 1 MB; bucket SQL hosted-only |
| 2026-12-11 | BE-CAT-03 | Hosted bucket sign-off | Pending | Run product_images_bucket.sql + verify_product_images_bucket.sql in new project |
| 2026-12-11 | BE-CAT-03 | Hosted bucket sign-off | Pass | Owner confirmed `product_images_public_read` SELECT policy for anon/authenticated; no write policy; DO checks passed |
| 2026-12-11 | BE-CAT-03 | BE-CAT-03 marked Done | Pass | Code, local checks and hosted bucket verified |
| 2026-12-11 | BE-SAL-01 | Implementer verification | Pass | 269 tests + DB 277; idempotency/oversell/concurrency/snapshots/redaction |
| 2026-12-11 | BE-SAL-01 | Independent verification | Pass (hosted pending) | 269/277 tests; DB concurrency/rollback/snapshots; hosted migration pending |
| 2026-12-11 | FE-INV-01 | Independent verification | Pass (browser gap) | 213 tests; filters/role/actions/states/axe; 4-width visual to QA-03 |
| 2026-12-11 | FE-INV-01 + BE-SAL-01 | Combined integration | Pass | Web 213 tests + build; API 277 tests; sales checks + reconcile 0 |
| 2026-12-11 | BE-SAL-01 | Hosted sales migration | Pending | Run 20261211140000_sales.sql then be_sal_01_checks.sql |
| 2026-12-11 | BE-SAL-01 | Hosted sales migration | Pass | Owner confirmed sales migration + checks green in the new project |
| 2026-12-11 | BE-SAL-01 | BE-SAL-01 marked Done | Pass | Code, local concurrency tests and hosted migration verified |
| 2026-12-11 | FE-INV-02 | Implementer verification | Pass | 264 tests; product form/detail/image/archive/conflict/roles |
| 2026-12-11 | FE-INV-02 | Independent verification | Pass (browser gap) | 264 tests; price/image/409/archive/dirty/role; one aria-describedby defect |
| 2026-12-11 | FE-INV-02 | aria-describedby fix | Pass | Input merges caller + generated IDs; 266 tests; build |
| 2026-12-11 | BE-ADM-01 | Independent verification | Pass | 329 tests; meta/settings/logo/storage/payments/guards; last-active race noted |
| 2026-12-11 | FE-INV-02 + BE-ADM-01 | Combined integration | Pass | API 338 tests; web 266 tests with capped workers; builds green |
| 2026-12-11 | — | Vitest resource note | Observed | Default 49-worker run hit worker timeouts on this machine; `--maxWorkers=2` passes 266 tests |
| 2026-12-11 | FE-INV-03 | Independent verification | Pass (browser gap) | 288 tests; restock/adjust/history/role/invalidation/axe; sales tab placeholder |
| 2026-12-11 | FE-SET-01 | Independent verification | Pass (browser gap) | 305 tests; settings/payments/logo/receipt/alerts/guard/axe |
| 2026-12-11 | FE-INV-03 + FE-SET-01 | Combined integration | Pass | 327 web tests with capped workers; build green |
| 2026-12-11 | — | Vitest resource note (update) | Observed | Full combined suite passes 327 tests with `--maxWorkers=2` |
| 2026-12-11 | FE-SAL-01 | Independent verification | Pass (browser gap) | 389 tests; URL filters/presets/roles/voided/states/axe; 4-width visual to QA-03 |
| 2026-12-11 | BE-SAL-03 | Independent verification | Pass | 349/364 tests; locking, archived block, restore-once, rollback, concurrency, void exclusion |
| 2026-12-11 | FE-SAL-01 + BE-SAL-03 | Combined integration | Pass | API 364 tests with local PG18; web 389 tests with capped workers; build green; reconcile 0 |
| 2026-12-11 | FND-08/CI | GitHub Actions API job diagnosis | Fixed | Runner PG18 defaulted sockets to unwritable `/var/run/postgresql`; `ci-db.sh` now passes `-k $PGDATA` and prints pg_ctl/server logs on failure |
| 2026-12-11 | BE-INV-01/BE-SAL-01 | Concurrency reconciliation flake | Fixed | `created_at` used transaction-start `now()`, so concurrent movements could sort out of application order; `insert_movement` now uses `clock_timestamp()`; reproduced 1/12, then 20/20 passes |
| 2026-12-11 | CI | GitHub Actions run 48827653416 | Pass | API and Web jobs both green on `c8bf079` |
| 2026-12-11 | BE-ADM-03 | Independent verification | Pass | 358/374 tests; Owner-only, filters, all rows, BOM/CRLF, decimals, injection, activity; `Cache-Control` gap noted |
| 2026-12-11 | FE-SAL-02 | Independent verification | Pass (browser gap) | 436 tests; picker/cart/confirmation/idempotency/conflict/states/axe; mobile step-2 cart gap |
| 2026-12-11 | FE-SAL-02 + BE-ADM-03 | Combined integration | Pass | API 374 tests + 10/10 concurrency repeats; web 436 tests; build 18 routes; reconcile 0; movement ordering fix re-applied |
| 2026-12-12 | BE-INS-01 | Independent verification | Pass | 368/385 tests; Owner/Staff variants, IST, zero-fill, voids excluded, empty/comparison, inventory current |
| 2026-12-12 | FE-SAL-03 | Independent verification | Pass (browser gap) | 468 tests; detail/void/redaction/redirect/states/axe; thumbnails and inactive-method note gaps |
| 2026-12-12 | FE-SAL-03 + BE-INS-01 | Combined integration | Pass | API + web suites with local PG18; build with `/sales/[saleId]`; reconcile 0 |
| 2026-12-12 | BE-INS-02 | Independent verification | Pass | 386/404 tests; five Owner-only reports, IST/731d, zero-fill, granularity, voids, snapshots, reconciliation |
| 2026-12-12 | FE-SAL-04 | Independent verification round 1 | Fail | ₹ drawn as WinAnsi fallback, 80 mm header overlap, headers not repeated on long receipts |
| 2026-12-12 | FE-SAL-04 | Fix round 1 + re-verify | Fail | ₹/stacking/repeated headers/footers fixed; A4 void header collision remained |
| 2026-12-12 | FE-SAL-04 | Fix round 2 + final verification | Pass | 511 tests; ₹ embedded, 9/9 void headers with positive gap, 80 mm gap, Noto licence |
| 2026-12-12 | FE-SAL-04 + BE-INS-02 | Combined integration | Pass | API + web suites with local PG18; build 19 routes; reconcile 0 |
| 2026-12-13 | BE-INS-03 | Independent verification | Pass | 397/416 tests; role, IST, filters, pagination, metadata sanitizer, no writes/migration |
| 2026-12-13 | FE-DASH-01 | Independent verification | Pass (browser gap) | 548 tests; Owner/Staff fail-closed, IST/URL, chart/alerts/best sellers, states/axe |
| 2026-12-13 | FE-DASH-01 + BE-INS-03 | Combined integration | Pass | API + web suites with local PG18; build 19 routes; reconcile 0 |
| 2026-12-19 | QA-01 | Implementer verification | Pass | 24 products/180 sales/338 movements/218 activity; idempotent rerun; reconcile 0; 19 tests |
| 2026-12-19 | QA-01 | Independent verification | Fail | 4 adjustments + activity future-dated (inverted offsets); guards/reset/idempotency passed |
| 2026-12-19 | QA-01 | Fix applied | Pending re-verify | offsets 80/58/37/9; no-future/window checks; 20 seed tests; 417 API tests; max timestamps <= now; WIP `7108b40` |
| 2026-12-19 | FE-REP-01 | Paused mid-implementation | WIP | worktree `fe-rep-01-reports`; WIP commit `8b60472`; not yet verified or merged |
| 2026-12-11 | BE-SAL-02 | Independent verification | Pass | 335/345 tests; IST boundaries/search/filters/summary/void/redaction |
| 2026-12-11 | FE-SET-02 | Independent verification | Pass (browser gap) | 347 tests; users flows/guard/errors/throttle/axe |
| 2026-12-11 | BE-SAL-02 + FE-SET-02 | Combined integration | Pass | API 345 tests; web 347 tests with capped workers; builds green |
| 2026-12-11 | FE-CAT-01 | Implementer verification | Pass | 167 tests; categories flows/states/guard/dialogs; build |
| 2026-12-11 | FE-CAT-01 | Independent verification | Pass (browser gap) | 167 tests; categories/role/focus/axe; 360–1440 visual deferred to QA-03 |
| 2026-12-11 | FE-CAT-01 | Integration | Pass | 167 web tests + build; categories page merged |
| 2026-12-11 | — | Paused after FE-CAT-01/BE-CAT-03 | Paused | Owner instruction; BE-CAT-03 bucket sign-off remains |
| 2026-12-09 | — | Foundation pause | Paused | Owner instructed pause after FND-06; FND-07 remains Todo |
| 2026-12-08 | FND-04 | Design-system QA note | Deferred | `/design-system` is signed-out reachable and must be gated/removed before production |
| 2026-12-08 | FND-02 | Independent verification (fresh agent) | Pass | uv sync, ruff, format, mypy, 23 tests; live /health, /health/ready 200/503, 404/405, CORS, docs gating, secret scan |
| 2026-12-08 | FND-02 | Health-log deviation fix + re-test | Pass | Health probes at debug; 25 tests, ruff/mypy clean; no dev servers left |
| 2026-12-08 | FND-01 | Independent verification (fresh agent) | Pass | frozen lockfile, lint, typecheck, 7 tests, build, 360/1440 viewport, no secrets/backend, refs unchanged |
| 2026-12-08 | FND-01 | FND-01 marked Done | Pass | Scaffold integrated into main tree |

---

## 10. Change log

Append-only summaries of meaningful changes.

| Date | Change | By |
| --- | --- | --- |
| 2026-12-08 | Legacy app removed; spec suite created; references preserved | Agent |
| 2026-12-08 | Receipts changed to downloadable PDFs (A4 + 80 mm) generated browser/device-side; no print dialog | Agent |
| 2026-12-08 | New Supabase project selected as the only target; legacy project untouched | Agent |
| 2026-12-08 | Implementation plan and this state ledger created; no website code | Agent |
| 2026-12-08 | Docker removed from the implementation plan; local testing uses PostgreSQL 18 | Agent |
| 2026-12-08 | Database sign-off moved to the new hosted Supabase SQL Editor; local PostgreSQL is smoke-only | Agent |
| 2026-12-09 | FND-06 completed and verified; foundation paused before FND-07 per Owner | Agent |
| 2026-12-09 | FND-07 implemented and merged; left in Review pending authenticated visual/keyboard QA-03 | Agent |
| 2026-12-11 | Owner released env blockers; FND-07 accepted under Owner waiver; foundation complete | Agent |

---

## 11. Known constraints and decisions to preserve

- Render free tier: cold starts are expected; the web app shows a cold-start state.
- **No Docker.** Local data/API tests use a disposable PostgreSQL 18 cluster; it is a fast smoke
  check, not the source of truth.
- **Database source of truth:** the new hosted Supabase project. Apply migrations and verify with
  the SQL Editor (or an authorised linked CLI). Local-only results do not sign off a DB ticket.
- Render runs **no PDF renderer**; receipts are browser/device-generated.
- Supabase Storage budget: 1 GB; images ≤ 1 MB after processing.
- No staging environment; migrations must be backwards compatible and tested locally.
- No public signup; invite-only.
- Staff never receives cost, profit, margin, inventory value, reports, settings or exports.
- Product archive requires zero stock.
- Void is Owner-only, one-way; voiding into an archived product is blocked.
- Restock overwrites the purchase price with the latest cost.
- Sales confirmed only for total ≥ ₹10,000, price override, or backdate.
- Receipt downloads are not activity-logged.
- CSV exports are Owner-only and formula-injection-safe.
- The new Supabase project is the only database target.
- **Base-path mismatch (local run, 2026-12-12):** the API contract and `apps/web/.env.example` specify `/api/v1`, but the FastAPI app mounts routes at the root (`/me`, `/products`, …). Local web uses `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000`. Fix the API prefix or add the deployment proxy before OPS-01.
- FND-04 minor deviations to resolve in FND-07/QA-03: table header row uses 52px (spec 40px), disabled opacity is 60% in some inputs (spec 40%), some touch targets are below 44px, and loading button width is not pinned.
- `/design-system` is a hidden QA route but is currently reachable signed-out; gate or remove it before production (FND-07/QA-03).
- FND-06 known gaps: session expiry during a form redirects immediately (no in-memory form preservation), reset/invite token cases are session-based, and unauthorized navigation is not audit-logged. Acceptance is met; track for later hardening.
- BE-CAT-02 is code-complete but its two migrations still need the hosted Supabase SQL Editor sign-off. `inventory_movements.sale_id` has no FK until BE-SAL-01.
- BE-ADM-02 gaps: no automated DB integration harness, ban/unban and invite are not atomic with Supabase Auth, `INVITE_NOT_PENDING` is a new 409 code not yet in the API contract table, and the 60s resend throttle is UI-only.
- BE-CAT-01 risk: product creation validates category existence but not `is_active`; pickers hide inactive categories. Track for FE/product-form hardening.
- BE-INV-01 adds no migration; movement history `sale_code` stays null until BE-SAL-02.
- BE-CAT-03 risks: raw source cap is 10 MB, processed cap 1 MB; no transport-level body limit or per-user upload rate limit yet; public bucket read also permits object listing; concurrent replaces can orphan an object. Hosted bucket public-read policy verified; no write policy.
- FE-CAT-01 browser visual/contrast evidence at 360/768/1024/1440 remains deferred to QA-03; jsdom axe disables color-contrast.
- FE-INV-01 gaps: `/inventory/new` and `/inventory/[id]` are 404 until FE-INV-02; Export CSV disabled until BE-ADM-03; Staff category filter incomplete until BE-ADM-01 `/meta`; invalid category UUID produces generic error; list filter history uses replace.
- BE-SAL-01 risks: sale-code sequence gaps after rollback; server-side phone validation is trim/≤20 only; narrow same-reference concurrency race can surface stock/archive errors instead of idempotency conflict.
- BE-ADM-01 risk: concurrent deactivations can remove the last two active payment methods; single-request guard is correct. Needs DB trigger/advisory lock for a hard invariant.
- FE-INV-02 gaps: blur validation not implemented (submit only); post-create image failure is a toast not inline retry; popstate guard targets backHref; price inputs now merge aria-describedby correctly.
- Vitest on this machine is resource-sensitive: use `--maxWorkers=2` for full runs; default workers can time out.
- FE-INV-03 gaps: sales history awaiting BE-SAL-02; archived-with-stock Adjust UI can hit server PRODUCT_ARCHIVED; reconciliation warning checks page 1 only.
- FE-SET-01 gaps: `?tab=` is read on mount only; payment reorder is sequential (partial failure possible); login copy/dashboard alert wiring pending; browser visual to QA-03.
- BE-SAL-02 gaps: sales list enforces 731-day max (contract doesn't state it); detail lines ordered by product_id; product-filter summary counts all units on matching sales; whitespace-only search treated as empty.
- FE-SET-02 gaps: resend throttle is UI-only; invited date uses created_at; invited rows have no revoke action; self-deactivation server copy edge.
- FE-SAL-01 gaps: browser visual/keyboard/contrast to QA-03; `prettier.config.mjs` sets `endOfLine: auto`; mobile card-in-card and 32/36 px targets are shared design-system deviations; receipt/void actions deep-link until FE-SAL-03/04; Export CSV disabled until BE-ADM-03; Staff payment filter limited to active methods.
- BE-SAL-03 gaps: dashboard/report void exclusion must be proven when BE-INS-01/02 land; `voided_at` is captured before the sale lock; sales void movements are written directly instead of via the inventory helper (consistency only).
- BE-ADM-03 gaps: CSV responses omit `Cache-Control: no-store` (global middleware only covers JSON); export rate limiting not implemented; security headers remain a global API gap.
- FE-SAL-02 gaps: mobile step 2 hides cart lines; tablet has no sticky total bar; header Record sale inert after success; last-used payment read once; unsaved guard blocks modified clicks; some <44 px targets; session-expiry cart restore not implemented; search not capped at 100; stepper/quantity tab order; success panel must be replaced by navigation in FE-SAL-03; browser visual/real-API manual evidence to QA-03/OPS.
- BE-INS-01 gaps: recent sales exclude voided rows (business rules/ticket override dashboard §8 note); `recent_sales.status` void value unreachable; average sale uses floor division; low-stock items capped at five; reads are single-business, not actor-scoped.
- FE-SAL-03 gaps: no item thumbnails (detail payload lacks `image_url`); no “payment method now inactive” note (payload lacks active flag); `?created=1` not stripped after toast; query invalidation verified by inspection only; back link may leave the app; browser visual/contrast to QA-03.
- BE-INS-02 gaps: no in-suite 401 test (verified independently); reversed range/bad granularity use `INVALID_FILTER`; additive `meta`/`cogs_pct` fields; negative `share_pct` when profit is negative; category attribution uses the product's current category (no snapshot).
- FE-SAL-04 gaps: rupee uses Noto Sans while digits use Manrope; A4/80 mm header reserves are estimates (3-line address tested); 80 mm page height estimates 120–500 mm; real browser/iOS/printer checks deferred to QA-03/OPS.
- BE-INS-03 gaps: `page_size` accepts 1–100 (contract allowlist is 10/25/50/100, project-wide gap); tie-break is `id desc`; undocumented `entity_type=all` alias; free-text values are not pattern-redacted for phone numbers.
- FE-DASH-01 gaps: best-seller Revenue toggle only re-sorts the units-ranked top five (API needs a metric/sort param); dashboard payload lacks `alerts_enabled`, previous-period margin, recent-sale payment/units; recent sales exclude voids; 360–1440 browser/contrast evidence deferred to QA-03.

---

## 12. Do not touch

- `docs/references/` — visual references and logo, read-only.
- Applied migrations — never edit; add a new one.
- The legacy Supabase project — no linking, migration, or data reuse.
- This file’s history — append new entries; do not erase prior decisions.
- Secrets — no credentials in the repo, logs, screenshots or chat.
- `state.md` — every agent must read it before doing anything.

---

## 13. Definition of done (per ticket)

- [ ] Scope implemented; nothing from the next ticket.
- [ ] All acceptance criteria observed.
- [ ] Lint, typecheck, tests, build pass with recorded output.
- [ ] Role boundaries tested where relevant.
- [ ] Money/date logic tested where relevant.
- [ ] Frontend: loading, empty, no-results, error, cold-start states; responsive; a11y.
- [ ] Backend: activity log written; invariants preserved; migrations valid.
- [ ] No secrets or cost leakage.
- [ ] `state.md` updated with evidence and next step.

---

## 14. Quick ticket index

**Foundation:** FND-01, FND-02, FND-03, FND-04, FND-05, FND-06, FND-07, FND-08

**Catalog / inventory:** BE-CAT-01, BE-CAT-02, BE-CAT-03, BE-INV-01, FE-CAT-01, FE-INV-01,
FE-INV-02, FE-INV-03

**Sales:** BE-SAL-01, BE-SAL-02, BE-SAL-03, FE-SAL-01, FE-SAL-02, FE-SAL-03, FE-SAL-04

**Insights:** BE-INS-01, BE-INS-02, BE-INS-03, FE-DASH-01, FE-REP-01

**Admin:** BE-ADM-01, BE-ADM-02, BE-ADM-03, FE-SET-01, FE-SET-02, FE-SET-03

**Hardening:** QA-01, QA-02, QA-03, QA-04, OPS-01
