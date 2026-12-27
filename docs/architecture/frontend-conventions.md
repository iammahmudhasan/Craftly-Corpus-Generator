# Frontend conventions — state, naming, and tests

> Target standards for `frontend/` (currently root `src/`). Read with
> [`working-agreement.md`](working-agreement.md),
> [`layers.md`](layers.md), and [`backend-conventions.md`](backend-conventions.md).

Craftly's frontend is a large Vite + React 19 SPA with upload queues, admin
review, chat, calls, meetings, workspace navigation, and many cached queries.
One `AuthContext` is not enough for all application state. The target is a
clear split between **server state**, **client/UI state**, and **providers**.

## 1. State ownership

| State | Owner | Examples | Rules |
| --- | --- | --- | --- |
| Server state | **TanStack Query** | API lists, upload status, profile, review queue, workspace data, notifications | Fetch/mutate only via `src/api/*.api.ts`; cache keys are stable; invalidate on mutations; no copying API rows into Zustand |
| Global client/UI state | **Zustand** | active workspace section, admin view mode, modal/panel flags, selection, multi-step UI workflow | Small per-domain stores; actions mutate state; selectors read narrow slices; reset on sign-out |
| Local component state | React `useState`/`useReducer` | form fields, open menu, hover/focus, local wizard step | Keep local unless another distant component or route needs it |
| Dependency providers | React Context | `QueryClientProvider`, theme, auth bootstrap provider, third-party providers | Do not put frequently changing server data or whole application stores in Context |

**Libraries:** use `@tanstack/react-query` and `zustand`. Do **not** add Redux,
MobX, Jotai, Recoil, or a second state library without a new approved ADR and
maintainer approval. Never add both Zustand and Redux.

## 2. Folder placement

```text
frontend/src/
  api/<domain>.api.ts          # only place calling apiClient for this domain
  hooks/<domain>.hook.ts       # TanStack useQuery/useMutation wrappers
  store/<domain>.store.ts      # Zustand store for client/UI state
  providers/
    query.provider.tsx         # QueryClientProvider + devtools (dev only)
    auth.provider.tsx          # auth bootstrap/session check only
    theme.provider.tsx
  components/
    auth/ dashboard/ form/ layout/ ui/
    modules/<domain>/          # feature-specific components
  lib/
    apiClient.ts               # base URL, credentials: 'include'
    queryKeys.ts               # central typed query-key factory
  validation/<domain>.validation.ts
  types/<domain>.type.ts
```

- Components and pages never call `fetch` or `apiClient` directly; go through
  hooks/API modules.
- Feature-specific stores live under `store/` and are named
  `<domain>.store.ts`. Keep one store focused on one domain.
- Shared API query keys live in `lib/queryKeys.ts`; do not scatter string
  arrays through hooks.

## 3. TanStack Query rules

- One API wrapper per domain in `src/api/<domain>.api.ts`; it returns typed
  data from the shared `contracts/` types.
- Every query/mutation uses a stable key factory, for example
  `queryKeys.uploads.list(filters)`.
- Do not disable retries for validation/auth errors where the server says the
  request must not be retried; follow the shared API error mapping.
- Mutations invalidate only affected keys, or update cache via an explicit
  `setQueryData` with a documented reason.
- Never mirror entire query results into Zustand. If a component needs
  server data, use the query hook (or pass props locally).
- On sign-out, clear the QueryClient cache and reset all user-scoped stores.
- Realtime/live updates may update cached query data via `queryClient` after
  the backend event arrives; keep browser-only E2E crypto rules intact.
- Default to no global `staleTime: Infinity`; choose per-query freshness based
  on the domain. Polling uses existing shared poll/live helpers, not `setInterval`.
- Query/mutation functions must be pure API calls; side effects (toasts,
  navigation, store resets) belong in hook/component callbacks.

## 4. Zustand rules

- Use one small store per domain: for example
  `workspace.store.ts`, `ui.store.ts`, `review.store.ts`.
- State values must be serializable except for explicitly documented browser
  objects; do not store DOM nodes, raw Supabase clients, or secrets.
- Export hooks that read only the needed slice with selectors; avoid one
  `useStore()` returning the whole state everywhere.
- Actions are named as verbs: `setActiveSection`, `openReviewPanel`,
  `resetWorkspaceState`.
- Use `persist` only for non-sensitive preferences (theme, sidebar collapsed,
  table preference). Never persist auth tokens, encryption keys, chat/meeting
  content, private file content, or personal data.
- Implement a `reset()` action on every user-scoped store and call all resets
  on sign-out.
- Do not use stores as an event bus for server data; use query cache and
  existing live/realtime helpers.

## 5. Auth and sensitive state

- Browser sessions are backend-issued HttpOnly cookies; frontend JavaScript
  must never read, store, or log session tokens.
- Auth bootstrap may use an auth provider plus `/api/v1/auth/me` query; keep
  only UI flags in an auth store if needed.
- E2E chat/file/call/meeting keys and plaintext stay in their existing secure
  browser paths; never put them in Zustand persisted storage, Query cache
  debug logs, Sentry/telemetry, or localStorage.
- `AuthContext` must not become the global store for uploads, workspace,
  review, chat, or admin state. Split those into API hooks/queries and focused
  stores.

## 6. Naming and component rules

- Files: `<domain>.api.ts`, `<domain>.hook.ts`, `<domain>.store.ts`,
  `<Domain><Purpose>.tsx` (for example `UploadStatusCard.tsx`).
- Hooks start with `use`; selectors start with `select`; actions are verbs.
- Booleans start with `is/has/can/should`; event props use `on*`, handlers use
  `handle*`.
- Use domain words from the docs and SQL (`archive`, `upload`, `review`,
  `training`, `signup`, `workspace`), not generic `data`/`item`/`temp`.
- Keep components focused: data fetching in hooks, business rules in pure
  helpers/backend, presentation in components.
- No `any`, `@ts-ignore`, dead code, commented-out code, or placeholder TODOs.
- Keep files target ≤300 lines and hard limit ≤400 lines.

## 7. Frontend tests

Use **Vitest + React Testing Library + MSW**. Every new/changed API hook,
Zustand store, pure helper, and behavior-changing component needs tests.

Required cases where relevant:

- loading, success, empty, API error, unauthenticated, forbidden;
- mutation success and failure, cache invalidation/update behavior;
- store action + selector + `reset()` behavior;
- sign-out resets user-scoped stores and query cache;
- sensitive values are not persisted to storage;
- form validation and accessible labels/roles;
- no snapshot-only tests; assert visible behavior and calls to the API layer.

Mock `/api/v1/*` with MSW handlers in tests. Do not mock the module under
test or depend on a live backend. Keep test names behavior-focused:
`shows a retry action when the upload list fails`.

## 8. Stop conditions

Stop and ask when:

- a new state library seems necessary;
- server data cannot cleanly fit a query key or mutation invalidation;
- a change would persist sensitive data;
- auth/encryption/meeting/chat state is involved;
- the correct owner of a piece of state is unclear.

Use this document and [`working-agreement.md`](working-agreement.md) as the
default; do not invent a new pattern mid-slice.
