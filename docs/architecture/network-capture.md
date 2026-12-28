# Network capture and Network Requests inspector (Sprint 04)

Status: implemented in Sprint 04; extended with additive WebSocket
connection lifecycle capture (see [sprint report](../sprints/websocket-connections.md)).
Covers network lifecycle events in
`schemas/v1/`, `@reactocrown/protocol`, `crates/protocol`, `@reactocrown/core`,
network persistence in `crates/storage`, ingestion in `crates/core`, Tauri
commands in `apps/desktop/src-tauri/src/server_manager.rs`, the React inspector
in `apps/desktop/src/features/network/` and the deterministic local fixture API
in `tools/fixture-api/server.mjs`.

## End-to-end flow

```text
App uses global fetch / XMLHttpRequest (including Axios' XHR adapter), or
opts into global WebSocket lifecycle capture
  -> opt-in reversible SDK wrappers (packages/core/src/network.ts)
       ├─ bounds URL/headers/bodies/errors before queueing
       ├─ emits network.start / complete / failure / cancel
       ├─ emits network.websocket.start / open / end for opted-in sockets
       └─ preserves original promise, Response, errors, aborts and app handlers
  -> @reactocrown/core bounded queue/batching (same queue as logs)
  -> crates/server authenticated v1 WebSocket batch
  -> crates/core normalizes events and applies pairing-credential bounding
       ├─ non-blocking bounded enqueue ──> dedicated SQLite worker
       └─ CoreEvent::Network ──> Tauri channel trigger (coalesced, 50 ms)
  -> typed Tauri network commands
  -> React Network Requests inspector (metadata pages, lazy detail, virtualized)
```

## Wire events (v1, additive)

`common.schema.json` adds four HTTP event types and three additive WebSocket
lifecycle event types inside `event.batch`. Every event
still carries envelope `id`, `type`, `timestamp` and bounded `payload`, is
validated by both languages and must serialize to at most 32 MiB.

- `network.start`: `requestId` (correlation ID matching protocol `id`),
  `method` (`GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS`), `url` (1–65,536 chars,
  already bounded), `transport` (`fetch|xhr|websocket`), optional `requestHeaders`
  (≤512 entries, value ≤65,536 chars, no CR/LF), optional `requestBody`
  (`{value, bytes?, truncated?}`), optional `requestBodyOmitted`
  (`capture_disabled|empty|too_large|streaming|unsupported|read_error`),
  optional `requestSizeBytes`.
- `network.complete`: `requestId`, `status` (100–599), optional `statusText`,
  `durationMs` (0–3,600,000), optional `responseHeaders`, optional
  `responseBody`, optional `responseBodyOmitted`, optional `requestSizeBytes`,
  optional `responseSizeBytes`, optional `timing`
  (`dnsMs/connectMs/tlsMs/waitingMs/downloadMs` each 0–3,600,000 when a future
  SDK/extensions can report them).
- `network.failure`: `requestId`, optional `durationMs`, required bounded
  `errorMessage` (1–512 chars), optional `timedOut`.
- `network.cancel`: `requestId`, optional `durationMs`, optional `reason`.
- `network.websocket.start`: `requestId`, bounded `url` with scheme, host, port
  and path only (user info, query and fragment are stripped by the SDK and
  re-sanitized at ingestion/import).
- `network.websocket.open`: `requestId`.
- `network.websocket.end`: `requestId`, `outcome` (`closed|failed`) and optional
  `closeCode` (0–65,535). Close-reason text and message/frame bodies are never
  captured.

The SDK always adds the `"network"` handshake capability when network capture
is enabled. The server-side welcome capability list remains `["logs"]` in v1;
client-declared capabilities are metadata validated against the known list.
No Reactotron message, field or compatibility mode exists.

## SDK instrumentation (`@reactocrown/core` / `@reactocrown/react-native`)

- Opt-in config: `networkCapture?: boolean | NetworkCaptureConfig` (off by
  default; disabled SDK mode installs nothing and creates no wrappers/timers).
  Object fields: `enabled`, `fetch`, `xhr`, `websocket` (off by default even
  when `networkCapture: true`), `captureRequestBodies`,
  `captureResponseBodies`, `maxRequestBodyBytes`, `maxResponseBodyBytes`,
  `maxUrlChars`, `maxHeaders`, `maxHeaderValueChars`.
