# Sprint 12 — Settings, privacy, secure connections and final MVP interactions

**Date:** 2026-12-25  
**Status:** Completed for Sprint 12 functional scope on Linux (automated checks and
desktop UI/SDK/Rust tests pass; Tauri crate compiles/clippy-checks with temporary
pkg-config stubs, while native window linking and Figma visual acceptance remain
blocked in this environment); owner acceptance pending  
**Plan:** `docs/plans/project-plan.md` (Sprint 12)

## Goal and status

Sprint 12 makes every exposed setting functional and persistent, applies
capture/privacy controls to real engine and SDK behavior, hardens pairing and
device authorization, and completes the Settings UI:

- **Preferences schema v2** in Rust (`apps/desktop/src-tauri/src/preferences.rs`)
  and TypeScript (`apps/desktop/src/lib/preferences-schema.ts`) with safe v1
  migration, future-version rejection, bounded rule lists, clamp validation and
  mirrored tests.
- **Real runtime application**: `save_preferences` persists then applies to the
  running `ServerManager`; startup applies before optionally auto-starting the
  server. Storage config updates prune existing rows immediately and drive new
  capture sanitization; engine privacy policy masks custom fields/headers/query
  params and drops excluded endpoints before SQLite/export; pairing TTL updates;
  network preservation stays in sync.
- **SDK capture policy control channel**: additive protocol v1
  `control.capture_policy` server message (JSON schema, valid/invalid shared
  fixtures, Rust + TS validators, schema round-trip tests). Server sends policy
  after welcome and broadcasts it on settings changes. `@reactocrown/core` only
  narrows client limits (message chars, payload bytes, queue events, body
  capture bounds/disable, excluded endpoints) and adds redaction lists; client
  configuration always wins over remote widening.
- **Connection hardening**: configurable pairing credential lifetime (5–120
  minutes, clamping current expiry if shortened), in-memory device authorization
  revocation/restore (`revoke_device_identity`, `restore_device_identity`)
  that disconnects live sessions and rejects future handshakes for that identity
  until restored, loopback-only LAN-unavailable copy (no insecure fallback),
  existing rate limits/timeouts documented in Settings, and confirmed
  `clear_all_local_data` deletion (sessions cascade + device aliases, rejects
  while devices are connected, non-forensic-erasure caveat).
- **Complete Settings UI** (`#/settings`): General (startup workspace, auto-start
  server, reopen previous session with remembered stored session, language
  disabled/explained), Appearance (theme, density, font size, locked teal accent,
  layout), Connection (server/port, pairing card, lifetime, device revocation,
  LAN unavailable, connection policy), Capture & performance (validated numeric
  limits, auto cleanup, SDK queue/body policy), Privacy & security (built-in
  rules summary, custom redaction/exclusion editors, local data deletion dialog),
  Keyboard shortcuts (enable toggle + palette/sidebar/search key selection wired
  into the global handler and labels) and About (version, build stage, policy,
  license summary, acknowledgements).
- **Documentation**: `docs/architecture/settings-and-privacy.md`,
  `docs/licenses.md`, updated protocol/desktop shell/README docs and sprint
  report.

## Figma references

**Figma access was unavailable in this session** (no plugin/MCP connection, file
URL, node IDs or owner exports). Per the execution contract, visual acceptance
is explicitly **blocked** and no claim of direct Figma frame fidelity is made.
The Settings categories, privacy/capture controls, authorization dialogs,
shortcuts and About page were built from `docs/plans/figma-design.md` sections
17–18 and the existing Figma-derived semantic tokens/components. Owner should
compare `/settings` in dark/light/system modes with the approved Settings frames
and report deviations.

## Implemented

- `apps/desktop/src-tauri/src/preferences.rs`: schema v2 fields/enums/defaults,
  normalization/rule-list/shortcut sanitization, v1 migration support, tests,
  and `save_preferences` applying runtime settings through `ServerManager`.
- `apps/desktop/src-tauri/src/server_manager.rs` + `lib.rs`: `apply_preferences`,
  `revoke_device_identity`, `restore_device_identity`, `clear_all_local_data`,
  status `revokedIdentities`, capture policy broadcast, startup auto-start
  option, new Tauri commands registered.
- `crates/protocol`: `CapturePolicyPayload`, `ServerMessage::CapturePolicy`,
  constructor, strict validation; `schemas/v1/server-message.schema.json` updated.
- `crates/core`: `RedactionPolicy`, configurable storage/redaction/capture
  policy state, revoked identity tracking, excluded endpoint filtering (start
  and correlated completion events), custom field/header/query/text redaction
  applied before storage, pairing TTL setter, `network_preservation`, helpers.
