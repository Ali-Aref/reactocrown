# Settings, privacy, secure connections and SDK capture policy (Sprint 12)

Status: implemented in Sprint 12. Covers the versioned desktop preferences
schema, the Tauri/Rust runtime application path, the `control.capture_policy`
server message, engine redaction/exclusion rules, device authorization
revocation, pairing lifetime, and the complete Settings UI.

## Preferences schema (`schemaVersion: 2`)

`apps/desktop/src/lib/preferences-schema.ts` and
`apps/desktop/src-tauri/src/preferences.rs` mirror the same typed schema. A
`schemaVersion: 1` document migrates in place by filling new fields with safe
defaults; future versions are rejected and replaced safely. The file stays
bounded to 64 KiB, atomically written and `0600` on Unix.

| Category           | Fields                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Appearance         | `theme`, `density` (`compact`/`comfortable`), `fontSize` (`small`/`medium`/`large`), `accent` (`teal` only), `sidebarCollapsed`, `inspectorPosition`, `inspectorWidth`, `inspectorHeight`                          |
| General            | `workspace`, `startupWorkspace` (`previous`/`welcome`/`demo`), `autoStartServer`, `reopenPreviousSession`, `rememberedSessionId`                                                                                   |
| Connection         | `port` (1024–65535), `pairingTtlMinutes` (5–120), `preserveNetworkRequests`                                                                                                                                        |
| Capture / storage  | `maxLogsPerSession`, `maxRequestsPerSession`, `retentionDays`, `autoCleanup`, `maxSessions`, `maxTotalSessionMb`, `maxImportMb`, `maxMessageChars`, `maxPayloadKb`, `sdkMaxQueueEvents`, `allowNetworkBodyCapture` |
| Privacy            | `redactionFields`, `redactionHeaders`, `redactionQueryParams` (≤32 entries, 64 chars each), `excludedEndpoints` (≤32 entries, 256 chars each)                                                                      |
| Keyboard shortcuts | `shortcutsEnabled`, `shortcutPalette` (`k`/`p`), `shortcutSidebar` (`b`/`s`), `shortcutSearch` (`f`/`g`)                                                                                                           |

Unsupported preferences are hidden or explicitly disabled with an explanation:
only the approved teal accent and English locale are exposed, and LAN mode is
unavailable.

## Runtime application path

`save_preferences` persists the normalized document and calls
`ServerManager::apply_preferences` before returning. On startup the Tauri setup
loads preferences, applies them, then starts the embedded server only when
`autoStartServer` is true. `apply_preferences` performs all of the following:

1. **Storage bounds** — builds a `StorageConfig`, sends
   `Storage::update_config` to the dedicated SQLite worker, and immediately
   prunes existing rows that exceed the new per-session/global log or request
   caps, age retention and session-count/byte quotas. The same normalized config
   is stored in `Core` so newly captured events are sanitized/truncated with the
   new limits. Turning automatic cleanup off sets the age-retention window to
   zero while quotas remain active.
2. **Engine privacy policy** — `Core::set_redaction_policy` holds additional
   sensitive fields/headers/query parameter names and excluded URL substrings.
   For logs and network events, matching JSON keys are masked recursively,
   matching header values become `[redacted]`, free-form `key=value`/query
   patterns and literal secrets are masked, and network events whose URL matches
   an excluded endpoint are rejected before persistence (their completion events
   are also dropped). Previously stored data is never rewritten; changes apply
   to new captures.
3. **SDK capture policy** — builds `CapturePolicyPayload` and stores it on
   `Core`. Existing connections receive `control.capture_policy` immediately
   through `ServerControl::broadcast_capture_policy`; new connections receive
   it right after `control.welcome`.
4. **Pairing lifetime** — updates `Core` pairing TTL (clamping the current
   credential expiry if shortened); rotating a credential uses the stored TTL.
5. **Network preservation** — keeps the existing preference toggle in sync.

## SDK capture policy message

`control.capture_policy` is an additive protocol v1 server message:

```json
{
  "maxMessageChars": 8192,
  "maxQueueEvents": 20000,
  "maxPayloadBytes": 32768,
  "redactionFields": ["customerEmail"],
  "redactionHeaders": ["x-tenant-secret"],
  "redactionQueryParams": ["shareToken"],
  "excludedEndpoints": ["/v1/health"],
  "allowNetworkBodies": true
}
```

