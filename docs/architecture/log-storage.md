# Persistent log storage and Logs inspector (Sprint 03)

Status: implemented in Sprint 03; Sprint 04 adds network tables in migration 2
(see [network-capture.md](network-capture.md) for the network storage
schema/queries). Covers `crates/storage`, log ingestion in
`crates/core`, the Tauri log commands in
`apps/desktop/src-tauri/src/server_manager.rs`, the React Logs inspector in
`apps/desktop/src/features/logs/` and the opt-in console hook in
`packages/core/src/console.ts`.

## Responsibilities and boundaries

```text
Expo / React Native app (opt-in console hook or explicit SDK methods)
  -> @reactocrown/core (redaction + bounds + batching)
  -> crates/server (authenticated, validated event.batch)
  -> crates/core (session-scoped normalization, dedupe, bounded preview)
       ├─ non-blocking bounded enqueue ──> crates/storage worker thread
       │                                     └─ SQLite WAL database
       └─ broadcast CoreEvent::Log         └─ Tauri status includes storage health
  -> Tauri commands (typed, bounded) + coalesced live trigger channel
  -> React Logs inspector (TanStack Query + TanStack Virtual, metadata pages)
```

- The SQLite connection is owned exclusively by one dedicated worker thread in
  `reactocrown-storage`. The server and UI never hold a connection or raw SQL.
- `crates/core` attaches storage with `Core::with_storage_and_ttl`. Writes are
  enqueued in order (session upsert, batches, dropped counters, end session)
  through a bounded Tokio MPSC channel; the worker groups consecutive log
  inserts (up to 1,024 events) into one transaction.
- The core keeps its existing bounded 200-log in-memory preview for connection
  cards. The Logs inspector does not read that preview: it queries persisted
  metadata pages from SQLite and loads full details on demand.
- The live Tauri channel remains a coalesced **trigger**; if channel updates
  are dropped the UI catches up by querying SQLite with the newer cursor, then
  surfaces the drop count. Loss indicators never hide data loss.

## Database location, migrations and privacy

- Default path on Linux:
  `~/.local/share/dev.reactocrown.desktop/reactocrown.sqlite3`
  (`app_data_dir()/reactocrown.sqlite3`). On Unix the database and sidecar files
  are restricted to mode `0600`; exports use `0600`. No path or SQL is exposed
  to the webview.
- `PRAGMA foreign_keys = ON`, `busy_timeout = 5 s`, WAL journal mode and
  `synchronous = NORMAL` for on-disk databases.
- Migrations are tracked in `schema_migrations(version, applied_at_ms)`.
  Migration 1 creates:
  - `applications(id, name, version, platform, first_seen_at_ms, last_seen_at_ms,
UNIQUE(name, version, platform))`
  - `devices(id, identity_key UNIQUE, name, platform, os_version,
first_seen_at_ms, last_seen_at_ms)`
  - `sessions(id TEXT PRIMARY KEY, application_ref_id, device_ref_id,
client_name, client_version, capabilities_json, app_name, app_version,
platform, device_name, device_id, os_version, runtime_version,
started_at_ms, ended_at_ms, event_count, dropped_reported, last_log_at_ms,
created_at_ms)`
  - `log_events(id INTEGER PRIMARY KEY AUTOINCREMENT, session_id REFERENCES
sessions(id) ON DELETE CASCADE, event_id, timestamp_ms, received_at_ms,
level, source, message, message_truncated, args_json, args_truncated,
stack, stack_truncated, repeat_key, payload_bytes,
UNIQUE(session_id, event_id))`
  - Indexes: `log_events(session_id, id)`,
    `log_events(session_id, level, id)`, `log_events(session_id, source, id)`.
  - `sessions_activity_idx` on `started_at_ms`.
- `event_id` uniqueness is scoped to a session; the worker uses
  `INSERT OR IGNORE` so replaying a duplicate event ID is harmless.

### Sanitization and bounds

