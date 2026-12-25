# Sprint 11 — Sessions, persistence, import/export and search

**Date:** 2026-12-25  
**Status:** Completed for Sprint 11 functional scope on Linux (automated checks,
storage/SDK/UI/integration tests, production web bundle, Android Metro export
and Tauri crate compile/clippy with temporary pkg-config stubs); Figma visual
acceptance is blocked by missing Figma access/exports; native Tauri
window/file-dialog run and physical Android runtime execution were not
re-verified here; owner acceptance pending  
**Plan:** `docs/plans/project-plan.md` (Sprint 11 only; no Sprint 12+ work
started)

## Goal and status

Delivered the local session management vertical slice without requiring a
connected application:

- SQLite migration 9 adds session `name`, lifecycle `status` (`live`,
  `completed`, `interrupted`, `imported`) and `imported` flag, the session
  library index and FTS5 trigram search indexes for captured logs
  (`message`/`source`/`args_json`) and network URLs with sync triggers and
  rebuild of existing rows.
- Crash recovery marks unclean `live` sessions as `interrupted` with a bounded
  end timestamp and marks pending requests interrupted; reconnect still starts
  a new session scope under the same identity while the old session becomes
  historical/completed.
- Session library backend: paginated/searchable listing by name/application/
  device/platform/session id and exact status filter, local rename/clear,
  per-session estimated stored-payload bytes, real database+WAL/SHM usage,
  configured retention/quota summary, cascade deletion with live-connected
  session guard, and retention cleanup extended with `max_sessions` (default 200) and `max_total_session_bytes` (default 512 MiB) alongside existing
  log/network limits.
- Desktop **Sessions** route (`#/sessions`): summary strip (sessions, logs,
  requests, database size, retention), debounced search, status filter,
  paginated compact table (name, application, device, platform, started,
  duration, logs, requests, estimated size, status), Open/Rename/Export/Delete
  actions, rename dialog, delete confirmation with non-forensic-erasure note,
  storage issue alert, empty/loading/error/no-match states, and an isolated
  clearly labeled fictional demo fixture in browser preview.
- Opening a stored/imported session sets an explicit historical selection flag
  so an unrelated live reconnect under the same device identity cannot replace
  it; existing Logs, Network Requests, Overview, State, Storage, Queries,
  Navigation and Commands layouts are reused with historical/read-only
  indicators and blocked remote/edit/refetch actions.
- Versioned portable archive format `reactocrown.session.v1` (`schemaVersion:
1`) covering sanitized session metadata plus logs, network details, state
  stores/changes, storage providers/keys, query/mutation metadata/details,
  navigation integration/state/history and command registry/execution history.
  Bounded streaming export (`BufWriter` + byte limit + atomic `0600` temp file
  rename) and bounded file read/import (metadata + hard read limit), strict
  format/version/root-field/count/id validation, import size limit (default
  64 MiB) and record cap, duplicate-import copy-id strategy (`<stem>-copy<n>`),
  re-redaction with the current pairing credential, and read-only imported
  sessions; partial failures clean up only the fresh session.
- Native `.json` save/open dialogs run only in Rust through
  `tauri-plugin-dialog`; no dialog/filesystem capability is granted to the
  webview and no path argument crosses the IPC boundary.
- Indexed Logs/Network search uses FTS5 trigram matching for 3+ character terms
  with escaped `LIKE` fallback for shorter terms; `search_session_data`
  returns bounded metadata-only hits. The command palette keeps existing
  screen/action groups and adds desktop-only **Sessions**, **Logs** and
  **Network Requests** result groups that open exact sessions/rows in their
  own pages (no unified timeline).

Automated verification on Linux: Prettier/rustfmt, ESLint, strict TypeScript
across 10 workspace packages, 29 desktop UI test files / 147 tests, 15 SDK test
files / 87 tests, TS + Rust protocol contract fixtures (5 TS + 7 Rust), 79 Rust
tests excluding the Tauri test binary (protocol 7, core 21, storage 30, server
21), 8 real TS SDK ↔ Rust loopback integration tests, production web build and
Android Metro export (1,570 modules / 3.7 MB Hermes bundle). Tauri crate
compile/clippy passed with temporary pkg-config stubs; native Tauri window/file
dialogs and a physical Android runtime were not re-verified in this
environment. See limitations and owner checklist.

## Figma references

**Figma access was unavailable in this session.** No Figma plugin/MCP
connection, file URL, frame node IDs or owner-provided PNG exports were
present. Per the execution contract, visual acceptance is explicitly
**blocked**; no claim of direct Figma frame fidelity is made.

