# ReactoCrown

**Take control of your runtime.**

ReactoCrown is an independent, local-first desktop debugger for React Native and
Expo. This repository is at **Sprint 06 — Zustand State inspector and
first-party extension lifecycle** of the approved MVP plan. It keeps the
Sprint 02 loopback WebSocket server, canonical protocol v1, TypeScript
core/React Native SDK and Expo playground, Sprint 03 SQLite log
storage/Logs inspector, Sprint 04 Network Requests inspector and Sprint 05
multi-device switching/real Overview, and adds:

- the typed first-party extension lifecycle in `@reactocrown/core` (registration,
  capabilities, start/stop/teardown, event publication and allowlisted actions);
- the independent `@reactocrown/zustand` package (peer dependency
  `zustand >=4.5 <6`) that registers named stores, publishes redacted bounded
  snapshots/coalesced diffs with revisions, handles resync and explicit
  allowlisted primitive edits, and unsubscribes on teardown;
- additive protocol v1 state events (`state.snapshot`, `state.update`) and
  correlated control messages (`control.state_edit`,
  `control.state_edit_result`, `control.state_resync`);
- SQLite migration 4 storing the current snapshot plus bounded change history,
  with revision-gap detection/resync and second-pass redaction;
- typed Tauri commands and the complete **State** inspector (searchable store
  list, lazy typed tree, previous/current diffs, resync, confirmation-gated
  allowlisted edits and honest demo/history/unsupported/error states);
- real playground Zustand stores and State lab controls.

Sprint 06 does **not** include storage/query/navigation/command inspectors
(07–10), a full Sessions library/import (Sprint 11) or configurable
settings/privacy/LAN controls (Sprint 12). State, logs and network data persist
locally only; there is no Reactotron dependency, protocol or compatibility
layer, no Redux adapter, no request replay and no unified timeline.

## Quick start

Prerequisites are documented in [`docs/prerequisites.md`](docs/prerequisites.md).
The Android development build also needs JDK 21 and Android SDK platform/build
tools with `adb`.

### 1. Start the desktop app

```bash
pnpm install
pnpm dev:desktop
```

`pnpm dev:desktop` starts Vite on `127.0.0.1:1420` and opens the native
ReactoCrown window through Tauri. The embedded server starts automatically on
the saved port (default `9090`, `127.0.0.1` only). The window shows the real
server status, the generated development pairing credential (masked until
revealed/copied) and live connection states. There is no Electron, browser tab
or Node.js sidecar for the shipped app.

Browser-only preview: `pnpm dev:web` renders the same UI at
`http://127.0.0.1:1420`, but it cannot bind the loopback server; it says so
explicitly and never fabricates a pairing credential.

### 2. Build/install the Expo development build (first time)

A physical Android device (USB debugging enabled) or an Android emulator must
be connected:

```bash
adb devices
pnpm playground:android
```

This runs `expo run:android` in `apps/playground`, generating the native
project locally (ignored by Git) and installing the development client for
`dev.reactocrown.playground` (Expo SDK 58, React Native 0.88, Expo Dev Client).

For later launches, only Metro is needed:

```bash
pnpm dev:playground
```

Metro listens on port `8081`. Forward both the Metro port and the ReactoCrown
server port to the device/emulator:

```bash
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
```

### 3. Pair and send the first live log

1. Open the installed **ReactoCrown Playground** app on the device/emulator
   and point the Expo dev client at the Metro server if it asks (the
   `pnpm playground:android` flow normally opens it automatically).
2. In ReactoCrown desktop's **Connection setup**, reveal/copy the development
   pairing credential. It is generated per server run, expires after 30
   minutes, and is never put in a URL, log or export.
3. In the playground, keep the server URL `ws://127.0.0.1:9090` (or the port
   you configured), paste the credential and press **Connect**. The
   playground's status card shows the negotiated session and server version.
4. Press **Send sample log** (or use the **Log lab** buttons for every level,
   nested/circular values, an error stack, a long message, console interception
   and a controlled 1,000/10,000-log burst). ReactoCrown shows the authenticated
   device identity and the real log in the **Connection status** card and the
   **Logs** inspector. Logs are sanitized, persisted in SQLite and survive
   desktop restarts; the **Logs** session selector can reopen the latest stored
   session or the clearly labeled fictional demo fixture.