- Redaction happens in the SDK before queueing/batching when **Show sensitive
  values** is off (the default is on, so built-in and desktop-configured rules
  are skipped for new captures). The engine applies a second pass in redacted
  mode and validates bounds in both modes; exports always re-redact:
  - sensitive JSON keys (authorization, cookie, token/password/secret/PIN,
    API keys, session IDs, card/SSN-like keys) are replaced with `[redacted]`
    recursively in structured arguments while redaction is active;
  - common `Bearer`, `key=value`, `key: value` and query-parameter patterns are
    masked in text;
  - the current pairing credential is passed as an extra literal secret and is
    removed from captured messages/stacks.
- Stored detail bounds: message `8,192` characters, source `128`, stack
  `8,192`, structured arguments serialized JSON `32 KiB`. Larger arguments are
  replaced with an explicit truncation marker and the row carries
  `argsTruncated = true`. The list page transfers only a `300`-character
  message preview (`previewTruncated` is explicit) and never full payloads.
- The worker recomputes a deterministic `repeat_key` hash from level + source +
  message so adjacent grouping uses the complete stored message, not the list
  preview.
- Control characters are rendered as text only; nothing captured is treated as
  HTML or evaluated. Pairing credentials never enter the database or exports.

## Queries, cursors and client cache bounds

- Rows are ordered by the autoincrement `log_events.id` (arrival order) so live
  appends are strictly monotonic even if client clocks skew. The displayed
  timestamp remains the client event time and the inspector also shows the
  server receive time when it differs.
- Keyset pagination by `id`:
  - `direction: "latest"` returns the newest `limit` matching rows in ascending
    display order.
  - `direction: "older"` with `cursorId` returns rows with `id < cursorId`
    (ascending after query).
  - `direction: "newer"` with `cursorId` returns rows with `id > cursorId`.
  - `limit` is clamped to `1..=500`; the UI requests 250 for initial/older
    pages and 500 for newer catch-up pages.
- Filters: `level`, exact `source`, and `search` (case-insensitive substring
  match with escaped `%`/`_` wildcards over message, source and structured
  arguments). `matchedCount` reflects the active filters while `facets`
  (total, per-level counts, distinct sources up to 200, dropped events) reflects
  the whole session for filter-pill counts.
- The UI merges pages in memory with a hard cap of `12,000` metadata rows
  (including a cap notice). Older pages are loaded on scroll with a prepend
  scroll anchor. Full details are fetched by `(sessionId, eventId)` through
  TanStack Query with a 60-second bounded cache; list queries use 30-second
  cache and no full payloads.
- Search: Sprint 11 migration 9 adds the `log_events_fts` FTS5 trigram
  external-content index (message/source/args) kept in sync by triggers;
  terms of 3+ characters use indexed `MATCH` queries and shorter terms use the
  escaped `LIKE` fallback. See [sessions.md](sessions.md). In a Sprint 03
  debug-build storage test with 10,000 in-memory synthetic logs, batch
  insertion took ~757 ms, latest page ~15.5 ms and a single-match search
  ~53.6 ms; release-mode and 100k-row benchmarks remain Sprint 13 work.

## Retention, clear and export

- `StorageConfig` defaults: `max_logs_per_session = 100,000`,
  `max_total_logs = 200,000`, `retention_days = 14`, message/stack caps above,
  `max_export_logs = 100,000`, worker channel capacity `512` commands.
  Session/global overflow evicts the oldest rows and updates session counts.
  Sessions whose last activity is older than `retention_days` are pruned on
  database open (`0` disables age cleanup for tests). These values are
  engine-level in Sprint 03; Settings control lands in Sprint 12.
- `clear_session_logs(sessionId)` deletes only that session's `log_events`
  rows, resets its stored count/last log time and keeps other sessions. A live
  session keeps receiving new logs after a clear. The UI requires confirmation
  and explains that deletion is not forensic erasure.
- Export writes `reactocrown.logs.v1` pretty JSON into
  `app_data_dir()/exports/reactocrown-logs-<session>-<timestamp>.json` (mode
  `0600`) with session metadata and up to `max_export_logs` full sanitized log
  details; `truncated` reports if the export cap was reached. Exports never
  include pairing credentials. Save-dialog/import tooling arrives with Sessions
  in Sprint 11.

## Storage errors and loss accounting

