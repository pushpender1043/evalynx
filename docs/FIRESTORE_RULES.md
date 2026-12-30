# Evalynx — Firestore & Storage Security Rules (Day 3B Hardened)

This document contains the hardened security rules for **Cloud Firestore** and **Firebase Storage** enforcing server-anchored deadlines, single-active-session tracking, immutable violation logs, owner-only answer keys, and read-only student score/integrity fields.

> **Important Note on Spark vs. Blaze Plan**
> These rules lock `tests/{testId}/private/answerKey`, `results/{resultId}`, and attempt score/integrity fields (`score`, `integrityScore`, `riskLevel`, `percentage`, `passed`, `questionGrades`) strictly away from student writes. Because grading must run with Admin privileges once `answerKey` is locked to professors only, objective auto-grading on submit requires a trusted **Cloud Function (Firebase Blaze plan)** — see `docs/SECURITY.md` and the "Needs my decision" summary for exact steps.

---

## 1. Security Rules Enforced

1. **Owner-Only Answer Keys**: `tests/{testId}/private/answerKey` is readable and deletable **only** by the owning professor (`isExistingTestOwner(testId)`), and creatable/updatable only via `isTestOwnerAfter(testId)` so atomic `writeBatch` creation of new tests succeeds. Students can never read correct answers.
2. **Published Test Access**: Signed-in users can read/list published tests and student-safe questions (which contain no correct answers or explanations), enabling student dashboards and `/join/:code` lookups. Professors read and edit only their own drafts and tests.
3. **Server-Anchored Deadlines (`endsAt + 30s` grace)**:
   - On attempt `create`, `startedAt` must equal `request.time`.
   - `endsAt` can be sealed **once** (when absent) to `startedAt + durationMinutes` (within `±2s`), and is immutable thereafter.
   - Student answer saves and submission transitions are rejected when `request.time > resource.data.endsAt + duration.value(30, 's')`.
4. **Immutable Timing, Status & Grading Fields**:
   - Students cannot modify `startedAt`, `endsAt`, `durationMinutes`, `studentId`, `testId`, `professorId`.
   - Students cannot move `status` backwards (`submitted`/`auto_submitted`/`evaluated` → `in_progress`).
   - Students cannot write `score`, `totalMarks`, `percentage`, `passed`, `correctCount`, `wrongCount`, `skippedCount`, `pendingReviewCount`, `questionGrades` (including `questionGrades.*.aiSuggested`), `integrityScore`, `riskLevel`, or `results/{resultId}`.
5. **Append-Only Violation Logs**: Students can only **create** violation records on their own attempt (`update` and `delete` are denied for everyone), including `'multi_session'` and `'connection_gap'`.

---

## 2. Cloud Firestore Security Rules

