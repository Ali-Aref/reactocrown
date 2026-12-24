# Sprint 04 — Network Requests inspector

**Date:** 2026-12-24
**Status:** Completed for Sprint 04 scope on Linux (automated + browser preview); owner acceptance pending
**Plan:** `docs/plans/project-plan.md` (Sprint 04 only; no Sprint 05+ work started)

## Goal and status

Delivered real, separately routed network capture and inspection: additive v1
network lifecycle events with correlation IDs; opt-in reversible
fetch/XMLHttpRequest instrumentation in the SDK (Axios verified through its XHR
adapter, fetch-over-XHR deduplicated); bounded SQLite network metadata and lazy
detail storage with migration from Sprint 03 databases; Tauri network
commands/channel triggers and preservation preference; the complete Figma-derived
Network Requests inspector (summary, filters/search, sorting, resizable/visible
columns, live pause/resume, lazy Overview/Headers/Payload/Response/Timing tabs,
Copy URL/sanitized cURL, session and selected-request export, confirmed scoped
clear); a deterministic loopback fixture HTTP API; and a playground Network lab
with explicit body-capture opt-in.

Verified automatically on Linux: formatting, ESLint, strict TypeScript in 5
packages, Clippy (`-D warnings`), 88 desktop UI tests, 43 SDK tests, 66 Rust
workspace tests (17 desktop, 13 core, 7 protocol, 16 server, 13 storage), 12
protocol contract tests (5 TS + 7 Rust), 3 real TS SDK ↔ Rust loopback
integration tests, browser production build, Android Metro export and native
debug Tauri build. Browser-preview captures at 1440×900 dark/light and
1024×700 are saved under `docs/screenshots/sprint-04/`; fixture API endpoints
were HTTP-smoke-tested.

Not verified manually in this environment: physical Android/Expo execution of
the Sprint 04 Network lab and instrumentation on device, manual native-window
click-through of the Network Requests screen, release-mode/memory/performance
benchmarks, and Windows/macOS/iOS. Owner checklist covers the manual/device
steps.

## Figma references

Figma file **ReactoCrown**, read directly through the open Figwright plugin
before the plugin/server connection became unavailable mid-sprint (plugin
0.7.0 vs server 0.8.1; plugin warned reads were unverified due to version skew;
structure/text/layout were inspected and visually cross-checked against the
rendered app). Node structure was read section-by-section with
`get_design_context` (`detail`/layout objects, not coordinates as layout) plus
text extraction for edge frames.

| Area                    | Figma node / frame                                                                                                                                                                                                                                                                 | What was used / matched                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network Requests page   | Page 07, `2:37021` — `Network Requests / 1440×900 — Failed request`                                                                                                                                                                                                                | Overall shell/page structure; page header (`2:37065`: title + LIVE badge, mono HTTP subtitle, session selector + Export actions), summary strip (`2:37066`: Total requests / Failed / Pending / Avg response / Transferred + "N new" + collapse), toolbar (`2:37067`: search with kbd, method/status/type selects, Pause, trash, Preserve switch, columns button), request list (`2:37108`), detail inspector (`2:37109`, width 440, tabs `Overview/Headers/Payload/Response/Timing`, request summary, overview fields, failure callout, timing section, footer actions Copy URL / Copy cURL / Export). |
| Request table           | `2:37180` header, `2:37181` virtualized rows (`2:37292`–`2:37310`), `2:37182` footer                                                                                                                                                                                               | 28 px sticky header, 32 px rows, selection 2 px teal indicator + selected surface, monospace columns Method/Endpoint/Status/Type/Duration/Size/Time, status/state color-coding (2xx teal, 3xx blue, 4xx amber, 5xx red, failed red, cancelled muted, pending spinner), footer counts + storage state.                                                                                                                                                                                                                                                                                                   |
| Inspector rows and tabs | `2:37292`, `2:37299` selected row, `2:37309` pending, `2:37307` cancelled; `2:37184` summary, `2:37185` tabs, `2:37186` overview, `2:37188` actions                                                                                                                                | Method/status/duration/size summary, URL line, transport/start/completion line, tab styling, Overview FieldList, FAILURE error callout, multi-phase timing rows with "Not reported by SDK" when unavailable, compact footer actions.                                                                                                                                                                                                                                                                                                                                                                    |
| Edge states             | Page 15: `2:42036` Paused capture, `2:42037` Historical read-only, `2:42039` Large payload, `2:42040` Truncated payload, `2:42041` Redacted headers, `2:42027` Connected with no events, `2:42028` No search results, `2:42026` No connected application, `2:42042` Internal error | Paused banner/copy and Resume control; History/read-only badges and disabled live/clear/exports for demo; large/oversized omitted/truncated explanations and badges; redacted header indicators and non-revealable explanation; empty/search/connected-empty/storage-error states.                                                                                                                                                                                                                                                                                                                      |
| Light theme             | Page 16 frame `2:42905` — `Light / Network Requests / 1440×900` (listed on page; light semantic tokens already implemented in Sprint 01)                                                                                                                                           | Same semantic tokens used; light browser capture reviewed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Component library       | Page 02 (`1:95`) and existing Sprint 01–03 components                                                                                                                                                                                                                              | Reused approved Button, Badge, Dialog, Select, Input, Tabs, Switch, Kbd, Tooltip, FieldList, JsonView, EmptyState, ResizableInspector, TechnicalBadges, toast/dialog patterns; introduced only a compact column-visibility menu using approved tokens.                                                                                                                                                                                                                                                                                                                                                  |