Intended frames/names from `docs/plans/project-plan.md` Sprint 11 and
`docs/plans/figma-design.md` section 16, to be inspected by the owner:

- Sessions library, active/live versus historical read-only distinction,
  rename/delete dialogs, import/export states, historical workspace,
  storage usage and search/no-results states (node IDs unavailable).
- Shared component and edge-state variants from pages 01–02, 15–17
  (historical read-only, storage limit reached, empty sessions, error).

What was implemented without those references: approved design brief section
16 and the existing Figma-derived semantic tokens/shared components
(`PageHeader`, `Badge`, `Button`, `IconButton`, `Input`, `Select`, `Dialog`,
`EmptyState`, `DemoFixtureBadge`), flat borders, restrained teal accents,
compact 12px table density, mono metadata, metric strip and right-aligned row
actions. No gradients, glow, decorative grids, oversized cards, unified
timeline or new visual language were introduced. Owner should compare the
native Sessions screen with the approved Sessions frames and report visual
deviations before acceptance.

## Implemented

### Storage, lifecycle and indexed search

- New `crates/storage/src/sessions.rs`: session status parsing, recovery,
  name sanitization/rename, cascade delete, disk-byte estimation across all
  per-session tables, session library query/filter/pagination, real
  database/WAL/SHM usage DTO, session-count/byte-budget retention pruning,
  bounded `search_session_data` for palette log/network metadata hits, unique
  duplicate-import ids and import text cleaning helpers.
- `crates/storage/src/lib.rs`: migration 9 (session columns/backfill, session
  index, FTS5 trigram virtual tables/triggers/rebuild), `LogSessionSummary`
  name/status/imported fields, FTS-backed log search filter with short-term
  `LIKE` fallback, worker commands/handlers for library list/rename/delete/
  usage/search/archive export/import, retention cleanup extended to delete
  network rows before cascading sessions, and three new storage tests:
  `session_library_renames_searches_paginates_and_deletes`,
  `recovers_interrupted_sessions_and_enforces_retention_quota`,
  `exports_and_imports_versioned_session_archives_safely`.
- New `crates/storage/src/archive.rs`: `SessionArchive`, `ArchiveQuery`,
  `ArchiveMutation`, `ImportSessionResult`, `SESSION_ARCHIVE_FORMAT`,
  `SESSION_ARCHIVE_VERSION`, bounded parsing/validation, sanitized export
  across all feature sections with current-secret redaction, fresh-session
  import with per-section re-sanitization, duplicate copy ids, pending-request
  interruption normalisation, partial-failure cleanup and archive result
  counters.
- `crates/storage/src/network.rs`: FTS-backed network URL search filter with
  short-term fallback; `import_network_details` second-pass sanitization and
  direct historical import; `redact_detail` exposed `pub(crate)` for archive
  export.
- `crates/storage/src/state.rs`: `import_state_store_detail` re-applies state
  sanitization and restores snapshot plus bounded recent changes for imported
  sessions.

### Tauri backend and scoped native dialogs

- `apps/desktop/src-tauri/Cargo.toml` / `Cargo.lock`: pinned
  `tauri-plugin-dialog = "=2.9.0"`.
- `apps/desktop/src-tauri/src/lib.rs`: initializes the dialog plugin for
  Rust-only dialog use and registers new commands `list_session_library`,
  `rename_session`, `delete_session`, `get_session_storage_usage`,
  `search_session_data`, `export_session_archive`, `import_session_archive`.
- `apps/desktop/src-tauri/src/server_manager.rs`:
  - manager methods for library listing/rename/delete/usage/search and archive
    export/import; delete rejects live connected sessions; export/import pass
    the current pairing credential as an extra redaction secret.
  - Rust-only native `.json` save/open dialogs with `.json` filter; export
    uses a counting/limit writer into a temp file beside the chosen target,
    `0600` on Unix, atomic rename; import validates regular `.json` file,
    metadata/read size limit and bounded read; result DTOs for export/import.
  - no new webview capability was added (`capabilities/default.json`
    unchanged).

### Desktop Sessions UI, historical workspace and palette search

