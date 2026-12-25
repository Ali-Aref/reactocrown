# ReactoCrown

**Take control of your runtime.**

ReactoCrown is an independent, local-first desktop debugger for React Native and
Expo. This repository is at **Sprint 13 — Quality, performance and release
candidates** of the approved MVP plan, preserving Sprints 01–12:
loopback WebSocket server, canonical protocol v1, TypeScript core/React Native
SDK and Expo playground, SQLite persistence, Logs, Network Requests, State,
Storage, Queries, Navigation, Commands, multi-device switching, Overview and the
Sessions library/archives. Sprint 12 adds:

- typed/versioned preferences (`schemaVersion: 2`, with safe v1 migration) for
  theme, density, font size, locked teal accent, layout, startup workspace,
  server auto-start, reopening the last stored session, pairing lifetime,
  capture/retention limits, custom privacy rules, shortcuts and SDK policy;
- real runtime application of settings: engine `StorageConfig` updates with
  immediate retention/quota/pruning, engine-side custom redaction and excluded
  endpoint filtering before SQLite/export, SDK capture policy broadcast, and
  pairing TTL updates;
- additive protocol v1 `control.capture_policy` message (schemas, shared
  fixtures, Rust/TS validators, server broadcast on connect/settings change)
  that only narrows SDK capture or adds redaction — client-side limits always
  win over remote widening requests — plus SDK handling for message/payload
  limits, queue bounds, redaction, excluded endpoints and forced body-capture
  disable;
- pairing credential lifetime control (5–120 minutes), in-memory device
  authorization revocation/restore that disconnects a device and rejects its
  handshakes until reauthorized, loopback-only LAN-unavailable copy, and
  confirmed local captured-data deletion;
- complete Settings UI with General, Appearance, Connection, Capture &
  performance, Privacy & security, Keyboard shortcuts and About/licenses
  categories; density/font-size/shortcut/layout/theme preferences persist and
  apply live; Figma visual acceptance remains blocked because Figma access was
  unavailable;
- production-disabled SDK verification covering sockets, timers, console/fetch
  globals, queueing and extension startup, plus expanded license/data-policy
  documentation.

Sprint 13 adds:

- repeatable release-build benchmarks (`pnpm bench`, `tools/benchmarks/run.mjs`):
  SQLite 100k-event ingest/search/reopen, 10-client loopback ingest at
  1,000 events/s for 60 s, and SDK disabled-vs-enabled logging overhead; raw
  results in `docs/benchmarks/sprint-13.json` and report in
  `docs/benchmarks/sprint-13.md`;
- `pnpm build:sdk` (`tools/sdk/build-packages.mjs`): TypeScript declaration
  emit + ESM bundling for all eight first-party packages, exact dependency
  rewriting, local tarballs under `dist/sdk-packages/`, checksums, and an
  independent offline smoke/type-check project proving installation without
  workspace aliases;
- packaging/distribution configuration and release documentation
  (`docs/release.md`, `docs/sdk/integration.md`), updated CI workflow (SDK
  tarball smoke, production Android Metro export, benchmark regression smoke),
  Tauri bundle metadata with updater artifacts disabled, and a Sprint 13 Figma
  fidelity/QA report (`docs/figma-fidelity.md`);
- full regression verification across UI, SDK, protocol contracts, integration,
  Rust crates, production web build and production Android Metro export.

Sprint 13 keeps LAN mode unavailable rather than offering an insecure fallback,
requires ADB reverse for physical devices, and preserves the local-first
security posture: no telemetry, accounts, cloud sync, Reactotron
dependency/protocol/compatibility layer, Redux adapter, SecureStore reading,
request/mutation replay, remote navigation/command execution from history,
unified timeline or generic remote execution channel. Native Linux package
installation and native Windows/macOS/iOS runs were not possible in this
environment and are documented as owner verification items.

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

### 4. TanStack Query inspector (Sprint 08)

1. Start the fixture API (`pnpm dev:fixtures`) and forward port `7070` for a
   USB/emulator device (`adb reverse tcp:7070 tcp:7070`).
2. Rebuild/launch the playground dev client if native dependencies changed;
   in the **Query lab · Sprint 08** card press **Successful query**, **Slow
   query**, **Failed query**, **Stale query**, **Inactive query**, **Create
   mutation** and **Failed mutation** (connection required). Sensitive
   synthetic keys/values are masked before leaving the app.
