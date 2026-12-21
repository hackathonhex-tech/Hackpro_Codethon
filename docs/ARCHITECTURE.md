# HACKPRO Platform — System Architecture & Engineering Guide

## 1. Monorepo Structure

```text
codeathon-main/
├── backend/                          # Express + Socket.IO REST & Real-Time API (Node.js ESM)
│   ├── scripts/                      # Idempotent database seeders (Super Admin, Rubrics, Sample)
│   ├── src/
│   │   ├── config/                   # Env schema (Zod), MongoDB & Redis connections, CORS, Swagger
│   │   ├── middleware/               # Auth JWT, RBAC, Rate Limiters, AttemptGuard, Error & RequestId
│   │   ├── modules/                  # Domain-driven feature modules (controller/service/repo/routes)
│   │   │   ├── analytics/            # Admin dashboard & aggregate metrics
│   │   │   ├── assignments/          # Participant & team contest allocation
│   │   │   ├── attempts/             # Exam lifecycle, pooling (attemptHelpers.js), grading, timer sweeper
│   │   │   ├── attendance/           # Per-contest attendance & live reconciliation
│   │   │   ├── audit/                # Administrative audit trail
│   │   │   ├── auth/                 # JWT access/refresh rotation, batch-code login
│   │   │   ├── contests/             # Contest configuration, manual/scheduled timing, live toggle
│   │   │   ├── execution/            # Concurrency queue, compiler router & sandboxed runners
│   │   │   ├── invitations/          # Brevo transactional email invites
│   │   │   ├── leaderboard/          # Score + completion-time tie-breaker rankings
│   │   │   ├── media/                # Local media asset fallback storage
│   │   │   ├── participants/         # Contest-scoped participant imports (CSV/XLSX)
│   │   │   ├── proctoring/           # Violation logging, R2 pre-signing, proctorAnalytics.js
│   │   │   ├── questions/            # MCQ, Fill-in-Blanks, and Coding question banks
│   │   │   ├── reports/              # Exportable analytics & display overrides
│   │   │   ├── roles/                # Custom RBAC roles & permission sets
│   │   │   ├── rubrics/              # Weighted grading rubric engine
│   │   │   ├── sections/             # Ordered assessment sections
│   │   │   ├── submissions/          # Code submission records & revocations
│   │   │   ├── teams/                # Team rosters
│   │   │   └── users/                # Staff & student user accounts
│   │   ├── routes/                   # Unified /api/v1 & /api router registry
│   │   ├── sockets/                  # Authenticated Socket.IO rooms (contest, attempt, admin monitor)
│   │   └── utils/                    # ApiError, BaseRepository (Mongo + In-Memory fallback), JWT, R2, CSV
│   └── tests/                        # Jest unit, domain, load/concurrency, security & integration suites
├── frontend/
│   ├── student-web/                  # Next.js 14 Candidate Assessment & Proctoring Portal
│   │   ├── src/app/                  # Login, Dashboard, Pre-Exam Gate, Live Attempt IDE, Results
│   │   ├── src/components/ui/        # Controlled CodeEditor (ForcePaste guard), Modals, Skeletons
│   │   ├── src/lib/                  # Proctoring monitor, extensionDetector, codeHighlight, preExamPose, Pyodide fallback
│   │   └── tests/                    # Native Node TypeScript unit tests
│   └── admin-web/                    # Next.js 14 Admin Console & Proctoring Analytics Portal
│       ├── src/app/(admin)/          # Contests, Questions, Participants, Attendance, Leaderboard, Reports
│       └── src/components/contest/   # Contest tabs & printable Candidate Proctoring Report view
├── packages/
│   ├── shared/                       # Compiled @codeathon/shared Zod schemas, constants & types + tests
│   ├── ui-tokens/                    # Shared Tailwind Sapphire Blue design tokens
│   ├── tsconfig/                     # Shared strict TypeScript base configs
│   └── eslint-config/                # Shared lint rules
├── docs/                             # Engineering & architecture documentation
└── Dockerfile                        # Multi-runtime backend container (Node 20, JDK 17, Python 3, Mono C#, prlimit)
```

---

## 2. High-Level System Architecture

```mermaid
flowchart LR
    Student["Student Portal (Next.js 14)"] -->|HTTPS REST & JWT| API["Backend API (Express + Socket.IO)"]
    Admin["Admin Console (Next.js 14)"] -->|HTTPS REST & Admin Socket| API
    Student -->|WebSocket Events| API
    Student -->|Presigned Direct PUT| R2["Cloudflare R2 (Snapshots & 30s WebM Clips)"]
    API -->|Mongoose Pool| Mongo["MongoDB Atlas / Local Fallback"]
    API -->|ioredis / Mock| Redis["Redis Cache"]
    API -->|ExecutionQueue Concurrency=2| Sandbox["Compiler Sandbox (Python / Java / C# / Node + prlimit)"]
    API -->|Transactional Mail| Brevo["Brevo SMTP API"]
```

---

## 3. Core Subsystems & Reliability Guarantees

