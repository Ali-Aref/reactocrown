# Sessions library, indexed search and portable archives (Sprint 11)

Status: implemented in Sprint 11. Covers the SQLite session library metadata in
`crates/storage/src/sessions.rs`, portable archive import/export in
`crates/storage/src/archive.rs`, Tauri IPC and native file dialogs in
`apps/desktop/src-tauri/src/server_manager.rs`, the Sessions UI in
`apps/desktop/src/features/sessions/`, and command-palette navigation in
`apps/desktop/src/features/palette/CommandPalette.tsx`.

## Session lifecycle and metadata

- Migration 9 adds `name TEXT`, `status TEXT NOT NULL DEFAULT 'completed'` and
  `imported INTEGER NOT NULL DEFAULT 0` to `sessions`, plus the
  `sessions_activity_library_idx` index. Existing v1–v8 databases upgrade in
  place: prior rows with `ended_at_ms IS NULL` become `interrupted` with a
  bounded end time, and completed rows become `completed`.
- Statuses are `live`, `completed`, `interrupted` and `imported`.
  `LogSessionSummary` now includes optional `name`, `status` and `imported`
  fields alongside the existing app/device/platform, start/end, log/network
  counts and capability metadata.
- **Reconnect:** SDKs using secure session storage resume the same session
  across socket disconnects, Metro reloads and desktop restarts after successful
  pairing. Resuming a session that is still marked live takes it over and closes
  the previous socket. A disconnected session is read-only until its SDK
  resumes it. SDKs without session storage (or whose storage fails) still use
  distinct per-connection sessions.
- **Crash recovery:** on database open, any session still marked `live` is
  marked `interrupted` with `ended_at_ms = max(started_at_ms,
last_log_at_ms, last_network_at_ms)` and pending network requests are marked
  `interrupted` with the existing explicit error message. In-memory test
  databases follow the same recovery path.
- **Interrupted requests on import:** archives may contain a pending request
  captured from a live session; imports convert that request to `interrupted`
  because imported sessions are historical and cannot finish.
- **Rename:** `rename_session(session_id, name)` trims, collapses control
  whitespace and bounds the local display name to 80 characters. Empty input
  clears the custom name and restores the generated label. Renaming never
  modifies captured rows or the session id.
- **Library metadata:** each `SessionLibraryEntry` includes the summary fields
  plus `disk_bytes`, an estimated stored payload byte count computed per
  session across logs, network metadata/details, state, storage, query,
  navigation and command tables. It excludes SQLite indexes/FTS shadow tables
  and is displayed as **Size (est.)**. Global database size in the summary
  strip is the actual SQLite file plus `-wal`/`-shm` size where available.
- `LogSessionSummary` also exposes additive `websocketCount` (derived from
  WebSocket rows) so existing HTTP `networkCount` request totals remain
  unchanged; migration 11 adds nullable `opened_at_ms` and `close_code` columns
  to `network_requests`. Overview HTTP counts/aggregates exclude WebSocket rows.
- **Retention and quotas:** existing per-session/total log and network caps,
  14-day age retention and cascade deletion remain. Sprint 11 adds
  `max_sessions` (default 200, clamp 1–5000) and `max_total_session_bytes`
  (default 512 MiB, clamp 1 KiB–8 GiB). On open, session upsert, disconnect and
  import, the oldest non-live sessions are deleted first until both limits are
  met. Live and resumable session rows are excluded from automatic session
  deletion; their captured logs and network requests still follow capture
  retention and row limits.
- **Deletion:** `delete_session` removes only that session (foreign-key cascade
  across all feature tables), invalidates its resume token and updates worker
  counters. If the session is live, the desktop disconnects it before deleting
  it. The next successful connection starts fresh. The UI explains that
  deleting local SQLite rows is not a guarantee of forensic erasure.

## Session library IPC and UI

Typed Tauri commands (no raw SQL or paths exposed to the webview):

- `list_session_library(query)` — bounded search over name/app/device/platform/
  session id, exact status filter, offset/limit pagination (limit clamp 1–100,
  default 20), newest activity first, per-entry estimated disk bytes.
- `rename_session(session_id, name)`
- `delete_session(session_id)`
- `get_session_storage_usage()` — database bytes, session/log/request counts
  and configured retention limits.
- `search_session_data(session_id, query, limit)` — bounded log/network metadata
  hits for the command palette (limit clamp 1–20, default 8; log previews are
  160 chars and network URLs are 512 chars; no payload bodies).
- `export_session_archive(session_id)` and `import_session_archive()` — native
  file dialogs run in Rust (see below).

The `/sessions` route (`features/sessions/SessionsPage.tsx`) renders a compact
summary strip (sessions, stored logs, stored requests, database size,
retention), search/status toolbar, paginated table with name, application,
device, platform, start, duration, logs, requests, estimated size, status badge
and row actions, plus a footer explaining deletion/read-only semantics. Row
actions are Open, Rename, Export and Delete; rename/delete use confirmation
dialogs and show errors. A clearly labeled fictional `features/demo/demo-sessions.ts`
fixture is used in browser preview with all mutating actions disabled. Live
revisions trigger a debounced refresh, and deletion purges session-scoped
TanStack Query caches.

