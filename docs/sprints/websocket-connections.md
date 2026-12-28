# WebSocket connection lifecycle in Network Requests

**Date:** 2026-12-28  
**Status:** Implemented; automated checks passed on Linux; physical-device manual verification pending

## Implemented

- **Protocol v1 (additive):** added `network.websocket.start`, `network.websocket.open`
  and `network.websocket.end` (`closed|failed` outcome, optional `closeCode` 0–65,535)
  under the existing `network` capability. `networkTransport` now also accepts
  `websocket` for stored/query rows. Schemas, shared TS/Rust validators and
  valid/invalid fixtures cover the new events. Desktop workspace/server reported
  version bumped to `0.2.0`; the SDK requires welcome `server.version` ≥ `0.2.0`
  before installing WebSocket capture, so older desktops keep HTTP-only capture.
- **SDK:** `networkCapture.websocket` is opt-in (off by default even with
  `networkCapture: true`). A shared reversible global `WebSocket` hook wraps
  only while connected to a compatible desktop, preserves constructor arguments,
  prototype/`instanceof`, static constants, subclassing and synchronous thrown
  errors, and observes `open`/`error`/`close` through event listeners without
  touching `send()` or messages. `error` alone does not finalize a connection;
  `close` records closed/failed outcomes, abnormal closures and open failures.
  The debugger's own transport uses the uninstrumented constructor. Endpoints
  strip user info, query and fragment before queueing; exclusions apply first.
  Teardown on disconnect/terminal states removes observers and restores the
  global. No message/frame bodies, headers or close-reason text are collected.
- **Core/storage:** `network_requests` migration 11 adds `opened_at_ms` and
  `close_code`; state adds `open`. WebSocket start inserts a pending row,
  open updates existing rows, end updates existing pending/open rows to
  success (closed) or failed; duplicates/stale transitions and late updates
  after clear/eviction are ignored. Endpoint sanitization repeats at ingestion
  and archive import, pairing-credential literals are redacted at core
  ingestion, and excluded endpoints are rejected before persistence.
  Connecting/open rows become interrupted on session end, crash recovery, or
  when Preserve is turned off. Session summaries expose additive
  `websocket_count` while keeping HTTP `network_count` unchanged; Overview HTTP
  counts/status/activity/latency aggregates and Network average/transfer
  aggregates exclude WebSocket rows. Session archives round-trip WebSocket rows
  and convert still-open rows to interrupted on import.
- **Desktop UI:** added **WebSocket** to the Type filter and lifecycle labels
  **Connecting**, **Open**, **Closed**, **Failed**, **Interrupted** in the Status
  column; method shows a dash and Type shows WebSocket. Live sync refreshes
  pending/open rows in place. WebSocket detail uses Overview and Timing tabs
  showing endpoint, observed timestamps, time to open, connection lifetime and
  close code; HTTP headers/payload/response tabs, Copy Response and Copy cURL
  are hidden. Copy URL and Export remain. Session rows show a separate
  WebSocket count where present. Shared approvals: existing Network Requests
  HUD Minimalism layout/components/tokens from the approved Figma references
  documented in Sprint 04; no new Figma frames were available in this
  environment, so visual acceptance is blocked for owner review.
- **Local tooling/playground:** `tools/fixture-api/server.mjs` now serves a
  loopback RFC6455 endpoint at `ws://127.0.0.1:7070/v1/ws` (synthetic message,
  close echo, path-only logs). The Expo playground opts into
  `networkCapture.websocket: true` and adds **WS open** / **WS close**
  controls in the Network lab.
- **Docs:** updated network capture, protocol, sessions, SDK integration,
  README/docs index and the implemented plan.

## Verification

Automated checks run from the repository root:

```bash
pnpm check
pnpm test
pnpm build:web
pnpm test:contracts
pnpm test:integration
```

Recorded results after the implementation:

- `pnpm check` — pass (format, lint, typecheck, Rust clippy).
- `pnpm test` — pass: desktop UI 171 tests, SDK 96 tests, Rust workspace
  tests including new storage/core/protocol cases.
- `pnpm build:web` — pass.
- `pnpm test:contracts` — pass (protocol TS/Rust valid vs invalid fixtures).
- `pnpm test:integration` — pass (9 tests, including a real Node WebSocket
  open/close through the fixture server to the Rust dev server harness).

New automated coverage includes: SDK opt-in/default-off, server-version gating,
constructor semantics/preservation, sanitized endpoints, exclusions, debugger
transport bypass, synchronous constructor failure, teardown; storage lifecycle
correlation, migration 11, stale/duplicate handling, interruption on preserve
off, summary counts, HTTP-only facets, archive export/import; core ingestion
redaction/exclusions/preservation; desktop WebSocket filter/table/detail/live
refresh; and the fixture-backed real-socket integration path.

## Manual acceptance (owner, development machine/device)

1. Run `pnpm dev:desktop` and `pnpm dev:fixtures`.
2. Build/reload the Expo playground (`pnpm dev:playground` or
   `pnpm playground:android` with port forwards `adb reverse tcp:9090 tcp:9090`
   and `adb reverse tcp:7070 tcp:7070`), connect it with the desktop pairing
   credential.
3. In the playground Network lab press **WS open**; confirm one WebSocket row
   appears in **Network Requests** with state **Open**, sanitized URL without
   query string, dash method and Type **WebSocket**.
4. Press **WS close**; confirm the row becomes **Closed**, shows lifetime and
   close code `1000`, and detail shows Overview/Timing only (no Headers,
   Payload, Response, Copy cURL or Copy Response).
5. Open the Type filter and choose **WebSocket**; confirm only WebSocket rows
   show. Open a socket and disconnect the desktop debugger to confirm the row
   becomes **Interrupted**; turn **Preserve** off while a socket is open and
   confirm the live row becomes interrupted and new sockets are not persisted.
6. Confirm ordinary fetch/XHR/Axios rows still work, no ReactoCrown debugger
   socket appears as a row, and sockets are absent when `websocket` capture is
   off. Physical Android/iOS manual verification was not performed in this
   environment and must be recorded only for devices actually tested.

## Known limitations

- Only JavaScript global `WebSocket` connection lifecycle is captured. Native
  transports, raw sockets, Socket.IO event decoding and message/frame contents
  are out of scope.
- Reconnect/resumed sessions observe newly constructed sockets only; existing
  connecting/open rows become interrupted on disconnect/teardown.
- Visual acceptance uses existing approved Network Requests design frames; no
  new Figma frames were available during implementation.
