# Sprint 05 — Devices and Overview

**Date:** 2026-12-24
**Status:** Completed for Sprint 05 functional scope on Linux (automated checks,
browser bundle and Metro export); Figma visual acceptance blocked by missing
Figma access/exports; owner acceptance pending
**Plan:** `docs/plans/project-plan.md` (Sprint 05 only; no Sprint 06+ work started)

## Goal and status

Delivered multi-device management and real session Overview: stable bounded
device identity keys, reconnect-as-new-session semantics with read-only
history, truthful connecting/reconnecting indicators, local display aliases
persisted in SQLite migration 3, active-device context shared across the shell
and inspectors, the completed Devices & connection dialog (switch, rename,
disconnect, revoke future pairing, details, capabilities, clear active context),
SQLite-derived Overview aggregates/charts with deep links into the correct Logs
or Network session, synthetic 1–10 client tooling, playground Instance A/B
profiles and documentation.

Verified automatically on Linux: formatting, ESLint, strict TypeScript across
5 packages, Clippy across the workspace all-targets (Tauri crate compiled
against temporary pkg-config stubs because GTK/WebKit runtime/dev libraries are
absent here), 103 desktop UI tests, 40 SDK tests, 12 protocol contract tests
(5 TS + 7 Rust), 57 Rust crate tests (16 core, 17 storage, 17 server, 7
protocol) excluding the Tauri test binary, 3 real TS SDK ↔ Rust integration
tests, web production build, Android Metro export and a 10-client synthetic
smoke run against the real Rust server. Native Tauri test linking/window launch,
browser screenshots and physical-device execution were not possible in this
environment; see limitations and owner checklist.

## Figma references

**Figma access was unavailable in this session.** Unlike Sprints 01–04, no
Figma plugin/MCP connection, file URL or owner-provided PNG exports were present.
Per the execution contract, visual acceptance is explicitly **blocked**; no
claim of direct Figma frame fidelity is made.

Intended frames from `docs/plans/project-plan.md` Sprint 05 and
`docs/plans/figma-design.md` sections 7–8, to be inspected/compared by the owner:

- Device switcher/management dialog and connected / reconnecting / disconnected
  states (page 08 Device and connection management; node IDs unavailable).
- Overview metrics, application information, request activity / error-warning /
  HTTP status charts and recent error / failed request sections (page 05
  Overview; node IDs unavailable).
- Relevant edge states from page 15 (no connected app, connected with no
  events, historical read-only, unsupported integration, storage error) and
  light-mode equivalents.

What was implemented without those references: approved design brief sections
7–8, the existing Figma-derived semantic tokens and shared components
(`PageHeader`, `FieldList`, `Badge`, `Button`, `Dialog`, `EmptyState`,
`ResizableInspector`, `TechnicalBadges`, flat bars with semantic colors only).
No new visual language, gradients, glow, grids or oversized cards were added.
Owner should provide the Overview/device-management frames or compare the
native window directly; any visual deviations should be reported before
acceptance.

## Implemented

### Device identity, reconnect and aliases (Rust core/storage/Tauri)

- `crates/core`: added bounded `identityKey` derivation
  (`deviceId`, else `deviceName|platform`, else `client.name|platform`) on
  `DeviceSnapshot`; connecting client records now carry the derived identity
  key via `set_connecting_metadata(&ClientMetadata)` while authorizing.
  Reconnects keep the identity key and get a new session ID; old sessions stay
  disconnected/read-only. Added identity stability, reconnect, connecting
  metadata and 10-concurrent-client isolation tests.
- `crates/storage`: migration 3 creates `device_aliases(identity_key, alias,
updated_at_ms)` (existing v1/v2 databases upgrade in place). Added
  `list_device_aliases` / `set_device_alias` worker commands with trim,
  control-character collapse, 64-char bound and empty-alias clear. Session
  summaries join identity key, local alias, capabilities, device ID and
  runtime version. Added alias persistence/reopen and Overview aggregate tests.
- New `crates/storage/src/overview.rs`: bounded `SessionOverview` query with
  exact log totals/levels, network total/failed/pending/cancelled/interrupted,
  average duration, transferred bytes, mutually exclusive HTTP status counts,
  up to 8 recent error log rows, up to 8 recent failed/interrupted/4xx/5xx
  request rows and 30 × 1-minute activity buckets (logs, log errors, network).
  Only metadata/previews are read; no payload bodies.