3. Open **Queries** in ReactoCrown: browse Queries/Mutations tabs, search,
   filter by status/state, inspect rows for fresh/stale/fetching/error/inactive
   states and observer counts, and select a row to lazily fetch its bounded
   cache detail (or **Refresh** to request a fresh snapshot).
4. Query cache actions are disabled by default. Disconnect, enable **Enable
   test query cache actions (next connect)** in the playground, reconnect, and
   exercise **Refetch**, **Invalidate**, **Reset** and **Remove from cache**;
   Reset/Remove require confirmation and failures stay visible without retry.
   Historical sessions remain read-only and never fetch live detail.

### 5. Multi-device switching and Overview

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

### 6. Zustand State inspector (Sprint 06)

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

### 7. MMKV and AsyncStorage Storage inspector (Sprint 07)

1. Rebuild/install the playground development client after the native storage
   dependencies were added (`pnpm playground:android`, or `pnpm dev:playground`
   if your existing dev client already contains `react-native-mmkv`,
   `react-native-nitro-modules` and `@react-native-async-storage/async-storage`
   through a fresh prebuild). The playground **Storage lab · Sprint 07** card
   can populate synthetic keys in both providers; pressing **Connect** also
   seeds them before registering the storage extension.
2. Leave **Enable test storage mutations (next connect)** off first. Connect
   and open **Storage** in ReactoCrown. Inspect **Playground MMKV** and
   **AsyncStorage (default)**: readable/writable data types, captured/total
   key counts, search, Prev/Next paging, value previews, types, sizes and
   masked/truncated/unsupported flags. Select a key to lazily fetch its full
   value and use Raw/JSON views plus copy key/value. Sensitive keys such as
   `playground.apiToken` and `@playground/password` show `[redacted]` only;
   large values and binary buffers show explicit truncation/buffer notes.
3. Use **Populate storage**, **Update app values**, **Rotate fake secrets** and
   **Add extra key** in the playground to change real stored values, then
   refresh/inspect in ReactoCrown. Values are loaded only for the visible key
   page and the selected key; no full-store values are pushed or loaded.
4. Disconnect and reconnect with the mutation toggle **on**. Only the MMKV
   provider enables allowlisted mutations (`playground.note`,
   `playground.retryCount`, `playground.darkMode`, `playground.extra`) with
   add/edit/delete/clear allowed; AsyncStorage and other keys remain
   read-only. Exercise **Add key**, **Edit value**, **Delete key** and
   **Clear provider** confirmations (synthetic keys only), verify cancel does
   nothing, adapter/validation rejections stay visible in the dialog, and
   successful results toast, refresh the table/detail and change the real
   playground storage.
5. Switch devices or open a historical session: storage metadata and any
   values previously fetched are read-only and labeled **History**; keys whose
   values were never fetched show an explicit not-captured state. Demo fixture
   sessions are fictional/read-only. Export writes a sanitized
   `reactocrown.storage.v1` JSON file under the app-data `exports/` directory
   with mode `0600`.

### 8. Navigation inspector (Sprint 09)

1. The playground now uses Expo Router (package entry `expo-router/entry`) with
   nested root Stack → bottom Tabs (Setup, Tasks, RN fixture) → Tasks Stack →
   dynamic `/tasks/[id]`. Native dependencies changed for Sprint 09 (Expo
   Router, safe-area-context, screens, linking, constants), so rebuild the
   development client once with `pnpm playground:android` before later
   `pnpm dev:playground` + `adb reverse` launches.
2. On the Setup tab keep the default **Navigation source (next connect)** set
   to Expo Router, paste the pairing credential and press **Connect**. Open the
   **Tasks** tab, open `/tasks/demo-42`, **Push another task route**, toggle
   the `filter` param, **Replace with other task id**, switch bottom tabs and
   use the stack back control or **Go back**. Open **Navigation** in
   ReactoCrown: the route tree shows root Stack → `(tabs)` → Tabs → Tasks →
   Stack → `index` / `task/[id]` with Current/Previous/Active/stack/tab
   indicators, search, expand/collapse and truncation bounds.
3. Select `task/[id]` (or any route) to inspect node metadata, hierarchy,
   route IDs and redacted params. Synthetic `token`, `password`,
   `customerEmail` and `synthetic-navigation-secret` must show `[redacted]`;
   `id` and `filter` remain visible; paths keep `/tasks/42` without query
   strings. Open **Action history** for navigation-specific initial /
   route-change / observed-back entries with timestamps and stack depth, and
   use **Load older history** when more than 100 entries were captured. No
   navigation action is executed remotely and history is not a cross-feature
   timeline.