5. For **Network Requests**, start the local fixture API in another terminal
   (`pnpm dev:fixtures`, loopback port `7070`) and forward it to the device
   (`adb reverse tcp:7070 tcp:7070`). In the playground decide before connecting
   whether to enable **Capture request / response bodies** (off by default:
   metadata and sanitized headers only), press **Connect**, then use the
   **Network lab · Sprint 04** buttons (GET 200, POST 201, 404, 500, delayed,
   cancel/timeout, large, streaming, secrets + body, XHR 200, Axios 200).
   Captured requests appear in the separate **Network Requests** inspector and
   persist in SQLite; disconnect restores global fetch/XMLHttpRequest.

If you save a different port in ReactoCrown, the embedded server restarts on
that port; update the playground URL and `adb reverse` commands to match
(both are shown with the current port in the UI).

### 4. Multi-device switching and Overview

- In the playground, choose **Instance A** or **Instance B** before pressing
  Connect (stable synthetic IDs `playground-instance-a` / `-b`). Use a second
  device/build for a second instance, or connect deterministic synthetic
  clients on the same machine:

  ```bash
  pnpm dev:clients -- --token <pairing credential> --clients 2
  # 10-client smoke check (sends events and exits):
  pnpm dev:clients -- --token <pairing credential> --clients 10 --logs 2 --network 2 --hold-ms 0
  ```

- Open **Overview**: metrics, application information, request activity,
  severity and HTTP status charts, recent errors and recent failed requests are
  derived from the selected session's local SQLite data (the demo fixture is
  clearly labeled and derived only from fictional fixture arrays).
- Use the sidebar device selector / **Devices & connection** dialog (or
  `Ctrl/Cmd + K` → devices) to switch active device context, set a local alias,
  inspect connection details/capabilities, disconnect one client or regenerate
  the pairing credential (revoking future connections while other connected
  clients stay connected until disconnected).
- Switching devices quickly resets per-route context and cancels/removes old
  session query cache entries so stale responses cannot render under the new
  device. Clicking a recent error or failed request opens the correct stored
  session and selected row in Logs or Network Requests.

### 5. Zustand State inspector (Sprint 06)

1. In the playground press **Connect** (the state extension is registered
   before connecting, so the device reports `logs, network, state`). Open
   **State** in ReactoCrown.
2. Select **Cart Store** (read-only by default) or **Profile Store** (only
   `profile.displayName` is allowlisted). Expand nested objects, use
   **Search state properties**, inspect previous/current diffs for changed
   paths, and use **Copy state** / copy path / copy value.
3. Use the playground **State lab · Sprint 06** buttons: update a nested item,
   cycle the checkout step, burst 25 rapid updates (coalesced into one
   revision), rotate fake secrets (masked before transmission), update the
   profile name and toggle a flag. Historical sessions show **History** and are
   read-only; refresh refetches local metadata.
4. In a live session select `profile.displayName`, choose **Edit value**, enter
   a new value (blank or `blocked-by-validator` is rejected by the store
   validator), confirm the dialog, and verify the real playground store updates
   and the State inspector refreshes. Disallowed paths, sensitive paths, wrong
   types and edits on Cart Store are rejected without changing the app. Demo
   fixtures are clearly labeled, fictional and read-only.

## What works in Sprint 06

- **Zustand State inspector and first-party extension lifecycle** (`packages/core`,
  `packages/zustand`, `packages/protocol`, `crates/{protocol,core,storage,server}`,
  `apps/desktop/src-tauri/src/server_manager.rs`, `apps/desktop/src/features/state/`,
  `apps/playground/src/stores.ts`, `docs/architecture/state-inspector.md`):
  typed extension registration/validation/teardown/actions, `@reactocrown/zustand`
  bounded redacted snapshots + coalesced path diffs + replacement fallback +
  revision tracking/resync + explicit allowlist/type/validator edits, additive
  protocol state events/control messages with shared fixtures, SQLite migration
  4 (`state_stores`, bounded `state_changes`, gap detection, retention cascade,
  second-pass sensitive key/path/secret redaction), correlated 5 s edit actions
  with no auto-retry, live count-only state triggers, complete State page
  (store search, lazy typed tree, property search, expand/collapse, change
  highlight, copy state/path/value, resizable detail inspector with diffs,
  auto-resync, confirmation edit dialog, error/empty/unsupported/history/demo
  states), playground Cart/Profile stores + State lab, and automated tests.
