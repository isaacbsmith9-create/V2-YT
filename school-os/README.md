# School OS

A self-contained academic operating system: classes, assignments, grades, a priority engine, a file center, and scheduled Hub synchronization. Zero npm dependencies, no Supabase, one JSON database with atomic writes and automatic backups.

```bash
cd school-os
npm start            # http://127.0.0.1:8787
npm test             # 31 backend tests
```

Requires Node 18+ (developed on Node 22).

## Build status (honest)

| Area | Status |
|---|---|
| Foundation: persistent store, backups, change history, navigation, design system | Built |
| Classes and grade categories (weights must total 100% for a weighted grade) | Built |
| Assignments: all fields, statuses, filters, search, sort, list and agenda views | Built |
| Assessments (tests, quizzes, exams, projects) | Built |
| Grades: recording, corrections with before/after history, what-if, required average | Built |
| Calendar grid view | Not built (agenda view instead) |
| Explainable priority engine and alerts | Built (rule-based) |
| Academic file center: upload, dedupe by SHA-256, soft delete | Built |
| Screenshot / document text extraction, grade-report import | **Not built (Phase 3)** |
| Hub sync: contract, four daily reports, retries, history | Built, **not tested against a real Hub** (see below) |
| Planner: proposed daily order | Built as a proposal only. Approval storage is **not built (Phase 5)** |
| Study intelligence, flashcards, practice questions | **Not built (Phase 5)** |
| Conversational assistant | **Not built (Phase 5)** |
| Study time tracking | Not built; analytics says so explicitly |

## Architecture

```
server.js              HTTP server, static UI, auth token, graceful shutdown
api.js                 Route table; each route maps to one domain function
src/store.js           JSON document store: atomic write (tmp + fsync + rename),
                       hourly + on-demand backups (72 kept), append-only history
src/domain.js          Validation and CRUD for every entity; every write is recorded
src/grades.js          Grade engine: actual vs estimate vs projection
src/intelligence.js    Priority scoring, alerts, dashboard, analytics
src/hub.js             Hub report builder (school-os.hub-report.v1), delivery, retries
src/scheduler.js       In-process clock; sends each report once per New York day
src/time.js            New York calendar helpers (DST-correct)
public/                Dark UI: desktop sidebar, mobile bottom tab bar
test/                  node:test suites
```

Data lives in `school-os/data/` by default (`SCHOOL_OS_DATA` to change): `school-os.json`, `backups/`, `uploads/`. The server refuses to start if the database is unreadable and never overwrites it.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | Listen port |
| `HOST` | `127.0.0.1` | Bind address. Non-local hosts **require** `SCHOOL_OS_TOKEN` |
| `SCHOOL_OS_DATA` | `./data` | Data directory |
| `SCHOOL_OS_TOKEN` | unset | If set, every `/api` call needs `Authorization: Bearer <token>`. The UI prompts once and stores it in the browser |
| `HUB_ENDPOINT` | unset | Full URL of the Hub endpoint that receives reports |
| `HUB_TOKEN` | unset | Sent as `Authorization: Bearer` to `HUB_ENDPOINT` |

**Hub endpoint and authentication are not configured anywhere in this repository.** Until `HUB_ENDPOINT` is set, reports are built and recorded with status `not_configured`, and the UI says so. Nothing is reported as delivered unless Hub answers with a 2xx response.

## Data rules

- Overdue is derived from the due date. It is never stored.
- An assignment is completed or submitted only when you set that status. The timestamp is recorded then.
- Grades are only what you enter. Missing weights make the grade "unweighted"; partial coverage is labelled "estimate". Projections state their assumption.
- Corrections to grades keep before and after values in history. Deleting assignments, grades, assessments or categories keeps a snapshot in history. Classes are archived, not deleted.
- Uploaded files are stored by content hash. Identical files are detected, and "removed" files stay on disk.

## Priority engine

Each open assignment gets a 0–100 score from components, and each component is listed as a reason:

| Component | Max | Basis |
|---|---|---|
| Deadline | 35 | Overdue, due today, 1, ≤3, ≤7, ≤14, later days |
| Importance | 20 | Your 1–5 rating × 4 |
| Difficulty | 10 | Your 1–5 rating |
| Effort | 10 | Estimated minutes; larger weight when due soon |
| Dependencies | 8 | Number of open items that depend on this one |
| In progress | 3 | Already started |

Nearest deadline is not automatically first: a high-importance, large project can outrank a trivial item due sooner.

## Hub integration

**Schedule (America/New_York):** 6:00 AM morning briefing, 12:00 PM midday update, 4:00 PM afternoon plan, 10:00 PM closing report.

**Delivery:** `POST HUB_ENDPOINT` with JSON body, `Idempotency-Key: <reportId>` (for example `morning-2026-12-27`), and the bearer token if set.