4. To verify React Navigation support, disconnect, set **Navigation source
   (next connect)** to the RN fixture, reconnect, open the **RN fixture** tab
   and use **Push fixture detail (params)**, **Go back**, and switch fixture
   bottom tabs. Select **Navigation** in ReactoCrown: provider is
   `react-navigation`, hierarchy/tabs/stack indices and redacted params come
   from the explicitly attached `NavigationContainerRef`. If no integration is
   registered or a session lacks the `navigation` capability, the inspector
   shows its missing-integration state; demo fixture data is fictional and
   read-only.

### 9. Custom Commands inspector (Sprint 10)

1. Start the desktop app (`pnpm dev:desktop`), the fixture API only if you
   want the Query/Network labs (`pnpm dev:fixtures`), and the playground
   (`pnpm playground:android` once if native deps changed, then
   `pnpm dev:playground` with `adb reverse tcp:8081 tcp:8081`,
   `adb reverse tcp:9090 tcp:9090`). Connect the playground with the pairing
   credential. The handshake now advertises `commands` and the Setup screen
   shows the **Custom commands lab · Sprint 10** card with three registered
   commands.
2. Open **Commands** in ReactoCrown. Confirm only the three explicitly
   registered commands appear: **Refresh demo config**, **Toggle fake
   development flag** and **Reset fictional state** — with description,
   parameter count, shortcut (`Ctrl+Shift+R` on Refresh) and Execute action.
   Open the demo fixture to compare the clearly labeled read-only fictional
   commands and history.
3. Select **Refresh demo config**, leave **Reason** blank and press Execute:
   the parameter error appears without calling the app. Enter a reason, choose
   `demo` or `fixtures`, execute, and verify the returned result appears with
   `apiToken` shown as `[redacted]`; the app sees the command and the execution
   appears in the **Execution history** tab. Copy the result with the
   copy action.
4. Select **Toggle fake development flag**, toggle Enabled and execute; check
   the returned result and the playground profile flag (also visible in the
   State inspector). Test a thrown/invalid command if you add one in the
   playground; errors must stay bounded and redacted.
5. Select **Reset fictional state** and press Execute: the destructive
   confirmation dialog appears. Press **Cancel** and confirm nothing executes;
   press Execute again, confirm **Run command**, and verify the synthetic
   playground store resets and the sanitized outcome is recorded. Historical
   or disconnected sessions must show disabled execution and read-only history;
   no command is retried automatically after timeout/disconnect (outcome shown
   as unknown).
6. Open a session without the `commands` capability or connect an app that
   registers no commands to verify the explicit missing-capability / no-
   registered-commands states. Inspect `docs/architecture/commands-inspector.md`
   and compare the UI against the approved Figma Custom Commands frames when
   available; Figma access was unavailable for this sprint.

### 10. Sessions library, archives and search (Sprint 11)

1. Start the desktop app (`pnpm dev:desktop`) and connect the playground as in
   earlier sections. Capture a few logs and fixture requests, ideally from two
   separate playground connections (or stop/restart the playground to create a
   reconnect session). Disconnect the playground.
2. Open **Sessions**. Confirm the summary strip shows session/log/request
   counts, SQLite database size and 14-day retention. Confirm each row shows
   name/generated label, application, device, platform, started time, duration,
   log/request counts, estimated size and a status badge (`Live`, `Historical`,
   `Interrupted` or `Imported`).
3. Rename a session using the pencil action (try preview and empty-name clear),
   search by name/app/device, filter by status, and page through if you have
   more than 20 sessions. Click **Open** on a historical session and confirm
   Logs/Network Requests/Overview/State/Storage/Queries/Navigation/Commands open
   with that session selected, showing read-only historical indicators and
   disabled remote actions/edits/refetch.
4. Export a session with the download action. Pick a `.json` path in the native
   save dialog. Confirm the toast reports log/request counts, byte size and path,
   and inspect the file: it is `reactocrown.session.v1` JSON with sanitized
   metadata/details and no pairing credential, device alias or other session's
   data. Import it again: confirm a duplicate import creates a copy session id,
   appears as **Imported** historical read-only, and preserves logs/requests
   and captured inspector data/totals. Delete the imported copy and confirm
   other sessions remain intact. Try importing a malformed/unsupported file and
   confirm a clear error with no freeze.