- Opening failure or a worker error updates `StorageHealth` (`ok`, `error`,
  `droppedWrites`, `writeBatches`, `logEventsWritten`). The Tauri status snapshot
  includes it; the live bridge also polls for health changes so the Logs screen
  shows a visible storage alert without waiting for another event.
- When the bounded command channel is full, enqueueing fails non-blockingly,
  increments `droppedWrites` by the batch size and records a safe error string
  for the UI instead of growing memory.
- SDK queue drops are reported in session `dropped_reported` and shown as a
  loss notice. Channel coalescing drops are shown as "coalesced — rows are
  synced from local storage" because persistence is independent of the channel.

## Logs inspector behavior (Figma-derived)

- Header: title/badge (LIVE, PAUSED, HISTORY or Demo fixture), runtime console
  subtitle, session selector (live session, recent stored sessions, fictional
  demo fixture), sanitized Export, and confirmed Clear.
- Toolbar: search with `Ctrl/Cmd+F`, source filter, Pause/Resume live view,
  Auto-scroll switch, Word wrap toggle, timestamp display selector (clock,
  date + time, elapsed). Level pills show session counts for All/Trace/Debug/
  Info/Warning/Error.
- Live pause freezes the visible window while capture continues in SQLite;
  resuming catches up from the newer cursor. Auto-scroll off accumulates a
  "N new logs" indicator that jumps to the latest loaded rows.
- Virtualized rows use TanStack Virtual, 30 px fixed rows (dynamic measurement
  when wrapped), adjacency-based repeated-message grouping with a `×N` badge,
  row selection, selection indicator and keyboard activation.
- Inspector: Level badge, timestamp with offset, sequence, full message,
  truncation badges, source/device/application/session/timestamp fields, stack
  trace code block with copy, structured data JSON viewer with copy, footer
  copy-message/stack/JSON controls, Escape close, dock right/bottom and
  persisted keyboard/pointer resizing.
- States: loading sessions/log pages, storage unavailable/error, connected
  with zero events, cleared/empty historical session, no filter matches,
  detail loading/error/not-found, demo fixture, browser-preview explanation.
- Demo fixture stays clearly labeled (Demo fixture badge, "Fixture preview · no
  live capture", "In-memory fixture") and is excluded from export/clear.

## Console interception and logging SDK additions

- `ReactoCrownConfig.consoleCapture?: boolean | { enabled?: boolean; levels?:
Array<"trace"|"debug"|"log"|"info"|"warn"|"error"> }`, disabled by default.
- `console.trace/debug/log/info/warn/error` map to trace/debug/info/info/
  warning/error with source `console.<method>`. Original console behavior,
  arguments, return value and `this` are preserved.
- A single shared hook is stored on `globalThis` under
  `Symbol.for("reactocrown.consoleHook.v1")`, so multiple clients and Fast
  Refresh module re-evaluations do not wrap methods twice. A re-entrancy depth
  guard prevents recursive capture if an original console method calls another
  wrapped method. Disconnecting the last listener restores the original
  functions; disabled mode installs nothing.
- Error values keep their stack; non-string first arguments are safely
  serialized into a bounded redacted message while all original arguments are
  passed through the normal serializer (circular values become
  `"[Circular]"`, oversized/deep structures are bounded).
- Message/source/stack truncation now reserves space for the truncation marker
  so sanitized text remains within the protocol character limits.

## Tests and verification hooks

- `crates/storage`: migration/reopen persistence, keyset cursor boundaries,
  session scoping, sanitization and export, retention (per-session, global,
  age), clear isolation, unknown-session errors, 10,000-log high-volume fixture
  and measured timings.
- `crates/core`: attached-storage persistence and second-pass redaction of the
  pairing credential/sensitive fields; dropped-event accounting and duplicate
  IDs; existing protocol/server/core suites remain green.
- `packages/core/test/console.test.ts`: disabled mode inert, all level mappings,
  original behavior preserved, shared hook/no duplicate wrappers, last-listener
  restoration, recursion guard, circular/error serialization.
- `apps/desktop`: Logs demo fixture and desktop-storage tests covering lazy
  detail loading, filters, export, confirmed scoped clear, paused live view,
  resume catch-up, unseen indicator, connected-empty, storage error banner and
  no-session states; ServerManager tests cover storage health/status and log
  commands.
