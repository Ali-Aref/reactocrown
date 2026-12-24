# Multi-device lifecycle and Overview (Sprint 05)

Status: implemented in Sprint 05. Covers session/device identity, local
aliases, reconnect semantics, multi-client isolation, the active-device
selector, real Overview aggregates, synthetic client tooling and the playground
instance profiles.

## Device identity and sessions

- **Stable identity key** (`crates/core/src/lib.rs: device_identity_key`):
  1. trimmed non-empty `client.deviceId` when reported;
  2. otherwise `<deviceName>|<platform>` when `deviceName` is reported;
  3. otherwise `<client.name>|<platform>`.
     The key is trimmed and bounded to 256 characters. It is exposed on each
     `DeviceSnapshot` as `identityKey` and mirrored when session metadata is
     persisted (`crates/storage` device rows) so historical sessions resolve to
     the same device identity.
- **Session scope is per connection.** The server always assigns a fresh
  `sess_<uuid>` and each session has its own event-ID dedupe window, bounded
  preview ring, SQLite session scope and network request scope. Client-supplied
  IDs are metadata only and never authorize or scope writes.
- **Reconnect vs new session:** a reconnect is a new authenticated WebSocket
  handshake. It creates a new session ID under the same identity key, keeps the
  previous session as a disconnected, read-only historical record, and never
  merges event data across session IDs. The desktop can follow the identity
  key to the new live session while local aliases continue to apply.
- **Connecting/reconnecting indicator:** after a validated `control.hello` the
  core records the connecting client name and its derived identity key in the
  bounded `connecting` status. If that identity matches a disconnected device
  record, the UI labels the device/connection as reconnecting rather than
  pretending it is still connected or disconnected. A failed handshake clears
  it and surfaces the existing safe rejection state.
- **Concurrent clients:** the protocol cap remains 16 concurrent WebSocket
  connections; the server registry supports disconnecting one session without
  affecting others. The device history list in core is bounded to 32 records
  (disconnected records evicted first).
- **Local display aliases:** stored in SQLite migration 3 table
  `device_aliases(identity_key PRIMARY KEY, alias, updated_at_ms)`. Aliases are
  trimmed, control characters collapsed to spaces and bounded to 64 chars; an
  empty alias clears the mapping. `rename_device` updates the in-memory map,
  persists through the storage worker and returns fresh server status.
  Aliases are local display text only, rendered as text, and never alter
  authorization, device metadata on the wire or captured event fields.
  `LogSessionSummary` joins the identity key, alias, capabilities, device ID
  and runtime version so historical views show the same alias and capability
  indicators.
- **Disconnect and revoke:** `disconnect_device(session_id)` cancels one live
  connection and marks its core device record/session ended; late batches are
  rejected. Regenerating the pairing credential in the Devices dialog/connection
  card revokes authorization for future handshakes while existing connections
  remain connected until explicitly disconnected. Credentials stay in memory
  only.

## Active device UI context

- `features/devices/active-device-store.ts` keeps only an in-memory explicit
  selection (`identityKey` + session ID), shared by Sidebar, Title bar, Status
  bar, Logs, Network Requests and Overview. `null` follows the newest connected
  device (or newest stored session when none are connected).
- `features/devices/device-context.ts` resolves:
  - effective display names (local alias, then `deviceName`, then `name`);
  - active live device by session or identity (explicit offline selections do
    not silently fall through to an unrelated device);
  - active stored session by exact session ID, then identity, then newest;
  - connected/reconnecting/disconnected state;
  - all first-party capability indicators with `available` vs `not reported`.
- **Device dialog** (sidebar selector / command palette): lists connected first
  then disconnected devices, shows active badge, connection state, app/device/
  OS/client summary, bounded identity fields, capabilities, event/drop counts,
  connection duration, last activity, expandable connection details, Switch,
  Disconnect, local Rename, Clear active context and pairing regeneration.
  Missing metadata renders `Not reported`; unsupported capabilities render an
  explicit `not reported` state.