5. Delete a test historical session: verify the confirmation dialog warns that
   deletion is not forensic erasure; confirm its rows disappear from Logs,
   Network Requests and the Sessions library while another session remains. A
   live connected session's Delete action is disabled/read-only; disconnect it
   first. Restart the desktop after killing it while a session was live (or
   simulate an unclean close) and confirm the next launch shows that session as
   **Interrupted** and any unfinished request as interrupted.
6. Open Logs or Network Requests for a stored session and search with both a
   long (3+ characters) and a very short (1–2 characters) term; confirm indexed
   results and counts. Open the command palette (`Ctrl/Cmd+K`): type part of a
   session name, a log message and a request URL; confirm separate **Sessions**,
   **Logs** and **Network Requests** groups with bounded previews, and selecting
   a result opens the exact session/row in its own page. Confirm Logs and
   Network Requests remain separate primary routes with no unified timeline.
7. In browser preview (`pnpm dev:web`) open **Sessions** and confirm the
   fictional demo library is labeled Demo fixture, mutating actions are
   disabled, and no local storage is read or modified. Compare the native
   Sessions screen against the approved Figma Sessions frames when available;
   Figma access was unavailable for this sprint.

## What works in Sprint 11

- **Sessions library and lifecycle** (`crates/storage/src/{sessions,lib}.rs`,
  `apps/desktop/src-tauri/src/server_manager.rs`,
  `apps/desktop/src/features/sessions/`,
  `docs/architecture/sessions.md`): migration 9 names/statuses/imported flag,
  crash recovery to `interrupted`, retirement of unclean pending requests,
  rename, search/status filtering, pagination, cascade delete with live-device
  guard, estimated per-session bytes and real database usage, existings
  retention plus session-count/byte-budget quotas, and a complete desktop
  Sessions library UI with historical read-only workspace opening.
- **Portable archives and scoped dialogs** (`crates/storage/src/archive.rs`,
  `server_manager.rs`): `reactocrown.session.v1` JSON archive across every
  captured inspector, bounded streaming export/import with size limits,
  strict format/version/schema validation, duplicate-import copy strategy,
  imported historical read-only sessions, re-redaction with current pairing
  credential, and Rust-only native `.json` save/open dialogs via
  `tauri-plugin-dialog` (no new webview capability).
- **Indexed search and palette navigation** (`crates/storage/src/network.rs`,
  `crates/storage/src/lib.rs`, `crates/storage/src/sessions.rs`,
  `features/palette/CommandPalette.tsx`): FTS5 trigram indexes for logs and
  network URLs with triggers and short-term fallback, bounded metadata-only
  `search_session_data`, and feature-separated palette result groups for
  Sessions/Logs/Network Requests that open exact targets without adding a
  timeline or mixed page.

## What works in Sprint 10

- **Custom Commands inspector** (`packages/core`, `packages/protocol`,
  `crates/{protocol,core,storage,server}`,
  `apps/desktop/src-tauri/src/server_manager.rs`,
  `apps/desktop/src/features/commands/`, `apps/playground/src/commands.ts`,
  `docs/architecture/commands-inspector.md`): explicit `registerCommand`
  registration/unregistration with validated typed schemas, bounded redacted
  registry snapshots, correlated live-session authorization, request-id
  deduplication, bounded results/errors, timeout/disconnect unknown outcomes
  without auto-retry, SQLite migration 8 persistence/caps/isolation, typed Tauri
  commands and live count trigger, complete Commands UI with destructive
  confirmation, copy actions and Commands-only history, and a playground lab
  with three explicit commands.

## What works through Sprint 09

- **Navigation inspector and `@reactocrown/navigation`** (`packages/navigation`,
  `packages/core`, `packages/protocol`, `crates/{protocol,core,storage,server}`,
  `apps/desktop/src-tauri/src/server_manager.rs`, `apps/desktop/src/features/navigation/`,
  `apps/playground/src/navigation.tsx`, `apps/playground/app/`,
  `docs/architecture/navigation-inspector.md`): provider-specific factories
  (`createExpoRouterNavigationExtension`, `createReactNavigationExtension`),
  public-hook Expo Router bridge, structural React Navigation ref listener,
  normalized bounded route trees with stable hashed IDs and honest missing
  metadata, redacted params/paths, deduplicated snapshots and observed
  navigation-only history, additive protocol v1 navigation events with shared
  fixtures, SQLite migration 7 persistence/caps/redaction/isolation, typed Tauri
  commands and live count triggers, complete expandable-tree Navigation UI with
  search/history/lazy detail/resizable inspector, fictional demo fixture, real
  nested Expo Router playground routes and a real React Navigation fixture.