- `crates/storage`: dynamic `Storage::update_config` with immediate log/network
  cap pruning and quota/retention enforcement, `clear_all_data`, configurable
  redaction helpers (`redact_json_value_with`, `redact_text_with_keys`), tests.
- `crates/server`: revoked identity rejection during handshake, initial capture
  policy after welcome, `ServerControl::broadcast_capture_policy`, tests.
- `packages/protocol` + fixtures: `CapturePolicyPayload`, validation and parse,
  valid/invalid fixtures.
- `packages/core`: `control.capture_policy` handling (`Redactor.configure` in
  place, effective message/payload/queue limits, body policy and excluded
  endpoints merged into active network config), tests including policy
  precedence, exclusion/body disable and production-disabled global inertness.
- `apps/desktop/src/lib/preferences-schema.ts`, `lib/appearance.ts`,
  `app/preferences-store.ts`, `app/App.tsx`, `features/settings/SettingsPage.tsx`,
  `features/shell/*`, `features/connection/*`, `features/palette/*`,
  `features/sessions/session-navigation.ts`, `styles/index.css`: schema v2,
  live appearance attrs/zoom, startup workspace/reopen session, shortcut
  customization, revocation/local-delete IPC/store actions.
- `docs/architecture/settings-and-privacy.md`, `docs/licenses.md`, updated
  `docs/architecture/protocol.md`, `docs/architecture/desktop-shell.md`,
  `docs/README.md`, `README.md`.

## Architecture and dependency decisions

- No new npm or Rust dependencies were introduced. Tauri capabilities and CSP
  are unchanged; new commands remain typed and scoped, with no raw SQL or
  filesystem access. Custom redaction is additive on top of built-in rules;
  rules cannot be disabled to weaken privacy.
- Capture policy is an additive v1 control message rather than a protocol bump
  because it is optional for older peers and strict validation rejects malformed
  payloads; clients without support ignore or reject per normal unknown-message
  handling, while the first-party SDK implements it.
- Density/font-size use document-root data attributes plus a bounded workspace
  zoom (`--ui-zoom`) and semantic CSS variables rather than hard-coded per-screen
  colors or a redesign.
- Revocation state is intentionally in-memory for the desktop run (like the
  pairing credential); restoring authorization still requires the current
  pairing credential. No false promise of persistent per-device ACLs is made.
- Excluded endpoints match URL substrings/prefixes in both the SDK network
  capture config and the Rust engine before persistence; completion events for a
  dropped start request are also rejected.

## How to run

```bash
pnpm install
pnpm dev:desktop        # native desktop app
pnpm dev:web            # browser preview with fictional fixtures
pnpm dev:playground     # Expo Metro dev server
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
pnpm dev:fixtures       # optional loopback fixture API on 127.0.0.1:7070
```

Checks run for this sprint:

```bash
pnpm format:check
pnpm lint
pnpm --filter @reactocrown/desktop typecheck   # sequential to avoid environment OOM
pnpm test:ui                                    # 29 files / 154 tests
pnpm test:sdk                                   # 16 files / 91 tests
pnpm test:contracts                             # 5 TS + 7 Rust fixtures
pnpm test:integration                           # 8 SDK↔Rust loopback tests
cargo test --workspace --exclude reactocrown    # 86 Rust tests
pnpm build:web
PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub cargo clippy --workspace --all-targets -- -D warnings
PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub cargo check -p reactocrown --all-targets
```

## Automated verification

Executed on 2026-12-25 (Linux; Rust via `$HOME/.cargo/bin`, Tauri check with
temporary pkg-config stubs):

| Command                                                 | Outcome                                                                                                                                                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                     | Pass — Prettier and rustfmt clean                                                                                                                       |
| `pnpm lint`                                             | Pass — ESLint clean                                                                                                                                     |
| Desktop/core/protocol typecheck                         | Pass — strict TypeScript (run sequentially)                                                                                                             |
| `pnpm test:ui`                                          | Pass — 29 files / 154 tests (Settings tests expanded to 8; app startup/shortcut test added)                                                             |
| `pnpm test:sdk`                                         | Pass — 16 files / 91 tests (new `capture-policy.test.ts` 3 tests; production-disabled global inertness test)                                            |
| `pnpm test:contracts`                                   | Pass — 1 TS file / 5 tests + 7 Rust fixture tests (new capture policy fixtures included)                                                                |
| `cargo test --workspace --exclude reactocrown`          | Pass — 86 tests: protocol 7, core 21+2 integration, server 23, storage 30+2 integration (2 + 2 new settings tests, 2 new server tests)                  |
| `pnpm test:integration`                                 | Pass — 1 file / 8 tests over real loopback                                                                                                              |
| `pnpm build:web`                                        | Pass — Vite 7.3.8; JS 1,024.10 kB raw / 291.82 kB gzip; CSS 63.73 kB / 20.13 kB gzip; existing chunk warning remains                                    |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass with temporary stubs — zero warnings                                                                                                               |
| `cargo check -p reactocrown --all-targets`              | Pass with temporary stubs — Tauri crate compiles                                                                                                        |
| `cargo test -p reactocrown --lib preferences`           | Link blocked by missing GTK/WebKit shared libraries in this environment; preferences unit tests are present and compiled but not executed natively here |