- **Isolation during switches:** changing active device resets route-local
  session selections/pause/deep-link state. Logs/Network/Overview queries are
  keyed by session ID; when a route leaves a session, `releaseSessionQueries`
  cancels in-flight queries and removes that session's bounded cache entries,
  so a late response for device A cannot render under device B. Workspaces are
  keyed by session ID and manual live/load-more loops are already guarded by
  mounted/alive refs.

## Overview aggregates and UI

- `Storage::query_session_overview(session_id)` runs on the existing dedicated
  SQLite worker through a typed command; no SQL or raw paths cross IPC.
- It returns a `SessionOverview`:
  - session summary (metadata, identity key, alias, capabilities);
  - exact log total and per-level counts from `log_events`;
  - exact network total, failed (state failed/interrupted or status >= 400),
    pending, cancelled, interrupted, average duration and response bytes from
    `network_requests`;
  - mutually exclusive HTTP outcome counts (pending/cancelled/interrupted first,
    then 2xx/3xx/4xx/5xx, failed-without-status, unknown) for the status chart;
  - up to 8 recent error logs (`recentErrors`, newest first, metadata-only
    previews and flags);
  - up to 8 recent failed/interrupted/4xx/5xx requests (metadata-only rows);
  - 30 one-minute activity buckets (`activity`) anchored to the session's latest
    captured activity, with log, log-error and network counts. No payload bodies
    are loaded, and no unified mixed timeline is produced.
- `get_session_overview` Tauri command exposes only this typed shape. The
  Overview page refreshes on coalesced live revisions (debounced invalidation)
  and uses the same bounded session queries as Logs/Network.
- Overview UI (`features/overview/OverviewPage.tsx`, `OverviewCharts.tsx`):
  - metric panels: total logs, errors & warnings, network requests, failed
    requests, average request duration, connected devices;
  - flat CSS activity bars, severity distribution bars and HTTP status
    distribution bar/legend using only semantic theme tokens;
  - application information with `Not reported` for unavailable app version,
    device/OS/runtime/Expo SDK metadata, end time/duration;
  - reported capability list with explicit unavailable states;
  - recent error rows link to the Logs inspector and recent failed request rows
    link to the Network Requests inspector, selecting the exact stored session
    and event/request through a one-shot workspace-target store;
  - live/history/demo badges, loading/error/empty states, Refresh and quick
    Logs/Network actions. Demo mode derives metrics from the fictional fixture
    arrays and remains clearly labeled; it is not mixed with real sessions.

## Multi-client test tooling and playground profiles

- `tools/synthetic-clients/clients.mjs` (`pnpm dev:clients -- --token <token>`)
  connects 1–10 deterministic protocol v1 clients with distinct device IDs,
  names, apps, session IDs, synthetic logs and network lifecycle events (each
  has one failed 503 request plus successful requests by default). It stays
  connected by default (configurable `--hold-ms`, default 60 s) and pings to
  keep the connection alive. Loopback URLs only; prints no pairing credential
  after the initial CLI invocation.
- Playground adds **Instance A / Instance B** device profiles: stable synthetic
  device IDs `playground-instance-a` / `playground-instance-b` and distinct
  device names containing `(Instance A)` / `(Instance B)`, so a second
  build/device can connect as a separate identity for manual switching tests.
- `crates/server` includes a 10-concurrent-client handshake/send/isolated
  disconnect test; `crates/core` covers identity stability across reconnect,
  per-session scope and 10 concurrent clients.

## Limits and security

- No LAN/TLS mode, pairing without credential, telemetry, accounts, replay,
  unified timeline, marketplace or arbitrary code execution.
- Device aliases are local display metadata only; no arbitrary paths or files
  are exposed to the webview. Export files remain app-data JSON at mode `0600`.
- Overview reads only sanitized persisted metadata/rows (never bodies) and
  bounds recent lists to 8 and activity to 30 buckets. Demo fixtures remain
  isolated and cannot be exported/cleared.
