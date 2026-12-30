<div align="center">

<img src="public/favicon.svg" alt="Evalynx Logo" width="84" height="84" />

# Evalynx

**Smart Online Assessment, Grading & Privacy-First Proctoring Platform**

A full-featured assessment workspace built for **professors** and **students** — combining a 4-step exam builder, reusable question bank, AI-assisted question generation & rubric grading, on-device webcam monitoring, real-time analytics, and hardened Firestore security.

<p>
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111827" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-7.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Firebase-Auth%20%26%20Firestore-FFCA28?style=flat-square&logo=firebase&logoColor=111827" alt="Firebase" />
  <img src="https://img.shields.io/badge/MediaPipe-On--Device_Vision-0097A7?style=flat-square" alt="MediaPipe" />
  <img src="https://img.shields.io/badge/Tests-58_Passing-22C55E?style=flat-square" alt="58 Unit Tests Passing" />
</p>

<p>
  <a href="#-screenshots">Screenshots</a> •
  <a href="#-key-features">Features</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-security--privacy">Security & Privacy</a> •
  <a href="#-getting-started">Getting Started</a> •
  <a href="#-author">Author</a>
</p>

<br />

<img src="docs/screenshots/professor-dashboard.png" alt="Evalynx Professor Dashboard (Light Mode)" width="100%" />

</div>

---

## ✨ Why Evalynx?

Running online exams shouldn't require clunky legacy portals, expensive paid storage buckets, or invasive video recordings uploaded to third-party servers. **Evalynx** was designed and engineered by **Pushpender** to deliver a clean, modern, and privacy-respecting assessment experience that runs end-to-end on the **free Firebase Spark plan**.

- **Zero paid Firebase Storage required** — question diagrams and low-res violation snapshots are compressed client-side and stored directly in Firestore.
- **Privacy-first on-device proctoring** — face presence, multi-face, gaze, and obstruction checks run locally in the browser using MediaPipe Face Landmarker. No continuous video stream ever leaves the student's device.
- **Zero client-side AI API keys** — AI question generation and grading suggestions route through **Firebase AI Logic**, gated by runtime `zod` validation, cooldowns, and daily Firestore quotas.
- **Built-in interactive Demo Mode** — explore both Professor and Student portals immediately with realistic sample data and zero Firebase network calls.

---

## 📸 Screenshots

> All screenshots are captured in **Light Mode** from the live application using realistic sample data.

### Authentication & Professor Workspace

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/login.png" alt="Evalynx Sign In" />
      <br /><sub><b>Authentication</b> — Email/Password, Google Sign-In & Explore Demo</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/professor-tests.png" alt="Professor Tests Management" />
      <br /><sub><b>Tests Management</b> — Status filters, live join codes, duplicate & delete</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/test-builder.png" alt="4-Step Test Builder" />
      <br /><sub><b>4-Step Test Builder</b> — CSV import, Question Bank & AI Generator</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/question-bank.png" alt="Reusable Question Bank" />
      <br /><sub><b>Question Bank</b> — Subject, type & difficulty filters with answer previews</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/integrity-review.png" alt="Integrity Review and Violation Timeline" />
      <br /><sub><b>Integrity Review</b> — Risk ring, auto-submit banner, filterable timeline & snapshots</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/professor-analytics.png" alt="Professor Analytics Dashboard" />
      <br /><sub><b>Professor Analytics</b> — Class comparison, KPIs, CSV & PDF export</sub>
    </td>
  </tr>
</table>

### Student Workspace

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/student-dashboard.png" alt="Student Dashboard" />
      <br /><sub><b>Student Dashboard</b> — Join with code, upcoming exams & calendar</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/student-result.png" alt="Student Result Review" />
      <br /><sub><b>Result Review</b> — Score ring, rank badge, green/red feedback & marks breakdown</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/student-analytics.png" alt="Student Performance Analytics" width="70%" />
      <br /><sub><b>Student Analytics</b> — Progress over time, topic mastery & weak-topic insights</sub>
    </td>
  </tr>
</table>

---

## 🚀 Key Features

### 👩‍🏫 For Professors
- **4-Step Test Builder** (`/professor/tests/new`, `/professor/tests/:id/edit`)
  - Supports **MCQ (Single)**, **Multiple-Correct**, **True / False**, **Short Answer**, and **Long Answer** (Coding marked *Later*).
  - Drag-and-drop & arrow reordering, collapsible question cards, duplicate/delete modals, and live marks summary strip.
  - **Bulk CSV Import** with a downloadable template and strict pre-publish validation.
  - **Client-side diagram compression** (JPEG, max 960px wide, capped under 350 KB) — no Firebase Storage needed.
  - Auto-save every 10 seconds and on step transitions, plus unsaved-changes leave protection.
  - Auto-generated unique **6-character join codes** (excluding ambiguous `0/O/1/I/L`) and one-click shareable `/join/:code` links.
  - Optional scheduling (`startTime` / `endTime`), attempt limits, negative marking, shuffle questions/options, result visibility modes, and Standard/Strict monitoring presets.