- New `apps/desktop/src/features/sessions/`:
  - `session-types.ts` (library/entry/usage/export/import/search DTOs),
    `session-ipc.ts` (typed invoke wrappers), `session-format.ts` (display
    name, status labels/tones, timestamp/duration/number formatting),
    `session-navigation.ts` (opens historical selection + routes to
    Logs/Network/Overview based on captured data).
  - `SessionsPage.tsx`: summary strip, search/status/pagination toolbar,
    compact table with all metadata columns, status badges, Open/Rename/Export/
    Delete actions, rename/delete dialogs with errors and confirmation,
    live-revision refresh, cache purge on delete, preview demo fixture with
    disabled mutating actions.
  - `SessionsPage.test.tsx` (3 tests): preview demo read-only/library and
    navigation; desktop listing/pagination/search/open historical flag/rename/
    export; delete cancel/confirm + import duplicate result/error.
- `apps/desktop/src/features/demo/demo-sessions.ts`: isolated fictional
  sessions fixture with completed/interrupted/imported examples.
- `apps/desktop/src/features/devices/active-device-store.ts` and
  `device-context.ts`: optional `historical` selection flag; explicit
  historical/open-session selections no longer fall through to a live device
  under the same identity, while existing reconnect-follow behavior remains.
- `apps/desktop/src/app/query-client.ts`: `purgeSessionQueries` helper for
  deleted-session cache invalidation.
- `apps/desktop/src/features/logs/log-types.ts`: optional session
  name/status/imported fields plus `SessionLifecycleStatus`.
- `apps/desktop/src/features/palette/CommandPalette.tsx` and
  `CommandPalette.test.tsx`: desktop-only debounced session matches and
  bounded current-session log/network search groups with feature-separated
  headings and exact-target navigation; browser preview stays inert.
- `apps/desktop/src/app/navigation.ts`, `features/shell/AppShell.tsx`,
  `app/app.test.tsx`: `/sessions` is a complete primary route; app route
  integration test added.

### Documentation

- New `docs/architecture/sessions.md` describing lifecycle/status/recovery,
  retention/quotas, disk usage, IPC/UI, indexed search, palette groups,
  archive format/validation/duplicate strategy and Rust-only scoped dialogs.
- Updated `README.md`, `apps/desktop/README.md`, `docs/README.md`,
  `docs/architecture/desktop-shell.md` and `docs/architecture/log-storage.md`
  for Sprint 11 behavior, commands, layout, security posture and Figma
  status.

## Architecture and dependency decisions

| Layer         | Decision / change                                                                                                                                                                                     | Why / trade-off                                                                                                                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lifecycle     | Statuses `live/completed/interrupted/imported`; open-time recovery marks unclean live sessions + pending requests interrupted; reconnect keeps creating a new session scope and completes the old one | Matches server-authoritative session semantics and honest historical read-only data; no silent resumption of an old session.                                                                       |
| Retention     | Existing per-session/global log & request caps + age retention, plus `max_sessions=200` and `max_total_session_bytes=512 MiB`, pruning oldest non-live sessions on open/upsert/end/import             | Bounds growth without deleting live sessions; uses estimated captured-payload bytes for per-session budgets and real SQLite file bytes for displayed disk usage.                                   |
| Search        | FTS5 external-content trigram virtual tables with triggers; 3+ character terms use `MATCH`, shorter terms use escaped `LIKE`                                                                          | Indexed substring search preserving existing search semantics; adds FTS shadow-table disk overhead and short-term fallback scans. No new database dependency (bundled SQLite includes FTS5).       |
| Archives      | `reactocrown.session.v1` pretty-capable JSON with strict root schema; bounded `BufWriter` export, bounded read import; duplicate ids become copy sessions; import always read-only `imported`         | Portable, inspectable, versioned, no cross-session/credential leakage and no overwrites. Trade-off: import parses bounded JSON in memory (up to 64 MiB) rather than an incremental JSON tokenizer. |
| File dialogs  | Added `tauri-plugin-dialog = "=2.9.0"` and call it only from Rust commands; no frontend package, no new capability, no path argument through IPC                                                      | Native OS dialogs remain scoped and user-driven; webview gains no filesystem/dialog capability. Native dialog behavior still requires real desktop verification.                                   |
| Historical UI | Reuse existing inspector routes with explicit `historical` selection flag; all action paths remain gated by live connection + capability checks                                                       | Avoids duplicating layouts and prevents history from triggering remote actions; imported sessions naturally show unsupported/unavailable states.                                                   |
| Palette       | Separate Sessions/Logs/Network Requests groups from bounded library/search commands; selecting opens via existing target stores                                                                       | Scoped navigation without a mixed page or timeline; palette search returns metadata previews only and does not load full payloads.                                                                 |