## Manual acceptance checklist

Use only synthetic data.

1. **Appearance & startup persistence.** Run `pnpm dev:desktop`, open Settings,
   change theme, density, font size, startup workspace, auto-start server,
   reopen previous session, and shortcuts. Restart the desktop app and confirm
   the settings persist and startup workspace/reopen behavior is respected.
2. **Shortcuts.** Change palette/sidebar/search keys and toggle shortcuts; verify
   the new keys work immediately (title bar hint, palette hint, sidebar tooltip)
   and the old keys stop triggering when disabled.
3. **Connection/revocation.** Change port and confirm server restart; change
   pairing lifetime and regenerate the credential; connect the playground or
   synthetic client, revoke its device identity in Settings, confirm it
   disconnects and is rejected on reconnect with “authorization was revoked”,
   then Restore authorization and reconnect with the current credential.
4. **Capture/retention/privacy.** Set low log/payload limits and add custom
   redaction fields/headers/query params and an excluded endpoint such as
   `/v1/health`; generate synthetic logs/requests (including secrets and
   oversized values), and verify persisted rows, UI details and archive exports
   respect the limits/redaction/exclusions. Confirm previously stored rows are
   not rewritten and cleanup runs immediately.
5. **Local data deletion.** Disconnect live devices, use Privacy & security →
   Delete all local data, confirm the warning/cancel/confirm flow, and verify
   sessions/logs/requests/aliases are removed while preferences remain.
6. **LAN posture.** Confirm Connection shows Local-network mode as Unavailable
   with loopback-only explanation and no insecure LAN controls.
7. **Production-disabled SDK.** Run the playground production/export path with
   `__DEV__` false (or inspect the release-disabled screen) and confirm no
   socket connection attempts, capture events, interceptors or timers occur;
   automated tests verify disabled globals/transport/timers.
8. **About/licenses.** Review the About page version/build stage, data policy,
   license summary and acknowledgements.

## Performance and privacy

- Settings changes call `Storage::update_config`, which prunes excess rows and
  recomputes worker counts in the dedicated SQLite thread; UI saves are
  asynchronous with visible error toasts on failure.
- Capture policy lists are bounded (32 entries, 64/256 chars) and update the
  existing `Redactor` in place plus active network capture config without
  reinstalling wrappers; queue overflow trims immediately and increments drop
  accounting.
- Engine redaction applies extra JSON key masking, header masking and text/query
  pattern masking before SQLite/export; excluded network endpoints never reach
  storage. Built-in redaction remains always-on; previously stored data is not
  retroactively rewritten.
- No telemetry, accounts, network exposure beyond loopback, or new webview
  capabilities were added. Native preferences remain `0600` on Unix.

## Known limitations and blockers

- **Figma visual acceptance blocked** (no Figma access/exports); Settings UI
  follows the approved brief and existing tokens, not inspected frames.
- **Native Tauri window and native preference-save application not run here**
  because WebKitGTK 4.1 shared libraries are unavailable; crate compile/clippy
  passed with temporary pkg-config stubs. Owner must verify the native window
  and Settings→server/storage/SDK policy behavior.
- **LAN mode not implemented** by design: loopback/ADB only, authenticated TLS
  LAN remains deferred and documented; no insecure fallback.
- **Device revocation is in-memory** for the current desktop run (restart
  clears revoked list; pairing credential still rotates/expires).
- **Custom redaction/exclusion changes only affect new captures**; old rows are
  not rewritten. Additional sensitive storage key patterns beyond built-in
  masking are not exposed.
- Accent is locked to approved teal and language to English with explanation;
  additional accents/locales are hidden until approved.
- Physical Android runtime was not re-run for this sprint; only
  TypeScript/Rust tests and web build ran here. iOS/macOS/Windows untested.

## Owner acceptance

**Pending.** Sprint 12 is submitted for owner functional and visual acceptance.
No Sprint 13 work is included in this report.