- `apps/desktop/src-tauri/src/server_manager.rs` / `lib.rs`: device status views
  include `localAlias` from an in-memory alias map lazily loaded from SQLite;
  new typed commands `rename_device(identityKey, alias)` and
  `get_session_overview(sessionId)`. Disconnect still targets one session;
  pairing regeneration revokes future handshakes while existing connections
  remain open until disconnected. Added manager alias/overview test
  (compile-checked; runtime link blocked here).

### Active device context and shell UI

- `apps/desktop/src/features/devices/active-device-store.ts`: shared in-memory
  active selection (`identityKey`, `sessionId`, or `null` = follow newest).
- `features/devices/device-context.ts`: deterministic identity/alias resolution,
  active live/stored device resolution (explicit offline selection never falls
  through to an unrelated device), reconnect/disconnected state, all first-party
  capability availability indicators.
- `features/devices/DeviceDialog.tsx` (rebuilt): connected-first ordering,
  active badge, status badge (Connected/Reconnecting/Disconnected), local
  Rename inline form, Switch action (closes dialog and enters Overview from
  first-run), Disconnect, expandable connection details with `Not reported`
  fields, reported capability list with explicit available/not reported states,
  Clear active context, connecting handshake banner, pairing credential
  regeneration explanation. Existing server status/stop/start/pairing controls
  retained.
- `Sidebar`, `TitleBar`, `StatusBar`, `ConnectionStatusCard`: follow the shared
  active device/alias/state instead of always taking the first connected
  device; show reconnect/connecting state and disconnected selected-device
  context. Sidebar counts remain session-aware.
- `LogsPage`, `NetworkPage`, `LogsWorkspace`, `NetworkWorkspace`, formatters and
  `LogsSelectionStore`: follow active device, reset local session/pause/clear/
  deep-link state on active-device change, show aliases, bound stale query
  caches on session leave via `releaseSessionQueries` (cancel + remove only
  session-scoped log/network/overview caches), and honor one-shot deep-link
  targets for session + selected log/request. Added UI tests for deep links and
  device-switch reset.
- `ConnectionStatusCard` multi-device body now names the active device and
  shows capability summary plus switch guidance.

### Overview screen and routing

- `apps/desktop/src/features/overview/`: `OverviewPage.tsx`,
  `OverviewCharts.tsx`, `overview-format.ts`, `overview-ipc.ts`,
  `overview-types.ts`.
- Overview route is now a complete primary route (removed Sprint 05 upcoming
  placeholder). Header shows title, Live/History/Demo badge, headline, Refresh,
  Logs and Network quick actions.
- Metric panels: total logs, errors & warnings, network requests, failed
  requests, average request duration, connected devices.
- Charts: flat 30-bucket request activity bars, error & warning severity
  distribution, mutually exclusive HTTP status segmented bar/legend. All use
  existing semantic tokens and accessible descriptions.
- Application information section: application/version, device model/ID,
  platform, OS, React Native version, Expo SDK version (`Not reported` — not in
  protocol), client SDK, connection duration (live tick), session start, last
  activity, session ID; unavailable metadata shows `Not reported`.
- Reported capabilities card explains available vs not reported integrations.
- Recent errors and recent failed requests lists open the correct stored/demo
  session and selected row in Logs / Network Requests via
  `app/workspace-target-store.ts`.
- Demo fixture overview (`features/demo/demo-overview.ts`) derives all values
  from the fictional fixture arrays; demo is isolated, labeled `Demo fixture`
  and read-only. No unified timeline exists.

### Playground and multi-client tooling

- `apps/playground/src/crown.ts` + `App.tsx`: Instance A/B profile picker
  (`playground-instance-a` / `-b`, distinct display names with `(Instance A/B)`),
  disabled while connected/busy, applied on next Connect; device identity card
  shows current instance profile. Existing Log/Network labs unchanged.
- New `tools/synthetic-clients/clients.mjs` and root script `pnpm dev:clients`:
  1–10 deterministic protocol v1 loopback clients with distinct identities,
  session IDs, synthetic logs and network start/complete events (including one
  503 per client), configurable logs/network/hold duration, pings for holds and
  loopback-only URL validation. `--hold-ms 0` exits after acknowledgements.
- Root `package.json` adds `dev:clients`.

### Documentation

- New `docs/architecture/devices-overview.md`; updated
  `docs/architecture/desktop-shell.md`, `docs/architecture/protocol.md`
  (identity/reconnect/multi-client semantics, no wire schema change),
  `README.md`, `apps/desktop/README.md`, `docs/README.md` and Settings About
  copy. No dependency/lockfile change was required.