- Defaults: request and response body capture are on (explicitly disable with
  `captureRequestBodies: false` / `captureResponseBodies: false`). Requests
  default to a 16 MiB body cap. Responses have no separate default body cap:
  they must fit in a 32 MiB protocol event including headers and JSON encoding.
  URL and header limits are 65,536 chars and 512 headers × 65,536 chars. Bodies
  that exceed protocol limits or an explicitly smaller SDK cap are omitted
  with `too_large`; response metadata is kept when it fits. Previously
  truncated rows remain partial and must be recaptured.
- Shared hook: one global fetch/XHR wrapper set under
  `Symbol.for("reactocrown.networkHook.v1")`, reference-counted across clients
  and Fast Refresh. Install happens on `connect()` alongside opt-in console
  capture; disconnect, terminal rejection/error or last listener restores the
  original `fetch` and `XMLHttpRequest.prototype` methods. Disabled mode is
  inert.
- WebSocket hook: a separate shared hook under
  `Symbol.for("reactocrown.websocketHook.v1")` wraps the global `WebSocket`
  constructor only after a compatible welcome (reported server version ≥
  `0.2.0`), only while at least one opted-in client is connected and only when
  `websocket: true`. The wrapper preserves constructor arguments (including
  React Native options), prototype/`instanceof`, static constants, subclassing
  and synchronous exceptions; it observes `open`/`error`/`close` with event
  listeners, does not touch `send()` or messages, and restores on last teardown
  or connection loss. The debugger transport always constructs through the
  uninstrumented constructor. `error` alone does not finalize a connection; the
  following `close` records failed/closed outcome, abnormal closures and
  failures to open as failed. Excluded endpoints are dropped before capture;
  URLs are stripped of user info, query and fragment before queueing.
- Fetch/XHR instrumentation stays compatible with older desktops: a client with
  `websocket: true` connected to a pre-`0.2.0` desktop captures HTTP only and
  installs no WebSocket wrapper. An older SDK pairs with the updated desktop
  without emitting WebSocket events.
- `fetch` wrapper calls the original fetch with the app's arguments and returns
  the exact original promise. It observes settlement with `then` without
  replacing/altering the response. Request method/URL/headers/body are inspected
  before calling; response status/headers/size are read after resolution.
- `XMLHttpRequest` wrapper patches `open`, `setRequestHeader` and `send` on the
  prototype (constructor/`instanceof` unchanged) and attaches reversible
  `load/error/abort/timeout/loadend` listeners without touching app handlers.
  Fetch calls that create an XHR synchronously are flagged ignored while the
  fetch wrapper's call depth is active, preventing double capture. Axios is
  verified through its XHR adapter using the same prototype patch.
- Request body capture: full strings/`URLSearchParams` entries are captured
  (JSON content-type bodies parsed for display) up to the configured cap;
  `FormData`, `Blob`, `ArrayBuffer`, typed arrays and streams are skipped with
  explicit omitted reasons because reading arbitrary/streaming bodies in full
  is avoided. Bodies over the cap are omitted as `too_large`.
- Response body capture: uses `Response.clone()` when body capture is enabled
  (default). It skips reading if Content-Length exceeds the wire budget or a
  smaller configured cap. When a cloned body stream is available it reads up to that budget
  and cancels the clone reader on overflow; unknown-length/EventSource streams
  use a 1.5 s read timeout and are omitted as `streaming` when they do not
  finish rather than showing a partial preview. The original app response
  stream is never consumed. Text is parsed as JSON when within the cap and
  safe, otherwise kept as raw text. XHR text/JSON responses already loaded by
  the app are stored in full up to the cap; responses over the cap are omitted
  as `too_large`; binary/blob/document response types are marked unsupported.
- Fetch/XHR rejections map to `network.failure` (timeout flag only when actually
  timeout-like), abort-like rejections and XHR `abort` map to `network.cancel`.
  Errors are bounded and bounded. Duration is measured from call/send to
  response; no DNS/connect/TLS/TTFB/download phases are invented. Timing tab
  shows only reported phases and labels missing phases "Not reported by SDK".
