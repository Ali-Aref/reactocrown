# ReactoCrown protocol v1 and connection security

Status: implemented in Sprint 02, extended additively for network lifecycle
events in Sprint 04, Zustand state snapshots/diffs plus correlated state
edit/resync control messages in Sprint 06, storage provider metadata plus
correlated storage list/get/mutation requests in Sprint 07, TanStack Query
metadata plus correlated query resync/detail/action requests in Sprint 08, and
bounded navigation integration/state/action events in Sprint 09. This document
is the contract for the first-party Rust server and TypeScript SDK packages.

## Source of truth and drift control

- Canonical JSON Schema files live under [`schemas/v1/`](../../schemas/v1/):
  `common.schema.json`, `client-message.schema.json` and
  `server-message.schema.json`.
- Shared valid/invalid JSON fixtures live under
  [`schemas/fixtures/`](../../schemas/fixtures/).
- `crates/protocol` (Rust) and `packages/protocol` (TypeScript) implement the
  same wire types, length/depth/size limits and error codes. Both test suites
  consume the same fixtures. `pnpm test:contracts` runs both sides.
- Additive or breaking schema changes require updating the schemas, both
  validators, fixtures, this document and (for breaking changes) bumping the
  protocol version. Unknown fields are rejected (`additionalProperties: false`
  in schemas, `deny_unknown_fields` in Rust) so drift fails loudly rather than
  being silently ignored.
- There is no Reactotron protocol, compatibility mode or adapter.

## Transport

- WebSocket over HTTP/1.1 on `127.0.0.1` only. Default port `9090`
  (configurable in ReactoCrown, validation range `1024..65535`).
- Paths `/ws` and `/` are accepted aliases. The SDK default URL is
  `ws://127.0.0.1:9090`. Only loopback hostnames are accepted by the SDK
  (`127.0.0.1`, `localhost`, `[::1]`); credentials in URLs are rejected.
- Loopback only. Local-network mode, LAN binding and TLS are not implemented in
  Sprint 02. For physical Android devices and emulators, use
  `adb reverse tcp:<port> tcp:<port>`.
- Every frame is UTF-8 JSON text. Binary frames, invalid JSON, unknown message
  types and schema violations are rejected and close that connection.
- Maximum frame size is 48 MiB (server `max_message_size`/`max_frame_size` and
  SDK pre-send/parse checks). `control.welcome` still advertises
  `maxFrameBytes` within the legacy 1024–1048576 range so older strict v1 SDK
  builds stay compatible. Maximum serialized batch size is 40 MiB;
  maximum individual event size is 32 MiB; maximum events per batch is 100;
  maximum JSON nesting depth in structured arguments is 8; maximum string
  argument length is 8192 characters and at most 20 arguments per log event.

## Pairing and authorization

- On server start the desktop core generates a 128-bit random pairing
  credential, formatted `rc_` plus a UUIDv4 simple hex string. It is kept in
  process memory only for that server run and is never written to preferences,
  SQLite, logs, exported sessions or URLs.
- The credential expires after 8 hours by default (configurable 5–1440
  minutes in desktop preferences). Regenerating it validates the new
  value and invalidates the old one for future handshakes; already connected
  sessions stay connected until disconnected. Restarting the server process
  generates a new credential. `control.hello` carries it in `payload.pairingToken`.
- Comparison is constant-time. Missing, empty, wrong or expired credentials are
  rejected with `control.rejected { code: "unauthorized" }` and close code
  `1008`. Rejection messages never echo the credential.
- Failed handshake attempts are rate limited per remote IP address: by default
  8 failures per 10 second sliding window. A limited connection receives
  `control.rejected { code: "rate_limited", retryAfterMs }` before reading a
  credential and is closed. Successful pairing clears that address's failure
  window. Handshake attempts have a 5 second timeout.
- At most 16 concurrent WebSocket connections are accepted. Excess connections
  receive `control.rejected { code: "server_busy" }` and are closed. The core
  also caps connected sessions.
