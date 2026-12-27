# Domain Mapping: Current Modules → Target Layers

Each current `src/features/<domain>/` becomes one or more backend modules and
one frontend domain folder set:

```text
frontend/src/
  api/<domain>.api.ts
  hooks/<domain>.hook.ts          # TanStack Query server state
  store/<domain>.store.ts         # Zustand global client/UI state only (if needed)
  types/<domain>.type.ts
  validation/<domain>.validation.ts
  components/modules/<domain>/
  *.test.ts / *.test.tsx         # hook/store/component tests (or __tests__/)

backend/src/app/module/<domain>/
  <domain>.route.ts
  <domain>.controller.ts
  <domain>.service.ts
  <domain>.interface.ts
  <domain>.validation.ts
```

Shared contracts live in `contracts/src/<domain>.ts`.

## Migration priority legend

- **A** = read-heavy / first proof slice
- **B** = normal write/admin slice
- **C** = uploads/R12 complex slice
- **D** = chat/calls/meetings/realtime
- **FE** = frontend-only (no DB/API; keep in frontend, no backend module)

## Master mapping table

| Current `src/features/` | Priority | Backend module(s) | Frontend target | Notes / current services to replace |
| --- | --- | --- | --- | --- |
| `appUpdate` | FE | none (static `app-version.json`) | `components/modules/appUpdate/`, `hooks/useAppUpdate.ts` | Browser-only update banner; no DB. Move `appUpdate.service.ts` to `lib/pwa/appUpdate.ts` or hook. |
| `auth` | A (phase 2) | `auth`, `mfa`, `account` | `api/auth.api.ts`, `hooks/auth.hook.ts`, `providers/auth.provider.tsx`, `components/auth/`, `validation/auth.validation.ts` | Replaces `auth.service.ts`, `authProfileCache.service.ts`, `captcha.service.ts`, `context/AuthContext.tsx`; server owns sessions/cookies; Turnstile checked backend-side. |
| `boot` | FE | none | `components/modules/boot/`, `hooks/useBootScreen.ts` | Opening wordmark screen is local/browser only; `boot.service.ts` is not DB. |
| `chat` | D | `chat`, `chatFiles`, `calls` | `api/chat.api.ts`, `hooks/chat.hook.ts`, `components/modules/chat/`, `components/modules/calls/`, `lib/crypto/` | Replaces `chat.service.ts`, `crypto/keys.service.ts`, `files/files.service.ts`, `calls/calls.service.ts`. Browser-only E2E crypto remains in `lib/crypto/`; server only stores ciphertext/metadata. |
| `cli` | B/E | `cli` (keys, bug reports) + `uploads` for CLI upload actions | `api/cli.api.ts`, `components/modules/cli/`, `hooks/cli.hook.ts` | `cli.service.ts` calls backend `/api/v1/cli/*`; CLI executable in `cli/` folder. |
| `conduct` | A/B | `conduct` | `api/conduct.api.ts`, `components/modules/conduct/` | Replaces `conduct.service.ts`. Read status first (A), signing/write after (B). |
| `departments` | A/B | `departments` | `api/departments.api.ts`, `components/modules/departments/` | Replaces `departments.service.ts`; reads (people/department pages) then requests/placement writes. |
| `drafts` | A/B | `drafts` | `api/drafts.api.ts`, `components/modules/drafts/` | Replaces `drafts.service.ts`; admin text drafts before publish. |
| `feedback` | B | `feedback` | `api/feedback.api.ts`, `components/modules/feedback/` | Replaces `feedback.service.ts`; report/create, screenshot upload via signed URLs, admin inbox/resolve. Existing `corpus-upload/feedback_*` logic ports to backend. |
| `handbooks` | A/B | `handbooks` | `api/handbooks.api.ts`, `components/modules/handbooks/` | Replaces `handbooks.service.ts`; reads then version editing/publish. |
| `install` | FE | none | `components/modules/install/`, `lib/pwa/install.ts` | Browser PWA install prompt; no DB. |
| `leaderboard` | A | `leaderboard` | `api/leaderboard.api.ts`, `hooks/leaderboard.hook.ts`, `components/modules/leaderboard/` | Replaces `leaderboard.service.ts`; contributions endpoint through backend; no direct `corpus-upload?action=contributors`. |
| `meetings` | D | `meetings` | `api/meetings.api.ts`, `components/modules/meetings/`, `lib/workers/` | Replaces `meetings.service.ts`; signaling/session metadata via backend; WebRTC/SFU media stays browser/SFU; recording worker stays browser. |
| `mfa` | A/phase 2 | `mfa`, `account` | `api/auth.api.ts` (or `mfa.api.ts`), `hooks/auth.hook.ts`, `components/modules/auth/mfa/` | Replaces `mfa.service.ts`, `verification.service.ts`; passkeys/recovery codes/account recovery endpoints on backend. |
| `people` | A/B | `people` | `api/people.api.ts`, `components/modules/people/` | Replaces `people.service.ts`; directory reads then profile/position writes. |
| `profile` | A/B | `profile` | `api/profile.api.ts`, `components/modules/profile/`, `components/modules/account/` | Replaces `profile.service.ts`; avatar upload via backend pre-signed storage; profile update via backend. |
| `r12` | C | `r12` (server validation/gates/receipts) | `api/r12.api.ts`, `lib/r12/` (browser preflight only), `components/modules/r12/` | `r12.service.ts` removed; server authoritative. Keep browser validator for instant UX and CLI/Python parity tools in `static-suite/` (later `tools/static-suite/`); sync checks updated. |
| `review` | A/B | `review`, `reviewCoaching`, `reviewPriority` | `api/review.api.ts`, `components/modules/review/` | Replaces 5 review services; reads first, submission/actions later; admin role enforced backend. |
| `signups` | A/B | `signups` + `notifications` | `api/signups.api.ts`, `components/modules/signups/` | Replaces `signups.service.ts`; replace `signups.live.ts` Supabase channel with backend live endpoint; admin decisions and pending count. |
| `subjects` | A/B | `subjects` | `api/subjects.api.ts`, `components/modules/subjects/` | Replaces `subjects.service.ts`; active subject line/read + admin changes. |
| `tasks` | B/C | `tasks` | `api/tasks.api.ts`, `components/modules/tasks/` | Replaces `tasks.service.ts`, `tasksAdmin.service.ts`; ZIP upload via signed storage or proxy; admin review/custody/runner endpoints. |
| `training` | A/B | `training` | `api/training.api.ts`, `components/modules/training/` | Replaces `training.service.ts`; live preview reads (A), selection/freeze export writes (B); existing `corpus-cli/training.ts` ports to backend. |
| `uploads` | C | `uploads`, `r12`, `leaderboard`, `audit`, `cli` | `api/uploads.api.ts`, `hooks/uploads.hook.ts`, `components/modules/uploads/` | Largest slice: replaces 15 upload services and direct service files; upload bytes via backend-authorized pre-signed URL; commit/screen/finalize/delete/restore/audit/download/diagnostics via backend modules; port `corpus-upload` handlers/jobs. |
| `workspace` | A/B | `workspace`, `notifications`, `push`, `work` | `api/workspace.api.ts`, `api/notifications.api.ts`, `components/modules/workspace/`, `components/modules/notifications/` | Replaces `workspace.service.ts`, `workSection.service.ts`, `notificationInbox.service.ts`, `promptChangelog.service.ts`, `promptNotify.service.ts`, `promptPush.service.ts`; live signals/notifications via backend SSE/WS; work section writes after reads. |