- Bounding before queueing (when **raw value capture** is off; default on
  skips built-in and desktop-configured lists): URL query/secret patterns,
  sensitive headers (`authorization`, `cookie`, `x-api-key`, `token`, etc. →
  `captured value`), structured body keys and free-form strings, plus configured
  literal secrets and the current pairing credential. The pairing credential is
  always bounded and excluded endpoints are always dropped. This remains
  best-effort pattern/key bounding, not a guarantee for every secret shape.
- Coverage limits: native networking modules, Axios through non-XHR custom
  adapters or native transports not backed by global fetch/XHR, binaries,
  streams that yield no data before the read timeout, and requests made before
  connect/after disconnect are not captured in full. WebSocket capture covers
  lifecycle metadata for connections created through JavaScript `WebSocket`
  only; raw sockets/native-only transports and Socket.IO event decoding are not
  captured, and Socket.IO HTTP polling still appears as fetch/XHR when used.
  Sockets existing before connect or reconnecting during a desktop disconnect
  are not retroactively captured; pending/open rows are marked interrupted. No
  automatic replay exists.

## Local fixture HTTP API (`pnpm dev:fixtures`)

`tools/fixture-api/server.mjs` binds loopback `127.0.0.1:7070` by default
(`--port` or `FIXTURE_PORT` to change) and serves deterministic fictional data.
It logs only method/pathname/status/duration, never request headers/bodies or
query values. For Android USB testing run `adb reverse tcp:7070 tcp:7070`.

| Endpoint                | Behavior                                                                    |
| ----------------------- | --------------------------------------------------------------------------- |
| `GET /health`           | `200` text `ok`                                                             |
| `GET /v1/tasks?limit=N` | `200` JSON fictional task list (limit 1–5)                                  |
| `GET /v1/tasks/:id`     | `200` for known `tsk_…`, otherwise `404` JSON error                         |
| `POST /v1/tasks`        | `201` JSON created task (reads bounded body; never logged)                  |
| `GET /v1/missing`       | `404` deterministic JSON error                                              |
| `GET /v1/error`         | `500` deterministic JSON error                                              |
| `GET /v1/demo-auth`     | `200` with synthetic `Set-Cookie` header for bounding tests                 |
| `GET /v1/not-modified`  | `304` with ETag and no body                                                 |
| `GET /v1/slow?ms=N`     | delayed `200` (default 1200 ms, clamp 0–15000)                              |
| `GET /v1/timeout?ms=N`  | delayed `200` for client cancellation/timeout (default 10000 ms)            |
| `GET /v1/large?kb=N`    | `200` JSON payload of N KiB (default 600, clamp 1–2048) with Content-Length |
| `GET /v1/stream`        | `200` chunked `text/event-stream` synthetic stream                          |
| `WS /v1/ws`             | Loopback WebSocket upgrade; sends one synthetic message and echoes close    |
| other paths             | `404` JSON error                                                            |

## SQLite persistence (migrations 2 and 11 in `crates/storage`)

- Migration 2 adds `sessions.network_count`, `sessions.last_network_at_ms` and
  two tables; migration 11 adds nullable `network_requests.opened_at_ms` and
  `close_code`; existing v1+ databases upgrade in place (tested):
  - `network_requests`: metadata keyed by `UNIQUE(session_id, request_id)` and
    autoincrement `id`, transport/method/url/state/status/timing totals/sizes/
    error message/body flags and omitted reasons. State is
    `pending|open|success|failed|cancelled|interrupted`. WebSocket rows use
    `transport = websocket`, `method`/`status_code` null, `pending` while
    connecting, `open` while connected, `success` for a normal close, and
    `failed` for connection/open failure or abnormal closure; `opened_at_ms`
    and optional `close_code` carry lifecycle metadata. Indexes:
    `(session_id, id)`, `(session_id, started_at_ms DESC, id DESC)`,
    `(session_id, state)`.
  - `network_details`: headers JSON, request/response body JSON and timing JSON
    keyed `(session_id, request_id)` with a cascading composite foreign key to
    `network_requests`. List pages never join this table; detail queries fetch
    one row lazily by session + request ID.
