# HACKPRO — Remaining Security & Engineering Backlog

Last updated: **30 December 2026**  
Branch: **`staging`** (do **not** merge to `main` without testing on Staging first)  
Source review: `main` commit `81539d6`

---

## Already Fixed on `staging`

These zero-architecture-change fixes have already been implemented and verified (both frontend TypeScript checks + `15/15` backend Jest suites / `87/87` tests):

| ID | Summary |
|---|---|
| **CR-01** | Tightened CORS (`backend/src/config/cors.js`) — removed `.includes('vercel.app')` / `.includes('hackpro.in')` substring checks; uses strict URL hostname validation and clean refusal instead of 500. |
| **CR-03** | Added `toSafeUser()` in `backend/src/modules/users/users.service.js` — strips `password`, `resetToken`, `resetTokenExpires`, and refresh tokens from all user endpoint responses. |
| **CR-05** | Added `requirePermission(PERMISSIONS.QUESTIONS_VIEW)` on `GET /questions/contest/:contestId` and `GET /questions/:id`. |
| **CR-06** | Removed `roleName.includes('super')` checks in `rbac.middleware.js` and `tempUploads.service.js` — exact reserved role IDs only. |
| **CR-11** | Fixed `backend/src/utils/time.js` extension math (`endsAtMs = durationEndMs` when an extension is granted). |
| **CR-16** | Fixed nonexistent `'contests.edit'` permission in `invitations.routes.js` → `CONTESTS_UPDATE` / `ASSESSMENT_DRIVES_UPDATE`. |
| **CR-18** | Neutralized CSV formula injection (`=`, `+`, `-`, `@`, tab, CR) on export in `backend/src/utils/csv.js`. |
| **CR-23** | Switched C# runner on Linux from `csc` → `mcs` to match `Dockerfile` (`mono-mcs`). |
| **CR-29** | Ignored browser-zoom false positives (`devicePixelRatio` delta) in the `side_panel` check (`attempt/page.tsx`). |
| **CR-30** | Replaced UTC `.slice(0, 16)` with `toLocalInput()` in `contests/[id]/page.tsx` and preserved `headerWarningOnly` on save. |
| **CR-34** | *(Partial safe fix)* Restricted URL `redirect` param on both login pages to same-origin relative paths (blocks `javascript:`, `//other-site`, external URLs). |
| **CR-41** | Added `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `poweredByHeader: false` to both `next.config.mjs` files. |

---

## Pending Work — Code Fixes (Can Do Anytime, Low Risk)

### High Priority
- [ ] **CR-02 — Batch code as password for existing accounts**
  - Files: `backend/src/modules/auth/auth.service.js`, `backend/src/modules/users/users.repository.js`
  - Goal: Always require password verification for existing accounts; stop matching emails only by the prefix before `@`.
- [ ] **CR-07 — Participant deletion & attendance reset safety**
  - Files: `backend/src/modules/participants/participants.service.js`, `backend/src/modules/attendance/attendance.routes.js`, `attendance.service.js`
  - Goal: Refuse deleting staff accounts from Participants; require update permission to mark attendance; separate "mark absent" from "reset/delete attempt" and audit-log it.
- [ ] **CR-08 / CR-09 / CR-10 / CR-39 — Chained Assessment stage timing & idempotency**
  - Files: `backend/src/modules/attempts/attempts.service.js`, `backend/src/middleware/attemptGuard.middleware.js`, `frontend/student-web/src/app/contest/[id]/attempt/page.tsx`
  - Goal: Send `stageOrder` on `advanceStage` (make idempotent & atomic), use `computeAttemptTimingForStage` in `attemptGuard`, stop dashboard/leaderboard reads from auto-submitting active exams, and handle all terminating reasons consistently.
- [ ] **CR-12 — Atomic field-level updates in `baseRepository.update()`**
  - File: `backend/src/utils/baseRepository.js`
  - Goal: Send `$set` / `$inc` diffs to MongoDB instead of overwriting whole cached records.
- [ ] **CR-13 — Safe Exam Browser (SEB) hardening**
  - File: `backend/src/modules/seb/seb.service.js`
  - Goal: Stop returning/accepting raw `configKey` as proof; verify per-request hash; make `sebToken` single-use; persist verified handoff on the attempt for the whole exam.
- [ ] **CR-14 — Hide Assessment Drive scores across all student & socket payloads**
  - Files: `backend/src/modules/attempts/attempts.service.js`, `backend/src/sockets/index.js`
  - Goal: Pass every student response through one score sanitizer and verify room ownership before joining Socket.IO rooms.
- [ ] **CR-19 — Temp uploads server-side key validation**
  - File: `backend/src/modules/temp-uploads/tempUploads.service.js`
  - Goal: Record issued `uploadId` / `key` on the server and accept only matching pairs from the same user.
- [ ] **CR-21 — Apply `checkContestScope` across all contest-scoped routes**
  - Routes: questions, assignments, attendance, reports, proctoring, submissions, leaderboard, invitations, contest duplicate.
- [ ] **CR-22 — Password reset email, stricter rate limits, random import passwords**
  - Files: `backend/src/modules/auth/auth.service.js`, `auth.routes.js`, `participants.service.js`
  - Goal: Send reset emails via Brevo, apply auth limiter to forgot/reset/refresh, hash stored reset tokens, generate random password per imported user, reject unknown roles.
- [ ] **CR-31 — Fill-in-the-blank list editor**
  - File: `frontend/admin-web/src/app/(admin)/contests/[id]/page.tsx`
  - Goal: Edit accepted answers as individual inputs (do not split on commas/newlines).
- [ ] **CR-32 — Episode-based proctoring strikes**
  - Files: `backend/src/modules/proctoring/proctoring.service.js`, `frontend/student-web/src/lib/useProctorMonitor.ts`, `attempt/page.tsx`
  - Goal: Count one strike per ongoing episode and make the server the single source of truth for auto-submit limits.
- [ ] **CR-33 — Don't log out candidates on brief network/5xx refresh failures**
  - Files: `frontend/student-web/src/lib/apiClient.ts`, `frontend/admin-web/src/lib/apiClient.ts`
  - Goal: Log out only on `401`/`403` from `/auth/refresh`; retry on timeouts and `5xx`.
- [ ] **CR-35 — Visible save status & flush unsaved answers inside submit**
  - File: `frontend/student-web/src/app/contest/[id]/attempt/page.tsx`
  - Goal: Show `Saving / Saved / Retrying`, send unsaved answers with submit, and queue "Clear Response" properly.
- [ ] **CR-36 — Confirmation dialog for "Turn Contest OFF"**
  - Files: `contests/page.tsx`, `contests/[id]/page.tsx`, `assessment-drives/page.tsx`
  - Goal: Confirm with active candidate count before stopping an active exam.

### Medium Priority
- [ ] **CR-17** — Check email config and save invitation password **only after** email send succeeds (`invitations.service.js`).
- [ ] **CR-18 (import part)** — Replace hand-rolled CSV parser with a maintained library so apostrophes like `O'Brien` don't break columns (`backend/src/utils/csv.js`).
- [ ] **CR-20** — Verify fallback bug injector actually causes a test failure in Vibe Coding debug stage (`vibeCoding.service.js`).
- [ ] **CR-23 (C++ part)** — Remove `cpp` from default allowed languages until a C++ runner exists.
- [ ] **CR-24** — Align run/submit cooldown and default submission limit between UI, service, and rate limiter.
- [ ] **CR-25** — Wait for or regrade in-flight code submissions after auto-submit.
- [ ] **CR-27** — Cap R2 asset cache size, enforce R2 upload size limits, return generic 500 error messages, make `dns.setServers` optional.
- [ ] **CR-37** — Server-side pagination/filtering/export for admin lists and contest selectors (>20 contests).
- [ ] **CR-38** — Start face state as `"unknown"`, key local face signature by attempt & clear on submit/logout, accept only server-issued evidence keys.
- [ ] **CR-34 (full fix)** — Replace cross-portal URL `autoToken`/`userData` handoff with a short-lived, single-use server-side exchange code.
- [ ] **CR-41 (CSP)** — Add report-only `Content-Security-Policy` header in both `next.config.mjs` files after verifying camera/WebAssembly/R2 origins.