- **Multi-device lifecycle and Overview** (`crates/core`, `crates/storage`
  migration 3, `apps/desktop/src-tauri/src/server_manager.rs`,
  `apps/desktop/src/features/devices/`, `features/overview/`,
  `docs/architecture/devices-overview.md`): bounded stable `identityKey`
  derivation, new session per reconnect with read-only history, connecting/
  reconnecting identity indicator, 16-connection cap, per-device isolated
  disconnect, local aliases persisted in `device_aliases` and joined into
  session summaries, capabilities/device ID/runtime version in summaries.
  Typed `rename_device` / `get_session_overview` commands expose only bounded
  shapes. Device dialog supports switching, alias rename, disconnect,
  credential revocation, connection details and capability availability.
  Overview shows real logs/errors/warnings/network/failed/pending/duration/
  connected metrics, 30×1-minute activity buckets, severity/status charts,
  recent errors/failed requests with deep links to Logs/Network, and
  `Not reported` for missing metadata. Active-device selection resets route
  state and releases stale session query caches.
- **Multi-client tooling**: `pnpm dev:clients` synthetic protocol client script
  (distinct names/session IDs/logs/requests for 1–10 loopback clients),
  playground Instance A/B profiles, and core/server 10-client isolation tests.
- **Protocol v1** (`schemas/v1/`, `docs/architecture/protocol.md`,
  `@reactocrown/protocol`, `crates/protocol`): canonical JSON Schema files,
  shared valid/invalid fixtures, strict envelope/payload validation, length,
  depth, event, batch and frame bounds and matching error codes in TypeScript
  and Rust.
- **Loopback server** (`crates/server`, `crates/core`): Tokio/Axum WebSocket
  server on `127.0.0.1` (default `9090`, `/ws` and `/` aliases), pairing
  credential in `control.hello` with constant-time comparison and 30 minute
  expiry, 8-failure/10 s handshake rate limit, handshake timeout, 16-connection
  cap, 256 KiB frame cap, bounded batches/queues, heartbeat, duplicate
  detection, per-connection message rate limit, per-device disconnect and
  graceful shutdown. Structured port-in-use errors are surfaced to the UI with
  a free-port suggestion.
- **Core SDK** (`packages/core`, `@reactocrown/core`): transport abstraction
  over the standard WebSocket API, lifecycle, handshake negotiation, bounded
  offline queue with expiry/overflow accounting, batching, heartbeat,
  exponential-backoff reconnect with jitter, extension foundations
  (`use(extension)`), safe bounded serialization and pre-queue redaction.
  Disabled mode (`enabled: false` or `__DEV__ === false`) is fully inert: no
  socket, timers, queueing, console hook, network wrapper or extension starts.
  Opt-in `consoleCapture` provides reversible `console.*` interception with a
  shared Fast-Refresh-safe hook, recursion guard and preserved original
  behavior. Opt-in `networkCapture` wraps global `fetch` and
  `XMLHttpRequest.prototype` reversibly (shared hook, fetch-over-XHR dedupe,
  preserved promises/responses/errors/aborts, bounded cloned-response reading),
  capturing metadata + sanitized headers by default and opt-in bounded/redacted
  bodies; Axios is verified through its XHR adapter.
- **React Native/Expo SDK** (`packages/react-native`,
  `@reactocrown/react-native`): React Native metadata defaults plus the same
  explicit `info/log` API, with `react-native` as a peer dependency. No native
  module is required for the core SDK.
- **Expo playground** (`apps/playground`): real Expo SDK 58 development build
  with an entry guard (`__DEV__`), in-memory pairing credential input, server
  URL, connect/disconnect status, explicit body-capture opt-in toggle, device
  identity, redacted sample log, Log lab for every log level, nested/circular
  objects, error stacks, long messages, console capture and controlled
  1,000/10,000-log bursts, plus a Network lab using real fetch, XHR and Axios
  against the local fixture API (success, errors, delayed, cancel/timeout,
  large, streaming, synthetic secrets).
