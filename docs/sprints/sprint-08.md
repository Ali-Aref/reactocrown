# Sprint 08 — TanStack Query inspector

**Date:** 2026-12-24  
**Status:** Completed for Sprint 08 functional scope on Linux (automated checks,
web bundle, Android Metro export and real TS `@reactocrown/react-query` ↔ Rust
loopback integration); Figma visual acceptance blocked by missing Figma
access/exports; native Tauri window/package run and physical Android execution
not verified here; owner acceptance pending  
**Plan:** `docs/plans/project-plan.md` (Sprint 08 only; no Sprint 09+ work started)

## Goal and status

Delivered the TanStack Query inspection vertical slice:

- created independent `@reactocrown/react-query` (peer
  `@tanstack/react-query >=5 <6`, tested 5.108.9) attaching an explicitly
  supplied `QueryClient` using documented public cache/query/observer APIs
  only;
- added bounded metadata-only query/mutation events with microtask-coalesced
  updates, stable hashed wire identities, sensitive key/value/error/variables
  redaction, truncation flags, lazy bounded details, resync and reliable
  teardown;
- added additive protocol v1 `query.integration`, `query.query`,
  `query.mutation`, `query.removed` events and correlated
  `control.query_request`/`control.query_response` resync/detail/action
  messages with canonical schemas, shared valid fixtures and strict Rust/TS
  validators;
- added SQLite migration 6 (`query_integrations`, `query_entries`,
  `mutation_entries`) with second-pass redaction, value bounds, pruning,
  session isolation, retention cascade and lazily persisted details;
- added server pending query request correlation (32 pending global, 5 s
  timeout, mismatch ignore, disconnect cleanup, no automatic retry);
- added typed Tauri commands (`get_query_integration`, `list_queries`,
  `list_mutations`, `get_query_detail`, `get_mutation_detail`,
  `fetch_query_detail`, `fetch_mutation_detail`, `request_query_resync`,
  `perform_query_action`) and coalesced query live count triggers;
- built the complete desktop **Queries** inspector route (`#/queries`) with
  separate Queries/Mutations tabs, search/status/state filters, metadata table
  (query key/state/status/fetch/updated/observers and mutation key/status/
  paused/submitted/failures/captured), lazy resizable detail inspector, cached
  data/error/configuration and mutation variables/data/error tabs, copy
  controls, explicit allowlisted refetch/invalidate/reset/remove actions off by
  default with confirmations and visible errors, and honest demo/history/
  missing-integration/error/truncation states;
- extended the Expo playground with a real `QueryClient`, successful/slow/
  failed/stale/inactive queries and create/failing mutations against the local
  fixture API, plus a **Query lab · Sprint 08** card and next-connect test
  cache action toggle.

Verified automatically on Linux: formatting, ESLint, strict TypeScript across
9 workspace packages, workspace Clippy all-targets with `-D warnings` (Tauri
crate compiled against temporary pkg-config stubs), 131 desktop UI tests, 76
SDK package tests, TS + Rust protocol contract tests (5 TS + 7 Rust), 70 Rust
crate tests excluding the Tauri test binary (protocol 7, core 19, storage 24,
server 20), 6 real TS SDK ↔ Rust loopback integration tests, web production
build and Android Metro export (769 modules). Native Tauri window launch,
linking its test binary, browser screenshots and physical-device execution
were not possible in this environment; see limitations and owner checklist.

## Figma references

**Figma access was unavailable in this session.** No Figma plugin/MCP
connection, file URL, frame node IDs or owner-provided PNG exports were
present. Per the execution contract, visual acceptance is explicitly
**blocked**; no claim of direct Figma frame fidelity is made.

Intended frames/names from `docs/plans/project-plan.md` Sprint 08 and
`docs/plans/figma-design.md` section 13, to be inspected by the owner:

- Queries and Mutations tabs, status indicators, query list, detail panel,
  cache actions, error and missing-integration states (page 09/Queries
  inspector; node IDs unavailable).
- Relevant shared component and edge-state variants from pages 01–02, 15–17
  (fresh, stale, fetching, paused, inactive, error; loading, empty, missing
  adapter, historical read-only, truncated, action confirmation/error).

