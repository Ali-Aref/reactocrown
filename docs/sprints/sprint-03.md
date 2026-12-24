# Sprint 03 — SQLite event storage and Logs inspector

**Date:** 2026-12-24
**Status:** Completed for Sprint 03 scope on Linux; owner acceptance pending
**Plan:** `docs/plans/project-plan.md` (Sprint 03 only; no Sprint 04+ work started)

## Goal and status

Delivered persistent, sanitized local log storage and the complete Logs
inspector: a SQLite worker crate with migrations, bounded retention, keyset
pagination and export; core ingestion into storage; typed Tauri log commands
and status/health; a Figma-derived Logs screen with filters, search, live
pause/resume, auto-scroll, word wrap, timestamp modes, repeated-message
grouping, lazy detail inspection, copy, sanitized export and confirmed scoped
clear; opt-in reversible console interception in the SDK; and a playground Log
lab for every level, nested/circular objects, error stacks, long messages,
console capture and controlled 1,000/10,000-log bursts.

Verified on Linux in this environment:

- All automated checks pass: formatting, ESLint, strict TypeScript for 5
  packages, Clippy (`-D warnings`), 83 desktop UI tests, 35 SDK tests, 59 Rust
  tests (16 desktop, 12 core, 7 protocol, 16 server, 8 storage), 5 TS + 7 Rust
  protocol contract tests, 2 real TS SDK ↔ Rust loopback integration tests, web
  production build and Android Metro export.
- Native Tauri debug binary built and launched with an isolated app-data
  directory: SQLite database created with Unix mode `0600` (plus `-wal`/`-shm`
  sidecars), WAL enabled, bundled loopback server running. A seeded stored
  session survived a full process restart and was loaded through the real
  Tauri commands into the Logs inspector showing the HISTORY badge, session
  selector, rows, counts, sidebar count and status bar; screenshot saved.
  A deliberately invalid profile exercised the visible storage-error state and
  Retry action; screenshot saved.
- Storage performance fixture (debug test runner, in-memory SQLite, Linux):
  10,000 logs inserted in 100 batches of 100 in ~757 ms; latest 250-row page
  ~15.5 ms; single-match search across 10,000 rows ~53.6 ms.

Not verified in this sprint: physical Android/Expo execution of the new Log lab
(Android Metro export only; no Gradle install/device run this sprint), release
native build/memory baseline, UI responsiveness under an actual 10,000-event
live burst, and Windows/macOS/iOS. See known limitations.

## Figma references

Figma file **ReactoCrown**, read directly through the open Figwright plugin
(plugin 0.7.0 vs server 0.8.1; the plugin warns results are unverified because
of version skew; captures were visually cross-checked). Sprint 03 references
were exported from the file to `docs/screenshots/sprint-03/figma/`.