- Correlation and edge handling: `network.start` upserts metadata/details;
  completion/failure/cancel update only pending rows (duplicate terminal events
  are ignored idempotently). A completion/failure/cancel that arrives before
  its start creates a metadata row with nullable method/transport and empty URL,
  which the later start fills in without resetting the terminal state.
  `network.websocket.start` inserts a pending WebSocket row (duplicate starts do
  not reset it); open/end update only an existing row in the same session and
  ignore duplicate/stale transitions, so late updates never recreate cleared or
  evicted rows. On session end, pending/open rows are marked `interrupted`; on
  database open after an unclean shutdown, any still-pending/open rows are
  marked interrupted. Turning **Preserve** off marks live WebSocket rows
  interrupted because later transitions are rejected. Failed or interrupted
  WebSocket rows are treated as failed by UI/filters; closed rows keep state
  `success` with no HTTP status.
- `sessions.network_count` continues to count HTTP request rows; additive
  `websocket_count` in session summaries (derived subquery) tracks WebSocket
  rows separately. Overview HTTP request counts, status distribution, request
  activity and average duration/transferred aggregates exclude WebSocket rows,
  and Network Requests averages/transfers remain HTTP-only; the Network table's
  totals include both request and connection rows.
- Retention defaults: 50,000 requests per session, 100,000 total, same
  14-day/age session retention, export cap 20,000 requests. Per-session and
  global overflow evict oldest rows and update session counts. `clear_session_network`
  deletes only that session’s requests/details and leaves logs/other sessions
  intact.
- Second-pass bounding bounds before write: URL capped 65,536 chars;
  headers max 512 entries with values up to 65,536 chars; body JSON above 64 MiB
  after bounding is omitted; status/error/cancel text bounded. WebSocket
  endpoints are re-sanitized to strip user info, query and fragment (and the
  pairing credential is redacted at core ingestion). Other captured values are
  stored raw within bounds; excluded endpoints apply at ingestion. Exports
  re-bound and re-sanitize network details.
- Exports: `reactocrown.network.v1` session document and
  `reactocrown.network-request.v1` single request document written under
  `app-data/exports/` (mode `0600`, atomic temp+rename) with all values
  re-bounded. No credentials/cookies/auth headers are included.

## Tauri backend and preservation preference

- New commands: `query_network`, `query_network_rows`,
  `get_network_request_detail`, `clear_session_network`, `export_session_network`,
  `export_network_request`, `set_network_preservation`. `query_network_rows`
  refreshes metadata-only rows by session + request IDs (bounded, privacy-bounded
  at the IPC read boundary) so the live view can update pending requests when
  they complete/fail/cancel without loading detail bodies. Storage health includes
  `networkRequestsWritten`; `StorageHealth` error/drop accounting is shared.
- `LiveUpdate` adds `{ kind: "network", events }`; the live bridge coalesces at
  the existing 50 ms tick and triggers frontend revision counters; the UI then
  fetches newer pages from SQLite rather than receiving rows on the channel.
- `AppPreferences` adds `preserveNetworkRequests` (default `true`, Rust+TS
  schema). The toolbar **Preserve** switch persists the preference and calls
  `set_network_preservation`. When off, newly received network events are
  acknowledged as rejected and not persisted; existing rows stay. Turning it
  back on resumes capture. Demo fixture mode disables the switch.
- `crates/storage::StorageHealth` adds `network_requests_written`; existing log
  health fields and error banners stay.

## Network Requests inspector UI

- Figma-derived page header: title, LIVE/PAUSED/HISTORY/Demo badge, HTTP
  inspector subtitle, session selector (live/recent stored/fictional demo
  fixture) and bounded session Export. Storage error banner mirrors Logs.
- Collapsible summary strip: total/failed/pending/average response/transferred,
  plus "N new" jump badge for live rows that arrived while not at the bottom.
- Toolbar: search with `Ctrl/Cmd+F`, method/status/type selects (including
  WebSocket), Pause/Resume live view (capture continues), Clear requests
  (confirmed dialog, selected session only), Preserve switch, column visibility
  menu. WebSocket rows show a dash for HTTP method, display
  Connecting/Open/Closed/Failed/Interrupted in the Status column and update
  pending/open rows in place during live sync.
- Virtualized request table (TanStack Virtual, 32 px rows): Method, Endpoint,
  Status, Type, Duration, Size, Time; sortable headers (server-side keyset
  ordering for every column), resizable columns (pointer + keyboard with
  persisted widths/visibility in `localStorage` `reactocrown.network.table.v1`),
  selected-row indicator, keyboard activation, load-more on scroll with a
  5,000-row window cap, and footer counts/storage state.