### Approved deviations and honest states

- **Figma PNG export failed here.** Figwright `save_screenshots`/`get_screenshot`
  timed out (`sandbox tool timeout`) and the plugin connection became unavailable
  after the environment restarted, so no new Figma reference PNGs could be saved
  under `docs/screenshots/sprint-04/figma/`. Browser-preview captures of the
  implemented screens are saved instead; owner should compare them directly with
  page 07, page 15 edge frames and page 16 light Network Requests.
- **Interrupted state added.** Figma defines success/pending/failed/cancelled.
  Unfinished requests whose session disconnects (or db reopens after a crash)
  are persisted as `interrupted` with a safe explanation instead of pretending
  they are still pending or reclassifying them as app failures.
- **Preserve semantics defined.** Figma shows a Preserve switch without backend
  semantics. In ReactoCrown it controls whether newly captured live network
  events are persisted to local SQLite (`preserveNetworkRequests`, default on).
  Turning it off rejects incoming network events without deleting existing rows;
  turning it on resumes capture. The demo fixture disables the switch.
- **Body/capture limits differ from illustrative edge copy.** Figma's large
  payload mock copy cites a 512 KB preview. Protocol events are capped at 64 KiB
  (batch 192 KiB), so the SDK defaults are metadata + sanitized headers only,
  body capture opt-in with 8 KiB request / 16 KiB response defaults (max 16/24
  KiB), explicit truncation/omitted reasons, and the UI states the configured
  capture limit generically rather than claiming 512 KB storage.
- **Timing phases are not invented.** Fetch/XHR instrumentation only measures
  total duration; no DNS/connect/TLS/TTFB/download phases are reported. The
  Timing tab shows only phases a client reports and explicitly explains that
  missing phases were not reported by the SDK and are never estimated.
- **Redacted headers are not revealable.** Values are masked before transmission
  and storage; the UI explains they cannot be revealed because the original
  secret was never stored (Figma's mock copy mentions revealing; doing so would
  contradict SDK-side redaction).
- **Exports write to app-data.** Session and selected-request Export write
  sanitized JSON under `app-data/exports/` (mode `0600`, atomic temp+rename) and
  show the path in a toast, consistent with Sprint 03; scoped save dialogs/import
  remain Sprint 11.
- **Demo fixture retained.** Demo rows stay fictional, labeled (`Demo fixture`
  badge / `Fixture totals` / `In-memory fixture`), isolated from SQLite and
  cannot be exported, cleared or preserved. Browser preview always uses the
  clearly labeled demo fixture, never fabricates stored rows or a server.
- **Session selector basic.** Live/recent stored session selection follows
  Sprint 03's basic selector; full Sessions library/rename/search arrives in
  Sprint 11.
- **No request replay.** No replay action exists; cURL copy is sanitized and
  omits sensitive headers.
- **Native window captures not produced.** Native debug binary was built, but no
  automated native click-through/screenshot was performed this sprint; browser
  preview captures cover visual layout and the owner checklist covers native
  verification.

## Implemented

### Protocol and contract

- `schemas/v1/common.schema.json`: added `httpMethod`, `networkTransport`,
  `networkBodyOmittedReason`, `headerMap`, `networkBody`, `networkTiming` and
  four event variants `network.start`, `network.complete`, `network.failure`,
  `network.cancel` with strict `additionalProperties: false`, bounds and length
  caps.