What was implemented without those references: approved design brief section
13 and the existing Figma-derived semantic tokens/shared components
(`PageHeader`, `ResizableInspector`, `EmptyState`, `FieldList`, `JsonView`,
`CodeBlock`, `Badge`, `Button`, `Dialog`, `Input`, `Select`, `Tabs`,
`CopyButton`, `DemoFixtureBadge`), flat borders, restrained teal accents and
compact rows. Queries/Mutations are primary tabs; the list shows query key,
state, status, fetch status, updated time and observer count; the resizable
inspector shows metadata, cached data/error/configuration with copy controls
and explicit allowlisted actions. No gradients, glow, grids, decorative
charts, unified timeline or new visual language were introduced. Owner should
compare the native window with the approved Query frames and report visual
deviations before acceptance.

## Implemented

### Protocol v1 additive query contract

- `schemas/v1/common.schema.json`: `queryStatus`, `queryFetchStatus`,
  `queryMutationStatus`, `queryAction`, `queryOperation`, `queryRemovedKind`,
  `queryKeyValue`, `queryJsonValue`, `queryNetworkMode`, `queryConfigSummary`,
  `queryIntegrationPayload`, `queryMetadataPayload`,
  `mutationMetadataPayload`, `queryRemovedPayload`, `queryDetailPayload`,
  `mutationDetailPayload`, `queryRequestPayload`, `queryResponsePayload` and
  event variants `query.integration`, `query.query`, `query.mutation`,
  `query.removed`.
- `schemas/v1/client-message.schema.json`: `control.query_response` variant.
- `schemas/v1/server-message.schema.json`: `control.query_request` variant.
- Shared fixtures:
  `client/valid/{batch-query-events,query-response-get,query-response-mutation,query-response-action,query-response-resync,query-response-error}.json`,
  `client/invalid/{batch-query-mutation-bad-status,query-response-get-missing-query,query-response-action-missing-changed,query-response-error-with-ok,query-response-get-wrong-query-id,query-response-resync-with-query}.json`,
  `server/valid/{query-request-resync,query-request-get,query-request-mutation,query-request-action}.json`,
  `server/invalid/{query-request-action-missing-query,query-request-get-with-action,query-request-resync-with-query,query-request-get-missing-query-id}.json`.
- `crates/protocol` and `packages/protocol`: matching wire types and validators
  for bounded keys (≤32 items/depth 8/1024-char strings), values (≤50
  items/32768-char strings), observer/failure counters, operation-specific
  request/response fields, target/action correlation, error/result invariants,
  timestamps, query config and integration action uniqueness; added
  `ping`/resync/detail/action parsing and `control.query_request` server
  message constructors. `docs/architecture/protocol.md` updated.

### Core SDK and `@reactocrown/react-query`

- `packages/core/src/queries.ts`: shared sanitizers for query integration/
  metadata/removed payloads, query/mutation detail payloads (redaction,
  truncation markers/bytes, query config), safe error messages,
  `buildQueryRedactor`.
- `packages/core/src/types.ts`/`client.ts`/`index.ts`: extension actions
  `query.resync`, `query.detail`, `query.action`; server request dispatch for
  `control.query_request`; correlated `control.query_response` building with
  target/action validation, error bounding and core sanitization before send;
  query event publishing with redaction/bounds and event-size checks; batches
  flushed before action/resync responses; exports added.