| Area                      | Figma node / frame                                                                                                                                                                  | What was used / matched                                                                                                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs screen / page 06     | `2:36370` — `Logs / 1440×900 — Live` (page `1:99`)                                                                                                                                  | Page header height/typography, LIVE badge, mono subtitle, session selector + header actions, Logs workspace split, inspector docking, status bar integration.                                                                                            |
| Logs toolbar              | `2:36415` — `Logs toolbar` (`2:36441` search + kbd, `2:36442` source select, `2:36443` Pause, `2:36444` auto-scroll switch, `2:36445` wrap icon button, `2:36446` timestamp select) | 42 px toolbar, 30 px controls, search with Shortcut Kbd, source select, Pause/Resume, auto-scroll switch, word-wrap toggle, clock-icon timestamp display select (clock / date+time / elapsed).                                                           |
| Level filters             | `2:36416` — `Log level filters` (`2:36447`–`2:36452`)                                                                                                                               | All/Trace/Debug/Info/Warning/Error pill buttons with semantic level dot, active selected surface, per-level counts; right-aligned capture status.                                                                                                        |
| Log list / footer         | `2:36455` — `Log list panel` (`2:36529` header, `2:36530` rows, `2:36531` footer)                                                                                                   | 28 px sticky header, 30 px dense rows (dynamic height with wrap), selection tint + 2 px teal left indicator, message preview truncation, repeat-count column, 24 px footer with counts and storage/fixture label.                                        |
| Detail inspector / Log    | `2:36456` — `Detail inspector / Log` (`2:36532` header, `2:36533` content, `2:36535` actions)                                                                                       | 38 px inspector header with dock/close controls, level pill + full timestamp + sequence, Message / Source / Stack trace / Structured data sections with copy affordances, JSON viewer syntax colors, 42 px footer with Copy message / Copy stack / JSON. |
| Connected, no events      | `2:42027` `Edge / Connected with no events` (`2:42058`)                                                                                                                             | Terminal icon empty state: “No events captured yet” naming the connected device and explaining logs appear as the SDK emits them.                                                                                                                        |
| No search results         | `2:42028` `Edge / No search results` (`2:42060`)                                                                                                                                    | SearchX empty state naming the query (`No logs match “…“`), explaining search covers messages/sources/structured data, with Clear filters action restoring focus.                                                                                        |
| Paused capture            | `2:42036` `Edge / Paused capture`                                                                                                                                                   | Warning PAUSED badge/banner, explicit “Capture continues in local storage” copy and Resume control in both toolbar and banner.                                                                                                                           |
| Truncated / large payload | `2:42040` `Edge / Truncated payload` and `2:42027` large payload patterns                                                                                                           | Explicit message/args/stack truncation badges in detail, list preview truncation marker, 300-char metadata previews and 32 KiB stored-args cap instead of silently shortening data.                                                                      |
| Historical read-only      | `2:42037` `Edge / Historical read-only`                                                                                                                                             | HISTORY badge, session selector, historical read-only status copy, disabled live Pause/auto-scroll, read-only footer label and status bar “historical · read-only”.                                                                                      |
| Dialog/toast/components   | Page 02 `1:95` and page 15 (`2:42025`, `2:42023` patterns)                                                                                                                          | Reused approved Button, Badge, Select, Switch, Input, Kbd, Tooltip styling, Dialog surface and toast patterns for the clear confirmation and export toast; no new visual language introduced.                                                            |

### Approved deviations and honest states

- **Clear affordance:** the approved live Logs frame has a session selector and
  Export in header actions; the plan requires Clear. Clear was added as the
  compact secondary button next to Export using approved button/badge tokens.
  Demo fixture rows cannot be cleared or exported.
- **Session selector:** implemented as a basic live/recent stored session
  selector plus `Demo fixture (fictional)` option as required for Sprint 03
  (“basic last-session selector”); full Sessions library/management remains
  Sprint 11.
- **Source inspector fields:** Figma shows Module/Component/File fields. The v1
  protocol captures `source` (not component/file frames), so the inspector
  shows Source, Level, Device, Application, Session, Timestamp and Received
  instead of inventing unavailable file/component values.
- **Redacted header state:** the Network-specific REDACTED-header edge frame
  does not map to Logs; structured data displays the SDK/storage
  `[redacted]` values in the JSON tree and never reveals masked material.
- **Repeat grouping:** adjacent logs are grouped by a deterministic engine hash
  of level + source + full message. The latest adjacent event is the visible
  representative with a `×N` badge and first-occurrence timestamp tooltip;
  non-adjacent identical logs remain separate groups.
- **Storage failure visibility:** a storage open/migration/queue failure is
  surfaced as a real error banner + empty state (browser preview and native
  error capture) rather than a silent demo fallback.
- **Persistence edge:** the Logs selection context store updates shell chrome
  only while viewing Logs; multi-device switching and workspace-wide session
  semantics arrive in Sprint 05/11.
- **Export file destination:** exports are written by the Tauri backend to
  `app-data/exports/reactocrown-logs-<session>-<timestamp>.json` (mode `0600`)
  because scoped file-save dialogs and import format are Sprint 11 scope; no
  dialog plugin/capability was added.
- **Demo fixture:** retained only as a clearly labeled fictional option
  (`Demo fixture` badge, `Fixture preview · no live capture`, `In-memory
fixture`, disabled export/clear) and isolated from SQLite storage.
- **Browser preview:** honest `Desktop app required`/demo-only states; it
  never fabricates stored sessions or a server.

## Implemented

### `crates/storage` (new crate)

- Added workspace member with `rusqlite 0.37.0` (`bundled` SQLite, no system
  SQLite package required) and design doc `docs/architecture/log-storage.md`.