## Detailed service → target file map

### Auth / profiles / people

| Current file | Target backend | Target frontend |
| --- | --- | --- |
| `features/auth/auth.service.ts` | `module/auth/auth.service.ts`, `module/profile/profile.service.ts` | `api/auth.api.ts`, `api/profile.api.ts`, `hooks/auth.hook.ts` |
| `features/auth/authProfileCache.service.ts` | cache stays frontend | `lib/authCache.ts` (no DB) |
| `features/auth/captcha.service.ts` | `module/auth/auth.service.ts` (Turnstile verify) | Turnstile widget component only in `components/modules/auth/` |
| `features/mfa/mfa.service.ts` | `module/mfa/mfa.service.ts` | `api/auth.api.ts`, `hooks/auth.hook.ts` |
| `features/mfa/verification.service.ts` | `module/account/account.service.ts` | `api/auth.api.ts` |
| `features/profile/profile.service.ts` | `module/profile/profile.service.ts` | `api/profile.api.ts` |
| `features/people/people.service.ts` | `module/people/people.service.ts` | `api/people.api.ts` |
| `features/departments/departments.service.ts` | `module/departments/departments.service.ts` | `api/departments.api.ts` |
| `features/signups/signups.service.ts` | `module/signups/signups.service.ts` | `api/signups.api.ts` |
| `features/conduct/conduct.service.ts` | `module/conduct/conduct.service.ts` | `api/conduct.api.ts` |
| `features/handbooks/handbooks.service.ts` | `module/handbooks/handbooks.service.ts` | `api/handbooks.api.ts` |
| `features/drafts/drafts.service.ts` | `module/drafts/drafts.service.ts` | `api/drafts.api.ts` |
| `features/subjects/subjects.service.ts` | `module/subjects/subjects.service.ts` | `api/subjects.api.ts` |
| `features/feedback/feedback.service.ts` | `module/feedback/feedback.service.ts` | `api/feedback.api.ts` |