Validation bounds: `maxMessageChars` 256–8192, `maxQueueEvents` 1–20000,
`maxPayloadBytes` 1024–65536, lists ≤32 unique single-line entries (64 chars for
redaction keys, 256 for endpoints). Schemas, shared valid/invalid fixtures and
both Rust/TS validators cover the message.

`@reactocrown/core` applies it in place:

- `Redactor.configure` recomputes the same redactor instance with client
  settings **plus** remote redaction lists, so installed capture listeners pick
  up additions without re-hooking.
- Log message/stack limits and structured argument serialization use
  `min(clientLimit, serverLimit)`. The queue uses
  `min(clientMaxEvents, serverMaxQueueEvents)` and trims overflow immediately.
- Network capture clamps body sizes to `min(clientLimit, maxPayloadBytes)`,
  forces request/response body capture off when `allowNetworkBodies` is false
  (the client's explicit opt-in is still required when true), and merges
  excluded endpoints into the active capture config.
- Remote policy can never widen capture or re-enable disabled capture.

## Connection hardening and authorization

- **Pairing credential** — generated per server run in memory only, expiring
  (default 30 minutes, configurable 5–120), presented in `control.hello`,
  constant-time compared, never in URLs/logs/exports/preferences. Regenerating
  invalidates future handshakes while existing connections stay open.
- **Device authorization revocation** — `revoke_device_identity(identityKey)`
  disconnects every live session for that stable identity and records the
  identity as revoked. Handshakes from that identity are rejected with
  `control.rejected { code: "unauthorized", message: "Device authorization was
revoked. Re-authorize it in ReactoCrown." }` until
  `restore_device_identity(identityKey)` is called. Revocation state is
  in-memory for the current desktop run; pairing credentials are still required
  after restore.
- **Limits** — loopback `127.0.0.1` bind only, 5 s handshake timeout, 8 failed
  handshakes per 10 s per address, 16 concurrent connections, 300 messages/s per
  connection, 256 KiB frames and heartbeat timeouts.
- **LAN mode** — not implemented. No insecure LAN fallback exists and LAN
  controls are not shown. Physical devices use ADB reverse to loopback.
- **Local data deletion** — `clear_all_local_data` refuses while devices are
  connected, then deletes all sessions (cascading every feature table), local
  device aliases, application/device metadata rows and disconnected in-memory
  device history. Preferences and the in-memory pairing credential remain, and
  the remembered-session pointer is cleared. UI copy states deletion is not a
  forensic erasure guarantee.

## Settings UI

`/settings` implements every category with live, persisted controls:

- **General** — startup workspace, server auto-start, reopen previous session
  (reopens the remembered stored session when present), forget remembered
  session, English-only language control disabled with explanation.
- **Appearance** — theme cards, density, font size, locked teal accent,
  sidebar/inspector layout preferences. Density/font size apply via document
  root data attributes and a bounded workspace zoom (`--ui-zoom`).
- **Connection** — local server start/stop and port, pairing credential card,
  pairing lifetime, device authorization list with Revoke/Restore, loopback/LAN
  status, WebSocket address, fixed connection policy summary.
- **Capture & performance** — numeric validated controls for storage/capture
  limits and SDK queue/body policy with policy-precedence explanation.
- **Privacy & security** — built-in redaction summary, custom field/header/query
  and excluded-endpoint editors, local data deletion confirmation with caveats.
- **Keyboard shortcuts** — enable toggle, palette/sidebar/search key selectors
  (immediately reflected in the title bar, palette hints, sidebar tooltips and
  keyboard handler) plus fixed navigation/accessibility key reference.
- **About** — version, build stage, runtime/data policy and open-source license
  summary with acknowledgements.

## Production-disabled SDK verification

`@reactocrown/core` treats `enabled: false` or `__DEV__ === false` as disabled:
no transport is constructed, no timers are scheduled, console/fetch/XHR globals
are untouched, no events are queued and extensions never start. Automated SDK
tests cover both explicit disable and production `__DEV__ === false` with
console/network capture requested. The Expo playground additionally renders a
disabled screen when `__DEV__` is false and guards SDK setup at the entry point.