- Dedicated OS worker thread owns the `rusqlite::Connection`; producers enqueue
  through a bounded Tokio MPSC channel (capacity 512), consecutive log inserts
  coalesce up to 1,024 events into one transaction. WAL journal,
  `foreign_keys=ON`, 5 s busy timeout, `synchronous=NORMAL` for on-disk files.
- Migration tracking (`schema_migrations`) with migration 1 creating
  `applications`, `devices`, `sessions` and `log_events` tables plus session
  activity, session/time, level and source indexes; event IDs unique per
  session (`INSERT OR IGNORE`). Database/WAL/SHM files restricted to `0600` on
  Unix.
- Normalization and second-pass redaction before persistence/export:
  sensitive JSON keys, common text/key-value/Bearer/query secret patterns and
  literal pairing credential removed; stored bounds message 8,192 chars,
  source 128, stack 8,192, args JSON 32 KiB with explicit truncation flags;
  metadata list preview capped at 300 chars; deterministic `repeat_key` hash
  from full level/source/message.
- Keyset cursor queries (`latest` / `older` / `newer`) by monotonic row id,
  limit clamped to 1..500, level/source filters, escaped case-insensitive
  substring search over message/source/args JSON, `matchedCount`, session facet
  counts by level, distinct sources (up to 200) and dropped-reported counter.
- Detail fetch by `(sessionId, eventId)` returns full message/args/stack/flags.
- Retention: defaults 100,000 logs/session, 200,000 total, 14 days;
  per-session/global oldest eviction updates session counts; age cleanup on
  open; configurable through `StorageConfig` (UI controls later in Sprint 12).
- Scoped `clear_session_logs` deletes only one session’s events and resets its
  count; other sessions remain.
- Sanitized export document `reactocrown.logs.v1` (session metadata + full
  sanitized logs, capped at 100,000 rows with `truncated` flag).
- `StorageHealth` (`ok`, `error`, `droppedWrites`, `writeBatches`,
  `logEventsWritten`) updated from worker errors and non-blocking enqueue
  overflow; `flush()` for deterministic tests/shutdown draining.

### `crates/core`

- Added dependency on `reactocrown-storage`; `Core::with_storage_and_ttl`
  attaches storage while keeping existing constructors storage-free for server
  tests. Session registration, device-info metadata updates, session end,
  dropped-event counters and accepted log batches enqueue into storage in
  order; captured logs include full bounded message/args/stack and pass
  second-pass redaction including the current pairing credential.
- `CoreSnapshot` now exposes `storage_health`; existing 200-log preview ring is
  retained only for connection status cards and existing server tests.
- Added attached-storage persistence/redaction and duplicate/drop accounting
  tests (12 core tests total).

### Tauri backend (`apps/desktop/src-tauri`)

- Opens `reactocrown.sqlite3` and exports directory under the OS app-data path;
  open failures are stored and reported in `ServerStatus.storage` with a safe
  message instead of crashing startup.
- New commands: `get_storage_health`, `list_log_sessions`, `query_logs`,
  `get_log_detail`, `clear_session_logs`, `export_session_logs` (validated
  session filename, atomic write to `exports/`, `0600` on Unix). Existing
  connection commands/flow unchanged.
- `ServerStatus` includes optional storage health; live bridge detects health
  changes on its 50 ms tick and sends status updates so storage errors appear
  live. Added manager tests for storage health/status and log commands.

### Core SDK (`packages/core`) and React Native package

- Added opt-in `consoleCapture?: boolean | { enabled?, levels? }` (off by
  default) in `console.ts`: maps `trace/debug/log/info/warn/error` to protocol
  levels, preserves original console behavior/args/`this`/return, captures
  source `console.<method>`, keeps Error stacks, safe-serializes circular/deep
  values, masks sensitive keys via normal serializer/redactor and guards
  recursion. One shared hook stored under `Symbol.for("reactocrown.consoleHook.v1")`
  prevents duplicate wrapping across clients/Fast Refresh; last unsubscribe
  restores original methods; disabled mode is completely inert.
- Bounded text truncation now reserves marker length so message/source/stack
  stay within protocol limits; queue config accepts bounded bursts up to 20,000
  events/16 MB (defaults remain 500 events/512 KiB/60 s).