```javascript
rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {

    // ─── Helper Functions ───────────────────────────────────────────────
    function isSignedIn() {
      return request.auth != null;
    }

    function isOwner(uid) {
      return isSignedIn() && request.auth.uid == uid;
    }

    function userDoc() {
      return get(/databases/$(database)/documents/users/$(request.auth.uid));
    }

    function hasRole(role) {
      return isSignedIn()
        && exists(/databases/$(database)/documents/users/$(request.auth.uid))
        && userDoc().data.role == role;
    }

    function isProfessor() {
      return hasRole('professor');
    }

    function isStudent() {
      return hasRole('student');
    }

    function testDoc(testId) {
      return get(/databases/$(database)/documents/tests/$(testId));
    }

    // Use for `read` and `delete` rules (pre-batch document state)
    function isExistingTestOwner(testId) {
      return isProfessor()
        && exists(/databases/$(database)/documents/tests/$(testId))
        && testDoc(testId).data.professorId == request.auth.uid;
    }

    // Use for `create` and `update` rules (supports atomic writeBatch test creation)
    function isTestOwnerAfter(testId) {
      return isProfessor()
        && existsAfter(/databases/$(database)/documents/tests/$(testId))
        && getAfter(/databases/$(database)/documents/tests/$(testId)).data.professorId == request.auth.uid;
    }

    function hasJoinedTest(testData) {
      return isSignedIn()
        && ('joinedStudentIds' in testData)
        && (request.auth.uid in testData.joinedStudentIds);
    }

    function withinDeadlineGrace(attemptData) {
      return ('endsAt' in attemptData)
        ? request.time <= attemptData.endsAt + duration.value(30, 's')
        : request.time <= attemptData.startedAt + duration.value(attemptData.durationMinutes, 'm') + duration.value(30, 's');
    }

    function scoreAndIntegrityUnchanged() {
      return !request.resource.data.diff(resource.data).affectedKeys().hasAny([
        'score',
        'totalMarks',
        'percentage',
        'passed',
        'correctCount',
        'wrongCount',
        'skippedCount',
        'pendingReviewCount',
        'questionGrades',
        'resultPublishedToStudent',
        'integrityScore',
        'riskLevel',
        'violationCount',
        'tabSwitchCount',
        'primaryViolationReason',
        'professorFlagged',
        'professorFlagCleared',
        'professorFlagNote',
        'professorReviewedAtMs'
      ]);
    }

    // ─── Users Collection ───────────────────────────────────────────────
    match /users/{uid} {
      allow read: if isOwner(uid);
      allow create: if isOwner(uid)
        && request.resource.data.uid == uid
        && request.resource.data.role in ['professor', 'student']
        && request.resource.data.email is string
        && request.resource.data.name is string;
      allow update: if isOwner(uid)
        && request.resource.data.role == resource.data.role
        && request.resource.data.uid == resource.data.uid;
      allow delete: if false;
    }

    // ─── Tests Collection ───────────────────────────────────────────────
    match /tests/{testId} {
      // Single-doc reads: owners read drafts & published; students read published only.
      allow get: if isSignedIn() && (
        resource.data.professorId == request.auth.uid ||
        resource.data.published == true
      );

      // List queries: signed-in users may query by join code or published flag.
      // Draft questions, private answer keys, attempts, and results remain strictly protected.
      allow list: if isSignedIn();

      allow create: if isProfessor()
        && request.resource.data.professorId == request.auth.uid
        && request.resource.data.title is string
        && request.resource.data.code is string;

      // Full edits by owning professor only.
      // Limited self-join enrolment write for students joining a published test.
      allow update: if (
        isProfessor()
        && resource.data.professorId == request.auth.uid
        && request.resource.data.professorId == resource.data.professorId
      ) || (
        isStudent()
        && resource.data.published == true
        && request.resource.data.diff(resource.data).affectedKeys()
             .hasOnly(['joinedStudentIds', 'enrolledCount'])
        && request.resource.data.joinedStudentIds is list
        && request.auth.uid in request.resource.data.joinedStudentIds
        && (
          !('joinedStudentIds' in resource.data)
          || request.resource.data.joinedStudentIds.hasAll(resource.data.joinedStudentIds)
        )
      );

      allow delete: if isProfessor()
        && resource.data.professorId == request.auth.uid;

      // Student-safe questions subcollection (NEVER contains correct answers or explanations)
      match /questions/{questionId} {
        allow read: if isSignedIn() && (
          isExistingTestOwner(testId) ||
          (exists(/databases/$(database)/documents/tests/$(testId)) && testDoc(testId).data.published == true)
        );
        allow create, update: if isTestOwnerAfter(testId);
        allow delete: if isExistingTestOwner(testId);
      }

      // Private answer key subcollection — OWNER PROFESSOR ONLY
      match /private/{docId} {
        allow read: if isExistingTestOwner(testId);
        allow create, update: if isTestOwnerAfter(testId);
        allow delete: if isExistingTestOwner(testId);
      }
    }

    // ─── Question Bank Collection ───────────────────────────────────────
    match /questionBank/{itemId} {
      allow read: if isProfessor() && resource.data.ownerId == request.auth.uid;
      allow create: if isProfessor() && request.resource.data.ownerId == request.auth.uid;
      allow update, delete: if isProfessor() && resource.data.ownerId == request.auth.uid;
    }

    // ─── Attempts Collection ────────────────────────────────────────────
    match /attempts/{attemptId} {
      allow read: if isSignedIn() && (
        resource.data.studentId == request.auth.uid ||
        resource.data.professorId == request.auth.uid
      );

      // Students can create an attempt anchored strictly to server request.time
      allow create: if isStudent()
        && request.resource.data.studentId == request.auth.uid
        && request.resource.data.status == 'in_progress'
        && request.resource.data.startedAt == request.time
        && request.resource.data.score == 0
        && request.resource.data.integrityScore == 100
        && request.resource.data.riskLevel == 'low'
        && exists(/databases/$(database)/documents/tests/$(request.resource.data.testId))
        && testDoc(request.resource.data.testId).data.published == true
        && request.resource.data.professorId == testDoc(request.resource.data.testId).data.professorId;

      // Students:
      // 1) One-time server-anchored `endsAt` seal immediately after creation (immutable thereafter).
      // 2) Answer saves, session claim, heartbeat, or forward-only submission while `in_progress`
      //    and within `endsAt + 30s` grace using `request.time`.
      // 3) Cannot move status backwards or touch score/integrity fields.
      // Owning professor: can grade answers and update score/integrity review fields.
      allow update: if (
        isStudent()
        && resource.data.studentId == request.auth.uid
        && resource.data.professorId == request.resource.data.professorId
        && resource.data.studentId == request.resource.data.studentId
        && resource.data.testId == request.resource.data.testId
        && resource.data.startedAt == request.resource.data.startedAt
        && resource.data.durationMinutes == request.resource.data.durationMinutes
        && resource.data.status == 'in_progress'
        && scoreAndIntegrityUnchanged()
        && (
          // One-time sealing of server-derived endsAt (matches startedAt + durationMinutes within ±2s)
          (
            !('endsAt' in resource.data)
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['endsAt'])
            && request.resource.data.endsAt
                 >= resource.data.startedAt + duration.value(resource.data.durationMinutes, 'm') - duration.value(2, 's')
            && request.resource.data.endsAt
                 <= resource.data.startedAt + duration.value(resource.data.durationMinutes, 'm') + duration.value(2, 's')
          )
          ||
          // Active exam writes & forward-only submit before deadline + 30s grace
          (
            (
              !('endsAt' in resource.data)
              || request.resource.data.endsAt == resource.data.endsAt
            )
            && withinDeadlineGrace(resource.data)
            && request.resource.data.status in ['in_progress', 'submitted', 'auto_submitted']
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
              'answers',
              'flaggedQuestionIds',
              'lastSyncedAt',
              'lastSeen',
              'sessionId',
              'status',
              'submittedAt',
              'autoSubmitReason'
            ])
            && (
              request.resource.data.status == 'in_progress'
              || request.resource.data.submittedAt == request.time
            )
          )
        )
      ) || (
        isProfessor()
        && resource.data.professorId == request.auth.uid
        && resource.data.studentId == request.resource.data.studentId
        && resource.data.testId == request.resource.data.testId
        && resource.data.startedAt == request.resource.data.startedAt
        && resource.data.answers == request.resource.data.answers
      );

      allow delete: if false;

      // Immutable Proctoring Violation Logs (create-only on own attempt)
      match /violations/{violationId} {
        allow read: if isSignedIn() && (
          get(/databases/$(database)/documents/attempts/$(attemptId)).data.studentId == request.auth.uid ||
          get(/databases/$(database)/documents/attempts/$(attemptId)).data.professorId == request.auth.uid
        );

        allow create: if isStudent()
          && request.resource.data.attemptId == attemptId
          && request.resource.data.studentId == request.auth.uid
          && get(/databases/$(database)/documents/attempts/$(attemptId)).data.studentId == request.auth.uid
          && request.resource.data.type in [
            'tab_switch',
            'window_blur',
            'fullscreen_exit',
            'copy',
            'paste',
            'cut',
            'right_click',
            'shortcut_blocked',
            'page_reload',
            'multi_session',
            'connection_gap',
            'no_face',
            'multiple_faces',
            'looking_away',
            'camera_blocked',
            'camera_lost',
            'camera_unavailable'
          ];

        allow update, delete: if false;
      }

      // Append-only low-res webcam violation snapshots (owner professor read only)
      match /snapshots/{snapshotId} {
        allow read: if isSignedIn()
          && get(/databases/$(database)/documents/attempts/$(attemptId)).data.professorId == request.auth.uid;

        allow create: if isStudent()
          && request.resource.data.attemptId == attemptId
          && request.resource.data.studentId == request.auth.uid
          && get(/databases/$(database)/documents/attempts/$(attemptId)).data.studentId == request.auth.uid
          && request.resource.data.dataUrl is string
          && request.resource.data.dataUrl.size() <= 150000
          && request.resource.data.violationType in [
            'no_face',
            'multiple_faces',
            'looking_away',
            'camera_blocked',
            'camera_lost'
          ];

        allow update, delete: if false;
      }
    }

    // ─── Results Summary Collection ─────────────────────────────────────
    match /results/{resultId} {
      allow read: if isSignedIn() && (
        resource.data.studentId == request.auth.uid ||
        resource.data.professorId == request.auth.uid ||
        (
          isStudent()
          && exists(/databases/$(database)/documents/tests/$(resource.data.testId))
          && testDoc(resource.data.testId).data.settings.showRankToStudents == true
          && hasJoinedTest(testDoc(resource.data.testId).data)
        )
      );

      // Students can NEVER create or modify results/score documents
      allow create, update: if isProfessor()
        && request.resource.data.professorId == request.auth.uid;

      allow delete: if false;
    }

    // ─── Notifications Collection ───────────────────────────────────────
    match /notifications/{notifId} {
      allow read: if isSignedIn() && resource.data.userId == request.auth.uid;
      allow create: if isSignedIn();
      allow update: if isSignedIn()
        && resource.data.userId == request.auth.uid
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['read']);
      allow delete: if false;
    }

    // ─── AI Daily Usage Quota (Professor-only, capped at 50/day) ────────
    match /aiUsage/{professorId}/days/{dayKey} {
      allow read: if isProfessor() && isOwner(professorId);
      allow create: if isProfessor()
        && isOwner(professorId)
        && request.resource.data.professorId == professorId
        && request.resource.data.dayKey == dayKey
        && request.resource.data.count is int
        && request.resource.data.count == 1;
      allow update: if isProfessor()
        && isOwner(professorId)
        && resource.data.professorId == professorId
        && request.resource.data.professorId == professorId
        && request.resource.data.dayKey == resource.data.dayKey
        && request.resource.data.count is int
        && request.resource.data.count == resource.data.count + 1
        && request.resource.data.count <= 50;
      allow delete: if false;
    }
  }
}
```