## Architecture and dependency decisions

| Layer          | Decision / change                                                                                                                               | Why / trade-off                                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity       | Derive stable bounded `identityKey` in core; mirror derivation in storage session metadata                                                      | Reconnect identity/alias continuity without a wire schema change and without trusting client IDs for authorization.                          |
| Reconnect      | Each handshake always creates a fresh `sess_*`; no resume; old session stays disconnected/read-only                                             | Keeps per-session isolation and existing `welcome.resume: false` contract; UI follows identity to new live session while preserving history. |
| Alias storage  | SQLite migration 3 `device_aliases` table + in-memory manager map lazily loaded                                                                 | Local-only display metadata, survives restart, avoids putting aliases in protocol/export; empty/64-char/control sanitized.                   |
| Overview query | Single bounded worker command over existing indexed tables; metadata only; 30 fixed 1-minute buckets; 8-row recent lists                        | Keeps SQLite off async runtime, avoids full payload reads/unbounded UI history, keeps aggregates consistent with stored data.                |
| Frontend state | Zustand in-memory active selection + route-local selection; TanStack Query keys include session ID; `releaseSessionQueries` cancels/removes old | Prevents mixed sessions during rapid switches and bounds cache memory; no full history/payloads in global stores.                            |
| Charts         | Plain CSS bars with semantic tokens, bounded buckets/lists                                                                                      | Low render cost, no chart dependency, theme-aware light/dark, accessible labels; avoids decorative chart libraries/effects.                  |
| Test tooling   | Plain Node 24 `.mjs` using built-in WebSocket/JSON, no new package                                                                              | Zero runtime/bundle/dependency impact; drives real protocol/server end-to-end for manual multi-device tests.                                 |
| Playground     | `config.client` metadata override from profile selector                                                                                         | Uses public SDK config path; no native module or SDK protocol change.                                                                        |
| Exclusions     | No Reactotron, timeline, replay, LAN/TLS, AI/MCP, marketplace, dynamic code or new dependencies                                                 | Scope discipline per MVP plan.                                                                                                               |

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust 1.85+/Cargo; Linux
native build needs GTK/WebKit development packages; Android dev build needs
JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop          # native desktop app; embedded server auto-starts (default 9090)
pnpm dev:fixtures         # deterministic fixture API on http://127.0.0.1:7070 (optional)
pnpm dev:web              # browser preview demo fixture only (no server/storage)

# Existing Android dev client:
pnpm dev:playground       # Metro on 8081
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
adb reverse tcp:7070 tcp:7070

# Synthetic clients (replace token with the per-run credential shown in ReactoCrown):
pnpm dev:clients -- --token <pairing-credential> --clients 2
pnpm dev:clients -- --token <pairing-credential> --clients 10 --logs 2 --network 2 --hold-ms 0
```

Checks:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, 5-package TS typecheck, Clippy
pnpm test:ui                     # Desktop Vitest UI suite
pnpm test:sdk                    # SDK package tests
pnpm test:contracts              # TS + Rust shared protocol fixtures
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests
cargo test --workspace --exclude reactocrown   # Rust crates (Tauri runtime libs not needed)
pnpm build:web
pnpm --filter @reactocrown/playground export:android
```

Environment note: this sandbox started without Rust in `PATH`; Rust 1.100.1
was installed user-locally via rustup to run checks. GTK/WebKit dev/runtime
libraries are absent, so workspace Tauri compile/Clippy checks used temporary
`/tmp/opencode/pkgconfig-stub` `.pc` files and did not link/run the native
binary. No system packages, security settings or repo dependency versions were
changed.

## Automated verification

Executed on 2026-12-24 (Linux; Rust with `PATH="$HOME/.cargo/bin:$PATH"`,
Tauri compile check with temporary pkg-config stubs):

