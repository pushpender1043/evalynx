# Evalynx — Security Architecture & Threat Model

## 1. What Is Protected

- **Trusted server time & deadline enforcement**: Attempt `startedAt` is written with Firestore `serverTimestamp()` (`request.time`). The server-derived `endsAt` (`startedAt + durationMinutes`) is sealed once and locked immutable. Client countdown timers are display-only using server offset. Security rules reject student answer saves and submissions after `endsAt + 30s` (`request.time`).
- **Single active session per attempt**: Each open exam tab generates a unique `sessionId`, claims the attempt on load, broadcasts takeover inside the same browser via `BroadcastChannel`, listens for cross-device takeover via Firestore `onSnapshot`, and sends a `15s` heartbeat (`lastSeen: serverTimestamp()`). If another tab or device takes over, the older session is immediately locked with `"This exam is open elsewhere"` and logs a high-severity `'multi_session'` violation. Long heartbeat gaps log a low-severity `'connection_gap'` event (never consuming auto-submit strikes).
- **Tamper-resistant score & integrity fields**: Hardened rules in `docs/FIRESTORE_RULES.md` prevent students from changing `startedAt`, `endsAt`, `durationMinutes`, moving `status` backwards, writing `score`/`percentage`/`passed`/`questionGrades`/`integrityScore`/`riskLevel`, or editing/deleting logged violations.
- **Question payload separation**: Student-visible `tests/{testId}/questions/{questionId}` docs never contain `correctAnswers` or `explanation`. Answer keys are isolated in `tests/{testId}/private/answerKey` (professor-only under hardened rules).
- **Visual deterrents**: Optional dynamic diagonal watermark (name, email prefix, short attempt ID, and current `HH:MM` updated every minute, ~5% opacity, `pointer-events: none`) included in the **Strict** preset and optional in Standard; plus a full-screen focus-loss blur overlay whenever the window loses focus.
- **Client-side rate limiting & production hardening**: Answer saves are debounced (`800ms`) and capped at max 1 write/second via `createRateLimitedSaver`. Production builds disable source maps (`build.sourcemap: false`), strip `console.*`/`debugger` output, and contain zero Gemini API keys or answer data.

## 2. What Is NOT Protected (Honest Limitations)

Client-side web applications **cannot** stop:
- **External physical devices** (taking photos of the screen with a phone camera or reading from a second laptop/tablet).
- **Browser extensions** with host permissions that inject scripts or alter page DOM/CSS.
- **Operating-system screenshots / screen recording** tools or hardware capture cards.
- **Virtual machines, remote desktop tools, or hardware KVMs**.
- **Pre-submitted answer key exposure if client grading is kept enabled on Spark plan** (see Section 4).

## 3. Recommended Setup for High-Stakes Exams

1. Select the **Strict** monitoring preset in Test Builder Step 3 (enables fullscreen requirement, clipboard/right-click/shortcut blocking, dynamic watermark, focus blur overlay, and auto-submit on warning limit).
2. Require students to launch the exam in **Incognito / Private mode** or a clean managed browser profile with extensions disabled.
3. For formal institutional exams, pair Evalynx with **Safe Exam Browser (SEB)** or **managed Chrome kiosk policies** to block OS switching and external URLs.
4. Plan to add opt-in **webcam proctoring** (scheduled for Day 4 / Phase 5) and **server-only Cloud Function grading** (Section 4) before running unproctored high-stakes tests.

## 4. Answer Key Audit & Server-Only Grading (Blaze Plan Upgrade)

**Audit findings in current codebase:**
- `tests/{testId}/questions/*` never stores `correctAnswers` or `explanation`.
- During an active attempt (`StudentAttemptView.tsx`), **zero** calls are made to `getTestAnswerKey` or `private/answerKey`.
- However, on **submission** (`src/services/attemptService.ts` line ~750), `submitAttempt()` currently attempts to read `tests/{testId}/private/answerKey` on the client for Spark-plan objective auto-grading, and `StudentResultView` receives `answerKey` after submission if allowed by rules.
- Because the updated `docs/FIRESTORE_RULES.md` locks `private/answerKey`, `results/*`, and score fields to professors/Admin SDK only, client auto-grading cleanly falls back to `"Pending Review"` until you deploy a Cloud Function (requiring the **Firebase Blaze** plan).

**Steps to move grading fully server-side (do not run automatically):**
1. Upgrade the Firebase project to the **Blaze** (pay-as-you-go) plan in Firebase Console → Usage and billing.
2. Run `firebase init functions` (TypeScript) in a `/functions` folder and share/copy `src/lib/grading.ts`.
3. Create an `onDocumentUpdated("attempts/{attemptId}")` Cloud Function that triggers when `status` changes from `'in_progress'` to `'submitted'` or `'auto_submitted'`, reads `tests/{testId}/private/answerKey` via the Admin SDK, computes grades with `gradeAttempt`, and writes `attempts/{attemptId}` + `results/{attemptId}`.
4. Remove the client-side `testService.getTestAnswerKey` call from `attemptService.submitAttempt` and deploy only the hardened rules from `docs/FIRESTORE_RULES.md`.