- **SQLite storage** (`crates/storage`): dedicated worker thread with bounded
  command channel, WAL journal, versioned migrations (v1 logs, v2 network
  metadata/detail tables, v3 local device aliases; existing databases upgrade
  in place), indexed
  session-scoped keyset cursor pagination, metadata separate from detail
  payloads, batched transactions, per-session/global/age retention (logs
  100,000/session, 200,000 total, 14 days; network 50,000/session, 100,000
  total, 14 days), second-pass redaction, explicit truncation flags, storage
  health/queue-drop accounting and sanitized `reactocrown.logs.v1` /
  `reactocrown.network.v1` / `reactocrown.network-request.v1` exports under
  `app-data/exports/` (mode `0600`). Network completions correlate by
  session+request ID, tolerate out-of-order starts and duplicate terminals, and
  mark unfinished requests interrupted on disconnect/reopen.
- **Network Requests inspector** (`apps/desktop/src/features/network/`):
  separate primary route from Logs. Figma-derived header with live/paused/
  history/demo badges, session selector and sanitized session export;
  collapsible summary (total/failed/pending/avg/transferred + "N new" jump);
  search, method/status/type filters, Pause/Resume live view (capture
  continues), Clear with confirmation, Preserve switch (persisted preference;
  off stops saving new live requests without deleting existing rows),
  column visibility menu; virtualized sortable/resizable request table with
  metadata-only pages, load-more and 5,000-row window cap; lazy detail tabs
  (Overview, Headers with redacted indicators, Payload, Response JSON/raw and
  omissions/truncation, Timing with reported-only phases), Copy URL, sanitized
  Copy cURL, sanitized export of session or selected request; dock
  right/bottom resizable inspector and honest empty/error/connected-empty/
  demo/historical states.
- **Local fixture HTTP API** (`tools/fixture-api/server.mjs`,
  `pnpm dev:fixtures`): deterministic loopback `127.0.0.1:7070` endpoints for
  200/201/404/500, delayed, timeout/cancel, oversized JSON, streaming,
  no-content 304 and synthetic cookie cases; fictional data only, logs only
  method/path/status/duration.
- **Logs inspector** (`apps/desktop/src/features/logs/`): Figma-derived header,
  session selector, toolbar, level pills with counts, source filter, search,
  Pause/Resume live view (capture continues while paused), auto-scroll toggle
  with unseen-log indicator, word wrap, timestamp display modes (clock,
  date+time, elapsed), adjacency-based repeated-message grouping (`×N`),
  virtualized rows (TanStack Virtual), metadata-only pages with a 12,000-row
  window cap, lazy detail fetch (TanStack Query, 60 s cache), structured JSON
  viewer, stack trace, copy message/stack/JSON, confirmed scoped Clear,
  sanitized Export, dock right/bottom resizable inspector and honest
  loading/error/empty/no-results/connected-empty/history/demo states.
- **Desktop integration** (`apps/desktop/src-tauri/src/server_manager.rs`,
  `apps/desktop/src/features/connection/`): embedded server startup on the
  saved port, typed Tauri commands (`get_server_status`, `start_server`,
  `stop_server`, `rotate_pairing_token`, `disconnect_device`, `rename_device`,
  `get_session_overview`, `subscribe_live`, `get_storage_health`,
  `list_log_sessions`, `query_logs`,
  `get_log_detail`, `clear_session_logs`, `export_session_logs`,
  `query_network`, `get_network_request_detail`, `clear_session_network`,
  `export_session_network`, `export_network_request`,
  `set_network_preservation`) and a bounded channel for status/live triggers. Connection setup still shows real
  waiting/connecting/connected/failed/port-in-use states, pairing card/dialog,
  device identity and stop/start/rotate controls. Sidebar, title bar and status
  bar reflect the real server/device/storage state.
- **Tests**: cross-language protocol fixtures including network lifecycle
  events, Rust server/security tests including 10 concurrent isolated clients,
  storage migration v1/v2→v3, alias persistence, cursor/scoping/retention/
  redaction/export/10k-log/network correlation and Overview aggregate tests,
  core persistence + preservation + reconnect identity tests, SDK unit tests
  (disabled mode, redaction, queue overflow/expiry, reconnect, duplicate
  connect/teardown, heartbeat, console + fetch/XHR/Axios network lifecycle,
  fetch-over-XHR dedupe), real TS SDK → Rust server loopback integration tests
  (logs, reconnect, network lifecycle batch), Tauri manager/storage
  compile/clippy checks, Logs + Network + Overview storage/demo/device-switch/
  deep-link UI tests and existing Sprint 01–04 regression tests.