- Added 5 console lifecycle/serialization tests (SDK suite: 5 files/35 tests).

### Desktop Logs inspector (`apps/desktop/src/features/logs/`)

- Added TanStack Query (`5.108.9`) and TanStack Virtual (`3.15.4`) pinned in
  desktop `package.json`; bounded `QueryClient` in `app/query-client.ts`
  (30 s list cache, 60 s detail cache, no window-focus refetch).
- `log-types.ts`, `log-format.ts`, `logs-ipc.ts`, `logs-selection-store.ts`:
  typed Tauri command wrappers, row/detail/session types, timestamp formatting,
  demo conversions, facets and pure adjacent grouping helper with tests.
- `LogsPage.tsx`: session selector (live, recent stored, demo fixture), live/
  history/paused badges, export and clear actions with confirmation dialog,
  session loading/error/empty states, storage error banner, context publishing
  for shell chrome.
- `LogsWorkspace.tsx`: Figma toolbar (search with `Ctrl/Cmd+F`, source, Pause/
  Resume, auto-scroll, word wrap, timestamp display), level pills with counts,
  Paused banner, loss/coalescing notice, storage health notice, list/footer and
  inspector split with persisted right/bottom docking and resize.
- `LogsTable.tsx`: TanStack Virtualized table with sticky header, 30 px rows or
  measured wrapped rows, selection, keyboard activation, repeated `×N` groups,
  unseen-new-logs jump button, prepend scroll anchor and cache/window cap notice.
- Storage controller: 250-row metadata pages, 500-row newer catch-up pages,
  keyset older loading with 12,000-row cap, live channel treated as coalesced
  trigger with 120 ms throttle + 2.5 s safety sync, pause freeze/resume catch-up,
  live auto-scroll/unseen count, explicit query/detail errors and retry.
- `LogDetail.tsx`: lazy-loaded inspector with loading/error/not-found states,
  full message, truncation badges, source/device/application/session/timestamps,
  stack trace, structured JSON viewer and footer copy actions.
- Updated connection/title/sidebar/status chrome descriptions for persisted
  logs; removed obsolete `LivePreviewPanel`; updated demo fixture tests and
  added desktop storage tests (filters, lazy detail, export, confirmed scoped
  clear, pause/resume, unseen indicator, loss notice, connected-empty, storage
  error, no-session/demo states) and `log-format.test.ts`.

### Playground

- `apps/playground/src/crown.ts`: explicitly enables `consoleCapture: true`,
  bounded queue `maxEvents: 20_000` / `16 MB` / `60 s`, batch 100 events /
  64 KiB / 250 ms for controlled bursts; still development-only and guarded.
- `apps/playground/App.tsx`: new **Log lab · Sprint 03** card with buttons for
  trace/debug/info/warning/error, nested + circular object (with synthetic
  sensitive fields), Error + stack, long message, `console.info()` through the
  opt-in hook, and controlled 1,000/10,000 synthetic log bursts with progress
  and Cancel. All data is synthetic. Updated setup hint for persisted Logs.
- Android Metro export verified (`608` modules, 1.6 MB Hermes bundle); native
  Gradle rebuild/install was not re-run this sprint.

### Documentation and Figma captures

- Added `docs/architecture/log-storage.md`; updated `docs/architecture/desktop-shell.md`,
  `README.md`, `apps/desktop/README.md`, `docs/README.md`,
  `docs/prerequisites.md` (bundled SQLite/C compiler note).
- Saved approved Figma references in `docs/screenshots/sprint-03/figma/` and
  browser-preview/native captures in `docs/screenshots/sprint-03/`.

## Architecture and dependency decisions

