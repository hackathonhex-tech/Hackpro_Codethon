# HACKPRO AI Image, Video & Audio Proctoring — Architecture & Future Implementation Guide

> **Purpose:** Complete technical blueprint, stack breakdown, Cloudflare R2 setup, and cost estimation for adding live webcam/audio recording, AI vision proctoring (every 3–5s), automatic screenshot evidence capture, and High/Medium/Low per-candidate analytics reports to HACKPRO.

---

## 1. End-to-End Proctoring Flow

### Phase 1: Pre-Exam Camera/Mic Gate & 4-Pose Calibration
Before starting an examination:
1. Browser requests camera & microphone (`getUserMedia({ video: { width: 640, height: 480, frameRate: 15 }, audio: true })`).
2. **4-Direction Baseline Calibration:** Student captures **`Straight`**, **`Left`**, **`Right`**, and **`Top`** poses.
   * Records personal neutral head-pose baseline `(yaw₀, pitch₀)` and natural range to prevent false positives caused by different webcam heights or seating angles.
   * Stores the **`Straight`** image + optional 128D face embedding for identity verification and side-by-side comparison on the final Admin Report.
3. **Tamper Check:** Verifies brightness/pixel variance (prevents covered/black cameras) and active microphone signal.

### Phase 2: Live Video, Audio & Session Monitoring (During Exam)
1. **AI Vision Inference (Every 3–5 Seconds in a Browser Web Worker on downscaled `320×240` canvas):**
   * **Head Movement (`Left`, `Right`, `Top`, `Bottom`) & Eye Gaze:** MediaPipe `FaceLandmarker` extracts 3D `facialTransformationMatrixes` (Yaw/Pitch angles relative to calibration baseline) + Iris landmarks (468–477) for sideways/downward eye gaze tracking.
   * **Multi-Face & Absence Detection:** `numFaces: 3` flags `0` faces (`NO_FACE_DETECTED`) and `>= 2` faces (`MULTIPLE_FACES`).
   * **Mobile / Object Detection:** MediaPipe `ObjectDetector` (`EfficientDet-Lite0`, COCO model) detects `"cell phone"`, `"book"`, `"laptop"`, and extra `"person"` objects.
2. **Audio Detection (Local Browser `Web Audio API`):**
   * `AnalyserNode` monitors voice-frequency energy (`300 Hz – 3400 Hz`) locally (`$0` API cost) and triggers `AUDIO_SPEECH_DETECTED` when sustained talking/whispering (`> 2.5s`) occurs.
3. **Video + Audio Recording (`MediaRecorder` — `video/webm;codecs=vp8,opus` @ ~150–250 kbps):**
   * **Option A (Recommended — Rolling Violation Buffer):** Keeps the last 15 seconds in RAM and uploads the 15s video+audio clip **only when a violation triggers**.
   * **Option B (Continuous Recording):** Streams 15–30s chunks directly to Cloudflare R2 throughout the exam.
4. **Browser & Session Integrity (Extends Existing `proctoring.service.js`):**
   * **Tab Switch / Window Blur / Fullscreen Exit / Copy-Paste / DevTools:** Existing DOM listeners in `student-web` log directly to `POST /proctor/events`.
   * **Multiple Login Detection:** Backend tracks `activeSessionId` / `refreshTokens` + Socket.IO and logs `MULTIPLE_LOGIN` (with timestamp, IP, User-Agent) if a second login occurs during an active attempt.

### Phase 3: Automatic Screenshot Capture & Storage
Whenever a rule triggers (after temporal debouncing—e.g. head turned >25° for ≥3s, or phone detected):
1. Browser captures current frame from `<canvas>` as compressed `.webp` / `.jpg` (`~25–40 KB`).
2. Browser requests a 60-second pre-signed `PUT` URL from `POST /proctor/upload-url` and uploads the file **directly to Cloudflare R2** (image bytes bypass Railway Node.js & MongoDB).
3. Browser logs `POST /proctor/events` with `{ contestId, attemptId, type, severity, evidenceUrl, clipUrl, details }`, triggering instant Socket.IO broadcast (`proctor:violation`) to the Admin Console.

### Phase 4: Admin Previews & Per-Candidate Analytics Report
* **Pre-Report Preview (`ContestProctoringTab.tsx`):** Shows each candidate's **High / Medium / Low** counts alongside a **thumbnail strip of captured suspicious screenshots** before clicking into their full report.
* **Full Candidate Report Page:**
  * Candidate profile, `Straight`/`Left`/`Right`/`Top` calibration comparison, and video/audio clip playback.
  * **3-Tier Severity Rules:**
    * **High:** Mobile phone/prohibited object, Multiple faces, Multiple login, Camera covered/black frame, Face missing >10s, Face mismatch.
    * **Medium:** Sustained head turn (`Left`, `Right`, `Top`, `Bottom`) or Eye gaze away >3s, Tab switch, Fullscreen exit, Sustained speech/audio.
    * **Low:** Brief glance away, Minor single noise spike.
  * **6 Analytics Categories:** Object Detection, Multi-Face & Absence, Face & Eye Movement, Audio Activity, Tab Switch & Browser Locks, Multiple Login Telemetry.

