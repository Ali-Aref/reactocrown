# Desktop shell architecture (through Sprint 11)

> **Privacy default update:** Desktop preferences default to **Show sensitive
> values** on (`revealSensitiveValues: true`). The redaction/masking described
> below applies when that preference is off (plus explicit SDK redaction config,
> pairing-credential masking, bounds, excluded endpoints and mutation
> authorization, which remain active in both modes). Raw rows stored while reveal
> is on are masked at the desktop IPC boundary when the setting is turned off and
> remain on disk until sessions are deleted; exports and imports always redact.

## Runtime shape

```text
Tauri window (native OS WebView)
  └── React 19 + TypeScript + Vite UI
        ├── Zustand stores: preferences, route, toasts, connection state, active device/session
        ├── TanStack Query (bounded caches) + TanStack Virtual log list
        ├── Radix primitives + local shadcn-style components
        └── Tauri commands + Channel<LiveUpdate>
              ├── load_preferences / save_preferences
              ├── list_session_library / rename_session / delete_session
              │   get_session_storage_usage / search_session_data
              │   export_session_archive / import_session_archive
              ├── get_server_status / start_server / stop_server /
              │   rotate_pairing_token / disconnect_device / rename_device /
              │   subscribe_live / get_session_overview
              ├── list_state_stores / get_state_store_detail /
              │   request_state_resync / edit_state
              ├── list_storage_providers / query_storage_keys /
              │   refresh_storage_keys / get_storage_key_detail /
              │   fetch_storage_value / mutate_storage / export_session_storage
              ├── get_query_integration / list_queries / list_mutations /
              │   get_query_detail / get_mutation_detail / fetch_query_detail /
              │   fetch_mutation_detail / request_query_resync /
              │   perform_query_action
              ├── get_navigation_integration / get_navigation_state /
              │   list_navigation_history
              └── list_log_sessions / query_logs / get_log_detail /
                  clear_session_logs / export_session_logs / get_storage_health
                    └── Rust backend (Tauri v2) + ServerManager
                          ├── crates/core: pairing, sessions, normalized capture
                          ├── crates/storage: dedicated SQLite WAL worker thread (migrations 1–9)
                          ├── crates/server: Tokio/Axum WebSocket loopback :9090
                          ├── crates/protocol: v1 wire types/validation
                          ├── reactocrown.sqlite3 (+ FTS5 indexes) + exports/ in app-data dir
                          ├── Rust-only native .json dialogs for session archives
                          └── preferences.json in the OS app-data directory

Expo dev-build playground (Android, development only)
  ├── @reactocrown/zustand → core state extension
  ├── @reactocrown/mmkv + @reactocrown/async-storage → core storage extension
  ├── @reactocrown/react-query → core query extension (QueryClient)
  └── @reactocrown/react-native → @reactocrown/core → ws://127.0.0.1:9090
        └── adb reverse tcp:9090 tcp:9090 (USB/emulator loopback)
```

There is no Node.js runtime, sidecar, local HTTP server or Electron process in
the shipped app. Vite/pnpm/Metro are build/development tools only. The protocol
and security contract is in [protocol.md](protocol.md).

## Process boundaries

- **Rust crates (`crates/{protocol,core,server}`)**: independent of Tauri. The
  protocol crate validates v1 envelopes/events with shared-size limits; the
  core owns the per-run pairing credential, session registry, device history,
  bounded 200-log preview ring and duplicate window; the server binds
  `127.0.0.1:<port>` only, authenticates the first `control.hello`, enforces
  timeouts/rate limits/frame and connection limits, acknowledges batches and
  closes gracefully on stop.
- **Rust (`apps/desktop/src-tauri`)**: owns the native window, capabilities,
  preferences file and `server_manager.rs`. The manager auto-starts the server
  on the saved port during Tauri setup, reports structured status (running,
  stopped, port in use with a free-port suggestion, error), rotates the pairing
  token, disconnects one device, stores local display aliases and forwards
  coalesced live status/log/network triggers through a Tauri `Channel`. `src/preferences.rs` validates and clamps every
  value, rejects malformed/oversized/future-schema files with safe messages,
  writes atomically via a temporary file and restricts the file to `0600` on
  Unix.