## 5. Enabling Firebase App Check (reCAPTCHA Enterprise / Fraud Defense)

Firebase App Check is pre-wired in `src/services/firebase.ts` using **`ReCaptchaEnterpriseProvider`** (Enterprise / Fraud Defense) with `isTokenAutoRefreshEnabled: true`, initialized before any Firebase AI call, and **disabled by default**. To enable it:

1. Create a **reCAPTCHA Enterprise (Fraud Defense)** score-based site key in Google Cloud / Firebase Console and add your production domain(s).
2. In **Firebase Console → Build → App Check → Apps**, register your Web app using the **reCAPTCHA Enterprise** provider with that site key.
3. Add the **site key** (public) to your hosting environment variables:
   - `VITE_ENABLE_APP_CHECK="true"`
   - `VITE_RECAPTCHA_SITE_KEY="<your-recaptcha-enterprise-site-key>"`
4. Rebuild and deploy the app, verify legitimate requests appear in **App Check → Metrics**, and only then click **Enforce** for Cloud Firestore, Firebase Storage, and Firebase AI Logic.

## 6. On-Device Webcam Privacy Statement (Day 4A)

- **100% On-device processing**: Face landmarking (`@mediapipe/tasks-vision`), head pose estimation, iris gaze checks, and brightness/obstruction checks run locally in the student's browser at ~3–5 Hz (automatically throttled on slower devices). **Continuous video streams are never uploaded or recorded.**
- **What is stored**: Only timestamped monitoring event records (`attempts/{attemptId}/violations`) and, when enabled by the professor, optional low-resolution JPEG snapshots (`max 320px` wide, quality `~0.5`, capped at **20 per attempt**) captured *only* when a violation triggers. No identity verification or `face_mismatch` matching is performed.
- **Who can view snapshots**: Only the owning professor (`professorId == request.auth.uid`) can read `attempts/{attemptId}/snapshots`. Students can append snapshots on their own attempt while active, never read, edit, or delete them.
- **Retention & automated deletion**: Professors configure **"Delete snapshots after N days"** (default `30`). The client writes `expiresAtMs` on each snapshot document. Because Firestore does not delete expired documents automatically on the Spark plan without a TTL policy/Cloud Function, automated deletion requires either enabling a **Firestore TTL policy** on a Timestamp field (`expiresAt`) or deploying a **scheduled Blaze Cloud Function** that deletes expired `snapshots` docs (or moves snapshots to Firebase Storage with lifecycle rules).

## 7. AI Question Generation & Grading Assist (Day 4B)

- **Zero client API keys**: All AI calls run strictly through `src/services/aiService.ts` using **Firebase AI Logic** (`firebase/ai`, lazy-loaded `GoogleAIBackend` Gemini Developer API provider). No Gemini API key is ever bundled in `src/`, `dist/`, or `.env*`.
- **Data minimization (sent vs. never sent)**:
  - *Question Generation* sends only topic/source text (max `8,000` chars), subject, difficulty, count (`1–20`), selected question types, language (`English`/`Hindi`/`Hinglish`), and the explanation flag.
  - *Grading Assist* sends **only** `questionText`, `rubric`, `maxMarks`, and the raw `studentAnswer` text. Student name, email, UID, enrollment ID, and attempt ID are **never** sent to Gemini.
- **Prompt-injection & output safety**: Student answers are wrapped inside `<student_answer_untrusted>...</student_answer_untrusted>` delimiters (with any embedded closing tags escaped), paired with an explicit instruction to ignore commands inside the answer. All model responses are parsed as JSON and validated at runtime with **`zod`**, malformed items are repaired or dropped, and `suggestedMarks` are clamped strictly to `[0, maxMarks]`.
- **Human-in-the-loop grading**: AI suggestions are stored separately under `questionGrades.{qId}.aiSuggested` and **never** auto-finalize grades. Professors must explicitly click **Accept** or manually edit marks (`evaluatedBy: 'professor'`). Student result pages only display professor-approved `feedback` when `settings.showFeedbackToStudents` is enabled (default `false`).
- **Abuse controls & per-test toggle**: Protected by a `10s` client cooldown, Firestore-backed daily quota (`aiUsage/{professorId}/days/{YYYY-MM-DD}`, capped at **`50/day`** in rules), optional **App Check** enforcement (`VITE_ENABLE_APP_CHECK`), and a per-test **"Allow AI features"** toggle (`settings.allowAiFeatures`, default `true`) that disables both generation and grading assist when off.

