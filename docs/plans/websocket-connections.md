# Show WebSocket connections in Network Requests

**Status:** Implemented; see [sprint report](../sprints/websocket-connections.md).

## What users will see

With `networkCapture: { websocket: true }`, JavaScript `WebSocket` connections
created by a connected React Native or Expo app appear in **Network Requests**.
Each connection gets one row, updated as it goes from **Connecting** to **Open**
to **Closed** or **Failed**. **Interrupted** means ReactoCrown stopped observing
the connection and doesn't know how it ended.

Add **WebSocket** to the existing Type filter. The detail panel shows the
endpoint, observed timestamps, time to open, connection lifetime (once closed),
and close code when the runtime reports one. Keep the existing Fetch and XHR
defaults; `networkCapture: true` does not turn on WebSocket capture.

This iteration covers connection lifecycle only. Message/frame capture, raw
TCP/UDP sockets, native-only transports, and Socket.IO event decoding are out of
scope. Socket.IO's WebSocket connection is visible if it uses the instrumented
global API; its HTTP polling still appears under Fetch or XHR as applicable.

## Implementation

1. **Instrument the SDK.** In `packages/core`, wrap the global `WebSocket`
   constructor only while at least one opted-in client is connected to a
   compatible desktop. Follow the shared, reversible capture pattern in
   `network.ts`. Forward the constructor arguments unchanged, including React
   Native's options, and preserve the original instance, subclassing, static
   constants, `instanceof`, and synchronous exceptions. Observe `open`, `error`,
   and `close` through event listeners so app handlers still work. Leave
   `send()` and message handling alone. Remove observers on close, disconnect,
   or teardown; restore the global on last teardown if it is still our wrapper.
   The built-in debugger transport in `transport.ts` must construct sockets
   through the uninstrumented constructor, including on reconnect. Don't
   exclude unrelated app sockets just because they use loopback.

2. **Add additive lifecycle events.** Keep HTTP `network.start` and its
   required method unchanged. Add `network.websocket.start`,
   `network.websocket.open`, and `network.websocket.end` under the existing
   `network` capability. Correlate by connection ID and use the event envelope
   timestamp for each transition. The start carries a bounded endpoint; the
   end carries a closed/failed outcome and an optional close code. An `error`
   callback alone is not proof that the socket closed: flag the error locally
   and use the subsequent `close` to finalize the outcome. Treat failure to
   open and abnormal closures as failed; record a synchronous constructor
   failure when an inspectable endpoint is available and rethrow unchanged.
   Apply strict payload and bounds validation in `schemas/v1/`,
   `packages/protocol`, and `crates/protocol`, with shared fixtures. Gate SDK
   capture on the existing welcome `server.version` field: bump the reported
   server version in the release that ships this feature and document the
   minimum. An older desktop keeps receiving HTTP events only; an older SDK
   can still pair with the updated desktop.

3. **Persist and query alongside HTTP.** In `crates/core` and `crates/storage`,
   reuse the `network_requests` table, SQLite worker, and live-update channel.
   Store `transport = websocket` with a null HTTP method and status code; add
   nullable fields for the open timestamp and close code in an additive
   migration. Insert on start; apply open/end only to an existing row in the
   same session. Ignore duplicate or stale transitions, and don't recreate
   cleared or evicted rows from late updates. Mark connecting/open rows
   interrupted on debugger disconnect, crash recovery, or when Preserve is
   switched off. Reconnect, including a resumed session, observes newly
   constructed sockets only. Support search, retention, session-scoped clear,
   network export, and full session archive round-trips. On archive import,
   convert connecting/open rows to interrupted and continue accepting old
   HTTP-only archives.

4. **Update the Network workspace.** Reuse the virtualized table, session
   picker, live pause/resume, and dockable detail panel under
   `apps/desktop/src/features/network/`. Show a dash for HTTP method and place
   the connection state in the Status column. For WebSocket rows, show
   Overview and Timing with copy URL/export actions; omit HTTP headers,
   payload/response tabs, and Copy cURL. Keep HTTP method/status-code filters
   and HTTP latency/transfer aggregates based on HTTP rows. Include socket
   lifecycle states in the WebSocket view and review shared Overview and
   session summaries so they don't label connection lifetime as HTTP latency
   or silently change existing HTTP request counts. Use the approved Network
   Requests Figma frames and tokens; record the exact frames used. If frame
   access is missing, record visual acceptance as blocked.

5. **Keep capture local and bounded.** Apply endpoint exclusions to the
   original URL in the SDK before sanitizing it; enforce desktop exclusions
   against the endpoint received at ingestion. Keep scheme, host, port and path
   for inspection, removing user info, query and fragment before enqueueing.
   Validate and sanitize again at ingestion and archive import, including the
   existing pairing-credential protection. Do not collect upgrade headers,
   close-reason text, or message bodies. Use existing queue, preservation,
   retention, and session limits; no per-message work or new listener in the
   shipped desktop server.

## Verification and acceptance

- **SDK and contract:** cover opt-in/off behavior, constructor semantics,
  React Native event handling, error followed by close, excluded endpoints,
  debugger transport exclusion on reconnect, teardown, metadata bounds, and
  old desktop/new SDK and new desktop/old SDK interoperability.
- **Storage and desktop:** cover migration from an HTTP-only database, row
  updates and interruption, late events after clear, preservation toggling,
  session isolation and archive round-trip. Verify the Type filter, live
  pause/resume, and detail actions with mixed Fetch/XHR/WebSocket traffic.
- **End-to-end:** add a fictional loopback WebSocket endpoint to the existing
  fixture tool and an Expo playground control to open and close a real
  connection. Pair the app and confirm a single row updates through each
  state; try a failed connection, disconnect the debugger with a socket
  open, and reopen the saved session. Verify normal HTTP capture still works,
  no debugger socket appears, and socket traffic is absent with opt-in off.
  Run the automated integration test and record manual Android/iOS results
  only for devices or simulators actually tested.
- Run `pnpm check`, `pnpm test`, `pnpm build:web`, `pnpm test:contracts`, and
  `pnpm test:integration`. Update the network architecture and SDK integration
  docs and record the results and exact manual run commands in the sprint report.