- **Reusable Question Bank** (`/professor/question-bank`)
  - Full Firestore CRUD with subject, topic, type, difficulty, and search filters.
  - One-click **Save to Bank** from any question and multi-select **From Bank** import picker inside the builder.
- **AI Question Generator & Grading Assist**
  - Centralized behind `src/services/aiService.ts` using **Firebase AI Logic** (no client API keys).
  - Generates 1–20 structured questions across difficulties and languages (**English / Hindi / Hinglish**) with optional explanations and rubrics.
  - Suggests rubric-aligned marks for subjective answers with explicit **human-in-the-loop Accept** (never auto-finalizes).
  - Protected by `zod` schema validation, prompt-injection delimiters, `10s` cooldown, daily quota (`50/day`), and a per-test toggle.
- **Grading, Integrity Review & Analytics**
  - Submissions table with search, status filters, sorting, and manual rubric grading (`SubmissionGradingView`).
  - Chronological **Violation Timeline** with integrity score ring (`0–100`), Low/Medium/High risk badge, event filters (`All` / `Webcam` / `Tab & Focus`), clickable violation snapshots, and persisted **Flag / Clear Flag** professor review notes.
  - **Analytics Dashboard** (`/professor/analytics`) with class comparison chart, score distribution, hardest questions, item accuracy table, and zero-dependency client-side **CSV** & **PDF 1.4** exports.

### 🎓 For Students
- **Join by Code & Pre-Exam Checklist** (`/join/:code`)
  - Deep-link redirect preservation across sign-in/sign-up.
  - Schedule window & attempt-limit enforcement with seamless active-attempt **Resume**.
  - Transparent monitoring notice, required consent checkbox, optional/required fullscreen check, and **pre-exam webcam calibration** when enabled.
- **Distraction-Free Timed Exam Runner** (`/student/attempt/:attemptId`)
  - Server-anchored countdown timer (`5 min` amber warning, `1 min` coral alert) with reload persistence.
  - Interactive Question Palette (*Current*, *Answered*, *Marked for Review*, *Unanswered*), Clear Answer, and live sync status indicator.
  - **Single-active-session lock** (`sessionId`, `BroadcastChannel`, Firestore `onSnapshot`) preventing simultaneous multi-tab/multi-device attempts.
  - Write-optimized sync: **60s** visible-tab heartbeat, **5s** debounced batched answer saves (skipping no-op writes), and **3s** batched violation commits.
- **Result Review & Personal Analytics** (`/student/results/:attemptId`, `/student/analytics`)
  - Clear green (`✓`) / red (`×`) answer highlighting with earned marks (including safe fallback to graded question outcomes when private answer keys are restricted to professors).
  - Progress Over Time chart, topic-wise mastery rings, Weak Topics (`< 70%`) breakdown, and opt-in class rank (`#rank of N`).

### 🎨 UI & Experience
- **3-Layer Minimal Shell**: Soft lavender canvas, elevated rounded workspace panel, and a custom inline-SVG **S-curve purple navigation rail** on desktop with a floating dock on mobile (`360px+` responsive).
- **Light & Dark Mode** (instant CSS-variable token switching, persisted in `localStorage`).
- **12 Custom Inline SVG Illustrations** that automatically adapt to the active theme.
- **Isolated Read-Only Demo Mode** with full Professor & Student previews, persistent demo banner, and write-guard modals.

---

## 🧠 Architecture

```mermaid
flowchart LR
  UI["React 19 UI + Zustand Stores"] --> Services["Service Layer (src/services/*)"]
  Services --> Auth["Firebase Auth (Email + Google)"]
  Services --> FS["Cloud Firestore (Spark Plan)"]
  Services --> AI["Firebase AI Logic (Lazy-Loaded)"]
  UI --> Demo["Isolated Demo Mode (sessionStorage)"]
  UI --> MP["MediaPipe Face Landmarker (On-Device WASM)"]
  MP -. "Violations + low-res snapshots only" .-> Services
```

### Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8 |
| **Styling** | Tailwind CSS v4, custom CSS design tokens (`src/styles/theme.css`) |
| **Routing & State** | React Router v7 (`ProtectedRoute`, `RoleRoute`), Zustand |
| **Backend & Database** | Firebase Authentication, Cloud Firestore (no paid Storage required) |
| **AI Integration** | Firebase AI Logic (`firebase/ai`, lazy-loaded) + `zod` validation |
| **On-Device Vision** | `@mediapipe/tasks-vision` (same-origin WASM + `face_landmarker.task`) |
| **Data Viz & Exports** | Recharts, custom SVG `ProgressRing`, client-side CSV & PDF 1.4 generators |
| **Testing** | Node.js built-in test runner (`node:test`) via `tsx` — **58/58 passing** |

### Project Structure

```text
├── public/
│   ├── favicon.svg               # Evalynx brand mark
│   └── mediapipe/                # Same-origin WASM (auto-copied) & face_landmarker.task
├── scripts/
│   └── copy-mediapipe-wasm.mjs   # Syncs WASM files on postinstall & prebuild
├── src/
│   ├── components/
│   │   ├── illustrations/        # 12 theme-aware custom inline SVG illustrations
│   │   ├── layout/               # ShellLayout, SidebarTab (S-curve), Topbar, BottomNav
│   │   ├── dashboard/            # StatCard, TestListCard, CalendarWidget, charts
│   │   └── ui/                   # Reusable design primitives (Button, Card, Modal, Loader…)
│   ├── features/
│   │   ├── ai/                   # AI Question Generator modal & Grading Suggestion panel
│   │   ├── analytics/            # Professor & Student analytics views
│   │   ├── auth/                 # Login, Signup, Forgot Password, AuthErrorAlert
│   │   ├── demo/                 # Isolated read-only Viewer Demo Mode
│   │   ├── proctoring/           # Tab/focus monitoring + webcam/ (MediaPipe modules)
│   │   ├── professor/            # Professor dashboard & widgets
│   │   ├── student/              # Student dashboard & join-by-code card
│   │   └── tests/                # builder/, management/, attempt/, results/
│   ├── lib/                      # Pure tested logic (grading, proctoring, analytics, AI policy, PDF, validation)
│   ├── pages/                    # Route-level page wrappers (lazy-loaded)
│   ├── routes/                   # AppRoutes, ProtectedRoute, RoleRoute
│   ├── services/                 # firebase, auth, user, test, questionBank, attempt, ai
│   ├── store/                    # Zustand stores (auth, theme, ui)
│   ├── styles/                   # Light & dark design tokens
│   └── types/                    # Shared TypeScript definitions
├── docs/                         # Architecture, Security, Schema, Rules & Screenshots
├── firestore.rules               # Ready-to-deploy Cloud Firestore security rules
├── firebase.json                 # Hosting headers (application/wasm) & Firestore config
└── vite.config.ts                # Hardened prod build & WASM MIME middleware
```

---

## 🔒 Security & Privacy

Evalynx applies defense-in-depth with honest transparency about client-side boundaries:

- **Isolated Answer Keys**: Correct answers and explanations live exclusively in `tests/{testId}/private/answerKey` (professor-only). Student question docs never contain answers.
- **Atomic Owner Checks**: `firestore.rules` uses `get()` / `exists()` for reads & deletes and `getAfter()` / `existsAfter()` for writes, securing batch test creation without opening write access.
- **Server-Anchored Deadlines**: Attempt `startedAt` is written with `serverTimestamp()`; `endsAt` is sealed once using exact timestamp precision (within `±2s` tolerance) and enforced with a `+30s` grace window.
- **Append-Only Logs**: Students can create proctoring violations and snapshots on their own active attempts, but cannot edit or delete them, nor modify scores, integrity scores, or result documents.
- **Dynamic Watermark & Blur Overlay**: Optional diagonal student watermark (name, email prefix, attempt ID, time) and full-screen focus-loss blur overlay in Strict mode.
- **On-Device Webcam Privacy**: MediaPipe runs locally in the browser at ~3–5 Hz (adaptive throttling on slower devices). Continuous video is **never** uploaded or recorded; only violation events and optional capped JPEG snapshots (`≤320px`, quality `~0.5`, max `20/attempt`) are stored.
- **No Client Secrets & Optional App Check**: Production builds disable sourcemaps and strip `console.*` / `debugger` calls. App Check (`ReCaptchaEnterpriseProvider`) is pre-wired behind `VITE_ENABLE_APP_CHECK`.

> Full details and threat model: [`docs/SECURITY.md`](docs/SECURITY.md) & [`docs/FIRESTORE_RULES.md`](docs/FIRESTORE_RULES.md).

---

