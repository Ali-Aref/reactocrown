# Show Sensitive Values (Default On) — Feature Plan

**Status:** Implemented in Sprint 14; see
[`docs/sprints/sprint-14.md`](../sprints/sprint-14.md)
**Date:** 2026-12-25
**Scope:** Desktop preference, Settings UI, capture protocol, SDK redaction mode,
Rust engine/storage sanitization, inspector read path and tests
**Depends on:** Sprint 12 settings/capture policy and Sprint 13 test/release baseline

## 1. Goal

Let ReactoCrown capture and display sensitive values by default — authorization
headers, cookies, query/token values, passwords, PINs, storage secrets, query
keys/variables, navigation params and command results — with one Settings
toggle that turns built-in redaction back on.

Defaults:

- **Fresh installs:** show sensitive values.
- **Existing profiles migrated from preferences schema v2:** show sensitive
  values (the new field defaults to `true`; it is not silently locked to the old
  redacted behavior).
- **Pairing credential:** never shown, logged, exported or persisted anywhere,
  regardless of the toggle.

This intentionally revises the MVP privacy default ("redact before buffering,
transmitting or persisting") for captured application data. Loopback-only
binding, authenticated clients, bounded capture, excluded endpoints and
sanitized exports remain unchanged.

**Post-MVP update:** Copy cURL now includes captured request headers (including
authentication and cookies) unless masked as `[redacted]`; exports and imports
remain redacted in both modes as described below.

## 2. Product behavior

Add one preference: `revealSensitiveValues: boolean` (UI label **"Show sensitive
values"**, default `true`), stored as `schemaVersion: 3`.

| State                                   | Capture (SDK)                                                                                                                                                                   | Engine / SQLite                                                                                                                                                           | Inspectors                                                                                                                                       | Exports & sanitized cURL                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `revealSensitiveValues: true` (default) | Built-in masks and desktop-configured redaction lists are skipped for new captures. Explicit SDK `redaction` config still applies. Pairing credential remains a literal secret. | Second-pass built-in and desktop-configured redaction is skipped; bounds, truncation, excluded endpoints and pairing-credential masking still run. Raw values are stored. | Raw captured values are shown. Static "cannot be revealed" notices are replaced with accurate state-aware copy.                                  | Always sanitized/redacted, unchanged from today. |
| `revealSensitiveValues: false`          | Current behavior: built-in masks + explicit SDK config + desktop-configured redaction lists apply before queueing.                                                              | Current second-pass redaction applies before persistence.                                                                                                                 | New captures are masked. Previously stored raw values are masked at the read boundary before reaching the webview; caches are cleared on toggle. | Always sanitized/redacted.                       |

Switching behavior:

- **On → off (live):** persist the preference, update the engine policy and
  broadcast `control.capture_policy` to connected SDKs. New captures are masked.
  Raw values already in SQLite are not rewritten, but are masked in every
  inspector/list/detail/search response and exports. Clear/invalidate TanStack
  Query inspector caches on toggle so already-fetched raw payloads do not stay
  on screen. Document that raw values remain on disk until sessions are deleted
  or "Delete all captured local data" is used (not a forensic-erasure
  guarantee).
- **Off → on (live):** persist the preference, update the engine policy and
  broadcast capture policy. New captures are raw; previously stored raw sessions
  become visible again. Values already stored as `[redacted]` stay redacted
  permanently.
- **Restart:** preference persists; migration fills `true` for v1/v2 profiles.

Invariants that never depend on the toggle:

- Pairing credential is always masked as a literal secret.
- Excluded endpoints are still dropped before persistence.
- Capture limits, truncation, body opt-in, allowlists and mutation/search bounds
  still apply. Reveal changes confidentiality only and never widens mutating
  actions (state edits, storage mutations, query actions, commands, navigation).
- Exports (`export_session_archive`, `export_session_logs/network/storage`),
  session imports and sanitized cURL remain redacted. Raw-secret exports are a
  separate future decision.
- Demo fixtures remain fictional/redacted; the production-disabled SDK guard is
  unchanged.

Precedence rules:

1. Pairing credential literal secret — always masked.
2. Explicit SDK `redaction` config (`fields`, `headers`, `queryParams`,
   `secrets`) — always honored; server policy never loosens client-configured
   privacy.
3. `revealSensitiveValues` — controls built-in defaults and desktop-configured
   redaction lists in both SDK and engine.
4. Excluded endpoints and bounds — always enforced.

## 3. Settings UI and copy

File: `apps/desktop/src/features/settings/SettingsPage.tsx` (`PrivacySettings`).

- Add a top card **"Sensitive values"** in Privacy & security with a `Switch`
  labeled **"Show sensitive values"**, bound to `preferences.revealSensitiveValues`.
  Use existing `SettingsCard`/`SettingRow`/`Switch` primitives and tokens.
- Description (concise, unambiguous):
  - On: "Sensitive headers, tokens, passwords, storage values and configured
    redaction lists are captured and shown in the app. Pairing credentials,
    exports and sanitized cURL stay redacted. Turning this off masks new
    captures and hides previously captured raw values in the app; stored rows
    are not scrubbed."
  - Warn that secrets may be copied to the clipboard and viewed on screen.
- Update the **"Built-in redaction"** and **"Custom redaction & exclusions"**
  copy: redaction fields/headers/query params apply when "Show sensitive values"
  is off; excluded endpoints always apply. Keep custom rule editors editable
  (they remain ready for redacted mode) and add an inline note when reveal is
  on. Do not claim built-in masking "cannot be disabled" anymore.
- Update static notices in `RequestDetail.tsx`, `NavigationDetail.tsx`,
  `StorageDetail.tsx`, `StoragePage.tsx` and related tests:
  - Show mode: "Sensitive values are shown because Show sensitive values is on"
    where relevant.
  - Redacted mode / imported `[redacted]` data: existing masking copy updated to
    say values are masked; `[redacted]` placeholders still render.
- Storage detail: reveal removes the masking gate/message as appropriate while
  keeping mutation authorization separate. `masked` state must reflect current
  privacy mode, not silently allow edits of sensitive keys unless the provider
  already allowlisted them.

## 4. Preferences schema v3

Files: `apps/desktop/src/lib/preferences-schema.ts`,
`apps/desktop/src-tauri/src/preferences.rs`, `apps/desktop/src/lib/preferences.ts`,
`apps/desktop/src/app/preferences-store.ts`.

- Add `revealSensitiveValues: boolean` to `AppPreferences`; `DEFAULT_PREFERENCES`
  sets `true`.
- Bump `PREFERENCES_SCHEMA_VERSION` from `2` to `3` in both TS and Rust;
  update serde defaults and normalization (`parseBoolean(..., true)`).
- Migration: v1/v2 documents are accepted and fill `revealSensitiveValues: true`;
  explicit `false` in a v3 doc is preserved; future schema versions are rejected
  as today.
- No storage-format change; preferences file stays bounded and `0600` on Unix.
- Update local cached preferences/web-preview path through `normalizePreferences`.

## 5. Protocol / capture policy

Files: `schemas/v1/server-message.schema.json`,
`schemas/fixtures/server/valid/capture-policy.json` (+ invalid fixture coverage),
`packages/protocol/src/index.ts`, `crates/protocol/src/lib.rs`.

- Add boolean `revealSensitiveValues` to `CapturePolicyPayload` /
  `control.capture_policy`. Keep it additive in protocol v1 with a Rust serde
  default and TS fixture coverage; new desktop always sends the explicit value.
  Update all exact-key validators (`assertExactKeys` / `deny_unknown_fields`),
  schemas and contract fixtures.
- Server behavior: `apply_preferences` sets
  `revealSensitiveValues` directly from `preferences.reveal_sensitive_values`
  and includes it in the capture policy sent after welcome and on every settings
  change broadcast.
- Compatibility note: existing strict v1 validators reject unknown keys, so
  desktop and local SDK tarballs must be rebuilt together; document in
  `docs/sdk/integration.md` that older SDK builds need upgrading. No npm package
  is published yet.

## 6. SDK redaction mode

Files: `packages/core/src/redaction.ts`, `client.ts`, `types.ts`,
`serialize.ts`, `console.ts`, `network.ts`, `storage.ts`, `queries.ts`,
`navigation.ts`, `commands.ts`; first-party redactor users:
`packages/zustand/src/index.ts`, `packages/react-query/src/index.ts`,
`packages/navigation/src/index.ts`, plus `mmkv`/`async-storage` config passthrough.

Design:

- Extend `RedactorOptions`/`RedactionConfig` with a built-in masking switch
  (for example `builtInDefaults?: boolean`). When disabled, `Redactor` stops
  applying `DEFAULT_SENSITIVE_KEYS`, default query keys, default free-form
  patterns (`Bearer …`, `key=value` defaults) and default storage sensitive
  keys, while still applying explicit configured `fields`/`headers`/
  `queryParams`/`secrets`, limits, truncation and the pairing token secret.
- SDK capture-policy mode:
  - `revealSensitiveValues: true` → built-in defaults off; desktop-supplied
    redaction lists in the policy are ignored (they apply only in redacted
    mode). Explicit SDK `redaction` config still applies.
  - `revealSensitiveValues: false` → current behavior; apply built-ins, explicit
    config and policy redaction lists.
  - `applyCapturePolicy` reconfigures the core redactor in place, without
    re-hooking listeners.
- Match default behavior for data captured before any policy arrives or while
  offline: new SDK clients default to built-in masking off (reveal), since the
  desktop default is reveal. Explicit SDK `redaction` config and pairing token
  remain active. Server-side second-pass redaction below guarantees that queued
  pre-policy raw events are still masked before storage if the desktop profile
  has "Show sensitive values" off.
- Propagate the active mode and desktop redaction lists to first-party
  extensions (Zustand, storage, storage adapters, React Query, navigation):
  expose the resolved privacy mode on `ExtensionContext` (or a shared
  per-client redactor/mode subscription) and reconfigure extension redactors on
  policy changes. Today these extensions construct local redactors and never
  see capture policy updates; without this, toggle-off would not redact before
  transmission for extension events.
- Keep existing bounds/serialization behavior unchanged; re-run redaction and
  capture-policy tests including production-disabled mode.

## 7. Rust engine, storage and read boundary

Files: `crates/core/src/lib.rs`,
`crates/storage/src/{redaction,state,storage_inspector,query_inspector,navigation,command,network,archive,lib}.rs`,
`crates/storage/src/lib.rs`, `apps/desktop/src-tauri/src/{server_manager,preferences,lib}.rs`.

- Add `reveal_sensitive_values: bool` to `RedactionPolicy` (or a shared
  `RedactionMode` enum) in `Core`, applied from preferences in
  `ServerManager::apply_preferences`.
- Gate only built-in sensitive-key/pattern masking in the second pass
  (`sanitize_captured_*`, `redact_*` helpers):
  - When reveal is on: skip built-in sensitive-key and free-form pattern
    masking and desktop-configured redaction-list masking; keep
    bounds/truncation, pairing-credential literal masking and
    excluded-endpoint rejection.
  - When reveal is off: existing behavior unchanged.
  - Audit every capture domain: logs/previews, network start/complete/failure/
    cancel, state snapshots/updates, storage providers/rows/details, queries/
    mutations/details, navigation integration/state/actions, command registry/
    executions and network/state/query persistence paths. `sanitize_*` helpers
    currently mix bounds and redaction; split the mode flag cleanly so bounds
    never get skipped.
- Read-boundary masking for historical raw data when the preference is off:
  - Add one shared presentation-redaction helper in the Tauri command/
    `ServerManager` layer (reusing storage redaction helpers with the active
    desktop redaction lists and pairing token). Apply it to all data returned
    from list, detail, search, refresh and overview IPC commands (logs,
    network, state, storage, queries, navigation, commands, session previews)
    before it reaches the webview.
  - Do not rewrite SQLite on toggle; raw rows remain until session deletion.
  - Apply the same helper to any channel/live-update path that pushes stored
    values to the UI.
  - Ensure `StorageDetail`/`StoragePage` masked/mutation state stays consistent
    with mode and existing allowlists.
- Exports and imports stay as-is: archive/log/network/storage exports,
  sanitized cURL and imports continue to redact. `export_session_*` must not
  gain a raw mode in this feature.

## 8. Implementation slices

Both slices leave the desktop runnable and testable.

### Slice A — Settings, protocol, capture and storage mode

1. Preferences schema v3 (TS + Rust) with migration default `true`, store
   wiring and Settings switch/copy.
2. `control.capture_policy` field across JSON schema, fixtures, TS and Rust
   protocol, server manager `apply_preferences` and broadcast; integration tests
   for live toggle.
3. `Redactor` built-in mode + SDK default reveal + policy application + explicit
   config precedence.
4. Propagate mode/policy lists into all first-party extension redactors.
5. Engine `RedactionPolicy` mode flag and second-pass gating across all capture
   domains while keeping pairing token/bounds/exclusions.
6. Storage masking mode for reveal (sensitive storage keys/previews/values) while
   preserving mutation authorization rules.

### Slice B — Historical masking, UI copy and docs/QA

1. Read-boundary presentation redaction for all IPC reads and live update paths
   when reveal is off; clear/invalidate desktop inspector caches when the
   preference changes.
2. Update inspector notices/empty/redacted-state copy and storage masked states.
3. Update docs listed in Section 9; rebuild SDK tarballs and manual acceptance
   script.
4. Full regression suite, integration coverage, production-disabled check and
   relevant benchmark smoke.

## 9. Tests and verification

Automated coverage to add/update:

- **Preferences (`preferences-schema.test.ts`, `preferences.rs` tests):**
  default `true`; v1/v2 migration sets `true`; explicit `false` preserved;
  future schema version rejected; defaults mirror TS/Rust.
- **Protocol/contracts:** valid capture policy with both boolean values, invalid
  type rejected, TS/Rust/schema fixture agreement, server sends policy after
  welcome and broadcasts on settings change.
- **SDK:** reveal on sends raw tokens/passwords/headers/bodies across logs,
  network, state, storage, queries, navigation, commands; pairing token still
  masked; explicit SDK `redaction` config still masks; toggle off restores old
  tests; policy broadcast reconfigures core and first-party extensions; queued
  pre-policy events are redacted by engine when desktop is off; limits/truncation
  unchanged; production-disabled remains inert.
- **Rust core/storage:** with reveal on, raw values persist for every domain and
  bounds/truncation/excluded endpoints/pairing token invariants hold; with reveal
  off, existing redaction tests stay green; read-boundary helper masks raw rows
  when off and returns them when on; storage mutation allowlists unchanged;
  exports/imports/cURL always redacted.
- **Desktop UI:** Settings switch default checked and persists; live policy
  broadcast when toggled; copy changes on RequestDetail/NavigationDetail/
  StorageDetail; toggling off clears cached detail data; no "cannot be revealed"
  copy remains when reveal is on.
- **Integration:** real SDK ↔ loopback server end-to-end with default reveal,
  live toggle off/on, restart/migration, exported archive assertions (no raw
  secrets in exports), pairing credential absent from all captured data and
  preferences.
- **Checks:** `pnpm check`, `pnpm test`, `pnpm build:web`; also rebuild SDK
  tarballs and run the independent smoke/type-check if SDK packages changed.

Manual acceptance checklist:

1. Fresh profile: connect playground, emit logs/network/state/storage/query/
   navigation/command data containing synthetic secrets; confirm raw values show
   by default in each inspector.
2. Confirm the pairing credential never appears in captured data, UI, exports or
   preferences.
3. Turn "Show sensitive values" off: connected SDK updates live; new captures
   are masked; previously captured raw values are hidden in lists/details/search;
   export remains sanitized; restart and confirm the preference persists.
4. Turn it back on: new captures and previously raw stored rows show again;
   values captured while off remain `[redacted]`.
5. Verify custom redaction lists apply only in redacted mode; excluded endpoints
   are dropped in both modes; truncation/body opt-in/mutation allowlists behave
   as before.
6. Upgrade from schema v2 profile: existing sessions remain readable (redacted
   content stays `[redacted]`), new captures show secrets by default; future
   schema version is rejected safely.
7. Production Android export still shows the disabled screen and opens no socket.

## 10. Documentation and security posture updates

Update when implementing/approving:

- `docs/architecture/settings-and-privacy.md` — schema v3 field/default/migration,
  runtime policy, capture policy field, reveal semantics, read-boundary masking,
  unchanged export redaction, note that raw values persist on disk in reveal mode.
- `docs/architecture/protocol.md` — capture policy payload field and precedence,
  privacy section default behavior.
- `docs/architecture/{log-storage,network-capture,state-inspector,storage-inspector,query-inspector,navigation-inspector,commands-inspector,sessions,desktop-shell}.md`
  — remove "always redacted / cannot reveal" claims where they become conditional;
  keep export/import redaction claims.
- `docs/sdk/integration.md` and `README.md` — mention default reveal behavior and
  lockstep SDK rebuild requirement; explicit `redaction` config opt-in remains.
- `docs/plans/project-plan.md` Security and privacy section — record approved
  post-MVP default change and link this plan (do not silently leave conflicting
  "redact before buffering" wording).
- Latest sprint report (`docs/sprints/sprint-14.md` or next sprint) — record
  implementation status and test results.

## 11. Out of scope

- Raw/sanitized export toggle or exporting secrets.
- LAN/remote transport or TLS work; server remains loopback-only.
- Scrubbing previously stored raw SQLite rows when toggling off; explicit session
  or all-data deletion remains the way to remove them.
- Recovering already-redacted `[redacted]` values.
- Per-field/per-inspector reveal controls or a second custom-redaction editor.
- Demo-fixture changes.
