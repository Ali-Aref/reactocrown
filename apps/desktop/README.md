# ReactoCrown Desktop

The Tauri v2 desktop application for ReactoCrown, a local-first debugger for
React Native and Expo applications. The UI is React and TypeScript; the native
shell and preference persistence are Rust.

See the [root README](../../README.md) to connect your React Native app or the
[documentation index](../../docs/README.md) for architecture and release guides.

## Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Radix UI primitives,
  Zustand, TanStack Query (bounded caches) and TanStack Virtual.
- **Desktop:** Tauri 2, Rust, Tokio/Axum WebSocket server on loopback, bundled
  SQLite via `rusqlite` and the platform webview. The core, storage and server
  crates live in `crates/{protocol,core,storage,server}` and are independent of
  Tauri.
- **Tests:** Vitest and React Testing Library for the UI; Cargo tests for Rust.

## Layout

- `src/app/` — entry routing, providers, preferences store and toasts.
- `src/components/` — shared UI primitives in `ui/` plus reusable presentation
  components.
- `src/features/` — feature modules such as shell, welcome, overview, logs,
  network, state, storage, queries, navigation, commands, sessions, settings,
  connection, devices, palette, demo fixtures and upcoming screens.
- `src/lib/` — formatting, theme, preferences schema, platform helpers and
  clipboard utilities.
- `src/styles/index.css` — approved dark/light semantic design tokens and the
  Tailwind theme mapping.
- `src/test/` — Vitest setup and test helpers. Tests are co-located beside
  source files as `*.test.ts` or `*.test.tsx`.
- `src-tauri/` — Rust backend, `load_preferences`/`save_preferences`,
  `server_manager.rs` (server lifecycle, pairing rotation, live channel bridge,
  SQLite storage lifecycle and log/export commands) and commands
  `get_server_status`, `start_server`, `stop_server`,
  `rotate_pairing_token`, `disconnect_device`, `rename_device`,
  `get_session_overview`, `subscribe_live`, `get_storage_health`,
  `list_log_sessions`, `query_logs`, `get_log_detail`,
  `clear_session_logs`, `export_session_logs`, `query_network`,
  `get_network_request_detail`, `clear_session_network`,
  `export_session_network`, `export_network_request`,
  `set_network_preservation`, `list_state_stores`,
  `get_state_store_detail`, `request_state_resync`, `edit_state`,
  `list_storage_providers`, `query_storage_keys`, `refresh_storage_keys`,
  `get_storage_key_detail`, `fetch_storage_value`, `mutate_storage`,
  `export_session_storage`, `get_query_integration`, `list_queries`,
  `list_mutations`, `get_query_detail`, `get_mutation_detail`,
  `fetch_query_detail`, `fetch_mutation_detail`, `request_query_resync`,
  `perform_query_action`, `get_navigation_integration`, `get_navigation_state`,
  `list_navigation_history`, `get_command_registry`, `list_command_history`,
  `execute_command`, `list_session_library`, `rename_session`, `delete_session`,
  `get_session_storage_usage`, `search_session_data`, `export_session_archive`,
  `import_session_archive`. The Rust-only `tauri-plugin-dialog` integration
  opens native `.json` archive dialogs; no dialog/filesystem permission is
  granted to the webview.
- `public/` — static frontend assets.

## Development

Install prerequisites from [docs/prerequisites.md](../../docs/prerequisites.md),
then run these from the repository root:

```bash
pnpm install
pnpm dev:desktop
```

The native window starts the loopback server on `127.0.0.1:9090` by default.
Open **Connection setup** to copy the current pairing credential. The browser
preview runs without the embedded server and uses demo data.

Useful commands:

```bash
pnpm dev:web                                  # Browser preview at http://127.0.0.1:1420
pnpm test:ui                                  # Vitest UI tests
pnpm --filter @reactocrown/desktop test       # UI tests only
pnpm --filter @reactocrown/desktop typecheck  # TypeScript checks
pnpm test:sdk                                 # Protocol/SDK package tests
pnpm test:contracts                           # TS + Rust shared protocol fixtures
pnpm test:integration                         # Real TS SDK ↔ Rust loopback server
pnpm build:sdk                                # Build SDK tarballs + independent smoke test
pnpm bench                                    # Release storage/server/SDK benchmarks
pnpm dev:fixtures                             # Loopback fixture HTTP API on 127.0.0.1:7070
pnpm dev:clients -- --token <credential>      # Synthetic multi-client device simulator
pnpm rust:test                                # Rust workspace tests
pnpm check                                    # Formatting, lint, types and Rust checks
```

Native archive file dialogs and the Tauri test binary require a running desktop
session (and the platform WebKit/GTK libraries); on headless Linux without
WebKitGTK development libraries the Rust workspace checks use temporary
pkg-config stubs, while UI/IPC behavior is covered by Vitest and storage tests.

## Security notes

- The webview has no filesystem, shell, HTTP, opener, dialog or remote-content
  capabilities; its capabilities remain limited to the custom title bar and
  window events. Typed commands expose preferences, server status/actions, the
  bounded live channel, typed log/network/state/storage/query/navigation/
  command/session queries, clear/export/import and confirmed allowlisted
  mutations only — no raw SQL, arbitrary file paths, generic property mutation
  or shell. Per-feature exports (logs, network, storage) are written by the
  backend into `app-data/exports/` with mode `0600`; session archives are
  written atomically with mode `0600` to the `.json` path chosen in a native
  dialog initiated in Rust. Imported archives are validated/bounded,
  sanitized for bounds and always become read-only historical sessions.
- The embedded server binds `127.0.0.1` only and requires the per-run pairing
  credential in the handshake. The credential is held in memory only (never
  persisted, logged, put in URLs or exported), expires after 8 hours by default
  (configurable 5–1440 minutes) and can be regenerated. Failed handshakes are rate-limited.
- Demo fixtures remain fictional, clearly labeled and isolated from real
  sessions; they cannot be exported or cleared. Captured logs, network
  metadata/details, storage provider metadata/listed previews/lazily fetched
  values and TanStack Query metadata/lazy details are bounded in the SDK and
  again before SQLite persistence and are displayed as captured. Exports and
  imports preserve captured values within bounds. Captured data is shown with
  explicit storage error, loss and truncation indicators. Network body
  capture is on by default; WebSocket lifecycle capture is opt-in and captures
  sanitized endpoints/state/timing only (no messages) on desktop server `0.2.0`
  or newer. Requests have a 16 MiB body cap; responses have
  no separate default cap beyond the 32 MiB protocol event including headers
  and JSON encoding. Over-limit bodies are omitted as `too_large`. Capture
  can be disabled by desktop policy or SDK config; the Preserve
  switch controls whether new live requests are persisted (existing rows are
  never deleted by turning it off; live WebSocket rows become interrupted when
  it is turned off). Storage
  mutations are off by default, limited to a provider's explicit
  allowlist/type/capability set and require live confirmation; historical/demo
  storage is read-only.
- Preferences are validated JSON stored in the OS app-data directory, with a
  localStorage mirror used for fast theme paint and browser previews. The SQLite
  database (`reactocrown.sqlite3`) lives in the same app-data directory.

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the pull request workflow and
[docs/README.md](../../docs/README.md) for architecture notes and plans.