### A. Server-Authoritative Timer & Auto-Submit Sweeper
- `calculateAttemptTiming()` computes `endsAt = min(startedAt + duration + extension, contestEnd + grace)` (or `startedAt + duration + extension` in `manual` mode).
- Frontend syncs a `serverClockOffsetRef` from `serverTime` so student device clock skew cannot affect countdown display or expiry.
- A background sweeper (`attemptsService.sweepExpiredAttempts()`) runs every `15s` in `server.js` to finalize expired attempts even if a candidate closes their browser.

### B. Compiler Engine & High-Load Protection
- **Queue Throttling:** `ExecutionQueue` bounds concurrent child processes (`EXECUTION_CONCURRENCY || 2`) and queues up to `EXECUTION_MAX_QUEUE || 2000` pending runs FIFO to prevent OOM crashes during 600+ student bursts.
- **Process Sandboxing:** `BaseRunner.getSanitizedEnv()` removes all secrets (`MONGO_URI`, `JWT_*`, `R2_*`, `BREVO_*`) from child processes. On Linux (`Dockerfile`), `prlimit` caps child processes (`--nproc=64`, `--fsize=2MB`), plus strict per-language heap limits (`-Xmx128m` for Java), `timeLimitMs` tree-kills (`TLE`), and `512KB` stdout buffer caps.
- **Rate Limiting:** `codeRunRateLimiter` limits each candidate to 1 backend run per `15s` alongside contest-level cooldowns and max submission caps.
- **Browser Fallback:** Sample/custom runs for Python (Pyodide WebAssembly) and JavaScript can fall back to isolated browser execution if the backend is unreachable.

### C. AI Proctoring & Anti-Cheat Architecture
- **Pre-Exam Verification:** Rules + Privacy Policy consent → Camera & Mic hardware gate + calibrated room noise floor → 3-pose Face Verification (`Front`, `Left`, `Right` via `preExamPose.ts`) with individual pose retake.
- **Live Monitoring (`useProctorMonitor.ts`):**
  - **Vision:** MediaPipe `FaceLandmarker` (no-face, multi-face, head pose) + `ObjectDetector` (phones/laptops/tablets/books at `>= 0.34`) on `384×288` frames every `800ms`.
  - **Audio:** Web Audio time-domain RMS (`rms * 420`) with `autoGainControl: false` compared dynamically against the candidate's ambient room baseline.
  - **Media Evidence:** Rolling dual-slot `MediaRecorder` retains ~20–30s pre-violation video and records 30s post-violation WebM clips uploaded directly to Cloudflare R2 via presigned URLs, plus up to 30 sampled clean frames.
  - **Browser Hardening:** `detectTabSwitch`, `window_blur` & `!document.hasFocus()` shield, Ask Gemini / split-screen `side_panel` width detection, `extensionDetector.ts` DOM & prototype-tampering guard, `CodeEditor` ForcePaste (`isTrusted`, missing-keypress, and Type-Clipboard burst) blocker, and automatic submission when `violationCount >= maxViolations`.

### D. Health Probes, Security & Graceful Shutdown
- `GET /api/health`: Exposes uptime, DB mode (never connection credentials/URI), Redis status, memory usage, and `executionQueue` stats.
- `GET /api/health/ready`: Readiness probe returning HTTP `503` in production if MongoDB is disconnected.
- `server.js`: Handles `SIGTERM`, `SIGINT`, `unhandledRejection`, and `uncaughtException`, cleanly draining HTTP, Mongoose, and Redis with a `10s` safety timeout.

---

## 4. Testing Pyramid

Run the entire monorepo test & verification suite from the repository root:

```bash
npm test
```

| Layer | Workspace | Command | Scope Covered |
| --- | --- | --- | --- |
| **Contract / Schema** | `@codeathon/shared` | `npm --workspace=@codeathon/shared test` | Zod schemas for contests, questions, proctor events, R2 uploads, answers |
| **Backend Unit & Domain** | `codeathon-backend` | `npm --workspace=codeathon-backend test` | `attemptHelpers.js` pooling/sanitization/grading, `proctorAnalytics.js` risk scoring, `time.js`, `jwt.js`, `password.js`, `csv.js`, `BaseRepository` |
| **Compiler & Load** | `codeathon-backend` | Included in backend Jest suite | `BaseRunner` env sanitization, `TLE`, `512KB` stdout cap, `PASSED`/`COMPILE_ERROR`/`RUNTIME_ERROR`, `50`-job `ExecutionQueue` concurrency burst |
| **API Security & Integration** | `codeathon-backend` | Included in backend Jest suite | Auth, RBAC (`401`/`403`), `/api/health` + `/api/health/ready`, Attendance isolation, Timer sync & sweeper, Proctoring 30s clips & revoke, Leaderboards |
| **Student Frontend Unit & Typecheck** | `student-web` | `npm --workspace=student-web test` | `tsc --noEmit`, XSS-safe `codeHighlight.ts`, `preExamPose.ts`, `extensionDetector.ts`, `clientRunner.ts` |
| **Admin Frontend Typecheck** | `admin-web` | `npm --workspace=admin-web test` | Strict TypeScript typechecking across admin console & analytics reports |