- `packages/protocol/src/index.ts` and `crates/protocol/src/lib.rs`: matching
  types (`HttpMethod`, `NetworkTransport`, `NetworkBodyOmittedReason`,
  `NetworkBody`, `NetworkTiming`, payloads, event variants) and validators
  (IDs, methods, URLs, single-line fields, header count/key/value/newline
  checks, body JSON depth/size, event ≤64 KiB). Protocol stays v1 additive.
- Fixtures: `schemas/fixtures/client/valid/batch-network.json`,
  `batch-network-bodies.json` and six invalid fixtures (missing request ID,
  invalid method, bad status, header injection newline, deep body, extra field).

### SDK network instrumentation

- `packages/core/src/network.ts` (new): config normalization; fetch wrapper
  preserving original promise/response/errors/aborts and `this`; reversible
  `XMLHttpRequest.prototype` instrumentation preserving constructor,
  `instanceof`, app listeners/properties and sync/async behavior; shared
  `Symbol.for("reactocrown.networkHook.v1")` reference-counted hook; fetch-in-XHR
  suppression flag preventing double capture; metadata/headers default; opt-in
  bounded body capture using safe serialization/parsing; response clone-only
  bounded reading with stream cancellation (never consumes app stream); skips
  large/streaming/unsupported/unknown-size bodies with explicit omitted reasons;
  redacted URL/header/body/error output; abort/timeout/failure mapping;
  correlation request IDs; event-size guard; complete restore on teardown.
- `packages/core/src/client.ts`/`types.ts`/`index.ts`: `networkCapture` option,
  automatic `"network"` capability, sink emitting lifecycle events through the
  normal bounded queue/batching/redaction path, install on connect, removal on
  disconnect/terminal failures. Disabled clients remain fully inert (no wrappers
  or global access).
- `packages/react-native`: re-exports core config/client; Axios `1.7.9` added as
  a dev dependency for SDK tests. Playground added Axios `1.7.9` (pure JS
  package, no native module).

### Storage (`crates/storage`, migration 2)

- New `crates/storage/src/network.rs`: network types/config/retention/sanitizers,
  worker event application, queries/details/exports/clear.
- Migration 2 adds `sessions.network_count`, `sessions.last_network_at_ms`,
  `network_requests` metadata and `network_details` lazy detail table with
  cascading composite FK; upgrades existing v1 log databases in place.
- Worker coalesces up to 512 network events per transaction; correlates starts/
  completions/failures/cancellations by `(session_id, request_id)`, handles
  out-of-order completion-before-start, ignores duplicate terminal events, marks
  pending requests interrupted on session end/open-after-crash, enforces
  per-session (50,000)/global (100,000) retention and 14-day session cleanup.
- Second-pass redaction: sensitive headers, URL/query secrets, structured keys,
  literal pairing credential; bounds URL 2048, headers 64/2048, body JSON 32 KiB
  with explicit truncation, errors 512, reasons 256; body details stored
  separately and never in list queries.
- Keyset queries: filters search/method/status group/transport, sorting for all 7
  columns, chronological latest-window/older/newer directions, matched count and
  session facets (total/failed/pending/cancelled/avg duration/transferred/dropped).
  Lazy detail by session+request ID. Scoped clear and sanitized session
  (`reactocrown.network.v1`) / single-request (`reactocrown.network-request.v1`)
  export up to 20,000 requests.
- `StorageHealth` adds `networkRequestsWritten`; storage error/queue-drop
  accounting remains shared.

### Core ingestion

- `crates/core`: handles all four network events with device activity/event
  counts, per-session event-ID dedupe, pairing-credential second-pass redaction,
  storage enqueue and `CoreEvent::Network` trigger; added
  `set_network_preservation(bool)` / `network_preservation_enabled()` (off
  rejects new network events without touching stored rows).

### Tauri backend and preferences

- `server_manager.rs`: manager methods + commands `query_network`,
  `get_network_request_detail`, `clear_session_network`, `export_session_network`,
  `export_network_request`, `set_network_preservation`; sanitized exports written
  atomically with `0600`; `LiveUpdate::Network { events }` coalesced on the 50 ms
  bridge tick; storage health includes network count.
- `preferences.rs` and `lib.rs`: `preserveNetworkRequests` preference (default
  true) loaded at startup and applied to core; new commands registered.
- Frontend preferences schema (`apps/desktop/src/lib/preferences-schema.ts`)
  updated with `preserveNetworkRequests` default true and normalization.
- Connection store/types: `LiveUpdate` network kind, `receivedNetworkEvents`,
  `liveNetworkRevision`.

### Network Requests inspector (`apps/desktop/src/features/network/`)