- **React UI (`apps/desktop/src`)**: renders the approved shell and handles only
  explicit, typed actions. `features/connection/connection-ipc.ts` wraps every
  invoke/channel; `connection-store.ts` keeps only bounded live state
  (status snapshot, up to 200 preview logs, loss counters and coalesced
  network/state/storage/queries revision triggers) — never full history or credentials
  in localStorage. No path or raw file access is exposed to the webview.
- **Web preview**: when running through plain Vite (not Tauri), the same schema
  is validated in TypeScript and persisted to `localStorage`. The Tauri file
  remains authoritative in the desktop app. A localStorage mirror is also kept
  for instant no-flash theme paint on the next launch.

## Preferences schema (`schemaVersion: 4`)

Schema v4 extends Sprint 01/Sprint 12 fields with `revealSensitiveValues`
(default `true`, "Show sensitive values"), plus appearance density/font
size/locked teal accent, startup workspace/auto-start/reopen previous session,
pairing TTL (`5–1440` minutes, default 8 hours), capture/retention quotas,
custom redaction fields/headers/query params, excluded endpoints, SDK
queue/body policy and customizable palette/sidebar/search keys. Schema
v1–v3 documents migrate in place with safe defaults (new reveal profiles
default on; the legacy 30-minute pairing default becomes 8 hours); future
versions are rejected. See
[settings-and-privacy.md](settings-and-privacy.md) for the full field table,
runtime application path, read-boundary masking and `control.capture_policy`
contract.

The Rust and TypeScript normalizers mirror each other and have separate unit
tests. The file is capped at 64 KiB; corrupt files fall back to defaults with a
visible error toast rather than blocking startup.

On Linux the preferences file lives at:

```text
~/.local/share/dev.reactocrown.desktop/preferences.json
```