| Layer                 | Decision                                                                                                               | Why / trade-off                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| SQLite binding        | `rusqlite 0.37.0` with `bundled` (adds `libsqlite3-sys 0.35.0` etc. to `Cargo.lock`)                                   | Single local file, no external service or daemon, bundled SQLite avoids system package drift; builds need a C compiler already required by Rust.     |
| Worker model          | Dedicated OS thread + bounded Tokio MPSC channel; coalesced insert transactions                                        | Keeps SQLite off the async runtime, gives explicit queue bounds/health; synchronous core ingestion stays non-blocking with dropped-write accounting. |
| Ordering/cursors      | Autoincrement row id (arrival order), keyset pages, arrival-stable live newer cursor                                   | No duplicates/gaps from timestamp skew; time remains displayed client event time; newest-first browsing uses explicit `older` cursor.                |
| Search                | Escaped `LIKE` across message/source/args JSON with session/level/source indexes                                       | No new FTS extension/dependency in Sprint 03; fits measured 10k fixture; FTS/avoid full scan can be revisited at 100k/performance gate.              |
| Frontend data/caching | `@tanstack/react-query 5.108.9`, `@tanstack/react-virtual 3.15.4`                                                      | Plan-selected stack; metadata-only pages, 12k row cap, lazy 60 s detail cache, virtualized rows.                                                     |
| Export location       | Backend writes sanitized JSON under `app-data/exports/` (`0600`)                                                       | No filesystem/dialog capability added to webview; save-dialog/import workflow deferred to Sprint 11.                                                 |
| Console interception  | Global symbol hook + listener set + recursion depth guard, installed on create/connect, removed on disconnect/terminal | Preserves app behavior, avoids duplicate Fast Refresh wrappers, stays inert in disabled builds.                                                      |
| Excluded features     | No Storybook, Reactotron, Timeline, Image Overlay, network/state/storage/query/navigation/commands inspectors yet      | Scope discipline; demo fixtures remain isolated.                                                                                                     |

### Local build environment note

As in Sprint 02, native Tauri checks used the existing userland sysroot
(`/tmp/opencode/rust-env.sh`) because the host lacks GTK/WebKit development
packages and passwordless sudo. No system packages or security settings were
changed. Android bundle export used the existing workspace tooling.

## How to run

```bash
pnpm install
pnpm dev:desktop                 # native Tauri app; embedded server auto-starts on saved port (9090)
# or browser preview (no server/storage): pnpm dev:web -> http://127.0.0.1:1420

# Android playground (rebuild/install dev client once after JS changes if not using Metro reload):
pnpm playground:android
pnpm dev:playground              # later launches: Metro dev-client server
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
```