| Command                                                                           | Outcome                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                                                      | Pass — Prettier, rustfmt, ESLint 0 errors/warnings, 5-package TS typecheck, workspace Clippy all-targets `-D warnings` (Tauri crate compile-checked without link)                                           |
| `pnpm test:ui`                                                                    | Pass — 21 files / 103 tests (added device-context 6, Overview 4, device dialog cases, deep-link/device-switch tests; all prior Logs/Network/connection/shell tests pass)                                    |
| `pnpm test:sdk`                                                                   | Pass — 6 files / 40 tests                                                                                                                                                                                   |
| `pnpm test:contracts`                                                             | Pass — 1 TS file / 5 tests + Rust protocol 7 tests                                                                                                                                                          |
| `cargo test --workspace --exclude reactocrown`                                    | Pass — 57 tests: protocol 7, core 16, storage 17, server 17 (incl. new identity/reconnect/10-client/alias/overview/migration-3 tests)                                                                       |
| `pnpm test:integration`                                                           | Pass — 1 file / 3 tests (live log, reconnect, network lifecycle over loopback)                                                                                                                              |
| Synthetic 10-client smoke (`tools/synthetic-clients/clients.mjs` vs `dev_server`) | Pass — 10 `CONNECTED` lines with distinct session IDs, 6 events/client acknowledged, server emitted 20 `LOG` lines and 20 `DEVICE` lines, exit 0                                                            |
| `pnpm build:web`                                                                  | Pass — Vite 7.3.8; JS 772.91 kB raw / 231.19 kB gzip, CSS 56.81 kB / 19.11 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                 |
| `pnpm --filter @reactocrown/playground export:android`                            | Pass — Metro bundled `apps/playground/index.ts` (664 modules) to 1.8 MB Hermes `.hbc`                                                                                                                       |
| `cargo check -p reactocrown` (with stub pkg-config)                               | Pass — Tauri crate type/borrow checks with new commands/DeviceView/manager fields                                                                                                                           |
| Native Tauri test binary link/run                                                 | Blocked — linker cannot find GTK/WebKit shared libraries (`-lgdk_x11_3_0`, `-lwebkit2gtk-4_1`, etc.) in this environment; unit tests compile under Clippy all-targets but could not be linked/executed here |
| Browser preview screenshots                                                       | Blocked — Chromium binary present but missing shared libraries (`libatk-1.0.so.0`); no Sprint 05 screenshots saved. Native click-through also not run                                                       |
| Physical Android/Expo multi-device manual run                                     | Not run here — requires connected Android device/emulator + development client; owner checklist covers it                                                                                                   |

## Manual acceptance checklist

Use only synthetic data. Start from repository root after `pnpm install`.

1. **Start desktop and optional fixture API.** Run `pnpm dev:desktop` and
   `pnpm dev:fixtures`. Confirm Overview is a complete primary route (no
   "arrives in Sprint 05" placeholder), no Timeline/Storybook/Image
   Overlay/Reactotron content appears, and demo Overview (via browser preview or
   demo workspace) is clearly labeled `Demo fixture`.
2. **Connect two distinct clients.** Either run two playground builds/devices
   using **Instance A** and **Instance B** profiles, or keep one playground
   connected and run `pnpm dev:clients -- --token <credential> --clients 1`.
   Confirm Devices & connection lists both connections with distinct device
   identities, session IDs, app/platform metadata, event counts and capability
   badges (`available` vs `not reported`).
3. **Switch active device context.** Open the sidebar device selector; use
   **Switch** on the other device. Confirm active badge moves, title/sidebar/
   status bar show the new alias/name, and Overview/Logs/Network follow the
   newly active device.
4. **Generate distinct traffic and compare Overview.** From each client send
   different logs (levels) and network requests (including failures). Compare
   Overview metric panels, severity distribution, HTTP status distribution,
   activity bars, recent errors and recent failed requests against generated
   counts. Confirm missing metadata shows `Not reported` (e.g., Expo SDK
   version, absent runtime/app fields).
5. **Rapid switching and stale responses.** Switch between devices quickly
   while requests are still pending/delayed. Confirm rows/counts never mix
   sessions, the old loading state disappears, and delayed responses do not
   overwrite the newly selected device's Overview.
6. **Open recent rows in the correct inspector.** Click a recent error row;
   confirm Logs opens the same session with that event's detail selected. Go
   back and click a recent failed request; confirm Network Requests opens the
   same session with that request detail selected. Repeat for a disconnected
   historical session (read-only).
7. **Rename/alias persistence.** In Devices & connection, **Rename** a device
   (try >64 chars/leading spaces/empty to clear). Confirm alias appears in the
   dialog/sidebar/Overview/Logs/Network session labels, restart desktop and
   confirm it persists; confirm raw identity/authorization does not change.
8. **Disconnect and reconnect one client.** Press **Disconnect** on one client;
   confirm the other client remains connected and unaffected. Verify the
   disconnected session remains readable in history. Reconnect the same client:
   confirm same identity/alias, new session ID, previous session still
   historical, and a truthful Reconnecting/connecting state during handshake.
   Use **Regenerate** pairing credential: old credential is rejected while
   existing connected clients stay connected until disconnected.