(Tauri's `app_data_dir` for identifier `dev.reactocrown.desktop`.)

## Tauri security configuration

- `apps/desktop/src-tauri/capabilities/default.json` grants only `core:default`
  plus window drag/minimize/toggle-maximize/close/is-maximized permissions required
  by the custom title bar. `tauri-plugin-dialog` is initialized for Rust-only
  native session-archive file dialogs, but no dialog/fs permission is granted
  to the webview and the frontend never passes file paths to commands. No
  filesystem, shell, HTTP or opener plugins are installed.
- Production CSP: `default-src 'self'`; `script-src 'self'`; `style-src 'self'
'unsafe-inline'` (required for React/Radix style attributes); `img-src 'self'
data:`; `font-src 'self' data:`; `connect-src 'self' ipc: http://ipc.localhost`;
  `object-src 'none'`; `base-uri 'self'`; `form-action 'none'`;
  `frame-ancestors 'none'`.
- A separate `devCsp` allows Vite's inline refresh preamble, HMR WebSocket and
  loopback dev server only during development.
- `withGlobalTauri` is left disabled. Captured content is never rendered as
  HTML; the demo JSON viewer renders text nodes only. No remote web content is
  loaded in the privileged window.

## Frontend structure

- **Routing**: a small typed hash router (`app/router.ts`, `app/navigation.ts`)
  with route metadata, `hashchange`/`popstate` sync and workspace alignment.
  Each primary feature is a separate route (`#/logs`, `#/network-requests`,
  `#/state`, `#/storage`, `#/queries`, `#/navigation`, `#/welcome`,
  `#/settings`; remaining planned routes render clear upcoming states).
- **Preferences store** (`app/preferences-store.ts`): Zustand store; guarded
  hydration, optimistic normalized updates, async persistence with error toasts.
- **Theme** (`lib/theme.ts`, `lib/use-resolved-theme.ts`): semantic CSS variables
  switched on `data-theme`; `system` subscribes to `prefers-color-scheme` via
  `useSyncExternalStore`; cached theme applies before React mounts to avoid a
  flash.
- **Shared UI** (`components/`): Button, Input, Select, Switch, Tabs, Tooltip,
  Dialog, Badge, Kbd, Logo, StatusDot, JsonView, CodeBlock, FieldList,
  EmptyState, PageHeader, DemoNotice, TechnicalBadges and ResizableInspector.
- **Fixtures** (`features/demo/`): everything fictional lives under this folder
  and is imported only by the two demo screens and sidebar counts. Filtering and
  summary math are pure functions with unit tests. Removing a fixture integration
  later only requires replacing the two page data sources.

## Inspectors

`ResizableInspector` is controlled by the page (width/height come from the
preferences store). It supports:

- right or bottom docking (persisted `inspectorPosition`),
- pointer dragging with a 16 px keyboard step, Shift ×3 and Home/End bounds,
- `role="separator"` with `aria-orientation`, `aria-valuemin/max/now`,
- pinned header (title, dock toggle, close) and optional action footer,
- independent scrolling; Network detail manages its tab scroll region itself.

## Testing layers in Sprint 01

| Layer                     | Location                                       | Covers                                                                                        |
| ------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Pure schema/filter/format | `src/**/*.test.ts`                             | Normalization, fixture filters, summary math, formatting                                      |
| Component / theme         | `src/components/*.test.tsx`, `src/features/**` | Theme switching, port validation, welcome screen, logs, network, settings, inspector resize   |
| App integration (jsdom)   | `src/app/app.test.tsx`                         | First-run flow, routing, dialog, persistence across remount, shortcuts, palette, system theme |
| Rust unit tests           | `src-tauri/src/preferences.rs`                 | Defaults, clamping, JSON validation, oversize, corrupt file, schema version, round-trip       |
| Browser visual QA         | `docs/screenshots/sprint-01/`                  | Chromium captures at 1440×900 and 1024×700 vs Figma                                           |
| Native window smoke       | Sprint 01 report                               | Tauri release/dev binary launch on Linux                                                      |

Native macOS/Windows behavior is not claimed from jsdom or Linux results.

## Sprint 09 Navigation inspector boundaries

- **Package (`packages/navigation`):** `@reactocrown/navigation` exposes
  `createExpoRouterNavigationExtension`, `createReactNavigationExtension`,
  `createNavigationExtension`, `normalizeNavigationState` and the
  `@reactocrown/navigation/expo-router` `ExpoRouterNavigationBridge` component.
  Expo Router uses only `useRootNavigationState()` and `usePathname()`; React
  Navigation uses only an explicitly supplied ref's public `isReady`,
  `getRootState` and `addListener("state")`. No private internals or global
  container discovery; provider differences/missing metadata are documented in
  [navigation-inspector.md](navigation-inspector.md).
- **Events/bounds:** `navigation.integration`, `navigation.state` and
  `navigation.action` additive v1 events with shared schemas/fixtures and
  strict Rust/TS validators. Stable hashed node IDs, hierarchy/depth ≤16,
  ≤200 nodes (extension default 100), redacted names/paths/params (≤32 items,
  1024-char strings, depth 8, 2 KiB default params) and observed-only
  `initial`/`route_change`/`back` history. Requires the `navigation`
  capability; no remote navigation commands exist.
- **Storage migration 7:** `navigation_integrations`, `navigation_states`,
  `navigation_nodes` (ordinal pre-order), `navigation_history` (event-ID
  idempotent, newest-first cap default 200/max 1000) with node cap default
  200, param bytes default 4 KiB, second-pass redaction, active-path-preserving
  truncation, cascade retention and session isolation.
- **IPC/UI:** typed Tauri commands `get_navigation_integration`,
  `get_navigation_state`, `list_navigation_history(sessionId, limit?, offset?)`;
  coalesced live `{kind:"navigation",events}` count triggers only.
  `/navigation` renders a Route tree (expandable/collapsible nested hierarchy,
  current/previous/active path/params/indices/truncation badges, search with
  ancestor preservation) and navigation-only Action history (lazy load older
  up to 200 rows), with a resizable right/bottom route detail inspector,
  read-only history/demo states, and fictional isolated fixtures in
  `features/demo/demo-navigation.ts`. No remote navigation controls.
- **Playground:** restructured to Expo Router (`expo-router/entry`) with root
  Stack, bottom Tabs, nested Tasks Stack and dynamic `/tasks/[id]`, preserved
  Setup lab cards plus a Navigation lab next-connect source toggle, and a real
  React Navigation fixture screen (bottom tabs + native stack) captured via an
  explicit `createNavigationContainerRef()`. `__DEV__` entry guard stays in
  `app/_layout.tsx`.

## Sprint 08 TanStack Query inspector boundaries

- **Package (`packages/react-query`):** `@reactocrown/react-query` (peer
  `@tanstack/react-query >=5 <6`, tested 5.108.9) attaches one explicitly
  supplied `QueryClient` using public cache/query/observer APIs only. It
  publishes bounded redacted metadata snapshots (`query.integration`,
  `query.query`, `query.mutation`, `query.removed`), coalesces updates in a
  microtask, hashes stable wire IDs from TanStack's query hash/mutation
  identity, caps tracking (default 100 queries/50 mutations; ceilings 200/100),
  lazily captures bounded details (`query.detail`), supports correlated
  `query.resync` and allowlisted `query.action` (`refetch`/`invalidate`/`reset`/
  `remove`, disabled by default) and unsubscribes cleanly on teardown.
- **Protocol/server/storage:** additive query events and correlated
  `control.query_request`/`control.query_response` messages with strict shared
  schemas/fixtures; server pending query requests cap 32, 5 s timeout, mismatch
  ignore, disconnect cleanup, no retry. SQLite migration 6 adds
  `query_integrations`, `query_entries`, `mutation_entries` with second-pass
  redaction, value-byte caps, per-session pruning, cascade retention and lazy
  persisted detail. Query events require `queries` capability. See
  [query-inspector.md](query-inspector.md).
- **IPC/UI:** typed Tauri commands `get_query_integration`, `list_queries`,
  `list_mutations`, `get_query_detail`, `get_mutation_detail`,
  `fetch_query_detail`, `fetch_mutation_detail`, `request_query_resync`,
  `perform_query_action`; live bridge emits coalesced `{kind:"queries",events}`
  count triggers only. `/queries` renders Queries/Mutations tabs with
  search/status/state filters, live refresh debounce, resizable lazy detail
  inspector, cached data/error/config and mutation variables/data/error tabs,
  explicit read-only/demo/history/missing-capability/error states, confirmation
  dialogs for Reset/Remove and visible action errors. Demo fixtures are
  fictional and isolated under `features/demo/demo-queries.ts`.
- **Playground:** real `QueryClient` registered through
  `@reactocrown/react-query`; Query lab creates successful, slow, failed,
  stale and inactive queries plus create/failing mutations against the
  loopback fixture API; next-connect toggle enables test cache actions.

## Sprint 07 Storage inspector boundaries

- **Provider packages:** `@reactocrown/mmkv` (peer `react-native-mmkv >=3 <5`,
  tested 4.3.2 with `react-native-nitro-modules` 0.37.2) and
  `@reactocrown/async-storage` (peer
  `@react-native-async-storage/async-storage >=2 <4`, tested 2.2.0) wrap
  explicitly supplied real library instances. MMKV exposes string/number/
  boolean/buffer reads and string/number/boolean writes; AsyncStorage exposes
  string reads/writes only. No SecureStore or unrelated instances are touched.
- **Shared extension (`@reactocrown/core`):** `createStorageExtension`
  registers providers under `storage`, publishes bounded metadata-only
  `storage.provider` events, handles `storage.list`/`storage.get`/
  `storage.mutate` actions, paginates/limits key scans (default 2,000, max
  5,000; 25 default/50 max rows), previews (160/192 chars), lazy detail
  values (32 KiB default, 48 KiB ceiling), masks sensitive keys to
  `[redacted]`, redacts JSON strings/literal secrets and rejects mutations
  unless a provider explicitly enables allowlisted keys/types/operations.
- **Protocol/storage/server:** additive `storage.provider` events plus
  correlated `control.storage_request`/`control.storage_response` messages,
  shared schema/fixture/validator coverage, SQLite migration 5
  (`storage_providers`, bounded `storage_keys`, cascade retention,
  `reactocrown.storage.v1` sanitized export), and server pending storage
  request correlation (32 global, 5 s timeout, mismatch ignore, disconnect
  cleanup, no retry). See [storage-inspector.md](storage-inspector.md).
- **Desktop UI (`features/storage/`):** `/storage` route with provider/instance
  selector, counts/readable/writable types, searchable paged key/value preview
  table (key, preview, type, size, masked/truncated/unsupported flags), lazy
  raw/JSON detail with copy controls, resizable right/bottom detail inspector,
  confirmed add/edit/delete/clear dialogs with visible errors/acknowledgements,
  sanitized export, health/error/demo/history/unsupported states and live
  storage count triggers. Demo fixtures are isolated fictional data.
- **Playground:** real `createMMKV({ id: "playground-mmkv" })` and default
  AsyncStorage registered together before connect; synthetic keys incl.
  JSON/number/boolean/buffer/large/masked values; Storage lab buttons and a
  next-connect toggle enabling allowlisted MMKV test mutations only
  (AsyncStorage stays read-only). Native dev client rebuild is required for
  the new MMKV/AsyncStorage native modules.
- **Still later sprint scope:** Commands inspector (10), full Sessions
  library/import (11), configurable settings/privacy/LAN controls (12) and
  packaging/benchmarks (13). Navigation inspection is delivered in Sprint 09
  above.

## Sprint 06 State inspector and extension boundaries

- **Core extension contract (`packages/core`):** typed registration validates
  unique name/capabilities/actions, requires `handleAction` for declared
  actions and prevents two active extensions owning the same action. Start
  teardown is idempotent, isolated, Fast Refresh safe (late async start
  teardown still runs) and an old unregister cannot remove a newer
  registration with the same name. `onConnect` runs on each welcome; actions
  are dispatched only to an owning extension; state publication is sanitized
  and bounded before enqueue. Disabled mode remains inert.
- **`@reactocrown/zustand` (`packages/zustand`):** Zustand is a compatible
  peer dependency (`>=4.5 <6`, workspace tests 5.1.1). Registers named stores
  with public `getState`/`subscribe`/optional `setState`; captures bounded
  redacted snapshots, masks configured sensitive paths, coalesces rapid
  updates into path diffs (falling back to replacement snapshots when bounds
  are exceeded), tracks revisions, publishes fresh snapshots on connect/resync,
  and applies only explicitly enabled+allowlisted primitive edits that pass
  type/sensitive-path/revision/custom validation. Teardown unsubscribes all
  stores.
- **Protocol v1 additive state messages/events:** `state.snapshot`,
  `state.update`, `control.state_resync`, `control.state_edit` and
  `control.state_edit_result`; schemas/fixtures and Rust/TS validators updated
  in lockstep. Server correlates pending edits (cap 32, 5 s timeout, no retry,
  dropped on disconnect) and state events require the `state` capability. See
  [state-inspector.md](state-inspector.md) and
  [protocol.md](protocol.md).
- **Storage migration 4 (`crates/storage/src/state.rs`):**
  `state_stores` holds the current bounded snapshot/allowlist/revision/resync
  flag per session+store; `state_changes` holds bounded previous/current diff
  history (default 200 changes/store, latest 100 returned). Snapshots ≤48 KiB
  default, values ≤8 KiB, stores ≤64/session. Second-pass redaction includes
  sensitive keys, sensitive path segments and literal secrets; duplicate/stale
  revisions are ignored, gaps set `resync_required` without corrupting the
  current snapshot, snapshots clear gaps. Existing v1–v3 databases migrate in
  place and retention cascades delete state rows.
- **Tauri IPC and live bridge (`server_manager.rs`):** typed
  `list_state_stores`, `get_state_store_detail`, `request_state_resync`,
  `edit_state`; live-only actions validate identifiers/path/primitive value and
  require a connected session with the `state` capability. Successful edits
  flush the SQLite worker before returning. `LiveUpdate` adds coalesced
  `{ kind: "state", events }` count triggers only (never snapshot payloads);
  `connection-store.ts` tracks `receivedStateEvents`/`liveStateRevision`.
- **State UI (`features/state/`):** `/state` is a complete separate route with
  searchable store list, lazy typed tree, search by property name, expand/
  collapse all, change highlighting, copy state/path/value, resizable right/
  bottom detail inspector with previous/current diffs, automatic one-shot
  resync on detected revision gaps, confirmed allowlisted edits, and honest
  loading/error/empty/unsupported/history/demo states. Demo fixtures are
  fictional and isolated under `features/demo/demo-state.ts`. Device/session
  switches reset local selection and release session-scoped state caches.
- **Playground:** `apps/playground/src/stores.ts` registers Cart Store
  (read-only) and Profile Store (edits enabled only for `profile.displayName`)
  with synthetic secrets, nested objects, rapid-update/coalescing and
  sensitive-rotation controls; teardown runs on client replacement/unmount.
- **Later sprint scope:** Sessions library/import (11),
  configurable settings/privacy/LAN controls (12) and packaging/benchmarks
  (13). Query inspection is delivered in Sprint 08 and navigation inspection
  in Sprint 09 above.

## Sprint 05 multi-device and Overview boundaries

- **Core identity:** each registered session carries a bounded stable
  `identityKey` derived from handshake metadata (`deviceId` else
  `deviceName|platform` else `client.name|platform`). Reconnecting creates a
  new session scope under the same identity; the old session remains
  disconnected/read-only. Connecting handshakes expose their derived identity
  key for a truthful reconnecting indicator.
- **Storage migration 3:** adds `device_aliases(identity_key, alias,
updated_at_ms)` only; existing v1/v2 databases upgrade in place. Session
  summaries join identity key, alias, capabilities, device ID and runtime
  version. `query_session_overview` returns bounded, metadata-only aggregates
  plus <=8 recent errors, <=8 recent failed requests and 30x1-minute activity
  buckets in one worker command. Payload bodies are never loaded by Overview.
- **IPC (`server_manager.rs`):** adds `rename_device(identityKey, alias)` (64
  char trimmed/collapsed alias; empty clears; persisted + in-memory map loaded
  lazily from storage) and `get_session_overview(sessionId)`. Device status DTO
  flattens the core snapshot and adds `localAlias`. No raw SQL/filesystem is
  exposed, and pairing token rotation remains separate from disconnect.
- **Frontend stores:** `features/devices/active-device-store.ts` holds only an
  explicit `{ identityKey, sessionId } | null` selection; `device-context.ts`
  resolves active live/stored devices, aliases, reconnect state and capability
  indicators. Sidebar/Title/Status bars, Device dialog, Logs, Network Requests
  and Overview all follow the shared selection. When leaving a session,
  `releaseSessionQueries` cancels/removes bounded session-scoped query caches.
- **Overview UI:** `features/overview/` renders real SQLite aggregates and
  fixture-derived demo metrics; recent error/request rows navigate via a
  one-shot workspace target store to the correct Logs/Network stored session
  and selected detail. Device dialog supports switch, local rename, disconnect,
  credential rotation (revoke future pairing), details and explicit unavailable
  capability indicators.
- **Test tooling:** `tools/synthetic-clients/clients.mjs` (`pnpm dev:clients`)
  provides 1–10 deterministic protocol clients with distinct identities/logs/
  network events; playground has Instance A/B profile metadata for two device
  instances. See [devices-overview.md](devices-overview.md).
- Still later sprint scope after Sprint 05: state/storage/queries/navigation/
  commands inspectors (06–10, delivered), full Sessions library/import/rename (11),
  settings/privacy/LAN controls (12), packaging/benchmarks (13). State,
  storage, queries and navigation inspectors are delivered in Sprints 06–09
  and Commands (Sprint 10); Sessions remain next.

## Sprint 04 network capture boundaries

- `@reactocrown/core` adds opt-in reversible `fetch`/`XMLHttpRequest`
  instrumentation (`networkCapture`) under a shared `globalThis` symbol hook,
  preserving original promises/responses/errors/aborts/XHR behavior. Fetch
  implementations built on XHR are not double-captured; Axios works through the
  XHR adapter. Request/response bodies are captured by default (redacted per
  policy and explicitly disableable in SDK config). Responses use the protocol
  event budget by default and are omitted rather than truncated for
  streams/oversized/unsupported payloads. Hook installs on connect and is restored on disconnect/terminal
  states.
- Protocol v1 adds `network.start`, `network.complete`, `network.failure` and
  `network.cancel` events with correlation IDs and bounded fields; schemas,
  fixtures, TS/Rust validators all cover them. See
  [network-capture.md](network-capture.md).
- `crates/storage` migration 2 adds `network_requests` metadata and lazy
  `network_details` tables plus session counters; existing v1 databases upgrade
  in place. Keyset queries support chronological latest/older/newer windows,
  filters, sorting, lazy detail and session-scoped clear/export. Unfinished
  requests become interrupted on disconnect or unclean reopen.
- Tauri exposes `query_network`, `query_network_rows`, `get_network_request_detail`,
  `clear_session_network`, `export_session_network`, `export_network_request`
  and `set_network_preservation`; `LiveUpdate` adds a bounded-coalesced
  `{kind:"network", events}` trigger. Preferences add `preserveNetworkRequests`
  (default true); off rejects newly received network events without deleting
  existing rows.
- Frontend Network Requests (`features/network/`) stays a separate primary
  route: summary strip, filters/search, live pause/resume catch-up from SQLite,
  confirmed clear, persisted preserve switch, column resize/visibility menu,
  virtualized sortable table with 5,000-row cap, lazy detail tabs, Copy cURL,
  Copy Response, sanitized request/session exports and honest
  empty/error/demo/history states.
- `tools/fixture-api/server.mjs` (`pnpm dev:fixtures`) provides deterministic
  loopback `127.0.0.1:7070` endpoints and fictional data for manual/playground
  testing. The playground adds a body-capture toggle (on by default) and a
  Network lab using real fetch/XHR/Axios requests.
- Still later sprint scope after Sprint 04: multi-device switching/Overview
  (delivered in Sprint 05), state/storage/queries/navigation/commands (state,
  storage, queries and navigation delivered in Sprints 06–09), full Sessions
  library/import, settings/privacy/LAN controls and packaging/benchmarks.

## Sprint 03 persistent logs boundaries

- `crates/storage` owns the SQLite database (`reactocrown.sqlite3` in the OS
  app-data directory), migrations, retention and a dedicated worker thread with
  a bounded command channel. See
  [log-storage.md](log-storage.md) for schema, bounds, cursors, export format
  and measurements.
- `Core::with_storage_and_ttl` enqueues sanitized session metadata, log events,
  dropped counters and session end records in order. The previous in-memory
  preview remains bounded for connection cards; Logs persists through SQLite.
- Tauri commands expose only typed log operations. `export_session_logs` writes
  sanitized JSON under `app-data/exports/` with mode `0600`; no raw SQL or
  arbitrary file paths cross the webview boundary.
- The live channel still sends coalesced preview updates; the Logs page treats
  them as a trigger and reads authoritative metadata pages from SQLite, so
  channel drops do not lose persisted rows and are surfaced as coalescing
  notices. SDK queue drops and storage health/queue errors are visible in the
  Logs UI/status data.
- Frontend Logs (`features/logs/`): TanStack Query for session/page/detail
  commands, TanStack Virtual for rows, metadata-only pages, a 12,000-row window
  cap, lazy detail fetches, 60-second detail cache, pause/resume catch-up,
  auto-scroll/unseen indicator, word wrap, timestamp display modes, repeat
  grouping, confirmed scoped clear and sanitized export.
- `@reactocrown/core` adds opt-in reversible console interception
  (`consoleCapture`), a shared global hook keyed by `Symbol.for(...)` for Fast
  Refresh safety, a recursion depth guard, stack capture and bounded eager
  truncation that preserves protocol limits.
- Demo fixtures remain isolated under `features/demo/`, are clearly labeled
  and cannot be exported or cleared. Sessions, import/export dialogs, network,
  state/storage/query/navigation/commands/overview and settings/privacy UI are
  still later-sprint scope.

## Sprint 02 connection boundaries and planned extension points

- `subscribe_live` sends an initial snapshot (status + recent preview logs),
  then coalesces core log events every 50 ms (at most 100 per channel message,
  200 retained client-side) and sends `{kind:"status"}` updates when devices,
  handshake failures or server state change. Broadcast lag is surfaced as a
  dropped-update count instead of silently hiding gaps.
- Preview logs stay in memory only in Sprint 02. Sprint 03 now adds
  `crates/storage` (SQLite worker/migrations) and replaces the live preview/demo
  rows with persisted Logs queries while keeping the Logs list/detail
  separation.
- Sprint 04 adds network instrumentation; Sprint 05 adds multi-device switching
  and real Overview metrics; Sprint 06 finalizes first-party extension
  lifecycle; Sprint 10 adds correlated custom commands; Sprint 11 adds sessions
  and import/export; Sprint 12 adds settings/capture/privacy controls and any
  approved secure LAN option. LAN/insecure fallback is not implemented.
- The playground uses Android `adb reverse` loopback only. iOS and physical
  local-network/LAN connections are untested and unsupported in Sprint 02.

## Sprint 10 Custom Commands boundaries

- **SDK (`packages/core`):** `client.registerCommand({ id, name, description,
parameters, permissions, shortcut?, handler })` returns an idempotent
  unregister function. Supported typed parameters are `string`, `number`,
  `boolean` and `select`; invalid ids/schemas, duplicate ids and more than 50
  commands throw. Registering before connect adds the `commands` capability;
  register/unregister publishes bounded `command.registry` snapshots.
- **Protocol/events:** `command.registry` event plus correlated
  `control.command_request`/`control.command_response` messages with shared
  Ts/Rust validators and fixtures. Requests are primitive-only params; results
  are bounded/redacted JSON (16 KiB, depth 8) or bounded safe errors.
  `handleCommandRequest` deduplicates request ids, validates parameters against
  the registered descriptor and never evaluates code or shell commands.
- **Engine/storage:** `Core` accepts command registry events only for the
  `commands` capability, tracks registered ids, records sanitized execution
  outcomes and emits `CoreEvent::Commands`. SQLite migration 8 adds
  `command_registries`, `command_descriptors` and `command_executions` with FK
  cascade, idempotent request ids, cap default 200/max 1000, second-pass
  redaction and session isolation. `ServerControl::request_command` enforces
  live-session + registered-id authorization, bounded pending requests,
  timeout/duplicate/disconnect behavior and no automatic retry.
- **IPC/UI:** typed `get_command_registry`, `list_command_history` and
  `execute_command` commands; coalesced `{kind:"commands",events}` live count
  trigger. `/commands` renders the command table, search, typed parameter form,
  destructive confirmation, execution status/result/error/unknown-outcome
  notes, copy actions and Commands-only history, with history/demo read-only
  states. No raw SQL/shell/eval/generic action channel exists.
- **Playground:** three explicit commands (`playground.refreshConfig`,
  `playground.toggleFlag`, `playground.resetState`) registered before connect
  and a Sprint 10 lab card. Figma visual acceptance remains blocked/pending.

## Sprint 11 Sessions, archives and search boundaries

- **Schema and lifecycle:** migration 9 adds `sessions.name/status/imported`,
  the library activity index, FTS5 trigram `log_events_fts` and
  `network_requests_fts` virtual tables with sync triggers and rebuild for
  existing rows. Sessions are `live`, `completed`, `interrupted` or `imported`;
  open-time recovery marks unclean live sessions (and pending network requests)
  `interrupted`; reconnect still creates a new session scope under the same
  identity while the previous one becomes historical `completed`. Existing
  age/per-session/global log & request retention is joined by `max_sessions`
  (default 200) and `max_total_session_bytes` (default 512 MiB), pruning oldest
  non-live sessions; per-session estimated payload bytes and real SQLite+WAL/SHM
  database bytes are exposed. No raw SQL/file/fs commands are exposed.
- **IPC/UI:** typed Tauri commands `list_session_library`, `rename_session`,
  `delete_session`, `get_session_storage_usage`, `search_session_data`,
  `export_session_archive`, `import_session_archive`; `/sessions` renders a
  compact summary strip, search/status/paginated session table with
  name/application/device/platform/start/duration/log/request/estimated size/
  status and Open/Rename/Export/Delete actions, confirmation dialogs and
  read-only/deletion caveats. Opening a historical session sets an explicit
  historical active-selection flag so live reconnects under the same identity
  cannot replace it; all existing historical inspector layouts are reused and
  all remote/edit/action paths remain blocked by live-session+capability checks.
  Browser preview shows a clearly labeled fictional sessions fixture with
  mutating actions disabled.
- **Archives and dialogs:** `reactocrown.session.v1` (`schemaVersion 1`) covers
  sanitized session metadata and all captured inspector sections; export uses a
  bounded `BufWriter`/limit writer to a `0600` temp file then atomic rename;
  import checks regular `.json` file and `max_import_bytes`, reads bounded
  bytes, strictly validates format/version/root fields/counts/ids, re-redacts
  with the current pairing credential and imports into a fresh historical
  `imported` session (duplicate original ids become `<stem>-copy<n>`); partial
  failure cleans up the new session. Native open/save dialogs run only in Rust
  through `tauri-plugin-dialog`; no dialog/fs capability is granted to the
  webview.
- **Search and palette:** Logs and Network search use FTS5 trigram indexed
  matching for 3+ character terms with escaped `LIKE` fallback for shorter
  terms; `search_session_data` returns bounded metadata-only log previews and
  network URLs for the current session. The command palette adds separate
  **Sessions**, **Logs** and **Network Requests** result groups (desktop only),
  opening exact sessions/rows through existing target stores while Logs and
  Network Requests remain separate primary routes with no unified timeline.
  See [sessions.md](sessions.md).
- **Still later sprint scope:** Settings/privacy/LAN controls and skill/config
  persistence are Sprint 12; full QA, packaging and release benchmarks are
  Sprint 13.
