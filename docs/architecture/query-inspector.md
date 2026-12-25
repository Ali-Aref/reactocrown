# TanStack Query inspector (Sprint 08)

> **Privacy default update:** Desktop preferences default to **Show sensitive
> values** on (`revealSensitiveValues: true`). The redaction/masking described
> below applies when that preference is off (plus explicit SDK redaction config,
> pairing-credential masking, bounds, excluded endpoints and mutation
> authorization, which remain active in both modes). Raw rows stored while reveal
> is on are masked at the desktop IPC boundary when the setting is turned off and
> remain on disk until sessions are deleted; exports and imports always redact.

Status: implemented on Linux with automated SDK/Rust/UI tests and browser web
bundle verification. Figma visual acceptance remains blocked (no Figma
connection/exports in this environment); see `docs/sprints/sprint-08.md`.

## First-party package

`@reactocrown/react-query` (`packages/react-query`) is an independent,
MIT-licensed workspace package with peer dependency
`@tanstack/react-query >=5 <6` (tested with `5.108.9`). It accepts an
explicitly supplied `QueryClient`; it never discovers global clients or reads
private TanStack internals. Its public entry point is:

```ts
createReactQueryExtension({
  name?: string,
  client: QueryClient,
  actions?: { enabled?: boolean, allowed?: ("refetch" | "invalidate" | "reset" | "remove")[] },
  redaction?: RedactionConfig,
  maxQueries?: number,       // default 100, ceiling 200
  maxMutations?: number,     // default 50, ceiling 100
  maxValueBytes?: number,    // default 32 KiB, ceiling 48 KiB
})
```

It uses only documented public TanStack Query APIs: `QueryClient.getQueryCache()`
/ `getMutationCache()`, `QueryCache.subscribe`/`getAll`/`get`, `Query` fields
`queryHash`, `queryKey`, `state`, `options`, `isActive()`, `isStale()`,
`getObserversCount()`, `fetch()`, `invalidate()`, `reset()`, and
`QueryClient.removeQueries()`. `MutationCache.subscribe`/`getAll`, `Mutation`
`mutationId`, `options`, and `state` provide mutation metadata. Cached data,
errors and variables are read only when a lazy detail request arrives.

### Identity, updates and lifecycle

- Wire IDs are stable hashes (`q_`/`m_` + 32 hex chars) of TanStack's public
  serialized `queryHash` or mutation ID/key; raw keys are not used as IDs and
  identities survive resync/reconnect.
- On `start()` and every `onConnect()`, a bounded metadata snapshot is published:
  `query.integration`, then one `query.query` / `query.mutation` row for the
  active/most-recent entries up to the configured caps. Excess entries set
  truncation flags on `query.integration`; removed rows emit `query.removed`.
- Cache subscriptions mark only changed entries dirty and coalesce publishes in
  a microtask. Metadata never includes cached data, errors, variables or full
  cache copies; a serialized fingerprint suppresses no-op updates.
- `query.resync` republishes integration metadata plus all tracked descriptors
  and emits tombstones for entries no longer selected/current.
- Teardown/`stop()` unsubscribes both cache listeners and clears tracking/
  pending timers idempotently; disabled SDK mode never starts extensions.

### Metadata and lazy details

- Queries: status (`pending|error|success`), fetch status
  (`fetching|paused|idle`), stale/invalidated state, active flag, observer
  count, `dataUpdatedAt`, `errorUpdatedAt`, `fetchFailureCount`, `hasData`/
  `hasError`, and a redacted bounded query key.
- Mutations: status (`idle|pending|success|error`), paused flag, `submittedAt`,
  failure count, `hasVariables`/`hasData`/`hasError`, and optional redacted
  mutation key.
- `query.detail` (`get_query`/`get_mutation`) returns a bounded, redacted
  `QueryDetail` or `MutationDetail` including cached data/list error objects or
  mutation variables/data, captured size/truncation flags and scalar query
  config (`staleTime`, `gcTime`, `retry`, `refetchOnWindowFocus`,
  `networkMode`). Sensitive object keys, configured fields/secrets and the
  pairing credential are redacted in the SDK and again in Rust. Oversized
  values become explicit truncation markers with `truncated` flags.