- **Security posture**: loopback-only bind, no LAN mode, minimal Tauri
  capabilities/CSP unchanged (no filesystem/shell/HTTP/opener permissions),
  credential kept in memory only, no telemetry or accounts, bounded data paths,
  sanitized bounded SQLite persistence and synthetic playground data only.

## Commands

| Command                         | Status    | Purpose                                                                       |
| ------------------------------- | --------- | ----------------------------------------------------------------------------- |
| `pnpm install`                  | Available | Install workspace dependencies from the lockfile                              |
| `pnpm dev:desktop`              | Available | Run Vite + native Tauri desktop window (auto-starts server)                   |
| `pnpm dev:web`                  | Available | Browser preview of the UI (no server binding; explicit notice)                |
| `pnpm playground:android`       | Available | Generate/build/install the Expo Android dev build                             |
| `pnpm dev:playground`           | Available | Start Metro with `--dev-client` for later playground launches                 |
| `pnpm check`                    | Available | Prettier, rustfmt, ESLint, TypeScript and Clippy checks                       |
| `pnpm test`                     | Available | Desktop UI tests + SDK package tests + Rust workspace tests                   |
| `pnpm test:ui`                  | Available | Desktop Vitest tests                                                          |
| `pnpm test:sdk`                 | Available | Protocol/core/React Native package tests, including shared fixtures           |
| `pnpm test:contracts`           | Available | Cross-language protocol fixtures in TS and Rust                               |
| `pnpm test:integration`         | Available | Build the dev-server harness and run real TS SDK ↔ Rust WebSocket integration |
| `pnpm rust:test` / `rust:check` | Available | Cargo tests / fmt + clippy                                                    |
| `pnpm build:web`                | Available | Type-check and build the desktop frontend bundle                              |
| `pnpm build:desktop`            | Available | Tauri release build (no-bundle binary verified; installers not re-verified)   |
| `pnpm dev:fixtures`             | Available | Deterministic local fixture HTTP API on `127.0.0.1:7070` (fictional data)     |
| `pnpm dev:clients`              | Available | Synthetic 1–10 protocol clients for multi-device/Overview testing             |
| `pnpm bench` / `pnpm build:sdk` | Sprint 13 | Benchmarks and npm package builds — not created yet                           |

SQLite is compiled inside `crates/storage` via `rusqlite`'s bundled SQLite, so
no system SQLite development package is required beyond a working C compiler
for Rust builds.

## Keyboard shortcuts

| Shortcut           | Action                                                             |
| ------------------ | ------------------------------------------------------------------ |
| `Ctrl/Cmd + K`     | Open or close the command palette                                  |
| `Ctrl/Cmd + F`     | Focus Logs or Network search; open command palette elsewhere       |
| `Ctrl/Cmd + 1/2/3` | Navigate to Overview / Logs / Network Requests                     |
| `Ctrl/Cmd + B`     | Collapse or expand the sidebar                                     |
| `Escape`           | Close the detail inspector (or open dialog/select)                 |
| Arrow keys         | Move through palette results or resize a focused inspector divider |

## Workspace layout

```text
apps/
  desktop/                 React + TypeScript frontend, Tauri v2 Rust backend
    src/app/               routing, providers, preferences store, toasts
    src/components/        shared UI primitives and approved shell pieces
    src/features/          shell, welcome/connection setup, overview, logs, network, state, devices, settings, …
    src-tauri/             Tauri backend, preferences and embedded server manager
  playground/              Real Expo SDK 58 development-build test app
crates/
  protocol/                Rust wire types, validators, fixture contract tests
  core/                    Sessions, pairing, event normalization, storage enqueue, bounded preview
  storage/                 SQLite worker, migrations, sanitized log persistence, cursor queries, export
  server/                  Tokio/Axum loopback WebSocket server + test harness
packages/
  protocol/                @reactocrown/protocol (canonical TS types/validators)
  core/                    @reactocrown/core (framework-independent SDK, extension lifecycle, opt-in console hook)
  react-native/            @reactocrown/react-native (RN/Expo SDK)
  zustand/                 @reactocrown/zustand (first-party Zustand state inspection extension)
schemas/
  v1/                      Canonical JSON Schema files (wire-contract source of truth)
  fixtures/                Shared valid/invalid client/server message fixtures
tools/
  fixture-api/             Deterministic loopback HTTP fixture API (Sprint 04)
  synthetic-clients/       Deterministic 1–10 protocol client simulator (Sprint 05)
tests/integration/         Real TS SDK ↔ Rust server harness integration tests
docs/
  architecture/            protocol.md, log-storage.md, network-capture.md, devices-overview.md, state-inspector.md, desktop-shell.md
  plans/                   MVP project plan and Figma design brief
  prerequisites.md         Linux, Windows, macOS and Android dev-build setup
  sprints/                 Sprint completion reports
  screenshots/             Visual QA captures (sprint-01 through sprint-05)
```