- New `packages/react-query/` (`@reactocrown/react-query`, private, MIT):
  - config validation for extension name, QueryClient, action allowlist
    (disabled by default; enabled requires a non-empty allowlist), redaction,
    tracking caps (queries default 100/max 200; mutations default 50/max 100)
    and value bytes (default 32 KiB, 1–48 KiB);
  - `createReactQueryExtension({ client, name?, actions?, redaction?,
maxQueries?, maxMutations?, maxValueBytes? })` returning a
    `ReactoCrownExtension` declaring `queries` capability and
    `query.resync`/`query.detail`/`query.action`;
  - stable wire IDs (`q_`/`m_` + 128-bit hash of TanStack public query hash /
    mutation ID+key); no navigation of private TanStack internals; uses
    `QueryClient.getQueryCache/getMutationCache`, cache `subscribe/getAll/get`,
    query `queryHash/queryKey/state/options/isActive/isStale/getObserversCount/
fetch/invalidate/reset`, and `QueryClient.removeQueries`;
  - bounded metadata capturing status, fetch status, stale/invalidated/active,
    observer count, timestamps, failure count and hasData/hasError (never
    cached data/variables/errors in metadata), mutation status/paused/
    submitted/failure/has* fields; sanitized/redacted keys; fingerprint-based
    deduplication and microtask coalescing; active-first/recent tracking caps
    with `queriesTruncated`/`mutationsTruncated`; tombstones for removals;
  - lazy detail build with redaction, safe serialization, size/truncation
    flags and scalar query config (`staleTime`, `gcTime`, `retry`,
    `refetchOnWindowFocus`, `networkMode`); mutation details expose variables/
    data/error read-only;
  - action enforcement: disabled/allowed checks, live QueryCache lookup,
    explicit errors, `refetch` awaits real `query.fetch()` (surfaces safe
    failure), `invalidate` marks stale/invalidated, `reset` resets state,
    `remove` deletes cache entry and emits `query.removed`; publishes updated
    metadata synchronously for coherent completion; never auto-retries;
    mutations reject actions (no replay/execution);
  - full snapshot on `start`/`onConnect`, same-session resync removes stale
    rows, teardown unsubscribes cache listeners and clears maps/timers
    (idempotent; disposed actions return safe errors).
  - Unit tests `packages/react-query/test/react-query.test.ts` (7 tests) using
    real TanStack Query `QueryClient`/`QueryObserver`/`MutationObserver`:
    validation/default-disabled actions, status/fetch/stale/invalidated/
    observer/timestamp mapping, stable key identity, coalescing, mutation
    lifecycle/details/read-only rejection, key/data/error/variables redaction
    and truncation bounds, action authorization/results/failure no-retry,
    resync/reconnect/tracking cap, client isolation, and core SDK correlated
    detail/action response dispatch.

### Rust core, server, storage and Tauri integration

- `crates/core/src/lib.rs`: handles query events only when the session declared
  `Capability::Queries`, de-duplicates/counts, sanitizes with pairing token as
  literal secret, persists through storage and emits `CoreEvent::Query`;
  records device event/last-activity counters. Added capability/redaction/
  persistence test.
- New `crates/storage/src/query_inspector.rs` + migration 6 in `lib.rs`:
  - `query_integrations`, `query_entries`, `mutation_entries` with FK cascade
    and indexes; existing v1–v5 DBs upgrade in place;
  - `StorageConfig` adds `max_queries_per_session` default 200 (1–1000),
    `max_mutations_per_session` default 100 (1–500), `max_query_value_bytes`
    default 32 KiB (1–48 KiB); oldest rows pruned beyond caps;
  - second-pass sanitization for query/mutation keys, data, error objects and
    mutation variables (sensitive keys, text secret patterns, pairing-token
    literals, string/container caps, explicit truncation markers and byte
    counters);
  - worker commands: insert query events, get integration summary, list
    queries/mutations with active/recent ordering, apply query/mutation detail
    (lazy), get stored query/mutation details (None until captured), session
    existence/isolation, health success/error accounting;
  - tests cover migration 6 tables, action-list sanitization, cap pruning,
    session isolation, key/data/error/variable redaction, bounded truncation,
    lazy stored details, mutation detail persistence, removal and unknown
    sessions. Updated prior migration test assertion to version 6.
- `crates/server/src/lib.rs`: `PendingQueryRequests` (32 global cap) with
  session/operation/target/action matching; `ServerControl::request_query`
  sends bounded `control.query_request` and waits for correlated response;
  mismatched target/action/operation responses are ignored without dropping the
  pending request; timeouts and disconnect cleanup; never retries. Added server
  test for correlation/mismatch ignore/unknown session/timeout/disconnect.
- `apps/desktop/src-tauri/src/server_manager.rs` / `lib.rs`: typed commands,
  validation (session/query/action allowlist from stored integration) and
  live-capability checks:
  - `get_query_integration`, `list_queries`, `list_mutations`,
  - `get_query_detail`, `get_mutation_detail` (stored read-only),
  - `fetch_query_detail`, `fetch_mutation_detail` (live-only, persisted +
    flushed),
  - `request_query_resync` (live resync + flush),
  - `perform_query_action` (live, allowlist check, sends action, flushes,
    returns `QueryActionResult`),
  - `LiveUpdate::Queries { events }` coalesced count-only trigger from
    `CoreEvent::Query`; compile-checked Tauri crate.
- `crates/server/examples/dev_server.rs`: prints `QUERY` for integration
  harness visibility.