- Query action responses (`changed: true`) are correlated; mutations are
  never re-executed or replayed. Refetch runs the real `query.fetch()`, resets
  cancel in-flight work and restore initial state, invalidate marks the query
  stale/invalidated, remove deletes the cache entry and emits a tombstone.
  Action failures return safe bounded single-line errors and are never
  retried automatically.

## Wire protocol (additive v1)

Events: `query.integration`, `query.query`, `query.mutation`, `query.removed`.
Server requests: `control.query_request` with operations `resync`, `get_query`,
`get_mutation`, `action`. Client responses: `control.query_response` with the
same operation plus operation-specific target fields and `query`/`mutation`/
`changed` results. Strict schemas/fixtures live under `schemas/v1/` and
`schemas/fixtures/`; TS and Rust validators reject wrong operation fields,
mismatched target IDs, missing results, errors on `ok: true`, oversized keys/
values and unsupported actions. All query metadata requires the session's
`queries` capability. Server pending query requests are capped at 32 globally,
time out after 5 s, ignore mismatched target/action responses, are cleaned up on
disconnect and never retry automatically.

## SQLite persistence

Migration 6 adds `query_integrations`, `query_entries` and `mutation_entries`
with FK cascade to sessions. `StorageConfig` adds:

| Setting                     | Default | Clamp        |
| --------------------------- | ------- | ------------ |
| `max_queries_per_session`   | 200     | 1–1000       |
| `max_mutations_per_session` | 100     | 1–500        |
| `max_query_value_bytes`     | 32 KiB  | 1 KiB–48 KiB |

Inserts prune oldest entries beyond the cap. Query keys/values/errors/variables
get a second-pass redaction (sensitive keys, common text secret patterns and
literal pairing tokens), container/string bounds and explicit truncation
markers. Details are stored only after a lazy fetch and survive reopen; list
rows show `hasDetail`/`detailCapturedAtMs` while historical sessions never
fetch live detail and show “not captured” states. Session deletion/retention
cascades query rows.

## Tauri commands and live channel

Typed commands in `apps/desktop/src-tauri/src/server_manager.rs` (no raw SQL,
paths or generic execution): `get_query_integration`, `list_queries`,
`list_mutations`, `get_query_detail` (stored), `get_mutation_detail` (stored),
`fetch_query_detail`/`fetch_mutation_detail` (live-only, capability-gated,
persisted and flushed), `request_query_resync` and `perform_query_action`
(live-only, validates session/query/action, requires the action in the stored
integration allowlist, flushes storage, returns the correlated outcome).
`CoreEvent::Query` produces a coalesced `LiveUpdate { kind: "queries", events }`
count trigger; the frontend stores `receivedQueryEvents`/`liveQueryRevision`
only, never payload history.

## Desktop Queries inspector

`features/queries/QueriesPage.tsx` adds the `/queries` route separate from
Logs/Network/State/Storage. It includes:

- session selector and Live/History/Demo badge, fictional demo fixtures in
  `features/demo/demo-queries.ts`, and explicit missing-integration/capability/
  loading/error/empty/waiting states;
- **Queries** and **Mutations** primary tabs with query key / status / fetch /
  state / updated / observers columns and mutation key / status / paused /
  submitted / failures / captured columns, debounced search, status/state
  filters, clear filters, truncation warnings and live-refresh debouncing
  (250 ms);
- resizable right/bottom detail inspector (`features/queries/QueryDetail.tsx`,
  shared `ResizableInspector`) that loads details lazily (live fetch or stored
  detail), shows key/status/fresh-stale/invalidated/active/observer/timestamps/
  observed data sizes, cached data/error/config tabs with copy controls and
  truncation warnings, and read-only mutation variables/data/error tabs;
- explicit allowlisted cache actions (Refetch, Invalidate, Reset, Remove from
  cache) only when live and permitted by the connected integration; Reset and
  Remove require confirmation dialogs with Cancel and visible errors; failed
  actions stay visible and never retry automatically; historical/demo sessions
  are read-only with explicit reasons; mutations are never replayed.

## Playground

`apps/playground/src/queries.ts` attaches the singleton `QueryClient` using the
package and exposes successful, slow, failed, stale and inactive queries plus
synthetic create/failing mutations against the loopback fixture API
(`pnpm dev:fixtures`). A next-connect toggle enables the four allowlisted test
actions (off by default). Synthetic query keys include a token and cached
values include synthetic sensitive fields to verify redaction end to end.