## Design source of truth

Sprint 01–04 Figma frames were inspected through the Figwright plugin in their
sprints and are recorded in [`docs/sprints/sprint-04.md`](docs/sprints/sprint-04.md),
[`docs/sprints/sprint-03.md`](docs/sprints/sprint-03.md),
[`docs/sprints/sprint-02.md`](docs/sprints/sprint-02.md) and
[`docs/sprints/sprint-01.md`](docs/sprints/sprint-01.md). In the Sprint 05
environment no Figma plugin/MCP connection was available, so Sprint 05 could
not read the Figma device-management/Overview frames directly; the
implementation follows the approved design brief sections 7–8 and the existing
Figma-derived token/component system, and visual acceptance is marked pending
in [`docs/sprints/sprint-05.md`](docs/sprints/sprint-05.md). In Sprint 06 no
Figma connection/exports were available either; the State Inspector was built
from the approved design brief section 11 and the existing token/component
system, with visual acceptance marked blocked in
[`docs/sprints/sprint-06.md`](docs/sprints/sprint-06.md). No redesign was
invented beyond those documented states.

## Privacy and security posture

- The server binds `127.0.0.1` only. There is no LAN or insecure fallback.
- Every handshake must present the per-run, expiring development pairing
  credential in the first frame. Credentials never appear in URLs, logs,
  exports or preferences files.
- Redaction (configured headers, fields, query parameters and literal secrets
  including the pairing credential) happens in the SDK before events enter the
  bounded queue. This is documented as best-effort, not a guarantee to catch
  every secret.
- captured logs and network metadata/details are redacted in the SDK before
  queueing (body capture opt-in, bounded, sensitive headers masked) and again in
  the storage engine before SQLite persistence/export; pairing credentials are
  removed as literal secrets. Response body observation uses bounded clones and
  never consumes the app stream; unsupported/streaming/large bodies are skipped
  or flagged. Bounded retention defaults and export caps prevent unbounded
  growth, and the UI exposes storage errors, dropped writes, SDK queue drops,
  coalesced preview updates, redaction, omission and truncation indicators
  instead of hiding them.
- State inspection is opt-in via the `state` capability and redacts sensitive
  keys/paths and literal secrets before state events enter the SDK queue and
  again in storage; snapshots/diffs/history are bounded (24 KiB SDK snapshot,
  48 KiB storage snapshot, 8 KiB values, 50 changes/update, 200 history rows/
  store, 64 stores/session) and require explicit `editable` + allowlist
  configuration for edits. Edits are live-session-only, primitive strict-type
  values, validated again in the manager/adapter with 5 s timeout and explicit
  confirmation; historical/demo data is read-only, and no raw SQL, generic
  state-edit property command or arbitrary code execution is exposed.
- The SQLite database and exports live inside the OS app-data directory, are
  restricted to `0600` on Unix, are never exposed as raw SQL/file commands to
  the webview, and the demo fixture remains fictional, clearly labeled and
  excluded from export/clear.
- Release builds of the SDK are inert: disabled mode creates no sockets,
  timers, queue entries or extensions.
- Tauri capabilities still grant only core window controls/events needed by the
  custom title bar; there are no filesystem, shell, HTTP or opener permissions.
- No telemetry, analytics, accounts, cloud sync or updates checks are present.

## License

ReactoCrown is licensed under the [MIT License](LICENSE).