- **TanStack Query inspector and `@reactocrown/react-query`** (`packages/react-query`,
  `packages/core`, `packages/protocol`, `crates/{protocol,core,storage,server}`,
  `apps/desktop/src-tauri/src/server_manager.rs`, `apps/desktop/src/features/queries/`,
  `apps/playground/src/queries.ts`, `docs/architecture/query-inspector.md`):
  explicit `QueryClient` registration using public cache/observer APIs, bounded
  redacted metadata events with microtask coalescing and stable hashed IDs,
  lazy bounded query/mutation details, correlated resync/detail/action
  messages, allowlisted refetch/invalidate/reset/remove actions off by default
  with confirmations and no auto-retry, mutation read-only inspection, SQLite
  migration 6 persistence/pruning/retention, typed Tauri commands, live query
  count triggers, complete Queries/Mutations UI with filters/search/lazy
  resizable detail and honest demo/history/missing-integration/error states,
  and a real QueryClient playground Query lab with fixture-backed queries.
- **Storage inspector and first-party storage extensions** (`packages/mmkv`,
  `packages/async-storage`, `packages/core`, `packages/protocol`,
  `crates/{protocol,core,storage,server}`,
  `apps/desktop/src-tauri/src/server_manager.rs`,
  `apps/desktop/src/features/storage/`, `apps/playground/src/storage.ts`,
  `docs/architecture/storage-inspector.md`): explicit real-instance providers,
  lazy paginated key metadata + detail fetch, sensitive/redacted value
  masking and unsupported/truncated states, provider-isolated allowlisted
  mutations off by default, migration 5 persistence/retention/export, typed
  Tauri commands, complete Storage UI and docs.
- **Storage playground lab:** real `createMMKV({ id: "playground-mmkv" })` plus
  the default AsyncStorage export registered before connect, synthetic keys
  covering strings/numbers/booleans/JSON/buffers/large/masked values, sample
  value/secrets controls and a next-connect mutation-enable toggle confined to
  the MMKV test allowlist.

## What works through Sprint 06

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

| Command                         | Status    | Purpose                                                                        |
| ------------------------------- | --------- | ------------------------------------------------------------------------------ |
| `pnpm install`                  | Available | Install workspace dependencies from the lockfile                               |
| `pnpm dev:desktop`              | Available | Run Vite + native Tauri desktop window (auto-starts server)                    |
| `pnpm dev:web`                  | Available | Browser preview of the UI (no server binding; explicit notice)                 |
| `pnpm playground:android`       | Available | Generate/build/install the Expo Android dev build                              |
| `pnpm dev:playground`           | Available | Start Metro with `--dev-client` for later playground launches                  |
| `pnpm check`                    | Available | Prettier, rustfmt, ESLint, TypeScript and Clippy checks                        |
| `pnpm test`                     | Available | Desktop UI tests + SDK package tests + Rust workspace tests                    |
| `pnpm test:ui`                  | Available | Desktop Vitest tests                                                           |
| `pnpm test:sdk`                 | Available | Protocol/core/React Native package tests, including shared fixtures            |
| `pnpm test:contracts`           | Available | Cross-language protocol fixtures in TS and Rust                                |
| `pnpm test:integration`         | Available | Build the dev-server harness and run real TS SDK ↔ Rust WebSocket integration  |
| `pnpm rust:test` / `rust:check` | Available | Cargo tests / fmt + clippy                                                     |
| `pnpm build:web`                | Available | Type-check and build the desktop frontend bundle                               |
| `pnpm build:desktop`            | Available | Tauri release build (no-bundle binary verified; installers not re-verified)    |
| `pnpm dev:fixtures`             | Available | Deterministic local fixture HTTP API on `127.0.0.1:7070` (fictional data)      |
| `pnpm dev:clients`              | Available | Synthetic 1–10 protocol clients for multi-device/Overview testing              |
| `pnpm bench`                    | Available | Repeatable release benchmarks (storage/server/SDK; writes `benchmarks/local/`) |
| `pnpm build:sdk`                | Available | Build SDK packages, declarations, local tarballs and independent smoke test    |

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
    src/features/          shell, welcome/connection setup, overview, logs, network, state, storage, queries, navigation, commands, devices, settings, …
    src-tauri/             Tauri backend, preferences and embedded server manager
  playground/              Real Expo SDK 58 development-build test app (Expo Router + RN fixture)