Checks:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, TS typecheck, Clippy
pnpm test                        # Desktop UI + SDK + Rust workspace tests
pnpm test:contracts              # Shared protocol fixtures (TS + Rust)
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust test
pnpm build:web
pnpm --filter @reactocrown/desktop exec tauri build --debug --no-bundle
pnpm --filter @reactocrown/playground export:android
```

## Automated verification

Executed on 2026-12-24 (Linux; native Rust/Tauri commands via the userland
sysroot env where needed). Final results after the last code/doc change:

| Command                                                                                                    | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                                                                        | Pass (Prettier + rustfmt; all matched files)                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm lint`                                                                                                | Pass — ESLint 0 errors, 0 warnings                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `pnpm typecheck`                                                                                           | Pass — 5 packages (protocol, core, react-native, playground, desktop)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `pnpm rust:clippy`                                                                                         | Pass — workspace all targets `-D warnings`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `pnpm check`                                                                                               | Pass (format + lint + typecheck + clippy)                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm test:ui`                                                                                             | Pass — 18 files / 83 tests (including 5 Logs storage tests, 5 demo Logs tests, 3 log-format tests, existing shell/connection/device/app regressions)                                                                                                                                                                                                                                                                                                                                           |
| `pnpm test:sdk`                                                                                            | Pass — 5 files / 35 tests (console interception, disabled mode, redaction/serialization, queue/reconnect/heartbeat, extensions, RN)                                                                                                                                                                                                                                                                                                                                                            |
| `pnpm test:contracts`                                                                                      | Pass — 5 TS fixture tests + 7 Rust protocol fixture tests                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm test:integration`                                                                                    | Pass — 1 file / 2 tests: real TS SDK ↔ Rust server over loopback including restart/reconnect and unauthorized rejection                                                                                                                                                                                                                                                                                                                                                                        |
| `cargo test --workspace`                                                                                   | Pass — 59 tests: desktop 16 (11 preferences + 5 manager/storage), core 12, protocol 7, server 16, storage 8 (+ doc-tests)                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm test`                                                                                                | Pass — desktop UI + SDK + Rust workspace suites                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `pnpm build:web`                                                                                           | Pass — Vite 7.3.8; JS 692.88 kB raw / 209.25 kB gzip, CSS 54.74 kB / 18.95 kB gzip; `>500 kB` chunk warning remains (not an error)                                                                                                                                                                                                                                                                                                                                                             |
| `pnpm --filter @reactocrown/desktop exec tauri build --debug --no-bundle`                                  | Pass — debug native binary built in ~3.6 s frontend + ~13 s Rust (after dependencies), at `target/debug/reactocrown`                                                                                                                                                                                                                                                                                                                                                                           |
| `pnpm --filter @reactocrown/playground export:android`                                                     | Pass — Metro bundled `apps/playground/index.ts` (608 modules) to 1.6 MB Hermes `.hbc`                                                                                                                                                                                                                                                                                                                                                                                                          |
| Storage high-volume fixture (`cargo test -p reactocrown-storage handles_ten_thousand_logs -- --nocapture`) | Pass — debug in-memory SQLite: 10,000 logs inserted in ~757 ms (100 batches of 100), latest 250-row page ~15.5 ms, single-match search ~53.6 ms; all older/latest/search assertions correct                                                                                                                                                                                                                                                                                                    |
| Native desktop SQLite/storage smoke (Linux X11, debug binary, isolated `XDG_DATA_HOME`)                    | Pass — DB created at app-data `reactocrown.sqlite3` (`0600`) with `-wal`/`-shm` also `0600`; server running; seeded historical session reopened after full process restart with HISTORY badge, session selector, 3 rows, counts, sidebar count, title bar “Stored session / Orbit Tasks 1.0.0 · Pixel 8 · historical (read-only)”, status bar “historical · read-only”, “Capture: Read-only history”, “3 stored logs”. Screenshot: `docs/screenshots/sprint-03/native-desktop-logs-stored.png` |
| Native storage-error state                                                                                 | Pass — an invalid profile (migration marker missing) produced a visible alert banner “Local log storage issue…” plus “Local log storage unavailable” empty state with Retry; server remained running. Screenshot: `docs/screenshots/sprint-03/native-desktop-storage-error.png`                                                                                                                                                                                                                |
| Browser-preview visual captures                                                                            | Pass — Logs demo workspace at 1440×900 and 1024×700 reviewed against Figma references: `docs/screenshots/sprint-03/app-logs-demo-dark-1440x900.png`, `app-logs-demo-dark-1024x700.png`                                                                                                                                                                                                                                                                                                         |

Test coverage summary: storage migrations/reopen, cursor boundaries
(latest/older/newer), session scoping, filters/search, truncation/export
sanitization, retention (per-session/global/age), clear isolation,
unknown-session errors, 10k fixture; core attached-storage persistence,
pairing-credential redaction, drop/duplicate accounting; Tauri manager storage
health/init errors and log commands; SDK console disabled mode, original
console preservation, shared hook/Fast Refresh safety, recursion guard,
level/stack/redaction; Logs UI filters, lazy detail, export/confirmed clear,
pause/resume catch-up, unseen indicator, loss/storage-error/empty states and
regression coverage of shell/theme/dialog/routing/keyboard.

Not run/blocked here: Windows/macOS/iOS, physical Android rebuild/install and
on-device Log lab verification, release-mode native baseline/memory, automated
native click injection for the clear dialog/export/device flow, 10,000-event
live burst UI interaction and memory measurement, 100k-row search and
1000-events/sec sustained ingest benchmarks (Sprint 13), GitHub Actions runner
execution, full packaged installers.

## Measured performance and privacy

- **Storage (debug test build, in-memory SQLite):** 10,000 logs (100 batches
  of 100, each with synthetic JSON args and second-pass redaction) insert
  ~757 ms; latest 250-row page ~15.5 ms; older page one query; search matching
  one row ~53.6 ms. On-disk WAL writes/persistence were verified functionally
  but not benchmarked separately; release timings are deferred to Sprint 13.
- **Client bounds:** list pages are metadata only (300-char message previews +
  flags), 250 initial/older page size, 500 newer catch-up size, max 12,000 rows
  in the UI window, details fetched on demand with 60 s cache, detail args
  capped 32 KiB, messages/stacks capped 8,192 chars, export capped 100,000 logs.
- **Worker bounds:** command channel 512, insert coalescing up to 1,024
  events/transaction, retention defaults 100k/session, 200k total, 14 days,
  non-blocking enqueue overflow counted in `droppedWrites`.
- **Privacy:** SDK redaction remains first line; engine second pass masks
  sensitive keys, key/value/Bearer/query patterns and current pairing
  credential before persistence/export; SQLite and exports mode `0600` on
  Unix; moving credentials never enter URLs/preferences/logs/exports; captured
  content is rendered as text/JSON nodes only (never HTML). No telemetry or
  network egress. Demo fixtures remain fictional and cannot be exported/cleared.
- **Native debug runtime note:** debug binary + WebKit process memory is not
  comparable to the Sprint 02 release baseline (~226.6 MB PSS); no new release
  memory number is claimed for Sprint 03.

## Manual acceptance checklist

1. **Start desktop and confirm real storage state.** Run `pnpm dev:desktop`
   with a clean profile (or remove old
   `~/.local/share/dev.reactocrown.desktop/reactocrown.sqlite3`). Confirm the
   title bar/status bar show the running server, Logs opens for the concept
   (first run may show the labeled demo fixture or an honest “No logs captured
   yet” state on a fresh profile) and the app-data directory contains
   `reactocrown.sqlite3` with private permissions on Linux. Confirm
   `pnpm dev:web` never fabricates stored sessions or a server.
2. **Rebuild/run the playground.** Connect a USB Android device/emulator, run
   `pnpm playground:android` (or relaunch Metro with `pnpm dev:playground` if
   your dev client already has the updated bundle) and `adb reverse tcp:9090