## 🛠 Getting Started

### Prerequisites
- **Node.js 20+** and **npm**
- A **Firebase project** (free **Spark plan** is sufficient!) with **Authentication** (Email/Password + Google) and **Cloud Firestore** enabled

### 1. Clone & Install

```bash
git clone https://github.com/pushpendermishra01/evalynx.git
cd evalynx
npm install
```

> `postinstall` automatically copies the matching MediaPipe WASM files from `node_modules/@mediapipe/tasks-vision/wasm` into `public/mediapipe/wasm`.

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your Firebase Web SDK config:

```bash
cp .env.example .env
```

```env
APP_URL="http://localhost:3000"

VITE_FIREBASE_API_KEY="your_api_key"
VITE_FIREBASE_AUTH_DOMAIN="your_project.firebaseapp.com"
VITE_FIREBASE_PROJECT_ID="your_project_id"
VITE_FIREBASE_STORAGE_BUCKET="your_project.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="your_sender_id"
VITE_FIREBASE_APP_ID="your_app_id"
VITE_FIREBASE_DATABASE_ID=""

# Optional: Firebase App Check (reCAPTCHA Enterprise)
VITE_ENABLE_APP_CHECK="false"
VITE_RECAPTCHA_SITE_KEY=""
```

### 3. Publish Firestore Security Rules

1. Open **Firebase Console → Build → Firestore Database → Rules**.
2. Paste the contents of [`firestore.rules`](firestore.rules) and click **Publish**.
3. In **Authentication → Settings → Authorized domains**, add your local/production domain(s) for Google Sign-In.
4. *(Optional, for AI features)* Enable **Firebase AI Logic** (Gemini Developer API provider) in Firebase Console.

> **Note:** You do **not** need to enable Firebase Storage or upgrade to Blaze to run core assessments, question diagrams, or webcam snapshots.

### 4. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000` in your browser. Click **Explore demo** on the login page to preview both Professor and Student portals immediately without signing in.

---

## 📜 Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite development server on port `3000` |
| `npm run build` | Copy MediaPipe WASM assets and create a hardened production build |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run strict TypeScript type-checking (`tsc --noEmit`) |
| `npx tsx --test src/lib/*.test.ts` | Run all **58** pure unit tests (`grading`, `proctoring`, `webcamPolicy`, `aiPolicy`, `analytics`, `questionBank`, `testValidation`, `validators`, `firebaseErrors`, `examSecurity`) |

---

## 📚 Documentation

| Document | Contents |
| :--- | :--- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Tech stack, folder layout, service layer isolation, write optimization |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Threat model, server-only grading path, App Check & privacy policy |
| [`docs/FIRESTORE_RULES.md`](docs/FIRESTORE_RULES.md) | Security rule breakdown and Firebase Console publish steps |
| [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) | Firestore collections, subcollections, and document shapes |
| [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) | Color discipline, Light/Dark tokens, typography & component rules |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Completed milestones & upcoming phases |

---

## 🗺 Roadmap

- [x] Real Firebase Auth, role-based routing & isolated Demo Mode
- [x] 4-step Test Builder, CSV import, Question Bank & client-side diagram compression
- [x] Timed Exam Runner, single-active-session lock & write-optimized Firestore sync
- [x] Browser & on-device MediaPipe webcam monitoring with snapshot review timeline
- [x] Firebase AI Logic Question Generator & human-in-the-loop grading assist
- [x] Professor & Student Analytics with CSV & PDF exports
- [ ] Department Admin dashboard & bulk student roster management
- [ ] Embedded coding assessment editor with test-case runner
- [ ] Adaptive difficulty engine for student practice mode
- [ ] Full English / Hindi localization toggle across exam screens

---

## 👨‍💻 Author

<table>
  <tr>
    <td width="110" align="center" valign="middle">
      <img src="docs/assets/pushpender.png" alt="Pushpender" width="96" height="96" style="border-radius: 50%;" />
    </td>
    <td valign="middle">
      <strong>Pushpender</strong><br />
      Creator &amp; Developer of <strong>Evalynx</strong><br />
      <br />
      📧 <a href="mailto:pushpendermishra01@gmail.com">pushpendermishra01@gmail.com</a>
    </td>
  </tr>
</table>

<p align="center">
  <sub>Built by <b>Pushpender</b> · If you found Evalynx useful, consider giving this repository a ⭐ on GitHub!</sub>
</p>

---

## 📄 License

This project is open for learning and portfolio reference. Feel free to fork, explore, and reach out to **Pushpender** (`pushpendermishra01@gmail.com`) for collaboration or inquiries.