---

## 2. Complete Tech Stack

### A. Existing Stack (Already in Repo)
* **Next.js 14 + React 18 + Tailwind CSS (`student-web`, `admin-web`):** Calibration UI, live exam editor, Admin Proctoring Reports.
* **Node.js + Express (`backend` on Railway):** Upload URL signing, event logging, session checks.
* **Socket.IO:** Real-time `proctor:violation` streaming to Admin Monitor & auto-submit triggers.
* **MongoDB Atlas M10 (`mongoose`):** Stores lightweight `proctor_events` JSON + indexed High/Medium/Low counters (never raw Base64 images).
* **Redis + BullMQ (`ioredis`):** Single-session multiple-login tracking, rate-limiting, async aggregation.

### B. New Additions for Image, Video & Audio Proctoring
1. **MediaPipe `FaceLandmarker`** (`@mediapipe/tasks-vision`) — `$0` in-browser WASM/WebGL (`~15ms`); 4-pose calibration, head movement, eye gaze, multi-face/no-face detection.
2. **MediaPipe `ObjectDetector`** (`EfficientDet-Lite0`) — Client-side COCO object detection; flags mobile phones, books, extra people every 3–5s.
3. **Web Worker + Canvas (`320×240`)** — Non-blocking background thread for AI inference + compressed screenshot capture.
4. **`MediaRecorder` API** (`video/webm`) — Native browser video+audio recording (rolling violation clips or 15–30s chunks).
5. **Web Audio API (`AnalyserNode`)** — `$0` local voice/speech/noise detection.
6. **`face-api.js` / `MobileFaceNet`** *(Optional)* — 128D face embeddings for periodic impersonation check against `Straight` photo.
7. **Cloudflare R2** — Non-AWS S3-compatible object storage with **`$0` egress/download fees** and **10 GB/mo permanent free tier**.
8. **`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`** — Backend driver to issue direct-to-R2 pre-signed URLs (bypasses Railway RAM).

---

## 3. Cloudflare R2 Setup Checklist & Required Env Vars

1. Create a **private bucket** in Cloudflare R2 (e.g., `hackpro-proctoring`, APAC region).
2. Add **CORS Policy** on the R2 bucket:
   ```json
   [
     {
       "AllowedOrigins": [
         "https://contest.hackpro.in",
         "https://admin.hackpro.in",
         "http://localhost:3000",
         "http://localhost:3001"
       ],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
3. Create an **R2 API Token** with **Object Read & Write** scoped to the bucket.
4. Set these environment variables in Railway / `backend/.env`:
   * `R2_ACCOUNT_ID`
   * `R2_ACCESS_KEY_ID`
   * `R2_SECRET_ACCESS_KEY`
   * `R2_BUCKET_NAME`
   * *(Recommended)* `REDIS_URL` on Railway for 600+ concurrent user session sync & rate limiting.

---

## 4. Cost & Bandwidth Breakdown (650 Students, 1-Hour Exam)

* **Cloudflare R2 Free Tier:** `10 GB/mo` storage, `1,000,000` writes (Class A), `10,000,000` reads (Class B), and **`$0` egress/bandwidth** forever. Beyond free tier: `$0.015/GB-month` (`$0.0185/GB-month` from 2027).

| Metric | Option A: Violation Clips + Screenshots *(Recommended)* | Option B: Full Continuous 1-Hr Video+Audio |
| :--- | :--- | :--- |
| **AI Inference Cost (MediaPipe)** | **\$0.00** | **\$0.00** |
| **Storage Used (650 students)** | **~0.8 GB / exam** | **~58.5 GB / exam** (~90 MB/student) |
| **Your Cloudflare R2 Bill** | **\$0.00 / mo** *(fits in 10 GB free tier)* | **~\$0.75 – \$1.00 / exam** *(with 14–30 day auto-delete lifecycle)* |
| **Bandwidth / Playback Egress Fee** | **\$0.00** | **\$0.00** |
| **Data Used per Student** | **~0.5–3 MB** total | **~90 MB** total (~200 kbps upload) |
| **Shared Campus Wi-Fi Impact (650 users)** | **~0–2 Mbps** (smooth) | **~130 Mbps** continuous upload |
