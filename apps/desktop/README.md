# ReactoCrown Desktop

The Tauri v2 desktop application for ReactoCrown, a local-first debugger for
React Native and Expo applications. The UI is React and TypeScript; the native
shell and preference persistence are Rust.

Sprint 10 adds the **Commands** inspector: registered command list with
name/description/parameter count/shortcut/Execute action, typed parameter
inputs, destructive confirmation dialogs, execution loading/result/error/
timeout-unknown states, copy actions, a Commands-only sanitized execution
history, and honest missing-capability/no-commands/waiting/demo/read-only
states. Sprint 09 added the **Navigation** inspector backed by
`@reactocrown/navigation` and real Expo Router / React Navigation state:
separate Route tree and navigation-only Action history views, expandable
collapse hierarchy, current/previous/active-path/stack/tab metadata, search,
lazy bounded history loading, redacted route parameter detail, resizable
inspector, and clearly labeled read-only demo/history/missing-integration/
error states. No remote navigation actions are offered. Sprint 08 delivered
the **Queries** inspector backed by `@reactocrown/react-query`
and real `QueryClient` registrations: separate Queries/Mutations tabs, search
and status/state filters, status/fetch/fresh-stale/active/observer metadata,
lazy bounded cache/data/error/config and mutation variables/data/error detail,
resizable inspector, explicit allowlisted refetch/invalidate/reset/remove
actions off by default with confirmations and visible errors, and clearly
labeled read-only demo/history/missing-integration states. Mutations are
never replayed. Sprint 07 delivered the **Storage** inspector backed by real
`@reactocrown/mmkv` and `@reactocrown/async-storage` providers: registered
provider/instance selector, searchable paginated key/value preview/type/size
table, lazy raw/JSON detail, copy controls, confirmed add/edit/delete/clear
actions (off by default and limited to explicitly allowlisted providers/keys/
types), sanitized export and clearly labeled read-only demo/history/unsupported
states. Sprint 06 delivered
the **State** inspector and extension lifecycle; Sprint 05 added stable
multi-device identity and the active-device switcher / management dialog (switch, local alias rename, disconnect, revoke future
pairing, connection details, reconnect state, capability indicators), SQLite
migration 3 for local aliases, typed Overview aggregates from local SQLite,
the real Overview screen (metrics, application info, request activity, severity
and HTTP status charts, recent errors/failed requests with deep links into the
correct Logs/Network session) and synthetic multi-client test tooling
(`pnpm dev:clients`) plus playground Instance A/B profiles. Sprint 04's Network
Requests inspector, Network capture and fixture HTTP API (`pnpm dev:fixtures`)
and Sprint 03's SQLite logs/Logs inspector remain. Further inspectors and the
Sessions library arrive in later sprints; see the
[MVP plan](../../docs/plans/project-plan.md),
[protocol contract](../../docs/architecture/protocol.md),
[state inspector architecture](../../docs/architecture/state-inspector.md),
[storage inspector architecture](../../docs/architecture/storage-inspector.md),
[query inspector architecture](../../docs/architecture/query-inspector.md),
[navigation inspector architecture](../../docs/architecture/navigation-inspector.md),
[commands inspector architecture](../../docs/architecture/commands-inspector.md),
[multi-device/Overview architecture](../../docs/architecture/devices-overview.md)
and [log storage architecture](../../docs/architecture/log-storage.md).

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
  network, state, storage, queries, navigation, commands, settings, connection, devices,
  palette, demo fixtures and upcoming screens.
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
  `execute_command`.
- `public/` — static frontend assets.

## Development

Install prerequisites from [docs/prerequisites.md](../../docs/prerequisites.md),
then run these from the repository root:

```bash
pnpm install
pnpm dev:desktop
```

Useful commands:

```bash
pnpm dev:web                                  # Browser preview at http://127.0.0.1:1420
pnpm test:ui                                  # Vitest UI tests
pnpm --filter @reactocrown/desktop test       # UI tests only
pnpm --filter @reactocrown/desktop typecheck  # TypeScript checks
pnpm test:sdk                                 # Protocol/SDK package tests
pnpm test:contracts                           # TS + Rust shared protocol fixtures
pnpm test:integration                         # Real TS SDK ↔ Rust loopback server
pnpm dev:fixtures                             # Loopback fixture HTTP API on 127.0.0.1:7070
pnpm dev:clients -- --token <credential>      # Synthetic multi-client device simulator
pnpm rust:test                                # Rust workspace tests
pnpm check                                    # Formatting, lint, types and Rust checks
```

## Security notes

- The webview has no filesystem, shell, HTTP, opener or remote-content
  capabilities; its capabilities remain limited to the custom title bar and
  window events. Typed commands expose preferences, server status/actions, the
  bounded live channel and typed log/network/state/storage queries, clear/
  export and allowlisted confirmed state/storage mutations only — no raw SQL,
  arbitrary file paths, generic property mutation or shell. Exports (logs,
  sessions, requests, storage) are written by the backend into
  `app-data/exports/` with mode `0600`.
- The embedded server binds `127.0.0.1` only and requires the per-run pairing
  credential in the handshake. The credential is held in memory only (never
  persisted, logged, put in URLs or exported), expires after 30 minutes and
  can be regenerated. Failed handshakes are rate-limited.
- Demo fixtures remain fictional, clearly labeled and isolated from real
  sessions; they cannot be exported or cleared. Captured logs, network
  metadata/details, storage provider metadata/listed previews/lazily fetched
  values and TanStack Query metadata/lazy details are sanitized in the SDK and
  again before SQLite persistence/export (sensitive storage/query keys masked
  to `[redacted]`), bounded by retention
  limits, and shown with explicit storage error, loss, redaction and
  truncation indicators. Network body capture is opt-in; the Preserve switch
  controls whether new live requests are persisted (existing rows are never
  deleted by turning it off). Storage mutations are off by default, limited to
  a provider's explicit allowlist/type/capability set and require live
  confirmation; historical/demo storage is read-only.
- Preferences are validated JSON stored in the OS app-data directory, with a
  localStorage mirror used for fast theme paint and browser previews. The SQLite
  database (`reactocrown.sqlite3`) lives in the same app-data directory.

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the pull request workflow and
[docs/README.md](../../docs/README.md) for architecture notes and plans.