### Workspace / work / notifications

| Current file | Target backend | Target frontend |
| --- | --- | --- |
| `features/workspace/workspace.service.ts` | `module/workspace/workspace.service.ts` | `api/workspace.api.ts` |
| `features/workspace/workSection.service.ts` | `module/work/work.service.ts` | `api/workspace.api.ts` or `api/work.api.ts` |
| `features/workspace/notificationInbox.service.ts` | `module/notifications/notifications.service.ts` | `api/notifications.api.ts` |
| `features/workspace/promptChangelog.service.ts` | `module/workspace/promptChangelog.service.ts` | `api/workspace.api.ts` |
| `features/workspace/promptNotify.service.ts` | `module/push/push.service.ts` | subscription flow in `hooks/notifications.hook.ts` |
| `features/workspace/promptPush.service.ts` | `module/push/push.service.ts` | service worker registration + `api/notifications.api.ts` |
| `features/workspace/today.controller.ts` (direct RPC) | `module/workspace/today.service.ts` | `api/workspace.api.ts`, `hooks/workspace.hook.ts` |

### Uploads / R12 / leaderboard / CLI

| Current file | Target backend | Target frontend / CLI |
| --- | --- | --- |
| `features/uploads/uploadStage.service.ts` | `module/uploads/uploadStage.service.ts` + `lib/storage.ts` | `api/uploads.api.ts` (request presigned upload) |
| `features/uploads/uploadCommit.service.ts` | `module/uploads/uploadCommit.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadCommitVerify.service.ts` | `module/uploads/uploadRecovery.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadPipeline.service.ts` | `module/uploads/uploadPipeline.service.ts` | `hooks/uploads.hook.ts` |
| `features/uploads/uploadDuplicate.service.ts` | `module/uploads/uploadDuplicate.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadDiagnostics.service.ts` | `module/uploads/uploadDiagnostics.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadBackpressure.service.ts` | `module/uploads/uploadCapacity.service.ts` | handled by API 429/503 + `lib/networkRetry.ts` |
| `features/uploads/uploadRow.service.ts` | `module/uploads/uploadRow.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadsBatch.service.ts` | `module/uploads/uploadsBatch.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadsData.service.ts` | `module/uploads/uploadsData.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadsBulk.service.ts` | `module/uploads/uploadsBulk.service.ts` | `api/uploads.api.ts` |
| `features/uploads/uploadsDownload.service.ts` | `module/uploads/uploadsDownload.service.ts` | `api/uploads.api.ts` (signed link) |
| `features/uploads/archiveLinks.service.ts` | `module/uploads/archiveLinks.service.ts` | `api/uploads.api.ts` |
| `features/uploads/auditWorkbench.service.ts` | `module/audit/audit.service.ts` | `api/audit.api.ts` |
| `features/uploads/uploadSnapshot.service.ts` | `module/uploads/uploadSnapshot.service.ts` | `api/uploads.api.ts` |
| `features/r12/r12.service.ts` | `module/r12/r12.service.ts` | `api/r12.api.ts`; browser preflight under `lib/r12/` |
| `features/leaderboard/leaderboard.service.ts` | `module/leaderboard/leaderboard.service.ts` | `api/leaderboard.api.ts` |
| `features/cli/cli.service.ts` | `module/cli/cli.service.ts` | `api/cli.api.ts` + `cli/src/` |
| old `supabase/functions/corpus-api` | `module/uploads` / `module/corpusApi` routes with API key auth | `cli/src/lib/api-client.mjs` |
| old `supabase/functions/corpus-cli` | `module/training` etc. | `cli/src/commands/*` |
| old `corpus-upload` router | `module/uploads`, `module/tasks`, `module/cli`, `module/feedback`, `module/r12`, `module/audit`, `module/push` + `jobs/*` | frontend/CLI endpoints |

### Review / training / tasks