---

## Pending Work — Infrastructure & Major Upgrades (Do Between Exams)

- [ ] **CR-40 — Same-site `api.hackpro.in` + Cookie-Only Auth**
  - **Why skipped for now:** Frontends (`hackpro.in` / `vercel.app`) and backend (`railway.app`) are on different domains; browsers block third-party cookies in Safari/Incognito. Removing `sessionStorage` before adding `api.hackpro.in` would log candidates out.
  - **Steps when ready (~10 min):**
    1. Railway Production (`ingenious-grace`) → Settings → Networking → Custom Domain → add **`api.hackpro.in`**.
    2. Railway Production → Variables → set `COOKIE_DOMAIN=.hackpro.in`.
    3. Vercel Production (`contest.hackpro.in` & `admin.hackpro.in`) → update `NEXT_PUBLIC_API_URL=https://api.hackpro.in/api/v1` and `NEXT_PUBLIC_SOCKET_URL=https://api.hackpro.in`, then redeploy.
    4. Verify login in Chrome, Safari, and Incognito — then remove `sessionStorage` token storage and add CSRF protection.
- [ ] **CR-04 — Dedicated OS-Level Code Execution Sandbox**
  - **Current protection:** `prlimit` (caps CPU/processes, memory, and 2 MB disk writes) + `getSanitizedEnv()` (strips `MONGO_URI`, `JWT_*`, `R2_*`, and API keys from child processes).
  - **Remaining gap:** Candidate code still runs as a child process inside the main API container, so malicious code could attempt to read server files or make outbound network requests.
  - **Why skipped for now:** Railway's standard container does not allow nested Docker/gVisor/`nsjail`. Forcing it inside the same container would break Python/Java/C# code execution completely.
  - **Target architecture when ready:**
    ```text
    Student --> Main Railway API (DB, R2, JWT secrets)
                     |
                     | sends ONLY { code, input, language }
                     v
               Dedicated Sandbox Server (NO DB password, NO API keys, NO internet)
    ```
  - **Recommended options:** Self-hosted Judge0 / Piston, or a dedicated Cloud Run / Fly.io container with `nsjail`/`isolate`.
  - **Immediate quick win:** Add a non-root `USER` in `Dockerfile` (does not replace full sandboxing, but reduces risk).