- Live view: default chronological ascending view opens on the newest 250
  requests, catches up with `direction: "newer"` keyset pages, freezes while
  paused, and catches up from SQLite on resume without duplicates. Other sorts
  refresh the latest page and merge/sort loaded rows with a cap.
- Detail inspector: dock right/bottom, resizable, close/Escape, loading/error/
  retry/not-found states. Overview, Headers (bounded badges + explanation),
  Payload (query parameters + full request body/omitted states), Response
  (full response body, omitted/legacy-truncated explanations, error callout),
  Timing (reported phases only + honest explanation). Request and response
  bodies show the full captured JSON or raw text with JSON/raw toggles, Copy
  request/response payload buttons, and an in-payload search that highlights
  matches with a match count without hiding non-matching content. Pressing
  Enter/Shift+Enter in the search steps through matches (wrapping) and scrolls
  the active match into view. Footer Copy
  URL, Copy Response (captured response body), Copy cURL (captured request
  headers including authentication unless bounded as `captured value`, body
  truncated note) and Export selected request. No replay action. WebSocket rows
  show Overview and Timing with URL, observed timestamps, time to open,
  connection lifetime and close code when reported; HTTP headers/payload/
  response tabs, Copy Response and Copy cURL are omitted.
- Honest states: no connected session, connected with no requests, no stored
  requests, no filter matches, storage unavailable, historical read-only,
  demo fixture (labeled, not exportable/clearable/preservable), preservation
  off note, dropped event indicators.

## Verification

- Protocol: new valid/invalid client fixtures (`batch-network*.json`) parsed by
  both TS and Rust validators; `pnpm test:contracts`.
- Storage: network correlation/out-of-order/duplicate completions, bounding
  before storage/detail/export, filtering/sorting/keyset chronological windows,
  retention, clear isolation, disconnect/reopen interruption, v1->v2 migration.
- Core/manager: network ingestion + pairing-secret bounding + preservation
  toggle; Tauri manager query/detail/export/clear/preservation commands.
- SDK: `packages/core/test/network.test.ts` (fetch defaults with full bounded
  bodies, full bearer tokens/large bodies/arrays without truncation,
  promise/response preservation, body bounding/too_large, abort/failure,
  disconnect teardown, disabled inert) and
  `packages/react-native/test/network.test.ts` (XHR success/abort/timeout,
  fetch-over-XHR single capture, real Axios XHR adapter exactly once).
- Integration: real TS SDK network lifecycle batch over loopback WebSocket to
  the Rust server harness, including a real WebSocket open/close through the
  fixture API.
- WebSocket lifecycle: core/storage lifecycle correlation, endpoint
  sanitization/pairing redaction, exclusions, preservation interruption, open
  archive import conversion, SQLite migration 11, SDK opt-in/version gating and
  constructor/event edge cases, and desktop WebSocket filter/table/detail/live
  refresh coverage.
- UI: `NetworkPage.test.tsx` (demo summary/table/detail/tabs/filters/sort/
  resize/visibility/cURL/dock/Escape), `network-format.test.ts` (cURL header
  inclusion/bounding) and `NetworkPage.storage.test.tsx` (lazy detail, bounded
  cURL, exports, confirmed clear, filters/sort, live newer pages, pause/resume,
  preservation switch, empty/error states).

Known limits: only JavaScript fetch/XHR traffic and JavaScript `WebSocket`
connection lifecycle are visible; native modules, streams, binary bodies,
custom transports, raw/native WebSockets and WebSocket message/frame bodies are
not captured; detailed timing phases are not available from fetch/XHR
instrumentation; responses with unknown
length and no stream reader may time out; bodies over protocol limits or
an explicit SDK cap are omitted as `too_large` rather than truncated;
protocol events are capped at 32 MiB and stored body JSON at 64 MiB;
retention/limits are engine defaults until Settings in Sprint 12; physical
Android verification of the Sprint 04 Network lab and native window
screenshots must be completed manually by the owner in the test environment.
WebSocket lifecycle capture requires desktop server version `0.2.0` or newer
and the opt-in `networkCapture.websocket: true` setting; Socket.IO events are
not decoded and only its WebSocket connection lifecycle is visible.