### Desktop Queries inspector and demo fixtures

- `apps/desktop/src/features/connection/connection-types.ts`/`connection-store.ts`:
  `LiveUpdate` queries variant, `receivedQueryEvents`/`liveQueryRevision`
  counters (tested).
- `apps/desktop/src/features/queries/`:
  - `query-types.ts`, `query-ipc.ts`, `query-format.ts`: typed DTOs matching
    Rust camelCase output, typed IPC wrappers, state/status/fetch/mutation
    badge helpers and formatting.
  - `QueriesPage.tsx`: session selector + Live/History/Demo badge, debounced
    session refetch on live query revisions (250 ms), releaseSessionQueries on
    session/route cleanup, device/session switch resets, header Refresh (live:
    request resync then refetch; history: refetch local; demo/disabled states),
    missing capability/integration/loading/error/empty states, Queries/
    Mutations tabs with counts, search and status/state filters, clear filters,
    truncation warnings, accessible selectable rows with explicit selected/
    hover states and copyable detail, empty no-results/empty-list states, and
    resizable right/bottom `ResizableInspector`.
  - `QueryDetail.tsx`: integration overview when nothing selected; lazy detail
    loads for selected query/mutation; query key/ID copy; status/fetch/state/
    invalidated/live badges; metadata fields (observers, last/error update,
    fetch failures, cached size/truncation, captured time); Cached data/Error/
    Configuration tabs with JSON view + copy + truncation notices; mutation
    metadata and read-only Variables/Data/Error tabs; query cache action
    section showing all four actions disabled with explicit reasons when
    read-only/unallowed and integrate-title explanations; confirmation dialogs
    for Reset/Remove with Cancel, visible errors and busy states; failed
    actions remain visible with no automatic retry; mutations explicitly
    read-only (no replay controls).
  - `QueriesPage.test.tsx` (7 tests): fictional demo read-only states/details,
    live filters/lazy detail/disabled action reasons, allowed actions with
    confirm/cancel and visible rejection error/no auto retry, missing
    capability/error/retry states, waiting integration state, historical
    read-only/not-captured query+mutation detail, truncation/no-results clear
    filters.
- `apps/desktop/src/features/demo/demo-queries.ts`: isolated fictional query
  and mutation fixtures covering fresh, stale/invalidated, fetching, paused,
  error and inactive states, masked token key/value, config, mutation
  variables/data/errors, all clearly labeled read-only.
- `apps/desktop/src/app/navigation.ts`, `features/shell/AppShell.tsx`:
  `/queries` is now a complete primary route (removed upcoming placeholder);
  `app.test.tsx` route integration test added.

### Playground and docs

- `apps/playground/package.json`: added workspace `@reactocrown/react-query`
  and `@tanstack/react-query@5.108.9` (pure JS SDK package; no new native
  module for this sprint).
- New `apps/playground/src/queries.ts`: singleton `QueryClient`, explicit
  `createPlaygroundQueryExtension({ actionsEnabled })` with off-by-default
  allowlist, observers for successful/slow/failed/stale active queries,
  prefetched inactive query, fixture-backed create/failing mutations, synthetic
  sensitive keys/data (`apiToken`, `password`, `customerEmail`, literal
  `synthetic-query-secret`) and observer reset/dispose helpers.
- `apps/playground/App.tsx`: registers query extension before connect, tears
  down previous query extension/observers on reconnect/unmount, adds **Query
  lab · Sprint 08** card with next-connect action toggle and seven query/
  mutation buttons + status line, updates capability/identity rows and manual
  USB instructions.
- New `docs/architecture/query-inspector.md`; updated
  `docs/architecture/{protocol,desktop-shell}.md`, `README.md`, `docs/README.md`,
  `apps/desktop/README.md`. No excluded features added.

## Architecture and dependency decisions