- 2xx → `success`. Anything else is recorded with the HTTP status.
- 5xx, 408, 429 or network error → retried up to three times in the same run (after 2, 8 and 30 seconds), then queued and retried every 10 minutes until the day ends.
- Other 4xx → `rejected`, not retried.
- A slot missed by more than 120 minutes (for example, the server was down) is recorded as `missed` and not sent late.
- Each sync attempt is kept in history.

**Payload (`school-os.hub-report.v1`):** `schema`, `source`, `reportType`, `label`, `scheduledFor`, `reportId`, `generatedAt`, `timezone`, `today`, `late`, then:

- `academicStatus`: per-class current grade with `basis` and `estimate`, target, and counts
- `assignmentSummary`: counts by status, completed in the last 7 days
- `upcomingDeadlines` (7 days), `upcomingAssessments` (14 days)
- `gradeChanges`, `changesSinceLastReport`
- `priorityTasks` (top 5, each with reasons), `recommendedActions`, `alerts`
- `workloadEstimate`: open minutes total, next 24 hours, next 7 days, count without an estimate
- `dataFreshness`: latest change, last successful sync, `staleSinceLastSync`, `unavailable` list
- `syncStatus`: configured flag, last success, last attempt
- Per report: `todaySchedule` (morning), `eveningStudyPriorities` (afternoon), `completedToday` and `tomorrowPriorities` (closing)

The payload is a summary of academic intelligence, not a copy of the database.

Preview a payload with `GET /api/hub/payload?type=morning`. Send one now with `POST /api/hub/sync` and body `{"reportType":"midday"}`.

## API

All routes are under `/api`. Errors are `{ "error": "...", "fields": { ... } }` with HTTP 400, 404, 405, 413 or 500.

| Method | Path | Purpose |
|---|---|---|
| GET | `/status` | Health, database counts, backups, scheduler, Hub status |
| GET | `/dashboard` | Command Center data |
| GET / POST | `/classes` | List (`?includeArchived=1`) / create |
| PATCH | `/classes/:id` | Update or archive |
| GET | `/classes/:id/grade` | Grade breakdown, projection, required average |
| POST | `/classes/:id/what-if` | Hypothetical scores (nothing saved) |
| GET / POST | `/categories` | List (`?classId=`) / create |
| PATCH / DELETE | `/categories/:id` | Update / delete (refused while in use) |
| GET / POST | `/assignments` | List (`?classId&status&q&sort=due|priority&includeDone=0`) / create |
| GET / PATCH / DELETE | `/assignments/:id` | Read (with documents, grades) / update / delete |
| POST | `/assignments/:id/status` | Body `{"status":"inProgress|completed|submitted|notStarted"}` |
| GET / POST | `/grades` | List (`?classId=`) / record |
| PATCH / DELETE | `/grades/:id` | Correct (history keeps before/after) / delete |
| GET / POST | `/assessments` | List (`?classId&upcoming=1`) / create |
| PATCH / DELETE | `/assessments/:id` | Update / delete |
| GET | `/priorities` | Scored open assignments with reasons |
| GET | `/analytics` | Completion and on-time rates, weekly completions, grade trends |
| GET | `/history?limit=` | Change history |
| GET / POST | `/documents` | List / upload (raw body, `?name=&classId=&assignmentId=&category=`; 201 new, 200 duplicate) |
| GET / DELETE | `/documents/:id/file`, `/documents/:id` | Download / soft-remove |
| GET | `/hub/status`, `/hub/payload`, `/hub/history` | Hub status, payload preview, sync history |
| POST | `/hub/sync` | Send a report now |
| POST | `/backup` | Write a backup now |

## Deployment

The existing Vercel project serves the static dashboard pages and has no server, so it cannot run School OS. Run School OS on a host that keeps a Node process running (a small VM, a home machine, or a PaaS with a persistent disk). The scheduler and backups need a persistent `SCHOOL_OS_DATA` directory. Set `SCHOOL_OS_TOKEN` before exposing it beyond localhost.

## Tests

```bash
npm test
```

- `time-grades.test.js`: New York DST conversions, date arithmetic, grade math (weighted, partial, unweighted, projection, required average, hypotheticals, trend)
- `domain-store.test.js`: persistence across restarts, validation, explicit completion, derived overdue, correction history, snapshot on delete, document dedupe and soft delete, corrupt-file refusal, backup pruning, priority ordering, alerts, analytics
- `hub-scheduler.test.js`: payload contract, not-configured behaviour, idempotency header, retries on 5xx, no retry on 4xx, scheduler retry after failure, each slot once per day at New York time, missed-slot handling, next-run times

Browser checks (run manually): all departments render with no console errors at 1366px and 390px widths; no horizontal overflow; the add-assignment dialog saves and appears in the list.

## Next steps, in order

1. Give Hub's real endpoint and auth scheme, then send one report and confirm Hub's response shape.
2. Phase 3: screenshot and PDF extraction feeding a review queue, so nothing is written without confirmation.
3. Phase 5: store planner approvals as calendar commitments, study guides and practice questions, and the assistant (read and update through the API).
4. Calendar grid view, dependency picker in the assignment form, and study-time logging.
