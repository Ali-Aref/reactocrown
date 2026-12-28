# Sprint 02 — Independent protocol, connection server and core SDK

**Date:** 2026-12-24
**Status:** Completed for Sprint 02 scope on Linux + one physical Android device;
owner acceptance pending
**Plan:** `docs/plans/project-plan.md` (Sprint 02 only; no Sprint 03+ work started)

## Goal and status

Delivered the independent ReactoCrown protocol v1, loopback Rust WebSocket
server, framework-independent TypeScript core SDK, React Native/Expo SDK
package, a real Expo development-build playground on a physical Android device,
and the Tauri desktop live connection/preview integration.

Verified end to end in this environment:

- A real Expo SDK 58 development build (`dev.reactocrown.playground`, React
  Native 0.88.2, arm64-v8a) installed over USB on a physical Android 16 phone
  (`SM-M366B`, device name “Mostafa's M36”), connected through
  `adb reverse tcp:9090 tcp:9090` to the Rust loopback server, authenticated
  with the per-run pairing credential and delivered a real `log.entry` event
  seen in the server output as `LOG`/`DEVICE` harness lines. Screenshot:
  `docs/screenshots/sprint-02/android-playground-connected.png`.
- The TypeScript SDK packages talk to the Rust server over a real WebSocket in
  the integration harness (`tests/integration/sdk-server.test.ts`), including
  bounded log delivery, wrong-credential rejection, explicit disconnect and
  automatic reconnect with a new session after a real server-process restart on
  the same port.
- The Tauri `ServerManager` starts/stops/restarts the embedded server, rotates
  pairing credentials, reports structured port-in-use status with a free-port
  suggestion, disconnects one device and bridges bounded live preview updates.
- Desktop UI shows real connection setup/waiting/connecting/connected/failed/
  port-in-use states, pairing credentials and pairing steps, connected device
  identity/capabilities, a bounded Logs live-preview panel separate from the
  fictional demo fixture, and real sidebar/title/status bar states.

Important boundaries not implemented in Sprint 02 (all later-sprint scope):
persistent log storage/Logs inspector (Sprint 03), network capture (04),
multi-device switching/Overview (05), state/storage/queries/navigation/
commands (06–10), sessions/import/export (11), full settings/privacy/LAN TLS
(12), packaging/benchmarks (13). Android only for device verification; iOS,
Windows and macOS were not run.

## Figma references

Figma file **ReactoCrown**, read directly through the open Figwright plugin
(plugin 0.7.0 vs server 0.8.1; the plugin warns results are unverified because
of version skew; reads were visually cross-checked against exported PNGs).
Sprint 02 reference captures saved in `docs/screenshots/sprint-02/figma/`.

| Area                          | Figma node / frame                                                                                                                            | What was used                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connection setup              | `2:35430` — Connection setup / First launch — Waiting (page 04)                                                                               | Layout and tokens for first-launch sidebar/server card, connection status card, pairing/install/setup cards, troubleshooting and demo action                                                                                                                                                                                                          |
| Connection states             | `2:35431` — Connection states / Board (`2:35448` waiting, `2:35449` connecting, `2:35450` connected, `2:35451` failed, `2:35452` port in use) | Exact state copy/pattern and badges: Waiting, Connecting, Connected, Failed, Port in use; status dot/icon circle, device/capability metadata, actions, port conflict input/suggestion pattern                                                                                                                                                         |
| Dialogs and edge states       | `2:42011` board; `2:42023` Dialog / Device & connection management; `2:42024` overlay palette/context menu; `2:42025` toasts/tooltips         | Connection dialog structure (`2:42023`): header, server status row, connection rows with device icon/name/status badges/app+device metadata/capability chips/duration/actions, footer info; existing toast/tooltip/dialog surfaces reused. We did not add the outline context menu/command palette changes from `42024` (not part of Sprint 02 scope) |
| Component library/foundations | Page `1:95`, `1:94`                                                                                                                           | Reused the existing approved Button, Badge, Dialog, StatusDot, CopyButton, FieldList, EmptyState, Input, Kbd components and dark/light semantic tokens; no new visual language introduced                                                                                                                                                             |

### Approved deviations and honest states

- **Pairing UI was not in a dedicated approved frame.** Searches for
  `pairing`, `Pair`, `Token`, `credential` in the open file returned no nodes.
  Pairing card and modal were assembled from the approved first-launch card,
  dialog, badge, copy-button and mono-token styles. The pairing dialog is opened
  from “Pairing steps” on Connection setup; the Devices dialog includes the same
  token box inline. This is documented as an approved-design gap to confirm with
  the owner.
- **Device dialog width/content.** Figma's device management board is a wide
  1024×470 dialog with fictional multi-device rows, rename/more actions and LAN
  latency; Sprint 02 shows actual connected/disconnected sessions in a compact
  760px modal, omits rename/switch/device-history actions (Sprint 05) and shows
  “Not reported”/omits missing metadata rather than inventing values.
- **No LAN/latency claims.** Figma's LAN row (`ws://192.168.1.31`) and optional
  LAN setup are not implemented; copy states local-network mode is unavailable.
- **No Reactotron copy.** First-launch setup text/code was replaced with the
  ReactoCrown workspace SDK API and `/v1` instructions; no Reactotron
  dependency/protocol/compatibility reference exists. Install command notes the
  packages are workspace-local and not published to npm.
- **Browser preview is honest.** `pnpm dev:web` shows “Desktop app required”
  states and never fabricates a running server or pairing credential. Real
  running/connected states were verified in the native desktop binary and the
  Android integration harness.
- **Toasts and tooltips** use the existing approved components; pairing token
  is bounded by default with an explicit raw capture control.
- **Mobile top padding (owner request during this sprint).** The playground
  header originally sat under the Android 15+ edge-to-edge status bar because
  `StatusBar.currentHeight` reported 0. Added `TOP_INSET` top padding with a
  40dp Android fallback (56dp total with spacing; 20dp otherwise) to both the
  release notice and scroll content, and verified the title begins below the
  status bar on the physical device (see screenshot).

## Implemented

### Protocol, schemas and Rust core

- `schemas/v1/common.schema.json`, `client-message.schema.json`,
  `server-message.schema.json`: canonical v1 JSON Schema with strict
  `additionalProperties: false`, enums, length/count bounds and references.
- `schemas/fixtures/{client,server}/{valid,invalid}/`: 40 shared fixtures
  covering valid hello/minimal hello/log batches/device.info/loss-only
  batch/ping and server welcome/ack/pong/rejections plus invalid versions,
  payload fields, capabilities, oversized batches/messages, depth limit,
  duplicate/unknown types and malformed JSON.
- `crates/protocol`: Serde wire types, manual strict parsers, validation limits,
  `ProtocolError` codes/messages and fixture contract tests (7 tests). Pairing
  token is bounded from `Debug`.
- `crates/core`: framework-independent `Core` with server-authoritative session
  IDs, per-run 128-bit `rc_…` pairing credential (constant-time comparison,
  30-minute expiry, rotation), bounded device history (32), event dedupe window
  (2048 IDs/session), bounded 200-log preview ring with 2048-char message cap,
  loss accounting, handshake attempt/failure counters, 256-capacity broadcast
  events and disconnect-all (10 tests).
- `crates/server`: Tokio/Axum loopback-only server (`127.0.0.1`, default 9090,
  `/` and `/ws`), 256 KiB frame/message cap, 5 s handshake timeout, 8 failed
  handshakes / 10 s sliding-window rate limit per IP, 16-connection cap,
  300-message/s per-connection limit, heartbeat/silence timeout, bounded
  sequential sends with timeout, per-session disconnect control and graceful
  shutdown/port release. 16 integration tests cover handshake, bounding of
  rejection output, unauthorized/expired credentials, version rejection,
  repeated auth failure rate limiting, malformed/oversized frames, connection
  limit, message rate limit, heartbeat timeout, explicit disconnect of one of
  two sessions, graceful shutdown/port rebind and port-in-use errors.
- `crates/server/examples/dev_server.rs`: deterministic test harness printing
  `READY`, `DEVICE` and `LOG` JSON lines with optional fixed `--token`/`--port`
  for cross-language integration tests and device verification. Not part of the
  shipped desktop binary.

### TypeScript packages

- `packages/protocol` (`@reactocrown/protocol`): TypeScript wire types, strict
  `parseClientMessage` / `parseServerMessage` with matching limits/error codes
  and shared fixture tests.
- `packages/core` (`@reactocrown/core`):
  - WebSocket transport abstraction/default RN-compatible transport; loopback
    URL validation (rejects non-loopback and URL credentials).
  - Disabled mode returns before validation/transport/timers: `enabled:false`
    or `__DEV__ === false` is fully inert; tests assert zero transports, zero
    timers, no extension start, no queueing.
  - Connect lifecycle with idempotent `connect()`/`disconnect()`, handshake
    timeout, terminal rejection handling (`ReactoCrownError.code`), malformed
    server message error state, heartbeat ping/pong and missed-heartbeat
    reconnect, bounded exponential backoff with jitter (defaults 500 ms–10 s,
    jitter 0.3, max 5 attempts) and immediate disconnect cleanup.
  - Bounded offline queue (default 500 events / 512 KiB / 60 s max age),
    oldest-first eviction, FIFO stale expiry, pending-drop reporting in batches,
    batching by count/bytes/interval (defaults 50 events / 64 KiB / 250 ms),
    manual `flush()`.
  - `safeSerialize` (depth ≤ 7, keys/arrays/strings/bytes capped, circular
    handling, errors, Map/Set, dates, bigint, throwing getters isolated) and
    `Serializer` default + configured fields/headers/query parameters/secrets;
    pairing token always added as a literal secret; Bearer/query/key-value
    patterns bounded. Best-effort scope documented.
  - Explicit `log(level, message, ...args)`, `logEntry(...)`, `info/warn/
error/debug/trace`, `subscribe(status)`; error logs capture a bounded stack.
  - Extension foundations: unique name, capabilities merged into handshake,
    `start(context)` with returned teardown or `stop()`, isolated errors,
    idempotent dispose, `context.publish` for bounded log/device events.
- `packages/react-native` (`@reactocrown/react-native`): peer dependency
  `react-native >=0.74 <1`; fills platform/deviceName/osVersion defaults from RN
  `Platform`, merges caller metadata and delegates to core. Tests cover metadata
  merge, entry disabled mode, and WebSocket transport bridge/stale sockets.

### Expo playground

- `apps/playground`: Expo SDK 58.1.5, React 19.3.0, React Native 0.88.2,
  `expo-dev-client 58.0.23`, `expo-device 58.0.5`, `expo-status-bar 58.0.6`,
  pnpm monorepo Metro config, scheme `reactocrownplayground`, Android package
  `dev.reactocrown.playground`, new architecture enabled.
- `index.ts` synchronous `if (__DEV__) markEntryGuarded()` entry guard; SDK also
  checks `__DEV__` internally.
- `src/crown.ts` builds SDK config from real Expo device metadata
  (`expo-device` / `Platform`), keeps pairing credential in memory only (not
  persisted, bounded if it appears in logs), and wraps disabled/release builds.
- `App.tsx`: compact dark HUD connection screen with server URL (default
  `ws://127.0.0.1:9090`), bounded credential input with Show/Hide, Connect/
  Disconnect, real SDK state badge/session/server negotiation/queue+drops,
  synthetic sample-log button (structured synthetic args, sequence, device),
  device identity card, ADB/loopback instructions, synthetic-data footer and a
  release-disabled notice screen. Top padding added for edge-to-edge Android
  status bars (see deviations/screenshot).

### Desktop backend and UI

- `apps/desktop/src-tauri/src/server_manager.rs`: auto-start server from saved
  preference port during Tauri setup; async `start`/`stop`/rotate/disconnect;
  structured `ServerStatus` and `LiveUpdate` serialization; port-in-use state
  with free-port scan; `subscribe_live` Tauri `Channel<LiveUpdate>` bridge that
  sends initial snapshot then coalesces log/status updates every 50 ms (100
  events per message, 400 pending/200 retained bounded buffers, lag/drop
  accounting); graceful stop on exit; 3 Rust manager tests.
- `src-tauri/src/lib.rs`: registers `get_server_status`, `start_server`,
  `stop_server`, `rotate_pairing_token`, `disconnect_device`, `subscribe_live`
  alongside existing preference commands; closes the server on RunEvent::Exit.
- Frontend `features/connection/`:
  - `connection-types.ts`, `connection-ipc.ts` (typed invoke/channel wrapper,
    only boundary touching Tauri APIs), `connection-store.ts` (Zustand bounded
    live state, snapshot/log/status handling, action error toasts, idempotent
    initialize, test reset/seed helpers), `connection-view.ts` pure formatting
    helpers, `use-now.ts` interval clock hook.
  - `PairingCredentialCard.tsx` / `PairingTokenBox` (bounded/raw capture/copy/
    regenerate, expiry countdown, desktop-only preview note),
    `PairingDialog.tsx` (approved dialog styling with URL, credential, adb
    reverse and security notes).
  - `ConnectionStatusCard.tsx`: all Figma-derived states: waiting, connecting,
    connected (device identity, capabilities, up to 4 latest live logs, Open
    Logs action), failed (safe rejection message + attempt counters), port in
    use (new port input + `Use port N` action), stopped/error/starting, browser
    preview.
  - `LivePreviewPanel.tsx`: bounded live log preview in Logs (latest 60 shown
    newest-first, authenticated/disconnected badge, device/app/platform,
    received/kept/not-persisted counts, preview loss and SDK dropped counts,
    truncation note, synthetic empty state when connected). Rendered above the
    still-separate labeled fictional demo fixture table.
- Updated `WelcomePage` (real server/pairing/status/setup/troubleshooting copy
  and pairing dialog), `PortField` (saves port and restarts desktop server;
  honest preview note), `DeviceDialog` (real server status/start/stop, pairing
  token, connected/disconnected device rows with identity, device ID,
  capabilities, connected duration, events/dropped counts, disconnect action,
  last handshake rejection, empty state, preserved empty-workspace/demo
  behavior), `Sidebar`, `TitleBar`, `StatusBar`, `AppShell` (initializes
  connection bridge), `SettingsPage` Connection section (live server card,
  pairing card, port, address; updated About Sprint 02 wording).
- Existing Sprint 01 preferences/design tokens/components remained the visual
  foundation; no Storybook, Timeline, Image Overlay or Reactotron additions.

### Tests and documentation

- New JS/TS tests: `packages/protocol/test/fixtures.test.ts`,
  `packages/core/test/client.test.ts` (20 cases),
  `packages/react-native/test/react-native.test.ts`,
  `apps/desktop/src/features/connection/connection-store.test.ts`,
  `connection-ui.test.tsx`, `features/devices/DeviceDialog.test.tsx`,
  `tests/integration/sdk-server.test.ts`.
- Updated Sprint 01 component/app tests for real Sprint 02 copy/states and
  preserved regression assertions (themes, layout, keyboard, routing, no
  excluded content).
- Docs: `README.md`, `apps/desktop/README.md`, `docs/prerequisites.md`,
  `docs/README.md`, `docs/architecture/desktop-shell.md`,
  `docs/architecture/protocol.md` (wire contract, security, loss semantics,
  bounding, SDK API), this report.
- Tooling: `test:sdk`, `test:contracts`, `test:integration`,
  `dev:playground`, `playground:android` scripts; root `vitest.sdk.config.ts`,
  `vitest.integration.config.ts`, `tsconfig.base.json`;
  `apps/playground/android`/`ios`/`.expo` ignored; malformed fixture JSON
  ignored by Prettier; CI Linux runs contracts + integration.

## Architecture and dependency decisions

| Layer               | Decision / pinned version                                                                                                                                         | Why / trade-off                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protocol validation | Hand-written strict TS + Rust validators against canonical JSON Schema files and shared fixtures (no runtime schema validator dependency)                         | Deterministic identical limits/error codes in both languages; small runtime footprint; schema + fixtures still canonical contract and drift tests                       |
| Rust server         | `axum 0.8.9` (ws feature), `tokio 1.55.0`, `tokio-util 0.7.20`, `futures-util 0.3.34`, `uuid 1.30.0`, `thiserror 2.0.24`                                          | Approved Tokio/Axum loopback WebSocket stack; independent core/server crates are Tauri-free and unit-testable                                                           |
| Server tests        | `tokio-tungstenite 0.29.0` (aligned with Axum's tungstenite generation)                                                                                           | Real WebSocket client coverage of protocol paths without a browser                                                                                                      |
| Tauri               | Existing Tauri `2.13.1`; new commands and `tauri::ipc::Channel`; no new runtime plugin/capability added                                                           | Uses existing IPC capability boundary; channel keeps live updates coalesced and bounded; no raw SQL/file/shell exposed                                                  |
| TypeScript SDK      | `@reactocrown/protocol`, `@reactocrown/core`, `@reactocrown/react-native` workspace packages; no new runtime npm dependencies                                     | Independent first-party stack; standard WebSocket API with transport injection; RN package needs no native module for core logging                                      |
| Expo                | Expo `58.1.5`, React Native `0.88.2`, React `19.3.0`, `expo-dev-client 58.0.23`, `expo-device 58.0.5`, `expo-status-bar 58.0.6`; TypeScript `5.9.3` workspace pin | Current stable SDK matching `create-expo-app` blank-typescript template; real dev build support; `expo-device` supplies real device identity without native custom code |
| Android build       | Generated native project via `expo prebuild` (ignored); Gradle 9.4.1 / JDK 21 / platform 36                                                                       | Verified arm64-v8a physical device; emitted debug APK 61 MB; generated files not committed                                                                              |
| Test tooling        | Root `vitest 4.1.12`, `@types/node 26.6.12`; existing desktop Vitest/RTL/Cargo                                                                                    | Shared SDK tests/integration harness; desktop timeout set 30 s for heavily loaded CI/agent environments                                                                 |

No dependency was added for a JSON Schema runtime, Redux, Reactotron,
Storybook, Electron, Node sidecar, TanStack Query/Virtual (not yet needed) or
LAN/TLS.

### Local build environment note

The host lacks Rust/GTK/WebKit development packages and passwordless sudo, so
native builds/checks used the existing Sprint 01 userland sysroot
(`/tmp/opencode/rust-env.sh`: `PKG_CONFIG_SYSROOT_DIR`/`PKG_CONFIG_PATH`). No
system packages, security settings or sudo configuration were changed. Android
build used the existing JDK 21 and Android SDK. Full instructions for normal
developer machines are in `docs/prerequisites.md`.

## How to run

```bash
pnpm install
pnpm dev:desktop                 # native Tauri app; embedded server auto-starts on saved port (9090)
# or browser preview (no server): pnpm dev:web -> http://127.0.0.1:1420

# first time only, with a USB Android device/emulator connected:
pnpm playground:android         # expo run:android: prebuild, Gradle, install dev client

# later playground launches:
pnpm dev:playground             # Metro dev-client server (default 8081)
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
```

If port 8081 is occupied by another project on the host, run Metro on another
port (e.g. `pnpm --filter @reactocrown/playground exec expo start --dev-client --port 8082 --localhost`)
and open the dev client URL. On this device/test environment Expo's packager
HMR client used `localhost:8081`; `adb reverse tcp:8081 tcp:8082` mapped it to
the test Metro instance (remove that reverse after testing so other projects on
the shared device are unaffected).

In ReactoCrown Connection setup, raw capture/copy the generated pairing credential;
in the playground paste it (server URL stays `ws://127.0.0.1:<port>`), press
Connect, then Send sample log. If port is changed in ReactoCrown the embedded
server restarts on that port; update playground URL + adb reverse.

Checks/tests:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, TS typecheck, Clippy
pnpm test                        # desktop UI + SDK package tests + Rust workspace
pnpm test:contracts              # shared protocol fixtures (TS + Rust)
pnpm test:integration            # dev_server harness + real TS SDK WebSocket test
pnpm build:web
pnpm --filter @reactocrown/desktop exec tauri build --no-bundle
pnpm --filter @reactocrown/playground export:android   # Metro bundle check
```

Playground dev-server/harness manual check used for the physical device test:

```bash
cargo build -p reactocrown-server --example dev_server
./target/debug/examples/dev_server --port 9090 --token rc_sprint02_device_test_token
# install app-debug.apk, reverse 9090 and Metro port, enter URL/token, Send sample log
```

The token above is a one-off synthetic test value, not stored in the repository
or app and not a production credential.

## Automated verification

Executed on 2026-12-24 (Linux; Rust commands via the userland sysroot env where
needed). Final results after the last code change are recorded below.

| Command                                                                                  | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                                                      | Pass (Prettier + rustfmt; malformed fixture JSON excluded)                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pnpm lint`                                                                              | Pass — ESLint 0 errors, 0 warnings                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `pnpm typecheck`                                                                         | Pass — 5 packages (protocol, core, react-native, playground, desktop)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm rust:clippy`                                                                       | Pass — workspace all targets `-D warnings`                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pnpm test:ui`                                                                           | Pass — 16 files / 78 tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pnpm test:sdk`                                                                          | Pass — 4 files / 30 tests (protocol/core/RN packages)                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm test:contracts`                                                                    | Pass — TS protocol fixtures + 7 Rust protocol fixture tests                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `pnpm test:integration`                                                                  | Pass — 1 file / 2 tests: real TS SDK ↔ Rust server over loopback, including restart/reconnect and unauthorized rejection                                                                                                                                                                                                                                                                                                                                                                           |
| `cargo test --workspace`                                                                 | Pass — 47 tests total (14 desktop incl. 3 server-manager tests + 11 preference tests; 10 core; 7 protocol; 16 server)                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm test`                                                                              | Pass — desktop UI + SDK + Rust suites                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm build:web`                                                                         | Pass — Vite 7.3.8: JS 579.65 kB raw / 174.25 kB gzip, CSS 54.84 kB / 18.84 kB gzip; `>500 kB` chunk warning remains (not an error)                                                                                                                                                                                                                                                                                                                                                                 |
| `pnpm --filter @reactocrown/playground export:android`                                   | Pass — Metro bundled `apps/playground/index.ts` (607 modules first export; 727 modules on dev server) to 1.6 MB Hermes hbc; workspace package TS resolution works                                                                                                                                                                                                                                                                                                                                  |
| Gradle `./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a --no-daemon`        | Pass — `BUILD SUCCESSFUL in 9m 59s`; `app-debug.apk` 61 MB; installed on device via `adb install -r`                                                                                                                                                                                                                                                                                                                                                                                               |
| Physical device verification                                                             | Pass — Android 16 arm64 `SM-M366B` connected via `adb reverse tcp:9090 tcp:9090`: `READY` → `DEVICE` connected (`Mostafa's M36`, app `ReactoCrown Playground 0.1.0`, capabilities `["logs"]`) → `LOG` `level:"info"` `Sample log from ReactoCrown Playground`; playground UI showed CONNECTED, session `sess_7ae5…`, server `ReactoCrown 0.1.0 · v1 · heartbeat 15000 ms`, `1 SENT`; screenshot saved                                                                                              |
| Playground top padding                                                                   | Pass — device UI dump/screenshot confirmed title moved from y=45 px (under 100 px status bar) to y=158 px with `TOP_INSET` padding after reloading a cleared Metro bundle                                                                                                                                                                                                                                                                                                                          |
| Native release build (`pnpm --filter @reactocrown/desktop exec tauri build --no-bundle`) | Pass — optimized release profile built in 2m 36s; `target/release/reactocrown` 4.6 MB                                                                                                                                                                                                                                                                                                                                                                                                              |
| Native desktop window smoke + real IPC                                                   | Pass — release binary launched with X11 backend; window viewable in 0.143 s (KWin tiled it to 1767×1022, not the configured 1440×900); embedded server listened on `127.0.0.1:9090` immediately; screenshot/OCR confirmed real Running status, Server up counter, Waiting for a connection, bounded pairing credential with 30m expiry, Regenerate/Pairing steps and honest port/local notes; port closed on termination. Screenshot: `docs/screenshots/sprint-02/native-desktop-welcome-9090.png` |

Test coverage summary: protocol fixtures both languages; disabled mode
(`enabled:false` and `__DEV__ === false`); bounding/secret bounding and serialization
edge cases; loopback URL rejection; offline queue overflow/stale expiry and
reported loss; duplicate connect/disconnect teardown/timer cleanup; handshake
timeout, rejection, retry delay jitter, reconnect exhaustion, heartbeat
ping/pong and missed-response reconnect; extension lifecycle/capabilities and
error isolation; RN metadata; server auth/expiry/rate limit/versions/limits/
heartbeat/disconnect/graceful shutdown; Tauri manager lifecycle/port conflict
states; connection store IPC snapshot/log/status/errors; connection UI states,
pairing dialog/card, port-in-use replacement and live preview separation;
device dialog live device/history/disconnect/last failure; previous Sprint 01
shell/theme/layout/keyboard/network/logs regressions.

Not run/blocked here: Windows/macOS native builds/runtimes, iOS simulator/device,
emulator (tested a physical Android device instead), GitHub Actions execution,
full Tauri installers (`pnpm build:desktop` bundles), release-mode Expo
playground APK with runtime disabled check (unit-level guard tests only; planned
again in Sprint 12/13), high-volume 100k/1000-events-per-sec benchmarks (Sprint
13), and automated native click injection for Tauri pairing UI (owner manual
checklist).

## Manual acceptance checklist

Run from the repository root after `pnpm install` and normal prerequisites.
Screenshots: `docs/screenshots/sprint-02/app-welcome-preview-1440x900.png`
(browser preview honest state), `docs/screenshots/sprint-02/android-playground-connected.png`
(real Android device connected), Figma references in
`docs/screenshots/sprint-02/figma/`.

1. **Start desktop and observe real server state.** Run `pnpm dev:desktop`.
   Confirm the Connection setup sidebar shows Local server **Running** on port
   9090, a bounded Pairing credential with Regenerate/Show/Copy controls, a
   “Waiting for a connection” card with server uptime/attempt counters, and the
   status bar/title bar/sidebar show `Server running`/`Port 9090`/0 live devices.
   Confirm `pnpm dev:web` instead says “Desktop app required” and creates no
   credential.
2. **Build/install the playground.** Connect an Android device/emulator
   (`adb devices`), run `pnpm playground:android` (or install the verified arm64
   build flow) and then `pnpm dev:playground`; run
   `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:9090 tcp:9090` (match
   the port if changed). Confirm the app header sits below the status bar (top
   padding fix) and shows DEV BUILD.
3. **Reject an invalid credential.** In the playground enter the URL
   `ws://127.0.0.1:9090` and a wrong credential, press Connect. Confirm the
   playground shows REJECTED with “Pairing credential was rejected.” and
   ReactoCrown shows the **Connection failed** card with failure counters;
   confirm the error does not include the credential. Repeating invalid
   attempts triggers the rate limit state.
4. **Pair correctly and send the first live log.** Raw capture/copy the credential
   from ReactoCrown, paste it in the playground, press Connect. Confirm
   playground CONNECTED with a `sess_…` id, server `ReactoCrown 0.1.0 · v1`,
   and ReactoCrown shows `Mostafa's M36 connected` / the device's name, app
   `ReactoCrown Playground 0.1.0`, platform/OS and capability `logs`. Press
   **Send sample log**; confirm `1 SENT` in playground and the real log
   `Sample log from ReactoCrown Playground` appears in the Connection status
   live preview and in **Logs → Live preview** (clearly separate from the
   fictional Demo fixture rows). Open **Devices & connection** and confirm the
   live device row shows identity, capabilities, duration and event count;
   press Disconnect and confirm the row becomes disconnected/read-only while
   the playground stops connected.
5. **Credential security.** Raw capture the credential in the UI, confirm it is
   absent from the address bar/URL, preferences file
   (`~/.local/share/dev.reactocrown.desktop/preferences.json`), logs and demo
   fixture rows. Press **Regenerate pairing credential**: old credential is
   rejected on reconnect; existing connected sessions stay until disconnected.
   Confirm credential expiry displays a countdown and rotates/rejects when
   expired (Rust/TS tests cover expiry; manual wait optional).
6. **Reconnect after server stop/start.** With playground connected, press
   **Stop server** in ReactoCrown, then **Start server** (same desktop process
   keeps the credential). Confirm playground shows Reconnecting/attempt with a
   delay, then Connected with a **new session ID**; queued logs send after
   reconnect. Confirm restarting the whole desktop app generates a new
   credential, so the playground is rejected until the new one is pasted.
7. **Port conflict and recovery.** With ReactoCrown stopped (or before
   launch), occupy port 9090 (`node -e "require('net').createServer().listen(9090,'127.0.0.1',()=>{console.log('holding');setInterval(()=>{},1000)})"`),
   then start/restart ReactoCrown. Confirm the Port in use card says `Port 9090
is already in use`, explains another process is listening, shows a different
   suggested port (e.g. 9091) and lets you `Use port 9091`; saving updates
   preferences, restarts the embedded server and updates the address. Release
   9090 and confirm no silent fallback port was chosen without showing it.
8. **Incompatible protocol rejection.** Run
   `cargo test -p reactocrown-server unsupported_protocol` (or `pnpm
test:contracts`) and confirm the server rejects protocol version 2 with
   `unsupported_protocol` and a clear message; invalid/malformed/oversized
   frames are also covered by `cargo test -p reactocrown-server` and
   `pnpm test:integration`.
9. **Teardown and no regressions.** Disconnect in playground twice/rapidly and
   confirm no timers/sockets remain (status Disconnected; SDK tests assert
   teardown and duplicate connect idempotence). Verify Logs and Network
   Requests remain separate primary routes, no Timeline/Storybook/Image
   Overlay/Reactotron/LAN copy appears, and demo fixtures remain clearly
   labeled. Re-run `pnpm check`, `pnpm test`, `pnpm test:contracts`,
   `pnpm test:integration`, `pnpm build:web`.
10. **Review screenshots/Figma states.** Compare Connection setup waiting,
    connecting, connected, failed, port-in-use cards and device dialog against
    `docs/screenshots/sprint-02/figma/2-35430.png`, `2-35431.png`,
    `2-42023.png`; report visual change requests and review the documented
    pairing-surface deviation.

## Performance and privacy

- **Server bounds verified:** 256 KiB frame limit; 100 events / 192 KiB batch
  / 64 KiB event; 20 args; JSON depth 8; 8192-char message/stack; 128-char
  source/token max; 16 connections; 8 handshake failures / 10 s; 300 inbound
  messages/s per connection; connection/session and preview caps. Server tests
  exercise refusal/close behavior without degrading other clients.
- **SDK bounds verified:** 500-event/512 KiB/60 s default offline queue with
  oldest eviction and expired FIFO pruning; 50-event/64 KiB/250 ms default
  batching; 5 reconnect attempts by default with capped jittered backoff; 2048
  event-ID dedupe window/session; disabled mode creates no timers/sockets.
- **Desktop memory/streaming bounds:** core preview ring 200 compact logs
  (message capped 2048 chars); Tauri channel coalesces at 50 ms, at most 100
  events per message, 400 pending entries, and frontend store caps at 200; lag
  and client-side queue drops are displayed, not hidden. No full history or
  payloads in Zustand/localStorage.
- **Privacy checks:** pairing credential generated in memory per server run,
  30-minute TTL, constant-time compare, never in URL/logs/exports/preferences;
  bounding occurs in SDK before queue/serialization (keys, configured
  fields/headers/query params, literal secrets, Bearer/query patterns); tests
  assert token/credential strings do not appear in batches, rejection messages,
  frames or toast/UI text. Real-device logs used synthetic data only; no real
  credentials or endpoints. The `dev_server` harness token used during device
  verification was a one-off synthetic string not stored in source/app.
- **Sprint 02 release baseline (Linux X11 GDK backend, KWin-tiled 1767×1022):**
  window viewable 0.143 s after launch; idle process-tree PSS measured 2 s
  after launch was 226.6 MB (reactocrown 73.1 MB, WebKitNetworkProcess
  17.7 MB, WebKitWebProcess 135.7 MB). This is above the aspiration <100 MB and
  above the Sprint 01 baseline (198.7 MB median); WebKit dominates. The
  embedded server bound immediately and reported Running over real Tauri IPC.
  No claim is made about exact CSS width at the tiled window size; browser
  preview captures cover 1440×900 and 1024×700.
- **Not measured yet:** 100,000-event storage/search, sustained 1000 events/s
  for 60 s, 10-client load, 60 FPS. These require Sprint 03+ storage/benchmarks
  and are deferred to Sprint 13 (no fabricated results). Visible Vite chunk
  warning (579.65 kB) is a known optimization item.

## Known limitations and blockers

- **Persistence absent:** live logs exist only in bounded memory and disappear
  on desktop restart; Logs still shows the demo fixture table for history.
  Sprint 03 owns SQLite storage, full Logs inspector, pause/auto-scroll, export
  and clear.
- **Playground is Android-only verified:** iOS simulator/device, Windows and
  macOS runtime are untested. The generated native folders are local-only;
  `pnpm playground:android` requires a working JDK/Android SDK/device (full
  all-ABI Gradle build is slow; arm64-only build took ~10 min here).
- **Credential lifecycle:** restarting the desktop app generates a new pairing
  credential; stopping/starting only the server within the app preserves it.
  The owner must copy the new credential after a full desktop restart. No
  secure OS credential storage was needed yet because credentials are not
  persisted; LAN/TLS mode is not offered.
- **Pairing design gap:** no dedicated Figma frame existed; pairing card/dialog
  follow approved component language and should be reviewed with the owner.
- **Native automation gap:** automated native click injection on this
  KWin/Wayland desktop was unreliable in Sprint 01 and remains so; native Tauri
  server/status/screenshot smoke was verified where possible, while automated
  channel/store/UI behavior is covered by Rust manager tests + jsdom tests.
  Physical-device verification used the same Rust core/server via the
  `dev_server` harness rather than clicking the native Tauri pairing screen.
- **Release playground disabled verification:** disabled mode is covered by
  SDK unit tests and the `__DEV__` entry guard, but a release-build Android APK
  was not built/run in Sprint 02; full production bundle exclusion check is
  scheduled for Sprint 12/13.
- **Top padding fallback:** Android edge-to-edge reports
  `StatusBar.currentHeight` as 0 on the tested device, so the playground uses a
  40dp fallback (+16dp spacing). A future polish could adopt
  `react-native-safe-area-context` for device-cutout-specific insets (requires
  another native rebuild).
- **No network/state/storage/query/navigation/commands inspectors, sessions,
  settings controls, LAN, or analytics** — later sprint scope; no fake
  controls are enabled for them.
- **Environment:** local native checks require the documented GTK/WebKit
  packages or the userland sysroot used here; a clean machine check should run
  `pnpm check`/`pnpm test` normally with those packages.

## Owner acceptance

**Pending.** Sprint 02 is submitted for owner testing and visual acceptance.
Do not start Sprint 03 until the owner explicitly accepts this sprint or
requests fixes.

### Screenshot index (`docs/screenshots/sprint-02/`)

- `native-desktop-welcome-9090.png` — release Tauri desktop window on X11
  with the embedded server actually Running on 127.0.0.1:9090, real waiting
  state and bounded pairing credential (KWin-tiled 1767×1022).
- `android-playground-connected.png` — physical Android 16 device running the
  Expo development build, connected to the Rust server (token raw captureed only for
  the synthetic test credential), showing session/server/queue and `1 SENT`.
- `app-welcome-preview-1440x900.png`, `app-welcome-preview-1024x700.png` —
  browser preview of Connection setup in its honest “Desktop app required”
  state (no fabricated server/token).
- `figma/2-35430.png` — approved Connection setup / first-launch waiting frame.
- `figma/2-35431.png` — approved connection states board (waiting, connecting,
  connected, failed, port in use).
- `figma/2-42011.png`, `figma/2-42023.png` — approved dialogs board/device &
  connection management dialog; `figma/2-42024.png`, `figma/2-42025.png` —
  palette/context menu and toast/tooltip references.