- [ ] **CR-15 — Migrate `baseRepository` to Indexed MongoDB Queries**
  - **Why skipped for now:** Touching the shared repository layer all at once carries high regression risk.
  - **Steps when ready:** Keep a single backend instance and migrate hot collections one at a time (`answers` → `attempts` → `submissions` → `proctor_events`).
- [ ] **CR-28 — Upgrade Next.js 14 → 15 & Replace `xlsx`**
  - **Why skipped for now:** Major breaking upgrade (React 19, async route params).
  - **Steps when ready:** Upgrade on `staging` in a dedicated PR, replace `xlsx` with `exceljs`, test every page, and re-run `npm audit`.
- [ ] **CR-26 & CR-42 — Web Worker Client Runner & Self-Hosted Pyodide**
  - **Why skipped for now:** Only affects browser-side fallback runner; Pyodide adds tens of MBs of static assets.

---

## Owner / Operational Checklist

- [ ] **Rotate credentials shared in chat** (MongoDB Atlas password, Cloudflare R2 token, Brevo API key, OpenAI/Gemini/Groq API keys).
- [ ] **Double-check Staging R2 bucket CORS** (`hackpro-proctoring-test` → Settings → CORS Policy) allows `https://hackpro-codethon-staging.vercel.app` and `https://hackpro-codethon-by66.vercel.app`.
- [ ] **Double-check Railway Staging `R2_BUCKET_NAME`** is `hackpro-proctoring-test` (not `hackpro-proctoring`).
- [ ] **Audit existing data** for any contests whose start/end times shifted before the CR-30 fix, or fill-in-the-blank answers split before CR-31.
- [ ] **Add CI workflow** (GitHub Actions running tests, `tsc --noEmit`, builds, `npm audit`, and secret scanning on PRs).
- [ ] **Verify dead code** before removing: `backend/src/config/queue.js` (`bullmq`), `ContestProctoringTab.tsx`, and unused `PROHIBITED_LABELS` / `flushPendingClips` in `useProctorMonitor.ts`.
