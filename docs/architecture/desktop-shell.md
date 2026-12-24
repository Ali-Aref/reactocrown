# Desktop shell architecture (through Sprint 05)

## Runtime shape

```text
Tauri window (native OS WebView)
  └── React 19 + TypeScript + Vite UI
        ├── Zustand stores: preferences, route, toasts, connection state
        ├── TanStack Query (bounded caches) + TanStack Virtual log list
        ├── Radix primitives + local shadcn-style components
        └── Tauri commands + Channel<LiveUpdate>
              ├── load_preferences / save_preferences
              ├── get_server_status / start_server / stop_server /
              │   rotate_pairing_token / disconnect_device / rename_device /
              │   subscribe_live / get_session_overview
              └── list_log_sessions / query_logs / get_log_detail /
                  clear_session_logs / export_session_logs / get_storage_health
                    └── Rust backend (Tauri v2) + ServerManager
                          ├── crates/core: pairing, sessions, normalized capture
                          ├── crates/storage: dedicated SQLite WAL worker thread
                          ├── crates/server: Tokio/Axum WebSocket loopback :9090
                          ├── crates/protocol: v1 wire types/validation
                          ├── reactocrown.sqlite3 + exports/ in app-data dir
                          └── preferences.json in the OS app-data directory

Expo dev-build playground (Android, development only)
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
  (status snapshot, up to 200 preview logs, loss counters) — never full history
  or credentials in localStorage. No path or raw file access is exposed to the
  webview.
- **Web preview**: when running through plain Vite (not Tauri), the same schema
  is validated in TypeScript and persisted to `localStorage`. The Tauri file
  remains authoritative in the desktop app. A localStorage mirror is also kept
  for instant no-flash theme paint on the next launch.

## Preferences schema (`schemaVersion: 1`)

| Field               | Type                      | Default   | Normalization            |
| ------------------- | ------------------------- | --------- | ------------------------ |
| `schemaVersion`     | `1`                       | `1`       | Future versions rejected |
| `theme`             | `dark \| light \| system` | `dark`    | Invalid → `dark`         |
| `sidebarCollapsed`  | boolean                   | `false`   | Invalid → `false`        |
| `inspectorPosition` | `right \| bottom`         | `right`   | Invalid → `right`        |
| `inspectorWidth`    | integer px                | `380`     | Clamped 320–760          |
| `inspectorHeight`   | integer px                | `300`     | Clamped 200–560          |
| `port`              | integer                   | `9090`    | 1024–65535 else `9090`   |
| `workspace`         | `welcome \| demo`         | `welcome` | Invalid → `welcome`      |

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
  by the custom title bar. No filesystem, shell, HTTP, opener, dialog or
  process plugins are installed.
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
  `#/welcome`, `#/settings`, planned routes render clear upcoming states).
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
- Still later sprint scope: state/storage/queries/navigation/commands
  inspectors (06–10), full Sessions library/import/rename (11), settings/
  privacy/LAN controls (12), packaging/benchmarks (13).

## Sprint 04 network capture boundaries

- `@reactocrown/core` adds opt-in reversible `fetch`/`XMLHttpRequest`
  instrumentation (`networkCapture`) under a shared `globalThis` symbol hook,
  preserving original promises/responses/errors/aborts/XHR behavior. Fetch
  implementations built on XHR are not double-captured; Axios works through the
  XHR adapter. Metadata + sanitized headers are default; bodies are explicit
  opt-in, redacted, bounded and skipped/flagged for streams/large/unsupported
  payloads. Hook installs on connect and is restored on disconnect/terminal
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
- Tauri exposes `query_network`, `get_network_request_detail`,
  `clear_session_network`, `export_session_network`, `export_network_request`
  and `set_network_preservation`; `LiveUpdate` adds a bounded-coalesced
  `{kind:"network", events}` trigger. Preferences add `preserveNetworkRequests`
  (default true); off rejects newly received network events without deleting
  existing rows.
- Frontend Network Requests (`features/network/`) stays a separate primary
  route: summary strip, filters/search, live pause/resume catch-up from SQLite,
  confirmed clear, persisted preserve switch, column resize/visibility menu,
  virtualized sortable table with 5,000-row cap, lazy detail tabs, sanitized
  cURL/request/session exports and honest empty/error/demo/history states.
- `tools/fixture-api/server.mjs` (`pnpm dev:fixtures`) provides deterministic
  loopback `127.0.0.1:7070` endpoints and fictional data for manual/playground
  testing. The playground adds an explicit body-capture opt-in toggle and a
  Network lab using real fetch/XHR/Axios requests.
- Still later sprint scope: multi-device switching/Overview, state/storage/
  queries/navigation/commands, full Sessions library/import, settings/privacy/
  LAN controls and packaging/benchmarks.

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