- `network-types.ts`, `network-ipc.ts`, `network-format.ts`: typed rows/details/
  queries/facets/exports, Tauri wrappers, endpoint/headline/session formatting,
  filter/row match helpers, demo conversions, sorting, query params, sanitized
  cURL builder, body-omitted explanations.
- `NetworkPage.tsx`: session query/selection (live/recent stored/demo), header
  badges (Live/Paused/History/Demo), session selector, sanitized session Export,
  storage-issue banner, confirmed Clear dialog (selected session only), preserve
  preference update/call/rollback-toast, selected-request export, shell
  workspace context (sidebar/title/status bar reflect Network session and
  counts), honest loading/error/no-session states.
- `NetworkWorkspace.tsx`: summary strip with unseen-new jump, toolbar
  (search with `Ctrl/Cmd+F`, method/status/type selects, Pause/Resume, Clear,
  Preserve switch, column menu), virtualized request table, server-side
  filter/sort queries, live `newer` catch-up from SQLite (default chronological
  ascending view opens on newest 250), pause freeze/resume catch-up, generic-sort
  live refresh/merge, load-more/older pages with 5,000-row cap, health/loss
  notices, right/bottom resizable inspector with lazy detail and Escape close.
- `NetworkTable.tsx`: TanStack Virtual rows, sortable headers with `aria-sort`,
  pointer/keyboard resizable columns with separators, persisted widths/visibility
  (`reactocrown.network-table.v1`), horizontal scrolling, selection indicator,
  keyboard row activation, footer/loading overlays.
- `network-table-preferences.ts`, `ColumnVisibilityMenu.tsx`: column defaults
  matching Figma widths, validation/clamping, visibility menu (at least one
  column remains), reset.
- `RequestDetail.tsx` + `NetworkSummary.tsx`: collapsible summary strip/3px
  accepted states; inspector header/overview fields, issue/failure callouts,
  Headers redacted badges/explanation, Payload query params/request body omitted
  states, Response JSON/raw toggle/error/omitted states, Timing reported-only
  phases, footer Copy URL / sanitized Copy cURL / Export. No replay.
- `TechnicalBadges.tsx`: supports `interrupted` request state honestly.
- Shell (`Sidebar.tsx`, `TitleBar.tsx`, `StatusBar.tsx`): network-route context
  label and counts (stored requests vs logs) via the shared selection store.
- Navigation: removed `upcomingSprint: 4` from Network Requests; it is now a
  complete route.

### Fixture API and playground

- `tools/fixture-api/server.mjs` (`pnpm dev:fixtures`): loopback
  `127.0.0.1:7070` deterministic fictional HTTP API with `/health`,
  `/v1/tasks` GET/POST, `/v1/tasks/:id`, `/v1/missing`, `/v1/error`,
  `/v1/demo-auth` (synthetic Set-Cookie), `/v1/not-modified`, `/v1/slow`,
  `/v1/timeout`, `/v1/large`, `/v1/stream`, bounded body reading, safe logging
  (method/pathname/status/duration only) and graceful shutdown.
- `apps/playground/src/crown.ts`: passes opt-in `networkCapture` config with body
  capture tied to the connection-card toggle.
- `apps/playground/App.tsx`: **Capture request / response bodies** toggle
  (default off, metadata note), fixture URL input, **Network lab · Sprint 04**
  card with GET 200, POST 201, 404, 500, delayed, cancel/timeout via
  `AbortController`, large 600 KB, streaming, sensitive headers/query/body
  sample, XHR 200 and Axios 200 buttons, real app-result status line, updated
  device capabilities/instructions/footer.

### Documentation and captures

- New `docs/architecture/network-capture.md` (wire events, instrumentation,
  fixture API, SQLite schema/sanitization/queries, Tauri commands, UI states,
  tests, limits).
- Updated `docs/architecture/protocol.md`, `log-storage.md`, `desktop-shell.md`,
  root `README.md`, `apps/desktop/README.md`, `docs/README.md`.
- Added screenshots `docs/screenshots/sprint-04/app-network-demo-dark-1440x900.png`,
  `app-network-demo-dark-1024x700.png`, `app-network-demo-light-1440x900.png`
  (browser preview demo fixture, real built bundle, Chrome headless).

## Architecture and dependency decisions