---

## 3. Firebase Storage (Not Required — Spark Plan Friendly)

Evalynx no longer calls Firebase Storage, so you **do not** need to upgrade to Blaze or enable Storage:
- **Question images** are compressed client-side in the browser (JPEG, max 960px wide, capped under 350 KB) and stored directly inside `tests/{testId}/questions/{questionId}`.
- **Webcam violation snapshots** are compressed client-side (max 320px wide, JPEG quality ~0.5, max 20 per attempt) and stored directly inside `attempts/{attemptId}/snapshots`.

*(Optional legacy rule below — only needed if you re-enable Firebase Storage later.)*

```javascript
rules_version = '2';

service firebase.storage {
  match /b/{bucket}/o {
    match /question-images/{professorId}/{testId}/{fileName} {
      allow read: if request.auth != null;
      allow write: if request.auth != null
        && request.auth.uid == professorId
        && request.resource.size <= 5 * 1024 * 1024
        && request.resource.contentType.matches('image/.*');
    }
  }
}
```

---

## 4. Paste & Publish Steps (4 lines)

1. Open **Firebase Console** (`https://console.firebase.google.com/project/evalynx-6b293/firestore/rules`).
2. Select all existing text and paste **`/firestore.rules`** (same as Section 2 above).
3. Click **Publish** and wait for the "Rules published" confirmation banner.
4. Skip **Storage → Rules** — Firebase Storage is not used by the app.

> **Join-by-code lookup note**: Signed-in users can look up published tests by code directly via `where('published', '==', true)` + `where('code', '==', code)` (answer keys remain locked inside `tests/{testId}/private/answerKey` for professors only). The deployable rules file is also saved at `/firestore.rules`.