| Layer       | Decision / change                                                                                                                                                                                                                   | Why / trade-off                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package     | `@reactocrown/react-query` peer `@tanstack/react-query >=5 <6` (workspace 5.108.9, dev/playground 5.108.9)                                                                                                                          | Matches project UI stack and supported stable v5; only public QueryClient/QueryCache/MutationCache/Query/Mutation APIs used, no private internals or global discovery; pure JS no native module needed. |
| Identity    | Stable `q_`/`m_` wire IDs from 128-bit JS hash of public `queryHash` / mutation ID+key; keep hash mapping in memory                                                                                                                 | Stable across updates/reconnect without transmitting raw keys or secrets as IDs; bounded id-pattern-safe strings.                                                                                       |
| Event model | Bounded metadata events (`query.integration`/`query.query`/`query.mutation`/`query.removed`) with microtask coalescing and fingerprints                                                                                             | Avoids full-cache copies every tick and keeps payloads small; lazy `control.query_request` detail only when selected. Tracking cap surfaces truncation honestly.                                        |
| Protocol    | Additive v1 query events + correlated `control.query_request`/`control.query_response` operations resync/get_query/get_mutation/action                                                                                              | Fits existing storage/state correlation patterns; strict operation-specific validation rejects mismatched targets/actions and errors-with-ok. Pending boxed to avoid clippy large-enum warning.         |
| Actions     | Actions disabled by default; enabled requires explicit allowlist; manager rechecks stored allowlist + live capability; confirmations for Reset/Remove                                                                               | Matches local-first explicit-authorization posture; no mutation replay or arbitrary execution; no auto retry after timeout/failure.                                                                     |
| Storage     | SQLite migration 6 three tables, second-pass redaction/truncation, per-session caps, cascade retention, lazy detail JSON                                                                                                            | Existing DBs migrate in place; worker keeps SQLite off async runtime; historical sessions show metadata-only unless detail was captured live.                                                           |
| Limits      | Query key ≤32 items/1024 chars/depth 8; detail values ≤50 items/32768 chars/depth 8; query/mutation value bytes default 32 KiB ceiling 48 KiB; tracking 100/50 defaults (200/100 ceilings); DB 200/100 defaults (1000/500 ceilings) | Bounds wire, memory, worker and disk while preserving useful inspection; explicit truncated markers/flags and counts.                                                                                   |
| UI          | Dedicated `/queries` route with Queries/Mutations tabs, bounded metadata table, lazy resizable detail, explicit read-only reason states                                                                                             | Keeps Logs/Network/State/Storage separate; reuses approved tokens/components; 200/100 rows remain practical without full payloads in client caches; demo fixture isolated/labeled.                      |

Explicit exclusions respected: no Storybook, Image Overlay, unified timeline,
Reactotron protocol/SDK/compatibility, Redux adapter, arbitrary extension
code/eval, mutation replay, request replay, cloud sync/accounts/telemetry,
SecureStore reading or generic shell/SQL/file channel.

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust 1.85+/Cargo;
native Linux build needs GTK/WebKit development packages; Android dev build
needs JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop            # native desktop app; embedded server auto-starts (9090)
pnpm dev:fixtures           # deterministic fixture API on 127.0.0.1:7070
pnpm dev:web                # browser preview with labeled demo fixtures only

# Rebuild the Android dev client once if the Sprint 07 native deps are not in
# the installed dev build yet (Sprint 08 adds only JS dependencies):
pnpm playground:android
# Later Metro launches:
pnpm dev:playground
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
adb reverse tcp:7070 tcp:7070   # fixture API for Query lab

# Synthetic multi-device clients remain available:
pnpm dev:clients -- --token <pairing-credential> --clients 2
```

Checks and tests:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, 9-package TS typecheck, workspace Clippy
pnpm test:ui                     # Desktop Vitest UI suite (25 files / 131 tests)
pnpm test:sdk                    # SDK package tests (13 files / 76 tests)
pnpm test:contracts              # TS + Rust shared protocol fixtures
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests (6 tests)
cargo test --workspace --exclude reactocrown   # Rust crates (70 tests; see Tauri link note)
pnpm build:web
pnpm --filter @reactocrown/playground export:android
```

Environment note: Rust 1.100.1 was available via
`PATH="$HOME/.cargo/bin:$PATH"`. GTK/WebKit development/runtime libraries are
absent, so workspace Clippy/Tauri compile checks used temporary
`/tmp/opencode/pkgconfig-stub` `.pc` files (`PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`).
No system packages, security settings or privileged dependencies were changed
beyond the workspace dependencies and lockfile.

## Automated verification

Executed on 2026-12-24 (Linux; Rust via `PATH="$HOME/.cargo/bin:$PATH"`,
workspace Clippy/Tauri compile with `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`):