| Layer              | Decision / pinned version                                                                                                   | Why / trade-off                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protocol           | Additive v1 network event types with strict manual validators in TS/Rust and shared fixtures                                | Keeps existing v1 clients/servers compatible while staying canonical-schema driven; validators enforce bounds JSON Schema cannot (depth/serialized event size). |
| SDK hook           | Shared global `Symbol.for("reactocrown.networkHook.v1")` with prototype patch + fetch wrapper; no new runtime dependency    | Reversible, Fast-Refresh safe, avoids duplicate wrappers; preserves native XHR constructor/behavior; no external instrumentation library.                       |
| Response bodies    | Clone-only bounded read from `ReadableStream` or known-small `text()`, skip large/streaming/unknown non-stream              | Never consumes app response stream; avoids loading arbitrary large bodies into memory; explicit omitted reasons keep UI honest.                                 |
| Axios verification | `axios 1.7.9` devDependency in `packages/react-native`/playground (pure JS)                                                 | Proves a real consumer is captured once via its supported XHR adapter without adding an SDK runtime dependency.                                                 |
| Storage            | Migration 2 with separate metadata/details tables; dedicated worker thread/bounded commands; WAL/0600 retained              | Lazy details keep list pages metadata-only; cascading FK simplifies clear/retention; worker keeps SQLite off Tokio; existing v1 DBs upgrade in place.           |
| State/cache        | TanStack Query for latest/detail; no unbounded history in Zustand; local state for virtualized loaded pages capped at 5,000 | Follows performance rules; SQLite is source of truth for live catch-up; column layout preference stored locally in `localStorage`.                              |
| Preservation       | `preserveNetworkRequests` preference (Rust+TS) → Tauri command → core atomic flag                                           | Makes the Figma Preserve switch functional without deleting existing data; user can stop new network persistence immediately.                                   |
| Fixture API        | Plain Node 24 `node:http` script in `tools/`, bound loopback, deterministic endpoints                                       | Dev-only tool, no package dependency, no Node sidecar in shipped app.                                                                                           |
| Excluded features  | No Reactotron code/protocol, unified Timeline, replay, Storybook, Image Overlay, LAN, accounts, telemetry                   | Scope discipline from the MVP plan.                                                                                                                             |

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust; Linux native
build needs GTK/WebKit development packages; bundled SQLite needs a C compiler;
Android dev build needs JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop          # native Tauri app; embedded server auto-starts on saved port (9090)
pnpm dev:fixtures         # deterministic fixture HTTP API on http://127.0.0.1:7070
# optional browser preview (no server/storage, labeled demo fixture):
pnpm dev:web              # http://127.0.0.1:1420

# Android playground (use the existing verified dev client; rebuild first if needed):
pnpm playground:android   # only when rebuilding/installing the dev client
pnpm dev:playground       # Metro dev-client server on 8081
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
adb reverse tcp:7070 tcp:7070
```

Sandbox/environment note: native Rust/Tauri commands here require the existing
userland sysroot (`/tmp/opencode/rust-env.sh`, `PKG_CONFIG_SYSROOT_DIR`), as in
Sprints 02–03; no system packages, security settings or sudo were changed.

Checks:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, 5-package TS typecheck, Clippy
pnpm test                        # Desktop UI + SDK package + Rust workspace tests
pnpm test:contracts              # Shared protocol fixtures (TS + Rust)
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests
pnpm build:web
pnpm --filter @reactocrown/desktop exec tauri build --debug --no-bundle
pnpm --filter @reactocrown/playground export:android
```

Fixture API smoke example:

```bash
curl -s http://127.0.0.1:7070/v1/tasks?limit=2
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" "http://127.0.0.1:7070/v1/large?kb=600"   # 200 614400
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:7070/v1/missing                       # 404
```

## Automated verification

Executed on 2026-12-24 (Linux; Rust commands via the sysroot env where needed).
Final results after last code/doc change:

| Command                                                                   | Outcome                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check` (via `pnpm check`)                                    | Pass                                                                                                                                                                                                                                            |
| `pnpm lint` (via `pnpm check`)                                            | Pass — ESLint 0 errors, 0 warnings                                                                                                                                                                                                              |
| `pnpm typecheck` (via `pnpm check`)                                       | Pass — 5 packages (protocol, core, react-native, playground, desktop)                                                                                                                                                                           |
| `pnpm rust:clippy` (via `pnpm check`)                                     | Pass — workspace all targets `-D warnings`                                                                                                                                                                                                      |
| `pnpm check`                                                              | Pass (exit 0)                                                                                                                                                                                                                                   |
| `pnpm test:ui`                                                            | Pass — 19 files / 88 tests (Network demo 6 tests + Network storage 4 tests, plus Logs/shell/connection/device/settings/palette regressions)                                                                                                     |
| `pnpm test:sdk`                                                           | Pass — 7 files / 43 tests (network fetch/XHR/Axios/redaction/abort/disabled/teardown + protocol/core/RN regressions)                                                                                                                            |
| `pnpm test:contracts`                                                     | Pass — TS 1 file / 5 fixture tests + Rust 7 protocol tests                                                                                                                                                                                      |
| `pnpm test:integration`                                                   | Pass — 1 file / 3 tests: live log, reconnect, and real network lifecycle batch over loopback                                                                                                                                                    |
| `cargo test --workspace`                                                  | Pass — 66 tests: desktop 17 (11 preferences + 6 manager incl. network), core 13, protocol 7, server 16, storage 13 (incl. correlation/redaction, chronological windows, retention, disconnect/reopen interruption, v1→v2 migration) + doc tests |
| `pnpm test`                                                               | Pass (exit 0; UI + SDK + Rust)                                                                                                                                                                                                                  |
| `pnpm build:web`                                                          | Pass — Vite 7.3.8; JS 735.26 kB raw / 221.76 kB gzip, CSS 55.22 kB / 18.85 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                                                     |
| `pnpm --filter @reactocrown/desktop exec tauri build --debug --no-bundle` | Pass — debug native binary built at `target/debug/reactocrown` (~13.5 s Rust after frontend)                                                                                                                                                    |
| `pnpm --filter @reactocrown/playground export:android`                    | Pass — Metro bundled `apps/playground/index.ts` (664 modules) to 1.7 MB Hermes `.hbc`                                                                                                                                                           |
| Fixture API HTTP smoke (loopback 7071)                                    | Pass — `/v1/tasks?limit=1` 200 JSON (content-length 156), `/v1/large?kb=600` 200 614,400 bytes, `/v1/missing` 404; log showed only method/path/status/duration                                                                                  |
| Browser preview captures (Chrome headless, built `dist`)                  | Saved 1440×900 dark, 1024×700 dark and 1440×900 light Network demo screenshots; visually reviewed dark 1440×900 against Figma structure/composition                                                                                             |
| Figma screenshot export                                                   | Blocked — `sandbox tool timeout` on Figwright `get_screenshot`/`save_screenshots`; plugin unavailable after restart; design context/text/structure inspection succeeded                                                                         |

Not run/blocked here: physical Android device rebuild/install and live Network
lab verification, native-window interactive click-through/screenshot, release
build/memory/performance benchmarks, Windows/macOS/iOS, GitHub Actions execution,
and packaged installers (Sprint 13). See limitations.

## Manual acceptance checklist

Run from repository root after `pnpm install` and prerequisites. Use only
synthetic values.

1. **Start desktop and fixture API.** Run `pnpm dev:desktop` (clean profile or
   remove test `~/.local/share/dev.reactocrown.desktop/reactocrown.sqlite3` if
   desired) and `pnpm dev:fixtures`. Confirm **Network Requests** is a separate
   primary route from Logs with no not-yet-implemented placeholder, no Timeline/
   Storybook/Image Overlay/Reactotron content, and the status/sidebar/counts
   reflect the demo/real session. Confirm browser preview (`pnpm dev:web` →
   `#/network-requests`) shows only the clearly labeled fictional demo fixture.
2. **Connect the playground (metadata mode).** Run Metro and reverses (8081,
   9090, 7070) from the commands above. Leave **Capture request / response
   bodies** OFF, connect with the desktop pairing credential, confirm device
   capabilities include `logs, network`.
3. **Capture successful/failed requests.** In **Network lab · Sprint 04** press
   GET 200, POST 201, 404 and 500. Confirm each appears once (no fetch/XHR
   double entry) with correct method/status/duration/size, summary totals match,
   status colors match 2xx/4xx/5xx, and the playground status line shows the app
   received the response. Select rows and confirm Payload/Response show
   "body capture is disabled" and Headers shows sanitized headers.
4. **Opt in to bodies and verify redaction.** Disconnect, turn **Capture request
   / response bodies** ON, reconnect, press **Secrets + body** (and inspect
   POST/GET responses). Confirm Payload/Response show bounded redacted bodies,
   query/header values such as `token`, `api_key`, `Authorization`, `Cookie` are
   `[redacted]`, and synthetic secrets (`synthetic-query-secret`,
   `synthetic-authorization-secret`, `synthetic-cookie-secret`,
   `synthetic-password-secret`, `4821`) never appear in the UI, exported JSON,
   copied cURL or SQLite (inspect with `sqlite3` if installed or `strings` on
   `~/.local/share/dev.reactocrown.desktop/reactocrown.sqlite3`).