crates/
  protocol/                Rust wire types, validators, fixture contract tests
  core/                    Sessions, pairing, event normalization, storage enqueue, bounded preview
  storage/                 SQLite worker, migrations 1–9, sanitized log/network/state/storage/query/navigation/command/session persistence, FTS5 search, cursor queries, archives
  server/                  Tokio/Axum loopback WebSocket server + test harness
packages/
  protocol/                @reactocrown/protocol (canonical TS types/validators)
  core/                    @reactocrown/core (framework-independent SDK, extension lifecycle, opt-in console hook)
  react-native/            @reactocrown/react-native (RN/Expo SDK)
  zustand/                 @reactocrown/zustand (first-party Zustand state inspection extension)
  mmkv/                    @reactocrown/mmkv (explicit MMKV storage provider)
  async-storage/           @reactocrown/async-storage (explicit AsyncStorage provider)
  react-query/             @reactocrown/react-query (first-party TanStack Query inspector extension)
  navigation/              @reactocrown/navigation (first-party Expo Router / React Navigation inspector extension)
schemas/
  v1/                      Canonical JSON Schema files (wire-contract source of truth)
  fixtures/                Shared valid/invalid client/server message fixtures
tools/
  fixture-api/             Deterministic loopback HTTP fixture API (Sprint 04)
  synthetic-clients/       Deterministic 1–10 protocol client simulator (Sprint 05)
  benchmarks/              Release benchmark orchestrator (Sprint 13)
  sdk/                     SDK package build/tarball/independent smoke script (Sprint 13)
benchmarks/                Local benchmark output (ignored) + README
tests/integration/         Real TS SDK ↔ Rust server harness integration tests
docs/
  architecture/            protocol.md, log-storage.md, network-capture.md, devices-overview.md, state-inspector.md, storage-inspector.md, query-inspector.md, navigation-inspector.md, commands-inspector.md, sessions.md, settings-and-privacy.md, desktop-shell.md
  benchmarks/              Sprint 13 measured benchmark report + raw JSON
  sdk/                     Independent SDK integration guide
  release.md               Release/packaging/platform matrix/security checklist
  figma-fidelity.md        Sprint 13 visual QA status
  licenses.md              Dependency license audit
  plans/                   MVP project plan and Figma design brief
  prerequisites.md         Linux, Windows, macOS and Android dev-build setup
  sprints/                 Sprint completion reports (01–13)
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
[`docs/sprints/sprint-06.md`](docs/sprints/sprint-06.md). In Sprint 07 no
Figma connection/exports were available either; the Storage inspector was built
from the approved design brief section 12 and the existing Figma-derived
token/component system, with visual acceptance marked blocked in
[`docs/sprints/sprint-07.md`](docs/sprints/sprint-07.md). In Sprint 08 no
Figma connection/exports were available either; the TanStack Query inspector
was built from the approved design brief section 13 and the existing
Figma-derived token/component system, with visual acceptance marked blocked in
[`docs/sprints/sprint-08.md`](docs/sprints/sprint-08.md). In Sprint 09 no
Figma connection/exports were available either; the Navigation inspector was
built from the approved design brief section 14 and the existing
Figma-derived token/component system, with visual acceptance marked blocked in
[`docs/sprints/sprint-09.md`](docs/sprints/sprint-09.md). Sprint 10 and Sprint
11 likewise had no Figma connection/exports available; their Commands and
Sessions screens were built from approved brief sections 15–16 and the existing
Figma-derived tokens/components, with visual acceptance marked blocked in
[`docs/sprints/sprint-10.md`](docs/sprints/sprint-10.md) and
[`docs/sprints/sprint-11.md`](docs/sprints/sprint-11.md). Sprints 12–13 also had
no Figma connection/exports available; Settings, privacy/connection/shortcuts/
About screens and final QA were built from approved brief sections 17–18 and
existing tokens/components, with visual acceptance blocked in
[`docs/sprints/sprint-12.md`](docs/sprints/sprint-12.md),
[`docs/sprints/sprint-13.md`](docs/sprints/sprint-13.md) and
[`docs/figma-fidelity.md`](docs/figma-fidelity.md). No redesign was invented
beyond those documented states.