| Command                                                    | Outcome                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                               | Pass — Prettier/rustfmt clean, ESLint clean, 9-package strict TS typecheck (protocol, core, react-native, zustand, mmkv, async-storage, react-query, desktop, playground), workspace Clippy all-targets `-D warnings` (Tauri crate compile-checked)                                                                                                               |
| `pnpm test:ui`                                             | Pass — 25 files / 131 tests (added QueriesPage 7 and app route 1 over Sprint 07's 123; all prior Logs/Network/Overview/State/Storage/Devices/Connection/Settings tests pass)                                                                                                                                                                                      |
| `pnpm test:sdk`                                            | Pass — 13 files / 76 tests (added react-query 7 over Sprint 07's 69; all prior SDK tests pass)                                                                                                                                                                                                                                                                    |
| `pnpm test:contracts`                                      | Pass — 1 TS file / 5 tests + Rust protocol 7 tests, covering new query valid/invalid event/request/response fixtures                                                                                                                                                                                                                                              |
| `cargo test --workspace --exclude reactocrown`             | Pass — 70 tests: protocol 7 fixtures, core 19 (incl. query capability/redaction/persistence), storage 24 (incl. migration 6, pruning, redaction, lazy details, isolation), server 20 (incl. query correlation/mismatch/timeout/disconnect)                                                                                                                        |
| `pnpm test:integration`                                    | Pass — 1 file / 6 tests (prior log/network/state/storage/reconnect plus real `@reactocrown/react-query` QueryClient handshake, `queries` capability + `QUERY` event over real loopback socket)                                                                                                                                                                    |
| `pnpm build:web`                                           | Pass — Vite 7.3.8; JS 906.25 kB raw / 262.58 kB gzip; CSS 58.35 kB / 19.38 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                                                                                                                                                                       |
| `pnpm --filter @reactocrown/playground export:android`     | Pass — Metro bundled 769 modules (2.1 MB Hermes `.hbc`) including `@reactocrown/react-query` and `@tanstack/react-query`                                                                                                                                                                                                                                          |
| `cargo check -p reactocrown --all-targets` / Clippy (stub) | Pass — Tauri crate + query commands/validation/live bridge compile/type-check with generated capabilities/config                                                                                                                                                                                                                                                  |
| `cargo test -p reactocrown` / `pnpm test`                  | Blocked at Tauri test binary link — `rust-lld` cannot find `gdk_x11_3_0`, `webkit2gtk-4_1`, `libsoup_3_0`, `javascriptcoregtk-4_1`, `gtkx_3_0`, `atk`, `gdk_3_0`, `pango`, `gdk_pixbuf_2_0`, `gio_2_0`, `gobject_2_0`, `cairo`/`cairo-gobject`, `glib_2_0` shared libraries. Tauri unit tests could not be linked/executed here; crate compile/clippy checks pass |
| Browser preview screenshots / physical Android run         | Not run — environment lacks GTK shared libraries for headless Chromium and has no connected Android device/emulator; no Sprint 08 screenshots or native-window verification captured                                                                                                                                                                              |

## Manual acceptance checklist

Use only synthetic data. Start from repository root after `pnpm install`.

1. **Launch desktop, fixture API and playground.** Run `pnpm dev:desktop`,
   `pnpm dev:fixtures` and (after a dev build/rebuild if needed)
   `pnpm dev:playground`; forward `8081`, `9090` and `7070` over USB/emulator.
   In the playground set fixture API URL if needed, paste the per-run pairing
   credential and press **Connect**. Verify the handshake advertises `queries`
   and the **Query lab · Sprint 08** card is visible.
2. **Exercise real query states.** Open **Queries** in ReactoCrown. In the
   playground press **Successful query**, **Slow query**, **Failed query**,
   **Stale query** and **Inactive query**. Verify the Queries tab lists real
   keys with Fresh, Fetching→Fresh stale, Error and Inactive/non-active states,
   correct status/fetch columns, updated timestamps and observer counts
   (active buttons show 1+ observers; inactive shows 0/idle). Wait for the slow
   query to finish and verify it becomes success/stale without duplicates.
   Search by key/id, filter by status and state, and verify counts/no-results
   plus **Clear filters**. Confirm truncation warning only if the tracking cap
   is exceeded (reduce `maxQueries` or generate more keys to test).
3. **Lazily inspect cache data/errors/config and redaction.** Select queries and
   verify the detail inspector loads only the selected query, shows Query ID,
   status/fetch/fresh-stale/invalidated/active/observers/timestamps/size/
   captured time, copy controls, **Cached data**, **Error** and
   **Configuration** tabs. Confirm the successful query data includes the
   synthetic task list while `apiToken`/`password`/`customerEmail` and
   `synthetic-query-secret` never appear raw in table/detail/toasts/exports
   (they show `[redacted]`); a failed query shows its sanitized error object.
   Switch inspector between right and bottom positions, resize, close/reopen,
   and confirm keyboard focus/selection behavior.
4. **Inspect real mutations read-only.** Press **Create mutation** and **Failed
   mutation** in the playground. Switch to **Mutations** tab; verify success
   and error mutations with keys/status/paused/submitted/failures/captured,
   lazy Variables/Data/Error tabs, redacted synthetic password/customer email,
   and explicit read-only note that mutations are never replayed/re-executed.
   Confirm there are no mutation execution buttons.
5. **Verify default read-only and exercise allowlisted cache actions.** Before
   connecting, confirm **Enable test query cache actions** defaults off; in a
   read-only live connection confirm Refetch/Invalidate/Reset/Remove buttons
   are disabled with explicit "not enabled by the connected application"
   explanations. Disconnect, enable the toggle, reconnect and verify actions
   appear enabled. Select a query and press **Invalidate** (stale/invalidated
   flags update) and **Refetch** (app query state/cache updates and detail
   refreshes). Press **Reset** and **Remove from cache**: each opens a
   confirmation dialog; press Cancel at least once and confirm nothing changes;
   confirm and verify the app's actual QueryClient cache changed/reset/removed,
   toast/search result updates, and removed query disappears. Simulate a
   rejected/timed-out action and verify a visible safe error remains with no
   automatic retry.
6. **Device isolation, history and restart.** Run a second device or
   `pnpm dev:clients`, trigger different query keys, switch devices/sessions
   rapidly and verify no mixed rows/selections/caches. Disconnect the app; open
   the historical session (**History** badge): Queries/Mutations metadata is
   read-only, Refresh only reads stored metadata, previously fetched detail
   appears if captured, and uncaptured details show explicit "not captured"
   states; Refresh/Cache actions never fetch live or mutate. Restart desktop
   and reopen the stored session; confirm metadata/detail persistence and
   read-only state. Connect an older session without the queries capability or
   a client without `@reactocrown/react-query` and confirm the clear
   missing-integration state and demo fixture isolation.
7. **Regression.** Re-run representative Logs, Network Requests, State and
   Storage flows and confirm separate routes no unified timeline; verify
   existing exports/preferences/theme behavior unchanged. Compare Queries UI/
   dialogs with approved Figma Query frames once available and report visual
   deviations.

## Performance and privacy

- **SDK/wire bounds:** metadata events never contain cached data, errors,
  variables or full-cache copies; keys ≤32 items/depth 8/1024-char strings;
  detail values ≤50 items/depth 8/32768-char strings and 32 KiB default
  (1–48 KiB configurable); tracking defaults 100 queries/50 mutations
  (ceilings 200/100); updates coalesce in a microtask and suppress unchanged
  fingerprints; existing 64 KiB event/256 KiB frame limits apply; no new
  dependency beyond pure-JS `@tanstack/react-query` peer at runtime.
- **Storage bounds:** migration 6 caps queries default 200 (1–1000)/session,
  mutations default 100 (1–500)/session, value bytes default 32 KiB (1–48 KiB);
  lazy detail JSON persists only on request; oldest rows pruned on overflow;
  worker thread keeps SQLite off async runtime; retention/session deletion
  cascades query rows.
- **Frontend bounds:** metadata lists are bounded by 200/100 rows; no full
  cache or payload history in Zustand; detail fetched lazily per selected row
  with TanStack Query 1 s stale/30 s gc caches released on session leave/switch;
  live channel carries coalesced count triggers only; live list refresh
  debounced 250 ms; search debounced 250 ms; stable selection pruning avoids
  stale details after removal.
- **Measurements this sprint:** no release benchmark claimed (Sprint 13 scope).
  Observed: 70 Rust crate tests pass (~3 s combined), 76 SDK tests, 131 UI
  tests, 6 integration tests; Android Metro export 769 modules / 2.1 MB `.hbc`
  (+48 modules / +0.2 MB vs Sprint 07 due to `@reactocrown/react-query` +
  `@tanstack/react-query`); web bundle 906.25 kB raw / 262.58 kB gzip vs Sprint
  07 856.67 kB raw / 251.96 kB gzip (+~49.6 kB raw JS for Queries UI and SDK
  sanitizers; existing chunk-size warning remains). No memory/CPU/FPS numbers
  are fabricated.
- **Privacy/security:** loopback-only bind unchanged; no LAN/TLS changes; no
  new Tauri capabilities/permissions; query events require `queries`
  capability; only explicitly supplied QueryClient is subscribed; sensitive
  keys/values/errors/variables and pairing credential redacted in SDK and again
  in Rust storage/detail retention; historical sessions read-only and never
  fetch live detail; cache actions off by default, limited to explicit
  allowlist enforced in SDK and manager, confirmations for Reset/Remove, live +
  capability+target/action checks, no mutation replay/arbitrary execution, no
  auto-retry; errors bounded/redacted; no raw SQL/Filesystem/shell/generic
  evaluation channel; demo fixtures fictional/isolated; no telemetry/accounts.

## Known limitations and blockers

- **Figma visual acceptance blocked.** No Figma connection/frames in this
  environment; Queries UI implemented from the approved design brief section 13
  and existing design system tokens/components. Owner comparison/frames
  required; visual deviations are not claimed fixed.
- **Native Tauri test link/run and GUI not verified here.** GTK/WebKit shared
  libraries are missing; workspace Clippy/`cargo check --all-targets` compiled
  the Tauri crate and query manager commands against temporary pkg-config
  stubs, but Tauri unit tests could not be linked/run and the native window/IPC
  round-trips were not manually exercised. `pnpm test`/`cargo test --workspace`
  fail at that link step in this environment; equivalent crate suites
  excluding `reactocrown` pass.
- **No Sprint 08 screenshots.** Headless Chromium remains blocked by missing
  GTK libraries; browser preview build verified via `pnpm build:web`.
- **Physical Android/Expo Query workflow not run here.** Playground
  typechecks, Android Metro export succeeds (769 modules) and real TS SDK
  `@reactocrown/react-query` ↔ Rust loopback integration passes, but no
  physical device/emulator install or native runtime execution was performed.
  Sprint 08 adds only JS package code; the Sprint 07 native MMKV/AsyncStorage
  dev-client rebuild requirements still apply for that lab. iOS/Windows/macOS
  remain untested.
- **TanStack Query version coverage:** only `@tanstack/react-query` 5.108.9
  (`@tanstack/query-core` 5.108.9) was installed/tested; peer range
  `>=5 <6` is declared, other 5.x releases/platforms/React Native runtime
  behavior were not independently exercised. `QueryObserver`/`MutationObserver`
  behavior under React Native Hermes was not physically tested here.
- **Metadata tracking caps:** when cache entries exceed caps (queries default
  100 / max 200, mutations default 50 / max 100), only active-first/recent
  entries are tracked and explicit truncation flags are shown; older entries
  are not paged from the SDK. Detail requests work only for tracked entries.
- **Read-only data limitations:** mutation details are inspectable but
  mutations cannot be executed/replayed, and cache actions are available only
  for queries when the client explicitly enables each action. Historical
  sessions show only previously captured metadata/details; uncaptured details
  remain explicitly unavailable. Redaction is best-effort key/pattern/literal
  policy and cannot guarantee detection of arbitrary secret formats. Cache
  values are bounded/serialized with truncation markers; raw non-serializable
  values are handled by safe serialization markers rather than copied.
- **No query export:** Sprint 08 implementation scope requires list/filter/
  lazy detail/actions; query cache export was not added (only copy controls
  are provided). Later sprint scope remains: Navigation and Custom Commands
  inspectors (09–10), full Sessions library/import/export (11), configurable
  Settings/capture/privacy/secure connections (12), final release benchmarks/
  packaging (13).

## Owner acceptance

**Pending.** Sprint 08 is submitted for owner functional and visual acceptance.
Use the numbered checklist above, compare the Queries/Mutations inspector and
dialogs with the approved Figma Query frames, and report any visual or
behavioral defects before moving to Sprint 09. Do not start Sprint 09 until the
owner explicitly accepts this sprint or requests fixes.