5. **Exercise states and large/streaming responses.** Press Delayed, Cancel /
   timeout, Large response (600 KB) and Streaming. Confirm: delayed shows
   success after ~1.2 s; cancel shows **Cancelled** and the app reports an abort;
   large shows 600 KB received by the app while the inspector shows
   truncated/omitted body with explicit explanation and does not freeze; stream
   shows **Streaming** omitted reason and the app receives the full stream; no
   fake DNS/TLS/TTFB breakdown appears in Timing.
6. **Inspect all tabs and copy/export actions.** On selected requests check
   Overview, Headers (redacted badge + explanation), Payload (query parameters +
   request body/omitted), Response (JSON/Raw toggle, truncated/omitted states),
   Timing (total duration only + honest explanation). Press Copy URL and Copy
   cURL; paste to verify sanitized URL/no sensitive headers/truncated-body note.
   Press inspector Export and confirm the toast path under app-data `exports/`
   and that the JSON file is mode `0600` and sanitized. Confirm there is no
   Replay control.
7. **Filter, search, sort and columns.** Filter by URL, method, status group and
   type; search for an endpoint; sort columns via headers (e.g. Duration) and
   verify order changes; resize a column by drag and keyboard; hide/show columns
   with the Column visibility button. Restart the app and confirm column widths/
   visibility are remembered (localStorage `reactocrown.network.table.v1`).
8. **Pause/resume live view.** On the live session press Pause, generate more
   playground requests, and confirm the visible rows freeze while capture
   continues (playground still reports success). Press Resume and confirm all
   requests generated during the pause appear exactly once with no gaps; test
   the summary's "N new" jump badge when new rows arrive while not at the bottom.
9. **Preserve preference.** Turn **Preserve** OFF, generate new requests from the
   playground and confirm they are not stored/appear (existing rows remain).
   Turn it ON, generate a request and confirm capture resumes. Restart the
   desktop app and confirm the preference and previously stored rows persist.
10. **Clear selected session only.** Create/generate requests in two sessions (or
    one stored and one live). Press Clear (trash) and cancel first; confirm
    nothing deleted. Confirm Clear again; verify only the selected session's
    network requests disappear, other sessions and Logs remain, and a live
    session continues capturing new requests after clearing.
11. **XHR/Axios and teardown.** Press XHR 200 and Axios 200; confirm each appears
    once with Type `xhr`, correct status/size/body redaction, and no duplicate
    fetch row. Disconnect the playground, press fetch/XHR/Axios buttons again
    (app should still run or be disabled by connection state) and confirm no new
    ReactoCrown rows arrive after reconnect until a new request is sent; check
    global fetch/XHR hooks were restored (SDK tests also assert teardown).
12. **Regression checks.** Run `pnpm check`, `pnpm test`, `pnpm test:contracts`,
    `pnpm test:integration`, `pnpm build:web`. Confirm Logs still works/remains
    separate, exported logs are unaffected by network clear, and excluded
    features are absent. Compare screenshots in `docs/screenshots/sprint-04/`
    with Figma page 07/15/16 and report visual changes.

## Performance and privacy

- **SDK capture bounds:** metadata + sanitized headers by default; body capture
  off unless requested; request body cap default 8 KiB (max 16 KiB), response
  body default 16 KiB (max 24 KiB), URL 2048 chars, headers max 32 × 512 chars
  with 8 KiB total budget, event size guard ≤64 KiB; response clone reads at
  most configured bytes and cancels the clone reader; large/streaming/unknown
  non-stream/unsupported bodies are skipped with explicit reasons. No unbounded
  retry queue; same bounded offline queue/batching/reconnect as logs.
- **Storage bounds:** 50,000 requests/session, 100,000 total, 14-day session
  cleanup, 20,000-request export cap, 32 KiB detail body cap with explicit
  truncation, 512-char errors, 256-char reasons, bounded worker channel 512 and
  coalesced network event transactions (up to 512 events). List pages are
  metadata-only; details load lazily by session+request ID with a 60 s UI cache.
- **UI bounds:** 250-row pages, 500-row newer catch-up pages, 5,000-row loaded
  window cap with notice, TanStack Virtual rows, virtualized table only renders
  visible rows, no full history/payloads in Zustand or localStorage.
- **Live channel:** network updates remain coalesced triggers (50 ms tick,
  `events` count); rows are fetched from SQLite, so channel coalescing/lag does
  not lose persisted data and SDK/storage drops are surfaced in notices.