Explicit exclusions respected: no Storybook, Image Overlay, unified timeline,
Reactotron protocol/SDK/compatibility, Redux adapter, SecureStore reading,
request/mutation replay, remote navigation/command execution from history,
cloud sync/accounts/telemetry, arbitrary file/SQL/shell access or remote
code loading.

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust 1.85+/Cargo;
native Linux build needs GTK/WebKit development packages; Android dev build
needs JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop            # native desktop app; embedded server auto-starts (9090)
pnpm dev:web                # browser preview with labeled demo fixtures only
pnpm dev:fixtures           # optional deterministic fixture API on 127.0.0.1:7070
pnpm dev:playground         # Expo Metro dev server (Android dev client)
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
```

Checks and tests:

```bash
pnpm check                       # Prettier/rustfmt, ESLint, 10-package TS typecheck, workspace Clippy
pnpm test:ui                     # Desktop Vitest UI suite (29 files / 147 tests)
pnpm test:sdk                    # SDK package tests (15 files / 87 tests)
pnpm test:contracts              # TS + Rust shared protocol fixtures
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests (8 tests)
cargo test --workspace --exclude reactocrown   # Rust crates (79 tests; see Tauri link note)
pnpm build:web
pnpm --filter @reactocrown/playground export:android
```

Environment note: Rust workspace checks for the Tauri crate use
`PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub` because WebKitGTK 4.1
development/runtime libraries are unavailable on this environment. No system
packages or security settings were modified. The native Tauri test binary
still cannot link without real WebKitGTK shared libraries.

## Automated verification

Executed on 2026-12-25 (Linux; Rust via `$HOME/.cargo/bin`, Tauri check with
temporary pkg-config stubs):

| Command                                                                                              | Outcome                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                                                                  | Pass — Prettier and `cargo fmt --all -- --check` clean                                                                                                                                                                                                                                                                  |
| `pnpm lint`                                                                                          | Pass — ESLint clean with zero warnings                                                                                                                                                                                                                                                                                  |
| `pnpm typecheck` / `turbo run typecheck --concurrency=1`                                             | Pass — 10/10 workspace packages strict TypeScript typecheck. (First default-concurrency run hit an environment OOM exit 137; rerun sequentially passed.)                                                                                                                                                                |
| `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub cargo clippy --workspace --all-targets -- -D warnings` | Pass — zero warnings including Tauri crate with new dialog-command integration                                                                                                                                                                                                                                          |
| `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub cargo check -p reactocrown --all-targets`              | Pass — Tauri crate and all targets compile-check; test-binary link still blocked by missing GTK/WebKit shared libraries (see below)                                                                                                                                                                                     |
| `pnpm test:ui`                                                                                       | Pass — 29 files / 147 tests (added SessionsPage 3 + CommandPalette 2 + app Sessions route 1 over Sprint 10's 141; all prior suites pass on rerun). One intermediate combined `pnpm test` run hit an existing `QueriesPage` confirmation-dialog timing failure; isolated and subsequent full `pnpm test:ui` runs passed. |
| `pnpm test:sdk`                                                                                      | Pass — 15 files / 87 tests (unchanged; SDK packages were not modified in Sprint 11)                                                                                                                                                                                                                                     |
| `pnpm test:contracts`                                                                                | Pass — 1 TS file / 5 tests + 7 Rust fixture tests (wire protocol unchanged)                                                                                                                                                                                                                                             |
| `cargo test --workspace --exclude reactocrown`                                                       | Pass — 79 tests: protocol 7, core 21, server 21, storage 30 (added 3 storage tests: library/FTS/delete, recovery/retention quota, full archive round-trip/invalid inputs over Sprint 10's 27)                                                                                                                           |
| `pnpm test:integration`                                                                              | Pass — 1 file / 8 tests (unchanged; real SDK ↔ server loopback)                                                                                                                                                                                                                                                         |
| `pnpm build:web`                                                                                     | Pass — Vite 7.3.8; JS 996.90 kB raw / 284.18 kB gzip; CSS 62.95 kB / 19.98 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                                                                                                                             |
| `pnpm --filter @reactocrown/playground export:android`                                               | Pass — Metro bundled 1,570 modules; Hermes `.hbc` 3.7 MB; 26 assets emitted (playground code unchanged)                                                                                                                                                                                                                 |
| `pnpm test` (single wrapper command)                                                                 | Did not complete as one command — `pnpm test` delegates to UI + SDK + `cargo test --workspace`, whose Tauri test binary link is blocked by missing GTK/WebKit shared libraries; layers were run individually above. The intermediate UI flake is noted above.                                                           |
| Native Tauri window / file dialogs / screenshots / physical Android run                              | Not run — no display session/WebKitGTK runtime and no connected Android device here. No Sprint 11 native-window or dialog screenshots and no physical-device runtime verification were captured.                                                                                                                        |

## Manual acceptance checklist

Use only synthetic data. Start from repository root after `pnpm install`.

1. **Create sessions and reopen them from the library.** Run
   `pnpm dev:desktop`, connect the playground (`pnpm dev:playground` with ADB
   reverse for Metro and 9090), generate some logs and fixture requests, then
   disconnect and reconnect/restart the playground to create a second session.
   Disconnect the app, restart the desktop app, open **Sessions**, and confirm
   both persisted sessions appear with name/label, application, device,
   platform, started time, duration, log/request counts, estimated size and
   status badges. Click **Open** on each and verify Logs, Network Requests,
   Overview, State, Storage, Queries, Navigation and Commands use the existing
   historical read-only layouts with captured data/counts, historical badges
   and disabled remote/edit/refetch actions.
2. **Interrupted/crash recovery.** While a session is live, terminate the
   desktop process uncleanly (not normal disconnect) and relaunch it. Confirm
   the session appears as **Interrupted** with an end time and any unfinished
   request shows `interrupted`; a normal disconnect should show **Historical**
   (`completed`). An interrupted/deleted live row's Delete action must be
   disabled until disconnected; in another test kill while live and verify
   recovery.
3. **Rename/search/pagination.** Rename a session, clear the name to restore
   the generated label, search by name/app/device/session id, filter by
   status, and (with more than 20 sessions) use Prev/Next. Confirm the summary
   strip reflects database bytes, session/log/request counts and 14-day/200-
   session retention values.
4. **Export and import round trip.** Export a stored session with the download
   action, choose a `.json` path in the native save dialog, inspect the toast
   and file (`reactocrown.session.v1`, sanitized metadata/details, no pairing
   credential/device alias/other session), then import it. Confirm the import
   result reports counts and duplicate copy id (`<stem>-copy<n>`), the imported
   session appears as **Imported** read-only, and Logs/Network/State/Storage/
   Queries/Navigation/Commands and totals match the source. Delete the imported
   copy and confirm the original session is untouched. Try cancelling both
   dialogs and confirm no file/import side effects.
5. **Invalid import and deletion.** Import a non-JSON or wrong-format/version
   file and an oversized/truncated file; confirm clear errors and no freeze or
   partial session. Delete a test session and confirm the confirmation dialog
   explains that local SQLite deletion is not a guarantee of forensic erasure;
   confirm its data disappears from Logs, Network Requests, Sessions and
   search, another session remains intact. Try deleting a live connected
   session (disabled/should be rejected after disconnecting first).
6. **Retention/quota verification.** Because Settings controls arrive in
   Sprint 12, the configurable low-threshold UI is not exposed yet; automated
   storage tests cover `max_sessions=2` and `max_total_session_bytes=1024`
   cleanup and age retirement. Inspect/verify those tests and the summary
   quota numbers; configure limits through Settings once Sprint 12 lands.
7. **Logs/Network indexed search and scoped palette navigation.** In Logs and
   Network Requests on a stored session, search with 3+ characters and a 1–2
   character term and compare counts/results. Open the command palette
   (`Ctrl/Cmd+K`): type part of a session name, a log message and a request URL;
   confirm separate **Sessions**, **Logs** and **Network Requests** groups with
   bounded previews, and selecting a result opens the exact session/row in its
   own page. Confirm Logs and Network Requests remain separate primary routes
   with no unified timeline.
8. **Demo preview.** Run `pnpm dev:web`, open **Sessions**, confirm the Demo
   fixture badge/banner, fictional sessions, disabled rename/export/import/
   delete actions and that Open only shows the demo workspace. Compare the
   native Sessions screen against the approved Figma Sessions frames when
   available; Figma access was unavailable for this sprint.

## Performance and privacy

- Session library listing is paginated (limit clamp 1–100, default 20) and
  returns metadata only; per-entry `diskBytes` is computed from stored text
  columns across per-session tables, and the summary uses actual SQLite file +
  WAL/SHM sizes. This estimate excludes FTS shadow tables and indexes and is
  labeled **Size (est.)**. A full 100k-event Session library listing/disk
  measurement was not benchmarked in this sprint (Sprint 13 benchmark scope).
- FTS5 trigram indexes add disk usage for logs/network URLs; 3+ character
  search uses indexed `MATCH`, while 1–2 character terms still use escaped
  `LIKE`. Palette search is bounded to 5 hits per group in the UI and 8 by
  default/20 max in storage, returns only metadata previews (160-char log
  previews, 512-char URLs), and never loads payload bodies.
- Archives are bounded by existing per-feature export caps (default logs
  100k, requests 20k, storage keys 2k, navigation/command history 200),
  `max_export_bytes` (default 128 MiB) and `max_import_bytes` (default 64 MiB)
  plus the 300,000-record import cap. Export streams through a `BufWriter`
  with a counting limit writer to a temporary file and atomic rename; import
  reads bounded bytes and validates before touching SQLite. Trade-off: bounded
  JSON parse/assembly still scales memory with archive size under those caps.
- Retention pruning deletes only oldest non-live sessions after age cleanup
  and existing per-session/global log/request caps; live sessions are
  preserved. Deleting a session cascades only its rows and clears session-
  scoped query caches; UI copy states deletion is not forensic erasure.
- Pairing credentials are never put in archives or session names/metadata;
  export/import re-apply sensitive-key/text redaction with the current pairing
  credential as an extra literal secret, and sensitive JSON keys are masked in
  logs/network/state/storage/query/command data. Imported pending requests are
  marked interrupted and imported sessions are read-only historical sessions;
  all remote/edit/refetch paths still require a live connection + capability.
  No telemetry, accounts, cloud sync, raw SQL/filesystem commands or webview
  dialog/fs capability were added; the demo fixture remains fictional and
  isolated.

## Known limitations and blockers

- **Figma visual acceptance is blocked:** no Figma connection/export was
  available, so the Sessions library/dialogs/empty states were built from the
  approved brief section 16 and existing Figma-derived tokens/components.
  Owner must compare the native screen with approved Sessions frames and report
  deviations.
- **Native Tauri runtime/file dialogs not verified here:** WebKitGTK 4.1
  development/runtime libraries are unavailable in this environment; the
  Tauri crate compile/clippy checks use temporary pkg-config stubs and the
  native test binary cannot link. The actual native `.json` save/open dialogs
  and atomic file write/read paths need owner desktop verification. The dialog
  plugin adds no webview capability.
- **Physical Android/Expo runtime not re-run:** no playground code changed in
  Sprint 11; Android Metro export passed but a physical device/emulator session
  workflow was not re-executed here. iOS/macOS/Windows were not tested.
- **Retention/import/export values are engine config constants in Sprint 11:**
  `max_sessions`, `max_total_session_bytes`, `max_import_bytes`,
  `max_export_bytes` and retention days are implemented and tested in storage,
  but Settings UI controls to change them arrive in Sprint 12. The owner
  checklist's low-retention UI check is therefore automated-only for now.
- **Archive streaming is bounded, not an incremental JSON tokenizer:** import
  reads up to the configured byte limit and then parses JSON in memory; export
  assembles the bounded archive and streams serialization to disk. Caps keep
  memory bounded relative to configured archive limits (64/128 MiB defaults),
  and `truncated` flags section cap loss honestly.
- **Per-session size is an estimate** of stored payload text across tables; it
  excludes SQLite indexes/FTS shadow tables and filesystem allocation
  overhead. Global database size reflects actual file/WAL/SHM bytes.
- **Unified/global search across all sessions is not offered:** command palette
  search is scoped to the currently displayed session for log/network hits and
  the Sessions group searches the session library; feature groups remain
  separate with no global timeline.
- **No cross-session merge/partial import:** imports create a new read-only
  `imported` session (or copy id on duplicate) and never merge into existing
  sessions.
- One intermediate combined UI run hit an existing `QueriesPage` confirmation-
  dialog timing flake under load; isolated and subsequent full UI runs passed
  (147/147). No Sprint 11 code touches that flow beyond shared query-client/
  device-context helpers.
- No Sprint 12 settings/privacy/LAN work or Sprint 13 packaging/benchmarks were
  started.

## Owner acceptance

**Pending.** Sprint 11 is submitted for owner functional and visual acceptance.
Use the numbered checklist above, run the desktop app (with a graphical session
and platform WebKit/GTK libraries for native file dialogs), compare the
Sessions/dialog/empty states with the approved Figma Sessions frames when
available, and report any visual or behavioral defects before moving to Sprint 12. Do not start Sprint 12 until the owner explicitly accepts this sprint or
requests fixes.