- The server assigns the authoritative session ID (`sess_<32 hex>`);
  client-supplied device IDs and names are metadata only and never authorize.
- Pairing credentials are stated to be development-only. There is no account,
  cloud service or telemetry.

## Handshake

```text
SDK client                                   ReactoCrown embedded server
    │  WebSocket upgrade ws://127.0.0.1:9090/ws       │
    │────────────────────────────────────────────────>│
    │  control.hello { v:1, client, capabilities, pairingToken }
    │────────────────────────────────────────────────>│  timeout 5 s, rate check
    │                                                  │  validate + authorize
    │  control.welcome { sessionId, protocolVersion:1, server,
    │                    heartbeatIntervalMs, heartbeatTimeoutMs,
    │                    maxFrameBytes, maxBatchEvents, maxQueueEvents,
    │                    resume:false, capabilities:["logs"] }
    │<────────────────────────────────────────────────│
    │  event.batch { seq, events, dropped }            │
    │────────────────────────────────────────────────>│
    │  control.ack { ref, seq, accepted, rejected, duplicates, dropped }
    │<────────────────────────────────────────────────│
    │  control.ping { nonce }                          │
    │────────────────────────────────────────────────>│
    │  control.pong { ref, nonce }                     │
    │<────────────────────────────────────────────────│
```

- The first client frame MUST be `control.hello` with top-level `v: 1` and
  `payload.protocolVersion: 1`. A top-level `v` other than 1 or a hello
  `protocolVersion` other than 1 is rejected with
  `control.rejected { code: "unsupported_protocol" }` and close code `1008`.
- A first frame that is malformed, not a hello, times out or uses unsupported
  fields is rejected with `invalid_handshake` or `malformed` and close code
  `1008`.
- After welcome, another `control.hello` is rejected; protocol errors close only
  that connection.
- The server sends `capabilities: ["logs"]` in v1. Client-declared capabilities
  are validated against the known list (`logs`, `network`, `state`, `storage`,
  `queries`, `navigation`, `commands`) and bounded to 8 unique entries. v1
  defines log, device, network lifecycle, state snapshot/update, storage.provider,
  query metadata, navigation integration/state/action and command registry
  events plus correlated `control.command_request`/`control.command_response`
  messages. The SDK adds `network` when `networkCapture` is enabled and adds
  extension capabilities such as `state`/`storage`/`queries`/`navigation` and
  `commands` when registrations declare them; the server rejects
  state/storage/query/navigation/command events from sessions that did not
  declare the matching capability.

### Envelope fields

Every message is `{ "v": 1, "type": string, "id": id, "timestamp": integer, "payload": object }`.

- `id`: 1–64 characters from `[A-Za-z0-9._:-]`; unique per sender message.
- `timestamp`: Unix epoch milliseconds supplied by the sender, integer > 0.
  Server timestamps are not validated against client clock skew; UI displays
  receive/server times where accurate.
- Unknown envelope or payload fields are rejected.

### Client messages

| `type`                      | Payload                                                                                                                                                                                                                                                                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `control.hello`             | `protocolVersion:1`, `client` metadata (`name`, `version` required; optional bounded `platform`, `deviceName`, `deviceId`, `appName`, `appVersion`, `osVersion`, `runtimeVersion`), `capabilities` (≤8 unique known), `pairingToken` (1–128 chars)                                                                                      |
| `event.batch`               | `seq` (integer ≥1, monotonic per connection, starts at 1), `events` (≤100), optional `dropped` (integer 0–1,000,000)                                                                                                                                                                                                                    |
| `control.ping`              | optional `nonce` (1–64 chars)                                                                                                                                                                                                                                                                                                           |
| `control.state_edit_result` | correlated response to `control.state_edit`: `requestId`, `storeId`, `path`, `ok`, optional `error` (required when `!ok`, ≤256 single-line chars, forbidden when `ok`), optional `revision`                                                                                                                                             |
| `control.storage_response`  | correlated response to `control.storage_request`: `requestId`, `providerId`, `operation`, `ok`, optional `error` (required with `!ok`), `list` (list ok), `item` (get ok), `changed` (mutation ok)                                                                                                                                      |
| `control.query_response`    | correlated response to `control.query_request`: `requestId`, `operation` (`resync`, `get_query`, `get_mutation`, `action`), `ok`, optional `error` (required with `!ok`, ≤256 single-line chars), operation-specific `queryId`/`mutationId`/`action`, and `query` (get_query ok), `mutation` (get_mutation ok) or `changed` (action ok) |