Opening a session sets an explicit historical selection in the shared active
device store (`selection.historical = true`) so an unrelated live reconnect
under the same device identity cannot replace it. The existing Logs, Network
Requests, Overview, State, Storage, Queries, Navigation and Commands pages
reuse their normal historical/read-only layouts. All remote/action endpoints
already require a live connection and capability; imported and historical
sessions therefore cannot execute commands, edit state/storage, or refetch/
mutate query caches, and show their existing unsupported/unavailable states
instead of reconstructing uncaptured data.

## Indexed search and scoped command palette

Migration 9 creates FTS5 trigram external-content indexes:

- `log_events_fts(message, source, args_json)` backed by `log_events` with
  insert/delete/update triggers.
- `network_requests_fts(url)` backed by `network_requests` with insert/delete/
  update triggers.
- Existing rows are indexed with FTS5 `rebuild` during migration.

Logs and Network search (`query_logs` / `query_network`) use the FTS index for
terms of 3+ characters (escaped quoted phrase query, case-insensitive substring
semantics via the trigram tokenizer) and retain escaped `LIKE` fallback for
shorter terms. Filters, counts and keyset pagination are unchanged. Both
feature pages remain completely separate routes; there is no unified timeline.

The command palette (`Ctrl/Cmd+K`) keeps its existing screen/action groups and
adds, only on the desktop backend:

- **Sessions** group from `list_session_library` (bounded recent/search
  matches); selecting opens that session in the shared workspace.
- **Logs** and **Network Requests** groups from `search_session_data` scoped to
  the currently displayed non-demo session; selecting opens the exact log/
  request through the existing workspace target store in its own page.

Groups are feature-separated and contain bounded metadata only; no full log
arguments, headers or bodies are returned to the palette. Browser preview and
demo fixtures do not call these IPC commands.

## Portable session archive (`reactocrown.session.v1`)

`SessionArchive` is a JSON document with a strict root object:

```json
{
  "format": "reactocrown.session.v1",
  "schemaVersion": 1,
  "exportedAtMs": 1766576000000,
  "truncated": false,
  "session": { "...LogSessionSummary..." },
  "logs": ["...LogDetail..."],
  "network": ["...NetworkDetail..."],
  "stateStores": ["...StateStoreDetail..."],
  "storageProviders": ["...StorageProviderExport..."],
  "queryIntegration": null,
  "queries": [{ "summary": {}, "detail": null }],
  "mutations": [{ "summary": {}, "detail": null }],
  "navigationIntegration": null,
  "navigationState": null,
  "navigationHistory": [],
  "commandRegistry": null,
  "commandExecutions": []
}
```

- **Scope:** one session only; no pairing credentials, device aliases or data
  from other sessions. Every section is re-bounded on export with sensitive
  keys/text patterns and the current pairing credential as a literal secret;
  logs/network/storage/state/query caps still apply and set `truncated`.
- **Validation and limits:** `parse_session_archive(bytes, config)` enforces
  `max_import_bytes` (default 64 MiB) before parsing, requires the exact format
  and `schemaVersion == 1`, rejects unknown root fields, validates session id
  and record counts against storage caps, caps total records at 300,000, and
  requires valid ids for logs/network/state/storage/query/navigation/command
  records. Unsupported future versions return a clear version error; malformed
  JSON/format returns an invalid-format error; oversized or over-limit archives
  are rejected without touching SQLite.
- **Duplicate strategy:** imports never overwrite or modify existing sessions.
  If the original session id is unused it is preserved; if it already exists a
  new unique id `<stem>-copy<n>` is generated and the result reports
  `duplicate: true` with `originalSessionId` and `sessionId`.
- **Import behavior:** imported rows are re-bounded through the same
  per-feature storage helpers with the current pairing credential and written
  into a new session marked `status = 'imported'`, `imported = true`, with an
  end timestamp and read-only historical semantics. State/storage/query/
  navigation/command histories are restored within configured caps. Partial
  failures delete the fresh session and never affect existing data.
- **Bounded file IO:** export writes via `serde_json::to_writer` to a
  `BufWriter` wrapped in a byte-counting limit writer (`max_export_bytes`,
  default 128 MiB) into a temporary file beside the chosen target, restricts it
  to `0600` on Unix and atomically renames it. Import checks file metadata is a
  regular `.json` file within `max_import_bytes`, reads with a hard `take(limit
  - 1)` bound and parses bounded bytes.
- **Scoped file dialogs:** the Tauri dialog plugin is invoked **only from Rust
  commands** (`app.dialog().file()...`) with a `.json` filter; the webview never
  receives a dialog/path permission, a path argument or a raw filesystem
  command. Native dialogs are the only source of import/export paths; export
  requires a `.json` extension and import rejects non-`.json`/non-file paths.
- **No code execution:** archives are plain JSON data; no URLs, scripts, HTML
  or external resources are evaluated or rendered as markup.

## Tests and checks

- Storage unit tests cover migration 9/version 9 tables and FTS rebuild, session
  library rename/search/pagination/delete, FTS and short-term fallback search,
  crash recovery to `interrupted`, session-count and byte-budget retention,
  full archive export/import round-trip across all inspector sections,
  duplicate import ids, bounding of logs/network/state/storage/query values and
  malformed/invalid/oversized/future-version/unknown-field rejection.
- Desktop UI tests cover the fictional preview Sessions page, desktop library
  summary/search/open/rename/export, delete confirmation/cancel and import
  success/error states, plus command palette feature-separated search groups
  and exact log/network/session navigation targets.
- Tauri compile/clippy checks cover new commands and the Rust-only dialog
  integration; native window/file dialogs require a display session and are
  listed in the Sprint 11 report / owner checklist.