- **Privacy:** loopback-only bind unchanged; no LAN/TLS offered; pairing
  credential only in memory/handshake and redacted as literal secret before
  storage/export; capture-time redaction in SDK plus second pass in storage/
  export; sensitive headers/query/body keys masked; redacted values shown as
  `[redacted]` and cannot be revealed; SQLite/DB sidecars and exports `0600` on
  Unix; demo fixture isolated. Redaction remains best-effort key/pattern + literal
  secrets, not a guarantee for arbitrary secret shapes. Fixture API logs no
  headers/bodies/query values; playground uses synthetic data only.
- **Measured observations:** storage unit suite including v1→v2 migration,
  correlation, chronological window queries and retention passes in ~0.9 s
  debug in-memory; integration loopback suite 3 tests ~0.4 s; SDK suite 43 tests
  ~2.6 s; UI suite 88 tests ~33 s wall under parallel load. Browser build sizes
  above; Android Hermes bundle 1.7 MB. No release-mode startup/memory/network
  latency/throughput benchmarks were run (Sprint 13).
- **No fabricated timing phases:** JS fetch/XHR instrumentation emits total
  duration only; UI shows missing phases as not reported.

## Known limitations and blockers

- **Physical Android Network lab not verified this sprint.** Playground JS
  typechecks and Metro Android export succeeds (664 modules), but no device
  install/reload or on-device fetch/XHR/Axios capture was run here. Sprint 02–03
  device pairing setup was verified previously; owner must run checklist steps
  2–11 on a device/emulator.
- **Native desktop network UI click-through not automated.** Native debug binary
  builds (`target/debug/reactocrown`), but interactive native-window inspection
  and native screenshot capture of Network Requests were not performed here. The
  owner should verify in the native window; browser preview captures are
  provided for layout review.
- **Figma reference PNGs not saved.** Figwright screenshot export timed out and
  plugin access was lost after the session restart; node structure/text/layout
  and edge copy were inspected before disconnect. No new Figma reference PNGs
  are in `docs/screenshots/sprint-04/figma/`; owner visual comparison still
  required.
- **Network coverage limits:** only global JS `fetch` and `XMLHttpRequest`
  (including Axios' XHR adapter) are instrumented. Native networking modules,
  custom Axios adapters/transports not backed by fetch/XHR, `FormData`/`Blob`/
  binary request bodies, binary XHR response types, streams and requests made
  before connect/after disconnect are not captured. Bodies with no stream reader
  and unknown length are skipped (`streaming`). No WebSocket/HTTP2 frame capture
  or request replay.
- **Body limits:** default 8 KiB request/16 KiB response (max 16/24 KiB),
  storage detail cap 32 KiB; not Figma's illustrative 512 KB preview. Large
  bodies are never loaded in full for inspection; app still receives full
  response. Redaction is best-effort; no generic secret detection guarantee.
- **Timing:** only total duration from fetch/XHR; DNS/connect/TLS/TTFB/download
  require future transport support and are displayed as not reported.
- **Preserve semantics** are ReactoCrown-local (control new persistence), not
  Chrome-style cross-reload merging; historical sessions remain separate until
  Sessions in Sprint 11.
- **Exports** write to fixed app-data `exports/` paths (no save dialog/import
  yet); clear is SQLite deletion, not forensic erasure. Full Sessions library,
  rename/delete/import arrive in Sprint 11; settings/privacy UI controls and
  configurable retention arrive in Sprint 12.
- **Single-client/device UI:** multi-device switching and Overview/Dashboard
  metrics are Sprint 05; this sprint's session selector shows live/recent stored
  session entries only.
- **Environment:** native checks require GTK/WebKit dev libraries or the same
  userland sysroot; bundled SQLite requires a C compiler. Windows/macOS/iOS
  remain untested.

## Screenshot index (`docs/screenshots/sprint-04/`)

- `app-network-demo-dark-1440x900.png` — browser preview of the built bundle at
  target size: Network Requests demo fixture, summary, toolbar, virtualized
  table with selected failed request and detail inspector.
- `app-network-demo-dark-1024x700.png` — compact layout check.
- `app-network-demo-light-1440x900.png` — light theme capture using the same
  semantic tokens.
- No `figma/` PNGs saved this sprint (Figwright screenshot timeout/disconnect;
  see Figma references above).

## Owner acceptance

**Pending.** Sprint 04 is submitted for owner testing and visual acceptance.
Do not start Sprint 05 until the owner explicitly accepts this sprint or
requests fixes.