| Current file | Target backend | Target frontend |
| --- | --- | --- |
| `features/review/review.service.ts` | `module/review/review.service.ts` | `api/review.api.ts` |
| `features/review/reviewAdmin.service.ts` | `module/review/reviewAdmin.service.ts` | `api/review.api.ts` |
| `features/review/reviewCoaching.service.ts` | `module/review/reviewCoaching.service.ts` | `api/review.api.ts` |
| `features/review/reviewFeedback.service.ts` | `module/review/reviewFeedback.service.ts` | `api/review.api.ts` |
| `features/review/reviewPriority.service.ts` | `module/review/reviewPriority.service.ts` | `api/review.api.ts` |
| `features/training/training.service.ts` | `module/training/training.service.ts` | `api/training.api.ts` |
| `features/tasks/tasks.service.ts` | `module/tasks/tasks.service.ts` | `api/tasks.api.ts` |
| `features/tasks/tasksAdmin.service.ts` | `module/tasks/tasksAdmin.service.ts` | `api/tasks.api.ts` |

### Chat / calls / meetings

| Current file | Target backend | Target frontend |
| --- | --- | --- |
| `features/chat/chat.service.ts` | `module/chat/chat.service.ts` | `api/chat.api.ts`, `hooks/chat.hook.ts` |
| `features/chat/crypto/keys.service.ts` | `module/chat/chatKeys.service.ts` (metadata only; keys stay client) | `lib/crypto/keys.service.ts` |
| `features/chat/files/files.service.ts` | `module/chatFiles/chatFiles.service.ts` + `lib/storage.ts` | `api/chat.api.ts`, `lib/crypto/files.ts` |
| `features/chat/calls/calls.service.ts` | `module/calls/calls.service.ts` | `api/calls.api.ts`, `lib/crypto/` call crypto |
| `features/meetings/meetings.service.ts` | `module/meetings/meetings.service.ts` | `api/meetings.api.ts`, `components/modules/meetings/`, browser recording worker |

### Frontend-only / browser features (no backend module)

These stay in frontend but must follow the new structure; they must not touch
`lib/supabase` or backend data directly:

- `features/appUpdate` → `components/modules/appUpdate` + `hooks/useAppUpdate.ts`
- `features/boot` → `components/modules/boot` + `hooks/useBootScreen.ts`
- `features/install` → `components/modules/install` + `lib/pwa/install.ts`
- Theme, fonts, layout, navigation, local caches, zoom, toasts, boot splash
- Browser crypto (`features/chat/crypto`, call/screen frame crypto) stays under
  `src/lib/crypto/`; media/recording workers under `src/lib/workers/`
- Browser push service worker stays static asset; network calls go to backend
  notifications/push endpoints, never `prompt-push` edge URL.

## Endpoint namespace design

```text
/api/v1/auth/*             login, signup, logout, refresh, me, password, MFA,
                           passkeys, recovery
/api/v1/profile/*          profile, avatar
/api/v1/people/*           people directory, positions, member management
/api/v1/departments/*      department page, join/leave, placements
/api/v1/workspace/*        home/today, work lists, work entries, leaves
/api/v1/notifications/*    inbox, read state, push subscription
/api/v1/conduct/*          status, sign, conduct text/admin
/api/v1/handbooks/*        list/get, versions, edit/publish
/api/v1/drafts/*           admin text drafts
/api/v1/subjects/*         subjects
/api/v1/signups/*          pending requests, approve/deny
/api/v1/feedback/*         reports, screenshots, admin inbox, resolve
/api/v1/uploads/*          upload session, presign, commit/finalize, list,
                           detail, delete/restore, download, diagnostics,
                           audit/reconciliation, bulk actions
/api/v1/r12/*              validation/preflight/receipts/hashes/checker
/api/v1/leaderboard/*      contributors/leaderboard
/api/v1/review/*           queue, submission, admin, coaching, priority,
                           disputes, feedback
/api/v1/training/*         policy, preview, freeze/export manifest
/api/v1/tasks/*            upload, mine, admin list/package/review,
                           queue claim/report (OIDC), custody
/api/v1/chat/*             conversations, messages/read/reactions/groups,
                           keys metadata, file presign/download
/api/v1/calls/*            ICE/signaling/session metadata
/api/v1/meetings/*         room session/signaling, record announce
/api/v1/cli/*              keys list/create/revoke/delete, bug reports,
                           upload health/diagnostics
/api/v1/live               SSE/WebSocket change notifications
/api/v1/health             liveness/readiness (no secrets)
```

Endpoint names can follow existing backend action routes where practical, but
the public contract must be REST/RPC-agnostic from the frontend's perspective:
frontend imports typed functions from `src/api/*.api.ts`, never table names,
PostgREST paths, or action query strings.