tcp:9090` (+ `8081` for Metro). Open the Playground, pair with the current
   credential and confirm the new **Log lab · Sprint 03** card is present.
3. **Generate every log level and verify filters/search/counts.** Press
   trace/debug/info/warning/error (and Send sample log); confirm real rows
   appear in Logs with LIVE badge, correct level filter counts, source filter
   options and search matches. Compare row counts/levels against what you
   generated. Switch to the fictional Demo fixture option and confirm it is
   clearly labeled, shows 14 fixture rows and disables Export/Clear.
4. **Inspect objects, stack traces, long messages and copies.** Press Nested +
   circular: select the row and confirm the JSON tree shows `self: "[Circular]"`
   and `[redacted]` values (synthetic password/customerEmail/demoSecret
   absent). Press Error + stack: confirm the stack section and Copy stack. Press
   Long message: toggle Word wrap and select the row to see the full message;
   copy message/stack/JSON and paste to verify. Switch timestamp display between
   Clock time, Date + time and Elapsed.
5. **Pause/resume and auto-scroll behavior.** Press Pause (toolbar or banner),
   generate more logs in the Playground, and confirm the visible list is frozen
   with the PAUSED badge while capture continues. Press Resume and confirm all
   logs generated during pause appear exactly once with no gaps. Turn
   Auto-scroll off, generate logs and confirm the “N new logs” indicator
   appears and jumps to latest when clicked; confirm no duplicates after
   repeated toggles.
6. **High-volume burst and responsiveness.** Press Send 10,000 logs in the Log
   lab; watch burst progress and Logs counts/catch-up. Scroll, search by a
   burst log number and filter levels; confirm the UI stays responsive, the
   page window cap/notice behaves, and any storage/queue/drop indicators are
   visible rather than silent. Optionally inspect desktop process-tree memory
   and disk size of `reactocrown.sqlite3`.
7. **Restart and reopen stored history.** Quit and relaunch ReactoCrown. Open
   Logs; confirm the session selector lists the previously captured session
   with its log count and HISTORY badge, the rows/counts load from local SQLite,
   the title bar/sidebar/status bar identify the stored session as read-only,
   and Pause/auto-scroll are disabled for history. Reconnect the playground and
   confirm a new live session appears alongside the historical entry.
8. **Export sanitized logs.** Select a stored session and press Export; confirm
   the success toast reports the app-data `exports/…json` path and count. Open
   the JSON and verify it contains session metadata and full sanitized logs,
   with no pairing credential or synthetic sensitive test values.
9. **Clear only the selected session.** With two stored sessions, press Clear on
   one, cancel first (nothing deleted), then confirm. Confirm only that
   session’s logs disappear, other sessions remain, export/clear track counts,
   and a live session continues capturing new logs after a clear.
10. **Storage error visibility (optional).** Back up and make the SQLite file
    unreadable/corrupt in a test profile or make the data directory unusable;
    start the desktop app and confirm the storage-issue banner/empty state with
    Retry appears instead of a crash or fake data, while the server status
    remains visible. Restore/remove the test profile afterward.
11. **Console interception lifecycle.** In the Playground press `console.info()`;
    confirm a `console.info` sourced log with synthetic data is captured and
    redacted. Disconnect the client and press it again; confirm the original
    console call still prints app-side but no new row arrives (hook removed),
    then reconnect to confirm capture resumes.
12. **Run regression checks.** From repository root run `pnpm check`,
    `pnpm test`, `pnpm test:contracts`, `pnpm test:integration`, `pnpm build:web`.
    Confirm Logs and Network Requests remain separate routes and excluded
    content (Timeline, Storybook, Reactotron compatibility, Image Overlay)
    does not appear.

## Known limitations and blockers

- **Physical Android/Expo verification for Sprint 03 was not re-run here.**
  The JS change is typechecked and Metro-exported; the live SDK → server →
  core → SQLite → Tauri path is covered by separate Rust/TS/manager/UI tests
  and native SQLite-read smoke, but owner device testing (Sprint 02 verified
  setup) is required before claiming device end-to-end completion.
- **No full Sessions library/import/export dialog:** only a basic last-session
  selector, fixed app-data export path and scoped clear; session rename/delete/
  import/portable format/save dialog arrive in Sprint 11. Demo fixture remains
  in-memory and cannot be exported/cleared.
- **Search is session-scoped LIKE, not FTS:** measured on 10k in-memory debug
  rows; 100k-row and sustained-ingest gates remain Sprint 13.
- **10,000-event live UI burst, high-volume scrolling and release memory were
  not manually measured.** Storage fixture timings are debug/in-memory; native
  debug memory is not a release baseline. Owner step 6 covers this manually.
- **Retention values are engine defaults/configurable in code**
  (`StorageConfig`), not yet exposed in Settings UI (Sprint 12).
- **Chrome context while on Logs:** sidebar/title/status bars reflect the
  selected live/stored/demo session via a small display context store; other
  screens still show the Sprint 02 active-device/demo workspace labels until
  Sprint 05 device management/Overview.
- **Multi-device selection and Overview metrics** are Sprint 05; network,
  state, storage, queries, navigation and commands inspectors are later
  sprints and remain clearly marked upcoming.
- **Export path/cap:** writes inside app-data `exports/` (no file picker), up
  to 100k logs; no import yet. Not a guarantee of forensic erasure on clear.
- **Native automation gap:** X11 interaction was limited to background smoke +
  screenshots; automated clicking inside the Tauri window was not used, so UI
  flows are covered by jsdom tests and native screenshots of loaded/error
  states.
- **Environment:** native builds require documented GTK/WebKit packages or the
  existing userland sysroot used here; bundled SQLite requires a C compiler.

## Screenshot index (`docs/screenshots/sprint-03/`)

- `app-logs-demo-dark-1440x900.png` — browser preview demo fixture at target
  size with Logs toolbar, filters, virtualized rows and detail inspector.
- `app-logs-demo-dark-1024x700.png` — compact layout check.
- `native-desktop-logs.png` — cropped native debug Tauri window showing Logs
  demo fixture with real server/storage startup.
- `native-desktop-logs-stored.png` — cropped native debug window after full
  app restart loading a seeded stored SQLite session as historical read-only
  (HISTORY badge, selector, sidebar/status chrome updated).
- `native-desktop-storage-error.png` — cropped native debug window showing
  visible storage-open error banner, empty state and Retry while the server
  remains running.
- `figma/2-36370.png`, `2-36415.png`, `2-36456.png`, `2-42027.png`,
  `2-42028.png`, `2-42036.png`, `2-42037.png`, `2-42040.png` — approved Figma
  Logs, toolbar, inspector and edge-state references.

## Owner acceptance

**Pending.** Sprint 03 is submitted for owner testing and visual acceptance.
Do not start Sprint 04 until the owner explicitly accepts this sprint or
requests fixes.