### Server messages

| `type`                    | Payload                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `control.welcome`         | `sessionId`, `protocolVersion:1`, `server {name, version}`, `heartbeatIntervalMs` (1000–120000), `heartbeatTimeoutMs` (2000–300000), `maxFrameBytes` (1024–1048576), `maxBatchEvents` (1–200), `maxQueueEvents` (1–10000), `resume:false`, `capabilities`                                                                                                                                                                                                                                                                                 |
| `control.ack`             | `ref` (batch message id), `seq`, `accepted`, `rejected`, `duplicates`, `dropped` (all bounded integers)                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `control.pong`            | `ref` (ping message id), optional `nonce`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `control.rejected`        | `code` (`unauthorized`, `unsupported_protocol`, `invalid_handshake`, `malformed`, `rate_limited`, `frame_too_large`, `server_busy`, `queue_overflow`), safe `message` (≤512 chars), optional `retryAfterMs` (0–3600000)                                                                                                                                                                                                                                                                                                                   |
| `control.state_edit`      | `requestId`, `storeId`, escaped `path` (1–256 chars), primitive JSON `value` (string ≤1024 chars; arrays/objects rejected), optional `expectedRevision` (≥1). Server caps 32 pending requests globally, uses a bounded connection outbound queue, times out after 5 s and never retries automatically.                                                                                                                                                                                                                                    |
| `control.state_resync`    | `requestId`, optional `storeId`; asks the connected SDK to publish fresh snapshot(s). Fire-and-forget.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `control.storage_request` | `requestId`, `providerId`, `operation` (`list`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | get | add | edit | delete | clear`) and only operation-specific fields: list optional `search` (≤128)/`offset` (≤1,000,000)/`limit`(1–50); get/delete`key`(1–256 printable); add/edit`key`, `valueType` (`string | number | boolean`) and type-matched primitive `value`; clear none. Server caps 32 pending storage requests globally, times out after 5 s, ignores mismatched results and never retries automatically. |
| `control.query_request`   | `requestId`, `operation`: `resync` (no extra fields); `get_query` + `queryId`; `get_mutation` + `mutationId`; `action` + `queryId` + `action` (`refetch`/`invalidate`/`reset`/`remove`). Server caps 32 pending query requests globally, times out after 5 s, ignores mismatched target/action responses and never retries automatically.                                                                                                                                                                                                 |
| `control.capture_policy`  | `maxMessageChars` (256–8192), `maxQueueEvents` (1–20000), `maxPayloadBytes` (1024–65536), `redactionFields`/`redactionHeaders`/`redactionQueryParams` (≤32 unique, 64 chars), `excludedEndpoints` (≤32 unique, 256 chars), `allowNetworkBodies`, optional `revealSensitiveValues` (boolean; missing/false = redacted mode). Sent after welcome and broadcast when desktop settings change. Clients may only narrow capture or add redaction; explicit client redaction config and the pairing credential remain active when reveal is on. |

### Events (v1)

Events inside `event.batch` are tagged objects with `id`, `type`, `timestamp`
(> 0) and `payload`:

- `log.entry`: `level` (`trace|debug|info|warning|error`), `message` (1–8192
  chars), optional `source` (1–128 chars), optional `args` (≤20 bounded JSON
  values; nesting depth ≤8), optional `stack` (1–8192 chars).
- `device.info`: optional bounded metadata fields `appName`, `appVersion`,
  `platform`, `deviceName`, `osVersion`, `runtimeVersion`. Accepted updates are
  merged into the server-side device snapshot.
- `network.start`: `requestId` correlation ID, bounded `method`, redacted `url`
  (≤65,536 chars), `transport` (`fetch|xhr`), optional sanitized `requestHeaders`
  (≤512 entries, value ≤65,536 chars, no CR/LF), optional
  `requestBody`/`requestBodyOmitted` and `requestSizeBytes`.
- `network.complete`: `requestId`, HTTP `status` (100–599), optional
  `statusText`, `durationMs`, optional sanitized `responseHeaders`,
  `responseBody`/`responseBodyOmitted`, sizes and optional `timing` phases.
- `network.failure`: `requestId`, optional `durationMs`, sanitized
  `errorMessage` (≤512 chars) and optional `timedOut`.
- `network.cancel`: `requestId`, optional `durationMs` and `reason`.
- `state.snapshot`: `storeId`, `name` (1–64 printable single-line chars),
  `revision` (safe integer ≥1), bounded JSON `snapshot` (strings ≤4096 chars,
  arrays/objects ≤50 entries, depth ≤8), optional `editable` (default false),
  optional `allowedPaths` (≤16 escaped dot-paths) and optional `truncated`.
- `state.update`: `storeId`, `revision`, 1–50 `changes`
  `{ path, kind: "set" | "delete", previous?, value? }`; `set` requires
  `value`, `delete` must omit it; values/previous obey the state JSON bounds.
  Escaped dot-path syntax uses `\.` `\\` `\*` escapes; `*` matches one
  segment in adapter allowlists/sensitive paths. State events require the
  session's `state` capability. See
  [state-inspector.md](state-inspector.md) for revision/resync, redaction,
  storage and edit validation semantics.
- `storage.provider`: `providerId`, bounded display `name`, `adapter`
  (`mmkv|async-storage`), unique `readableTypes` subset of
  `string|number|boolean|buffer`, unique `writableTypes` subset of
  `string|number|boolean`, `mutationsEnabled`, `allowedKeys` (≤64 unique keys
  of 1–256 printable chars) and `canAdd`/`canEdit`/`canDelete`/`canClear`.
  Flags must be consistent with mutation enablement, allowlists and writable
  types; events require the session's `storage` capability and carry metadata
  only (never key values). See
  [storage-inspector.md](storage-inspector.md) for lazy pagination, sensitive
  masking, bounds, mutation allowlists and storage-layer details.
- `query.integration`: `actions` (unique subset ≤4 of
  `refetch|invalidate|reset|remove`) plus `queriesTruncated`/
  `mutationsTruncated` tracking-cap flags. `query.query`: `queryId` (stable
  hash of TanStack's serialized query identity), redacted `queryKey` (≤32
  items/1024 chars per string), `status`, `fetchStatus`, `stale`,
  `invalidated`, `active`, `observerCount` (≤64), `dataUpdatedAt`,
  `errorUpdatedAt`, `fetchFailureCount`, `hasData` and `hasError`.
  `query.mutation`: `mutationId`, optional redacted `mutationKey`, `status`,
  `paused`, `submittedAt`, `failureCount`, `hasVariables`, `hasData` and
  `hasError`. `query.removed`: `kind` (`query|mutation`) and `targetId`.
  Query metadata events require the session's `queries` capability, never
  include cached data, errors, mutation variables or full-cache copies, and
  are bounded. Details are captured lazily over correlated
  `control.query_response` payloads (data/error/variables strings ≤32,768
  chars, containers ≤50 items, depth ≤8). See
  [query-inspector.md](query-inspector.md).
- `navigation.integration`: `provider` (`expo-router|react-navigation`) and
  booleans `hierarchy`, `stack`, `tabs`, `params` describing what the captured
  state reports. `navigation.state`: `stateRevision` (safe integer ≥1),
  `currentRouteId`, optional `previousRouteId`, `capturedAtMs`,
  `routesTruncated` and 1–200 `nodes`. Each node is either a `navigator`
  (`navigatorType`: `root|stack|tabs|drawer|other`, required) or a `screen`
  (navigatorType forbidden), with unique `nodeId`, optional `parentId`,
  1–128 printable `name`, optional 1–512 printable `path`, `depth` 0–16
  following parent depth + 1, `active` (on the active route path), optional
  `stackIndex`/`tabIndex` 0–1000 only when present in the router state,
  optional redacted `params` (strings ≤1024 chars, containers ≤32 items/depth 8) and `paramsTruncated`. `currentRouteId` must reference an active screen;
  `previousRouteId`, when present, must reference another node in the snapshot.
  `navigation.action`: unique `actionId`, `kind` (`initial|route_change|back`),
  optional `fromLabel`/`fromPath`, required `toLabel`/`toRouteId`/`timestampMs`,
  optional `stackDepth` 0–64. `initial` forbids previous-route fields;
  transition kinds require `fromLabel`. Navigation metadata events require the
  session's `navigation` capability, are redacted/bounded in the SDK and again
  in Rust storage, and never include remote navigation actions or fabricated
  stack metadata. See [navigation-inspector.md](navigation-inspector.md).

Network bodies are `{ "value": <JSON/text within the 32 MiB event, 1,000,000
items/properties>, "bytes"?: integer, "truncated"?: boolean }`; omitted reasons
are `capture_disabled`, `empty`, `too_large`, `streaming`, `unsupported` or
`read_error`. Network event
correlation, out-of-order/duplicate handling and storage bounds are documented
in [network-capture.md](network-capture.md).

## Ordering, acknowledgement, duplicates and loss

- The server processes each connection's frames in order. Batch `seq` is
  validated by clients as monotonic from 1; the server echoes it in `control.ack`.
- Event IDs are de-duplicated per session with a bounded window of the most
  recent 2048 IDs. A repeated ID in the same session is counted in
  `duplicates`, not accepted again and acknowledged normally. Deduplication
  does not cross sessions: reconnecting creates a new session ID and a fresh
  window, so clients must not reuse event IDs across reconnects.
- There is no exactly-once delivery promise and no resume stream in v1
  (`resume: false`). A reconnect starts a new session; events captured while
  disconnected stay in the SDK's bounded offline queue and are flushed after
  the new welcome.
- Loss accounting is explicit:
  - SDK queue overflow (defaults: 500 events, 512 KiB, 60 s max age) drops the
    oldest events and increments `droppedEvents`.
  - The next batch reports the accumulated drops in `payload.dropped`, and the
    server records them in the ack, device snapshot and UI status.
  - The server's bounded broadcast channels can lag for a slow desktop
    consumer; the UI counts those preview drops and reports them rather than
    pretending the preview is complete.
- Server ack semantics: `accepted + rejected + duplicates` sums to the events
  considered from the batch; `dropped` reports client-side loss supplied in the
  batch, not events rejected by the server. v1 accepts every syntactically and
  schema-valid event; rejected events only occur if a later sprint adds
  per-event policy. A malformed batch is rejected as a protocol error and
  closes the connection.
- Limits are enforced before buffering: frame size by the WebSocket layer and
  parser, event/batch sizes and counts by the protocol validator, per-connection
  inbound message rate by a 300 messages/second token bucket (bursts beyond it
  receive `rate_limited` and close), outbound sends by a 2 second timeout,
  heartbeat stalls by `heartbeatTimeoutMs`, and desktop live preview buffers by
  400 pending/200 retained logs.
- No unbounded retry queue exists. Reconnection attempts are bounded
  (`maxAttempts`, default 5) with exponential backoff, a `maxDelayMs` cap and
  equal jitter: `delay = round(min(maxDelay, minDelay * 2^(attempt-1)) *
(1 - jitter + random * jitter))`, default `minDelay 500 ms`, `maxDelay 10 s`,
  `jitter 0.3`. Terminal rejections (`unauthorized`, `unsupported_protocol`,
  `invalid_handshake`) do not retry automatically.
- Once authenticated, a socket that stays silent for `heartbeatTimeoutMs`
  (default 45 s) is closed by the server (`1001`, "Heartbeat timeout"). Clients
  send `control.ping` every `heartbeatIntervalMs` (default 15 s) and start a
  reconnect if no server frame has arrived within `heartbeatTimeoutMs`.
  Server shutdown closes connections with code `1001` ("Server shutting down");
  explicit device disconnect uses code `1000`.

## Privacy and redaction

- Desktop preference `revealSensitiveValues` defaults to **true** ("Show
  sensitive values"): built-in masks and desktop-configured redaction lists are
  skipped before SDK queueing and in the Rust engine so raw application data
  (auth headers, tokens, passwords, bodies, state, storage, query keys/variables,
  navigation params, command results) is captured and displayed by default.
- When `revealSensitiveValues` is false, redaction happens in the SDK before an
  event enters the bounded offline queue or is serialized for a batch, and the
  Rust engine applies a second pass before persistence. The desktop masks
  previously stored raw rows at the IPC read boundary when the preference is
  off. Stored rows are never rewritten by toggling; turning reveal off masks
  views/new captures, and raw on-disk rows require session or all-data deletion
  to remove.
- The pairing credential is always masked as a literal secret regardless of
  mode and is never shown in captured data, exports or preferences. Excluded
  endpoints are always dropped. Exports (`export_session_*`,
  `export_network_request`) and imports always redact. Copy cURL includes
  captured request headers (including authentication) unless their values were
  masked as `[redacted]`.
- Explicit SDK `redaction` config (`fields`, `headers`, `queryParams`,
  `secrets`, `builtInDefaults: true`) is always honored, including when the
  desktop policy reveals sensitive values.
- Default recursively masked keys (when redaction is active;
  case/punctuation-insensitive) include
  `authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`,
  `api-key`, `apikey`, `api_key`, `password`, `passwd`, `pin`, `pincode`,
  `token`, `access_token`/`accessToken`, `refresh_token`/`refreshToken`,
  `id_token`, `secret`, `client_secret`, `sessionid`/`session_id`, `creditcard`,
  `credit_card` and `ssn`. Entries whose key matches are replaced wholesale with
  the literal `[redacted]`.
- Each SDK config can add `fields`, `headers`, `queryParams` and literal
  `secrets`; the configured pairing token is always an extra literal secret.
  Free-form strings also mask `Bearer <token>`, common `key=value`/`key: value`
  credential patterns and query parameters for the configured/sensitive query
  names.
- This is a documented best-effort key/pattern policy, not a claim to catch
  every secret. Network capture follows the same rule: headers and bounded
  request/response bodies are captured by default (explicitly disable bodies in
  SDK config), then bounded/redacted before queueing; pairing credentials are
  removed as literal secrets. State
  and storage events follow the same pre-queue sanitization: state snapshots/
  diffs, storage provider metadata/listed previews/fetched values/detail
  responses and TanStack Query keys/metadata/lazy details are bounded and
  redacted (sensitive storage/query keys masked to `[redacted]` with explicit
  `masked` flags where applicable) before transmission, then redacted again in
  Rust storage/export. Navigation route names, paths and params are bounded/
  redacted before transmission and again in Rust storage; no remote navigation
  action messages exist. Command descriptors and command results are bounded/
  redacted before transmission and again in Rust storage/export; command
  requests are only accepted for currently registered ids on a live commands-
  capable session, with timeout/duplicate/disconnect handling and no automatic
  retry.
- The desktop preferences file still contains only local UI preferences. The
  pairing token is never persisted. Safe serialization bounds depth, object
  keys, array items, string lengths, total bytes, circular references, getters,
  functions, symbols and Errors before anything is queued.

## Development-only SDK guard

- Both SDK entry points treat `config.enabled === false` or global `__DEV__ ===
false` as disabled. Disabled clients never construct a transport, open a
  socket, start timers, queue/serialize events, call extension `start()` or
  connect; `connect()` resolves without side effects. `@reactocrown/core`
  checks the guard internally even if an app forgot its own entry guard.
- The Expo playground also guards initialization in `app/_layout.tsx` with
  `__DEV__` (the Expo Router root layout marks the entry guarded before any
  screen or SDK hook runs). The production-disabled behavior must be
  re-verified in a release bundle in Sprint 12/13; no claim is made here that
  tree-shaking removes imports from a release bundle.

## Extension surface (first-party foundations)

`@reactocrown/core` exposes `use(extension)` with a unique `name`, optional
capability declarations, `start(context)`/`stop()` and teardown. `start` may
return a cleanup function or a promise of one; disposing is idempotent and
errors are isolated. Extensions publish only bounded, redacted events
(`log.entry`, `device.info`, `state.snapshot`, `state.update`,
`storage.provider`) through the same queue (`context.publish`) and handle only
allowlisted server actions (`state.edit`, `state.resync`, `storage.list`,
`storage.get`, `storage.mutate`). The extension lifecycle was finalized in
Sprint 06 and extended with the shared storage extension in Sprint 07;
`createStorageExtension` plus `@reactocrown/mmkv`/
`@reactocrown/async-storage` provider adapters use the same surface. No
marketplace or remote code loading exists. `client.registerCommand` and the
correlated command messages are part of v1; see
[commands-inspector.md](commands-inspector.md) for the schema, authorization,
deduplication/timeout semantics and explicit execution surface.

## Public SDK surface (Sprint 02, extended in Sprint 03/04)

- `createReactoCrown(config)` from `@reactocrown/react-native` (RN/Expo
  metadata defaults) or `@reactocrown/core` (framework-independent). Config:
  loopback `url`, `token`, `enabled`, optional `client` metadata,
  `capabilities`, `redaction`, `consoleCapture`, `networkCapture`, `queue`,
  `batching`, `reconnect`, `handshakeTimeoutMs`, test-only
  `random`/`transportFactory`. Invalid non-loopback URLs throw synchronously
  when enabled.
- Returned client: `status` snapshot, `connect()`, `disconnect()`,
  `subscribe(listener)`, `use(extension)`, `registerCommand(definition)`,
  `flush()`, `log(level, message,
...args)`, `logEntry({level, message, source, args, stack})`, and
  `trace/debug/info/warn/error(message, ...args)`. `connect()` is idempotent
  while pending/connected and rejects with `ReactoCrownError` (carrying
  `code` for rejection codes) on terminal failure; `disconnect()` is idempotent
  and clears timers, sockets and the queue. Finished API signatures are
  documented here and remain subject to owner approval before npm publishing.

## Device identity, reconnect and multi-client semantics (Sprint 05)

Protocol v1 wire schemas are unchanged. The server derives a bounded
`identityKey` from bounded handshake metadata (`deviceId`, else
`deviceName|platform`, else `client.name|platform`) and exposes it in desktop
status only; it is metadata, never authorization.

- Every successful handshake receives a fresh server-authoritative `sessionId`.
  A reconnect under the same `identityKey` therefore creates a new session
  scope; the previous session remains a disconnected historical record and
  event/request data is not merged across session IDs. `welcome.resume` stays
  `false`.
- Event-ID deduplication, SQLite session scope, preview logs and network
  request correlation are all per session. Reusing an event ID in a new
  session is allowed; duplicates within one session are rejected from storage.
- Multiple concurrent authenticated clients are isolated. `disconnect_device`
  cancels only the named connection/session; other connections keep working.
  Rotating the pairing credential invalidates future handshakes while existing
  connections remain open until disconnected.
- While a validated hello is being authorized, status may include a bounded
  `connecting` record (client name, start time, derived identity key) so the
  desktop can show a truthful reconnecting indicator when the identity matches
  a previously disconnected device.
- Capabilities reported in `control.hello` remain per connection metadata and
  are surfaced in device rows and Overview; unsupported/unreported integrations
  are displayed as unavailable rather than emulated.