## Privacy and security posture

- The server binds `127.0.0.1` only. There is no LAN or insecure fallback;
  authenticated TLS LAN mode is not implemented and LAN controls are hidden.
- Settings (`schemaVersion: 2`) apply real behavior and persist in the
  validated local preferences file. Custom redaction fields/headers/query params
  and excluded endpoint substrings apply to new captures in both the SDK capture
  policy and the Rust engine; previously stored data is never rewritten.
- `control.capture_policy` is an authenticated server-to-client control message
  that can only narrow SDK limits (message/payload/queue/body capture) or add
  redaction/exclusions; client-side limits always win over attempts to widen.
- Device authorization revocation disconnects the identity and rejects future
  handshakes until restored in Settings; the protocol still requires the current
  pairing credential. Revocation state is in-memory per desktop run.
- Production-disabled SDK mode creates no sockets or timers and leaves
  console/fetch/XHR globals untouched; automated tests verify this behavior.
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
- TanStack Query inspection is opt-in via the `queries` capability and sends
  metadata-only events with redacted keys; cached data, errors and mutation
  variables are captured lazily on explicit detail requests, redacted again in
  the SDK and Rust storage, and bounded (32 KiB default/48 KiB ceiling per
  value, 50 items, depth 8, 200 queries/100 mutations per session). Cache
  actions are disabled by default, limited to the client's explicit allowlist,
  require confirmation for Reset/Remove, and mutations are never replayed.
- Navigation inspection is opt-in via the `navigation` capability and reads
  only explicitly attached public state sources (Expo Router hooks bridge or
  React Navigation container ref). Route trees are bounded (default 100 nodes/
  ceiling 200, depth 16), route names/paths/params are redacted and bounded
  (32 args/1024-char strings/depth 8, 4 KiB default param bytes) in the SDK
  and again in Rust storage, only observed transitions become navigation-only
  history (default 200 rows/session, cap 1000; no reconstructed stack actions),
  and no remote navigation command or history mutation exists. Historical and
  demo sessions are strictly read-only.
- Custom command execution is opt-in via explicit `registerCommand(...)`
  registrations and the `commands` capability. Only live sessions with the
  command id currently in the latest registry can execute; parameters are
  validated against the declared schema on both desktop and SDK, results and
  errors are bounded/redacted in the SDK and again in SQLite, destructive
  commands require confirmation, timeout/disconnect outcomes are shown as
  unknown, and commands are never retried automatically. Historical and demo
  sessions are strictly read-only; no eval/shell/generic action channel exists.
- State inspection is opt-in via the `state` capability and redacts sensitive
  keys/paths and literal secrets before state events enter the SDK queue and
  again in storage; snapshots/diffs/history are bounded (24 KiB SDK snapshot,
  48 KiB storage snapshot, 8 KiB values, 50 changes/update, 200 history rows/
  store, 64 stores/session) and require explicit `editable` + allowlist
  configuration for edits. Edits are live-session-only, primitive strict-type
  values, validated again in the manager/adapter with 5 s timeout and explicit
  confirmation; historical/demo data is read-only, and no raw SQL, generic
  state-edit property command or arbitrary code execution is exposed.
- Sessions library names/status are local SQLite metadata; crash recovery marks
  unclean live sessions and pending requests `interrupted` instead of silently
  implying they completed. Per-session size is an estimated stored-payload
  count (excluding indexes/FTS) and global database usage reports actual file
  size. Deletion/cascade clears local rows and explains it is not a forensic
  erasure guarantee.
- Portable `reactocrown.session.v1` archives contain one session's sanitized
  metadata and captured details only; pairing credentials, device aliases and
  other sessions are excluded, export/import re-redact sensitive keys/text and
  the current pairing credential, import is bounded/validated/limited and
  always creates a read-only historical session (duplicate original ids become
  copy ids). Native `.json` dialogs run in Rust only; the webview receives no
  filesystem or dialog permission and no path/filesystem commands.
- SQLite FTS5 trigram indexes cover log message/source/args and network URLs for
  indexed search; command palette search returns bounded metadata-only hits
  scoped to the current session with feature-separated groups, not an
  aggregated timeline.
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