9. **Clear active context and details.** Select a disconnected device/alias,
   open **Connection details** and verify fields + `Not reported` fallbacks;
   press **Clear active context** and confirm shell returns to default newest
   device/demo context.
10. **Playground Instance A/B profiles.** Confirm profile buttons are disabled
    while connected, apply on next Connect, and yield distinct device names/IDs
    (`playground-instance-a` / `-b`) and separate sessions in ReactoCrown.
11. **10-client synthetic smoke.** Run
    `pnpm dev:clients -- --token <credential> --clients 10 --logs 2 --network 2 --hold-ms 30000`
    (or `--hold-ms 0` to exit). Confirm 10 connections, switching among them,
    isolated counts/logs/requests, disconnect one without affecting others, and
    observe status/memory/error handling. Check the server remains responsive.
12. **Demo and regression checks.** In browser preview or labeled demo
    workspace verify Overview demo metrics/charts/recent rows remain fictional
    and cannot be exported/cleared; verify Logs and Network Requests remain
    separate primary routes with existing pause/filter/inspector/export/clear
    behavior. Run automated checks above and compare visuals with the approved
    Figma frames once accessible.

## Performance and privacy

- **Overview bounds:** one SQLite worker command; no payload bodies; recent
  lists capped at 8 each; activity capped at 30 buckets (~800 bytes of counts);
  metrics computed via indexed session queries. Device history capped at 32
  records; aliases capped at 64 chars and list load capped at 128.
- **Frontend bounds:** Overview response is a small aggregate object; session
  query caches are removed on session/device switch; no full history in global
  Zustand. Charts are flat CSS bars (no canvas/chart dependency/animation
  loops).
- **Synthetic smoke observation:** 10 clients × 6 events (20 log events, 10
  network requests across 10 sessions) connected, acknowledged and exited with
  code 0; 20 log + 20 device events observed by the dev server. No release-mode
  memory/CPU benchmark was run (Sprint 13).
- **Privacy/security:** loopback-only bind unchanged; pairing credential in
  memory only, required in handshake, rate-limited; aliases are local display
  metadata only, sanitized/bounded and persisted in local SQLite; Overview
  reads sanitized stored metadata/previews only; exports remain sanitized JSON
  `0600` under app-data; demo fixture remains isolated; no telemetry/accounts/
  network exposure added. Redaction remains best-effort as documented.

## Known limitations and blockers

- **Figma visual acceptance blocked.** No Figma connection/exports in this
  environment; the Overview and device-management screens were implemented from
  the approved design brief and existing token/component system. Owner must
  compare with the approved frames/provide references and report visual issues.
- **Native Tauri test link/run and GUI not verified here.** GTK/WebKit shared
  libraries are missing; `cargo check`/workspace Clippy compile passed using
  temporary pkg-config stubs, but the native window and Tauri unit tests could
  not be linked/run. The manager alias/overview test is added and compile-checked
  only in this environment.
- **No Sprint 05 screenshots.** Chromium headless fails to launch due missing
  `libatk-1.0.so.0`/GTK shared libraries; no saved screenshots. Browser preview
  build was verified via Vite production build only.
- **Physical Android/Expo two-instance run not verified this sprint.**
  Playground typechecks and Android Metro export succeeds, and synthetic clients
  are verified against the real server, but no device install/live interaction
  was performed here. iOS/Windows/macOS remain untested.
- **Expo SDK version is always `Not reported` in Overview.** The v1 client
  metadata contract has no Expo SDK field; showing a value would fabricate
  metadata. React Native/runtime/device/OS fields display `Not reported` when
  absent.
- **Activity window anchoring:** the 30×1-minute chart is anchored to the
  session's latest captured activity (historical and live alike), not wall
  clock, so an idle live session does not slide empty buckets in until new
  activity arrives.
- **Connected devices metric** reflects the current loopback server connected
  count (server context), not a per-historical-session count.
- **Reconnect is a new session** (existing `resume: false` contract): live
  traffic before reconnect remains in the previous read-only session; the UI
  follows identity to the new live session and preserves local aliases. No
  cross-session event merging/resume exists by design.
- Later sprint scope remains: State/Storage/Queries/Navigation/Commands
  inspectors, full Sessions library/import/rename/delete, configurable Settings
  and any approved secure LAN mode, final benchmarks/packaging.

## Owner acceptance

**Pending.** Sprint 05 is submitted for owner testing and visual acceptance
(with Figma comparison requested because Figma access was unavailable here).
Do not start Sprint 06 until the owner explicitly accepts this sprint or
requests fixes.
