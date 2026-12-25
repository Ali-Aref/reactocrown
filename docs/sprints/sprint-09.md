# Sprint 09 — Expo Router / React Navigation inspector

**Date:** 2026-12-25  
**Status:** Completed for Sprint 09 functional scope on Linux (automated checks,
web bundle, Android Metro export and real TS `@reactocrown/navigation` ↔ Rust
loopback integration); Figma visual acceptance blocked by missing Figma
access/exports; native Tauri window/package run and physical Android runtime
execution (Expo Router and the real React Navigation fixture) not verified
here; owner acceptance pending  
**Plan:** `docs/plans/project-plan.md` (Sprint 09 only; no Sprint 10+ work started)

## Goal and status

Delivered the navigation inspection vertical slice:

- created independent `@reactocrown/navigation` with explicit integrations
  using only supported public APIs:
  - **Expo Router:** `createExpoRouterNavigationExtension` +
    `ExpoRouterNavigationBridge` using `useRootNavigationState()` and
    `usePathname()` from `expo-router@58.1.2`;
  - **React Navigation:** `createReactNavigationExtension` using a structural
    explicitly supplied ref's public `isReady()`, `getRootState()` and
    `addListener("state", cb)` APIs (`@react-navigation/native@7.5.5` fixture);
  - alternate explicit getter/subscribe sources and `report()` for hook-driven
    bridges. Missing navigator/route metadata is left absent rather than
    invented;
- normalized bounded nested route trees with stable hashed node IDs,
  active-path/current/previous markers, optional stack/tab indices, dynamic
  route paths only when reported, redacted parameters and honest truncation
  flags; deduplicated snapshots and observed-only navigation history
  (`initial`, `route_change`, observed `back`);
- added additive protocol v1 `navigation.integration`, `navigation.state` and
  `navigation.action` events with canonical schemas, shared valid/invalid
  fixtures and strict Rust/TS validators; no remote navigation action messages
  exist;
- added SQLite migration 7 (`navigation_integrations`, `navigation_states`,
  `navigation_nodes`, `navigation_history`) with second-pass redaction, node/
  param-byte/history caps, active-path-preserving pruning, idempotent history
  inserts, cascade retention and session isolation;
- added typed Tauri commands (`get_navigation_integration`,
  `get_navigation_state`, `list_navigation_history`) and coalesced live
  navigation count triggers;
- built the complete desktop **Navigation** inspector route (`#/navigation`)
  with separate Route tree and navigation-only Action history views, expandable
  nested hierarchy, current/previous/active/params/truncation badges, search
  with ancestor preservation, lazy load-older history, resizable right/bottom
  route detail inspector, provider notes, and honest demo/history/waiting/
  missing-capability/error/read-only states; no remote navigation controls;
- restructured the Expo playground onto **Expo Router** with nested root Stack,
  bottom Tabs, nested Tasks Stack and dynamic `/tasks/[id]` route (synthetic
  sensitive params, push/replace/setParams/back controls), preserved all earlier
  lab cards, and added a real **React Navigation fixture** screen (bottom tabs
  - native stack + explicit `createNavigationContainerRef()`) with a
    next-connect navigation source toggle and **Navigation lab · Sprint 09** card.

Automated verification on Linux: formatting, ESLint, strict TypeScript across
10 workspace packages, workspace Clippy all-targets with `-D warnings` (Tauri
crate compiled against temporary pkg-config stubs), 26 desktop UI test files /
136 tests, 14 SDK test files / 83 tests, TS + Rust protocol contract tests
(5 TS + 7 Rust), 72 Rust tests excluding the Tauri test binary (protocol 7,
core 20, storage 25, server 20), 7 real TS SDK ↔ Rust loopback integration
tests, production web build and Android Metro export (1,568 modules / 3.7 MB
Hermes bundle). Native Tauri window launch, its test-binary link, browser
screenshots and physical-device runtime execution were not possible in this
environment; see limitations and owner checklist.

## Figma references

**Figma access was unavailable in this session.** No Figma plugin/MCP
connection, file URL, frame node IDs or owner-provided PNG exports were
present. Per the execution contract, visual acceptance is explicitly
**blocked**; no claim of direct Figma frame fidelity is made.

Intended frames/names from `docs/plans/project-plan.md` Sprint 09 and
`docs/plans/figma-design.md` section 14, to be inspected by the owner:

- Navigation Inspector, route tree, stack/tabs hierarchy, current route,
  previous route, route parameters, navigation action history and contextual
  detail frames (node IDs unavailable).
- Shared component and edge-state variants from pages 01–02, 15–17
  (live/history/demo; empty, loading, missing integration/capability, error,
  truncated, read-only, unsupported metadata).

What was implemented without those references: approved design brief section 14
and the existing Figma-derived semantic tokens/shared components
(`PageHeader`, `Tabs`, `ResizableInspector`, `EmptyState`, `FieldList`,
`JsonView`, `Badge`, `Button`, `Input`, `CopyButton`, `DemoFixtureBadge`),
flat borders, restrained teal accents, mono metadata, compact rows. The
Navigation route uses Route tree and Action history tabs confined to this
feature, an expandable nested hierarchy, contextual resizable detail inspector
with redacted parameters, and honest missing-metadata/truncation/read-only
states. No gradients, glow, decorative grids, charts, unified timeline or new
visual language were introduced. Owner should compare the native window with
the approved Navigation frames and report visual deviations before acceptance.

## Implemented

### Protocol v1 additive navigation contract

- `schemas/v1/common.schema.json`: `navigationProvider`,
  `navigationNodeKind`, `navigationNavigatorType`, `navigationActionKind`,
  `navigationParamsValue`, `navigationIntegrationPayload`,
  `navigationNodePayload`, `navigationStatePayload`,
  `navigationActionPayload` and event variants `navigation.integration`,
  `navigation.state`, `navigation.action`.
- Shared fixtures:
  `client/valid/{batch-navigation-events,batch-navigation-dynamic}.json`,
  `client/invalid/{batch-navigation-bad-provider,batch-navigation-bad-node-kind,batch-navigation-missing-current,batch-navigation-duplicate-node,batch-navigation-bad-parent,batch-navigation-bad-params,batch-navigation-action-initial-with-from,batch-navigation-action-bad-kind,batch-navigation-navigator-missing-type,batch-navigation-screen-with-type}.json`.
- `packages/protocol` and `crates/protocol`: matching wire types/constants and
  strict validators for conditional navigator/screen fields, unique node IDs,
  parent existence and depth closure (depth ≤16), active screen current route,
  existing previous route, printable bounded names (128)/paths (512)/labels
  (256), param JSON bounds (32 items, 1024-char strings, depth 8), stack/tab
  indices ≤1000, action transition invariants, event/batch sizes and shared
  fixture round-trips. `docs/architecture/protocol.md` updated.

### Core SDK and `@reactocrown/navigation`

- `packages/core/src/navigation.ts`: shared sanitizers
  (`buildNavigationRedactor`, `resolveNavigationBounds`,
  `sanitizeNavigationIntegrationPayload`, `sanitizeNavigationNodePayload`,
  `sanitizeNavigationStatePayload`, `sanitizeNavigationActionPayload`,
  `sanitizeNavigationText`, `sanitizeNavigationPath`), redaction/truncation
  markers, active-path-preserving node cap, parent/depth/current validation and
  a 56 KiB snapshot safety guard (strips params first, then fails safely rather
  than sending an invalid event). Default sensitive keys now include
  `apiToken`/`api_token`/`apitoken`.
- `packages/core/src/{types,client,index}.ts`: publishable navigation events,
  event builders, size checks and redaction/caps in the normal queue path.
  Existing action/control paths unchanged; no navigation action types or remote
  commands were added.
- New `packages/navigation/` (`@reactocrown/navigation`, private, MIT):
  - package exports `.` (pure types/factories/normalizer) and
    `./expo-router` (`ExpoRouterNavigationBridge` component); optional peer
    ranges `expo-router >=58 <59`, `@react-navigation/native >=7 <8`,
    `react >=19 <20` (not imported by the core module; only structural refs).
  - `normalizeNavigationState(raw, options)` walks public React Navigation
    state trees pre-order into `navigator`/`screen` nodes with deterministic
    `n_<32 hex>` IDs, parent/depth, active path, current leaf, optional stack/tab
    indices when the navigator state type reports them, optional route path or
    Expo Router active pathname, redacted params and capabilities computed from
    observed state. Missing types normalize to `root`/`other` without indices;
    unnamed routes use `(unnamed route)`; missing params are omitted; active
    paths beyond depth 16 are rejected rather than fabricated; inactive deep
    branches are truncated with `routesTruncated`.
  - `createNavigationExtension(provider, config)`,
    `createExpoRouterNavigationExtension(config)`,
    `createReactNavigationExtension(config)` returning an extension handle with
    `report(observation?)`; validates names, bounds (nodes default 100/ceiling
    200; params default 2 KiB/ceiling 8 KiB), unique registration via core.
  - lifecycle: attaches ref state listener and/or custom subscription in
    `start`, caches observations while disconnected, publishes integration +
    snapshot + history on connect/reconnect sessions, suppresses unchanged
    snapshots/history via fingerprints, resets revision/dedupe per new server
    session, unsubscribes idempotently on teardown/stop and isolates listener/
    provider errors. Disabled SDK mode remains inert.
  - history derivation: `initial` first snapshot per session; `back` only when
    a common stack navigator's focused index decreases or the new current route
    is an ancestor of the prior active path; all other observed current route/
    path/param changes are `route_change`. No unobserved stack pop/push action
    is invented; replace/push both remain observed `route_change` entries.
  - unit tests `packages/navigation/test/navigation.test.ts` (7 tests):
    nested stack/tabs normalization, dynamic Expo Router pathname/params,
    redaction (keys, configured field, literal secret, query stripping),
    missing metadata/placeholder behavior, node/param/depth truncation,
    extension connect/dedupe/route_change/back transitions, reconnect snapshots
    without duplicate listeners/actions, inert-before-connect, config
    validation and idempotent teardown.

### Rust core, storage, server and Tauri integration

- `crates/core/src/lib.rs`: handles `navigation.integration`,
  `navigation.state`, `navigation.action` only when the session declared
  `Capability::Navigation`, counts/deduplicates, sanitizes with pairing-token
  literal secret, persists through storage and emits `CoreEvent::Navigation`;
  added core capability/redaction/persistence/denial test.
- New `crates/storage/src/navigation.rs` + migration 7 in `lib.rs`:
  - `navigation_integrations`, `navigation_states`, `navigation_nodes`
    (ordinal pre-order) and `navigation_history` with FK cascade to sessions;
    existing v1–v6 DBs upgrade in place.
  - `StorageConfig` adds `max_navigation_routes` default 200 (clamp 1–200),
    `max_navigation_history` default 200 (clamp 1–1000),
    `max_navigation_param_bytes` default 4 KiB (clamp 256–16384).
  - second-pass sanitization for names, paths, params and action labels/paths
    (sensitive keys, text secret patterns, caller secrets, string/container/
    byte bounds and explicit truncation markers); active-path preserving node
    pruning; newest state replaces that session's tree; idempotent
    `(session_id, event_id)` history inserts pruned oldest-first.
  - worker commands insert events, get integration summary, get latest state
    with ordered nodes, list history with bounded limit/offset; tests cover
    migration 7 tables, redaction/truncation, node/history caps, duplicate
    history ids, pagination, session isolation, unknown-session failures and
    reopen persistence.
- `crates/server/examples/dev_server.rs`: prints `NAVIGATION` for integration
  harness visibility.
- `apps/desktop/src-tauri/src/server_manager.rs` / `lib.rs`:
  - typed read-only commands `get_navigation_integration`,
    `get_navigation_state`, `list_navigation_history(session_id, limit?,
offset?)`; identifiers are session-validated; no SQL/raw path/navigation
    execution channel exists.
  - `LiveUpdate::Navigation { events }` coalesced count-only trigger from
    `CoreEvent::Navigation`; compile-checked Tauri crate.

### Desktop Navigation inspector and demo fixtures

- `apps/desktop/src/features/connection/connection-types.ts`/
  `connection-store.ts`: `LiveUpdate` navigation variant,
  `receivedNavigationEvents`/`liveNavigationRevision` counters (tested).
- `apps/desktop/src/features/navigation/`:
  - `navigation-types.ts`, `navigation-ipc.ts`, `navigation-format.ts`: typed
    DTOs matching Rust camelCase output, typed IPC wrappers, provider/action/
    navigator/route label formatting.
  - `NavigationPage.tsx`: session selector + Live/History/Demo badge, debounced
    session refetch on live revisions (250 ms), releaseSessionQueries on
    session/route switch/leave, loading/error/empty/missing-capability/waiting
    states, Refresh from local storage only, Route tree tab (search, Expand/
    Collapse disclosure controls, tree/treeitem semantics, current/previous/
    active/params/truncated badges, stack/tab indices only when captured,
    tree truncation warning, clear search empty state) and Action history tab
    (navigation-only explanatory note, kind/transition/timestamp/stack-depth,
    route selection, lazy **Load older history** 100→200 rows), resizable
    right/bottom `ResizableInspector`.
  - `NavigationDetail.tsx`: overview (mode, provider, current/previous,
    hierarchy/stack/tabs/params flags, captured counts/truncation, update time,
    provider-specific source notes, read-only/no-remote-navigation note); node
    detail with hierarchy breadcrumb, copy name/path/ID, current/active/previous
    badges, node/parent/depth/kind/navigator/index/child/capture metadata,
    redacted params JSON with copy/truncation/redaction notes, navigator-no-
    params explanation, and route-specific recent transitions.
  - `NavigationPage.test.tsx` (4 tests): fictional demo read-only
    hierarchy/params/history/collapse, live tree disclosure/search/lazy detail/
    lazy history load-older/truncation, missing capability/waiting/error retry,
    historical read-only capture with no remote navigation controls.
- `apps/desktop/src/features/demo/demo-navigation.ts`: isolated fictional Expo
  Router hierarchy, dynamic route params, previous route and navigation-only
  history, clearly labeled read-only.
- `apps/desktop/src/app/navigation.ts`, `features/shell/AppShell.tsx`:
  `/navigation` is now a complete primary route (removed from upcoming);
  `app.test.tsx` route integration test added.

### Playground Expo Router and real React Navigation fixture

- `apps/playground/package.json`: `main: "expo-router/entry"`, added
  `@reactocrown/navigation`, `expo-router@~58.1.2`,
  `react-native-safe-area-context@~5.11.1`, `react-native-screens@~4.31.0`,
  `expo-linking@~58.0.18`, `expo-constants@~58.0.16` (SDK 58 compatible via Expo
  install) and `@react-navigation/native@7.5.5`,
  `@react-navigation/native-stack@7.22.0`,
  `@react-navigation/bottom-tabs@7.24.0` for the real fixture. `app.json` adds
  the `expo-router` config plugin.
- Restructured entry: `app/_layout.tsx` (root Stack, `__DEV__` entry guard
  calling `markEntryGuarded()`, `PlaygroundNavigationProvider` and
  `ActiveNavigationBridge`), `app/(tabs)/_layout.tsx` (Setup/Tasks/RN fixture
  tabs), `app/(tabs)/index.tsx` (moved existing playground UI unchanged plus
  **Navigation lab · Sprint 09** source toggle/navigation buttons/identity rows
  and manual instructions), `app/(tabs)/tasks/_layout.tsx` (nested Stack),
  `app/(tabs)/tasks/index.tsx` and `app/(tabs)/tasks/[id].tsx` (dynamic route
  with synthetic token/password/customerEmail/note/filter params,
  push/replace/setParams/back controls), `app/(tabs)/fixture.tsx` (real React
  Navigation bottom tabs + native stack fixture with push params/go back and
  explicit ref).
- `apps/playground/src/navigation.tsx` + `theme.ts`: shared context creates a
  fresh Expo Router or React Navigation fixture extension per connect, config
  redaction (`customerEmail`, literal `synthetic-navigation-secret`), bounds,
  bridge conditional on active provider; navigation teardown runs before
  re-connect/unmount; previous labs preserved. Removed old `App.tsx`/`index.ts`.
- New `docs/architecture/navigation-inspector.md`; updated
  `docs/architecture/{protocol,desktop-shell}.md`, `README.md`, `docs/README.md`,
  `apps/desktop/README.md`. No excluded features added.

## Architecture and dependency decisions

| Layer       | Decision / change                                                                                                                                                                                                                              | Why / trade-off                                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package     | `@reactocrown/navigation` explicit factories; optional peer ranges `expo-router >=58 <59`, `@react-navigation/native >=7 <8`, `react >=19 <20`; pure structural ref API; subpath `./expo-router` only for the hook bridge                      | Keeps the package testable in Node without importing React Native modules while still using real public Expo Router hooks and React Navigation ref APIs; no private internals/global discovery. |
| Expo Router | `expo-router@~58.1.2` + safe-area-context/screens/linking/constants installed via `expo install` for SDK 58; `main: expo-router/entry`; root Stack → tabs → nested tasks Stack → `[id]`                                                        | Real nested layouts/routes required by the sprint; native deps require rebuilding the installed Android dev client once. Entry guard moved to root layout (`__DEV__`).                          |
| RN fixture  | `@react-navigation/native@7.5.5`, `native-stack@7.22.0`, `bottom-tabs@7.24.0` in playground only; explicit `createNavigationContainerRef()`                                                                                                    | Provides a real React Navigation fixture rather than only mocked shapes; not required by the SDK package itself. Physical runtime verification still requires a device/emulator.                |
| Identity    | Stable `n_<32 hex>` node IDs hashed from parent state node + route key (or index/name) or state path; no route names/params used as IDs                                                                                                        | Deterministic across resync/reconnect while bounded to protocol id characters; no platform identifiers.                                                                                         |
| Event model | Bounded `navigation.integration`/`navigation.state`/`navigation.action` events; snapshots replace current tree; history events append; no server control/navigation action messages                                                            | Read-only MVP; full nested state cannot be described as a flat list without parent/depth; additive events avoid inventing remote navigation.                                                    |
| Bounds      | Nodes default 100 (extension)/200 (storage/protocol ceiling), depth 16; params 32 items/1024 chars/depth 8, 2 KiB default/8 KiB ceiling, storage 4 KiB default/16 KiB ceiling; snapshot guard 56 KiB; history default 200/session clamp 1–1000 | Bounds memory, wire and SQLite growth while keeping useful nested hierarchy; explicit truncation flags/states never hide loss.                                                                  |
| Storage     | Migration 7 four tables with FK cascade; active-path-preserving node trim; newest state replaces session tree; idempotent history insert/prune; second redaction pass                                                                          | Keeps SQLite off async runtime, historical read-only behavior and per-session isolation; existing DBs migrate in place.                                                                         |
| IPC/UI      | Typed read-only Tauri commands + coalesced live count trigger; `/navigation` with Route tree/Action history tabs, lazy history paging, resizable detail, read-only/no-remote notes                                                             | Preserves separate inspector boundaries; no unified timeline; no generic SQL/shell/navigation execution; demo fixtures isolated/fictional.                                                      |

Explicit exclusions respected: no Storybook, Image Overlay, unified timeline,
Reactotron protocol/SDK/compatibility, Redux adapter, arbitrary extension
code/eval, request/mutation/cmd replay, remote navigation action execution,
cloud sync/accounts/telemetry, SecureStore reading or generic shell/SQL/file
channel.

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust 1.85+/Cargo;
native Linux build needs GTK/WebKit development packages; Android dev build
needs JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop            # native desktop app; embedded server auto-starts (9090)
pnpm dev:fixtures           # deterministic fixture API on 127.0.0.1:7070
pnpm dev:web                # browser preview with labeled demo fixtures only

# Sprint 09 adds Expo Router + React Navigation fixture native/JS deps, so
# rebuild the Android dev client once before later Metro launches:
pnpm playground:android
pnpm dev:playground
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
adb reverse tcp:7070 tcp:7070   # only needed for Query/Network labs

# Synthetic multi-device clients remain available:
pnpm dev:clients -- --token <pairing-credential> --clients 2
```

Checks and tests:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, 10-package TS typecheck, workspace Clippy
pnpm test:ui                     # Desktop Vitest UI suite (26 files / 136 tests)
pnpm test:sdk                    # SDK package tests (14 files / 83 tests)
pnpm test:contracts              # TS + Rust shared protocol fixtures
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests (7 tests)
cargo test --workspace --exclude reactocrown   # Rust crates (72 tests; see Tauri link note)
pnpm build:web
pnpm --filter @reactocrown/playground export:android
```

Environment note: Rust 1.100.1 via `PATH="$HOME/.cargo/bin:$PATH"`. GTK/WebKit
development/runtime libraries are absent, so workspace Clippy/Tauri compile
checks used temporary `/tmp/opencode/pkgconfig-stub` `.pc` files
(`PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`). No system packages, security
settings or privileged dependencies were changed beyond workspace dependencies
and the lockfile.

## Automated verification

Executed on 2026-12-25 (Linux; Rust via `PATH="$HOME/.cargo/bin:$PATH"`,
workspace Clippy/Tauri compile with `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`):

| Command                                                    | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                               | Pass — Prettier/rustfmt clean, ESLint clean with zero warnings, 10-package strict TS typecheck (protocol, core, react-native, zustand, mmkv, async-storage, react-query, navigation, desktop, playground), workspace Clippy all-targets `-D warnings` (Tauri crate compile-checked)                                                                                                                                                                                                                                    |
| `pnpm test:ui`                                             | Pass — 26 files / 136 tests (added NavigationPage 4 and app route 1 over Sprint 08's 131; all prior Logs/Network/Overview/State/Storage/Queries/Devices/Connection/Settings tests pass)                                                                                                                                                                                                                                                                                                                                |
| `pnpm test:sdk`                                            | Pass — 14 files / 83 tests (added navigation 7 over Sprint 08's 76). One intermediate run showed an existing `packages/react-query` coalescing timing flake (expected 1 update, saw 0); immediate rerun passed all 83 and is the recorded final result.                                                                                                                                                                                                                                                                |
| `pnpm test:contracts`                                      | Pass — 1 TS file / 5 tests + Rust protocol 7 tests, covering new navigation valid/invalid event fixtures                                                                                                                                                                                                                                                                                                                                                                                                               |
| `cargo test --workspace --exclude reactocrown`             | Pass — 72 tests: protocol 7 fixtures, core 20 (incl. navigation capability/redaction/persistence/denial), storage 25 (incl. migration 7, pruning, truncation, history dedupe/paging/isolation, reopen), server 20 (unchanged, all pass)                                                                                                                                                                                                                                                                                |
| `pnpm test:integration`                                    | Pass — 1 file / 7 tests (all prior log/network/state/storage/query/reconnect tests plus real `@reactocrown/navigation` extension handshake advertising `navigation`, initial snapshot and transition `NAVIGATION` batches over real loopback socket, no credential/secret leak in harness logs)                                                                                                                                                                                                                        |
| `pnpm build:web`                                           | Pass — Vite 7.3.8; JS 940.14 kB raw / 270.73 kB gzip; CSS 61.06 kB / 19.76 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                                                                                                                                                                                                                                                                                                                            |
| `pnpm --filter @reactocrown/playground export:android`     | Pass — Metro bundled 1,568 modules incl. Expo Router, `@reactocrown/navigation`, `@react-navigation/*`; Hermes `.hbc` 3.7 MB; 26 assets emitted including Expo Router assets                                                                                                                                                                                                                                                                                                                                           |
| `cargo check -p reactocrown --all-targets` / Clippy (stub) | Pass — Tauri crate + navigation commands/live bridge compile/type-check with generated capabilities/config                                                                                                                                                                                                                                                                                                                                                                                                             |
| `cargo test -p reactocrown` / `pnpm test`                  | Blocked at Tauri test binary link — `rust-lld` cannot find GTK/WebKit shared libraries (`gdk_x11_3_0`, `webkit2gtk-4_1`, `libsoup_3_0`, `javascriptcoregtk-4_1`, `gtkx_3_0`, `atk`, `gdk_3_0`, `pango`, `gdk_pixbuf_2_0`, `gio_2_0`, `gobject_2_0`, `cairo`/`cairo-gobject`, `glib_2_0`). Tauri unit tests could not be linked/executed here; crate compile/clippy checks pass. `pnpm test` as a single command was not run to completion because of this environment link blocker; layers were run individually above |
| Browser preview screenshots / physical Android run         | Not run — environment lacks GTK shared libraries for headless Chromium and has no connected Android device/emulator; no Sprint 09 screenshots or native-window/Expo Router/RN fixture runtime verification captured                                                                                                                                                                                                                                                                                                    |

## Manual acceptance checklist

Use only synthetic data. Start from repository root after `pnpm install`.

1. **Rebuild/launch desktop, fixture API and Expo Router playground.** Run
   `pnpm dev:desktop`, `pnpm dev:fixtures` and once
   `pnpm playground:android` (Sprint 09 added Expo Router, safe-area-context,
   screens, linking, constants and React Navigation fixture packages), then
   `pnpm dev:playground`; forward `8081`, `9090` and `7070` over USB/emulator.
   Open the playground: confirm bottom tabs **Setup / Tasks / RN fixture**.
   On **Setup** keep **Navigation source (next connect)** at **EXPO ROUTER**
   and **Enable test query cache actions** off unless testing Queries; paste
   the pairing credential and press **Connect**. Verify the handshake
   advertises `navigation` and the **Navigation lab · Sprint 09** card is
   visible.
2. **Exercise nested Expo Router hierarchy, tabs, dynamic routes and stack.**
   In the playground open **Tasks** → **Open task /tasks/demo-42** (or
   **Push task detail** from Setup), then press **Push another task route**,
   **Toggle filter param**, **Replace with other task id**, switch between
   Setup/Tasks/RN fixture tabs and use the stack header back or **Go back**.
   In ReactoCrown open **Navigation**: verify the Route tree shows Root Stack →
   `(tabs)` → Tabs → Tasks → nested Stack → `index` / `task/[id]`, Current and
   Previous badges move with real transitions, stack/tab badges appear only
   where reported, rows expand/collapse via chevrons, search (e.g. `task`) keeps
   the matching route and its ancestors, and the tree truncation notice appears
   only when bounds are exceeded (lower the extension `maxNodes` to test).
3. **Inspect hierarchy, metadata, redacted params and provider notes.** Select
   `task/[id]`; verify the detail inspector shows its hierarchy breadcrumb,
   node ID, parent, depth, path `/tasks/42` (query/hash stripped), stack index,
   capture time, `Parameters` JSON with `id`/`filter` visible and `token`,
   `password`, `customerEmail`, `synthetic-navigation-secret` shown only as
   `[redacted]`, copy controls, and route-specific recent transitions. Select
   a navigator such as Tabs/Stack to verify the “Navigator node” no-params
   explanation. Confirm the overview shows provider `Expo Router`, current/
   previous routes, hierarchy/stack/tabs/params availability, captured counts,
   provider-specific hook note and the read-only/no-remote-navigation note.
   Switch inspector right/bottom, resize, close/reopen; verify keyboard focus
   and selection. Compare visible tree/metadata against the real playground
   routes and report any hierarchy mismatch.
4. **Verify navigation-specific action history and back/reload behavior.** Open
   the **Action history** tab: confirm Initial / Route change / Back badges,
   from→to labels/paths, timestamps, stack depth, and the explanatory note
   that this is navigation-only and not a cross-feature view. Press
   **Inspect route** on a history row and confirm it selects that node in the
   Route tree (or says route not in current tree). Use back navigation in the
   app and verify no duplicate history entries appear and no stack action is
   invented when state lacks it. Reload/reconnect the app (new session) and
   verify the new session captures a fresh initial snapshot; inspect a
   historical session and confirm it is read-only with no remote controls.
   Generate more than 100 captured transitions (or seed via test) and verify
   **Load older history** requests the next bounded page up to 200.
5. **Verify the real React Navigation fixture.** Disconnect, set **Navigation
   source (next connect)** to **RN FIXTURE**, reconnect, and open the **RN
   fixture** tab. Press **Push fixture detail (params)**, inspect the fixture
   detail, press **Go back (stack pop)**, and switch fixture bottom tabs
   **Stack/Profile**. In ReactoCrown Navigation confirm provider
   `React Navigation`, real nested Stack inside Tabs hierarchy, stack/tab
   indices, redacted params (`token`/`password`/`customerEmail`/`note` →
   `[redacted]`), and Initial/Route change/Back history. If you cannot run a
   device build here, record React Navigation runtime verification as pending
   rather than accepted from compile/export alone.
6. **Missing/error/demo/history states and isolation.** Open an older session
   without the `navigation` capability or connect an app without
   `@reactocrown/navigation`: confirm the “Navigation integration not enabled”
   state and disabled Refresh. With capability but no metadata captured yet,
   confirm “Waiting for navigation integration”. Force a local storage error
   and verify visible error plus Retry. Open the fictional **Demo fixture**:
   confirm Demo badge, read-only state, no remote navigation buttons and
   redacted demo params/history. Run two clients/devices
   (`pnpm dev:clients` or Instance A/B) and switch sessions rapidly: verify
   route trees, selections and history never mix, and session caches release
   on switch. Compare all Navigation states with approved Figma section 14
   frames once available and report visual deviations.
7. **Regression and native/device checks.** Re-run representative Logs,
   Network Requests, Queries, State and Storage flows and confirm separate
   primary routes remain (no unified timeline), existing exports/preferences/
   themes unchanged, and no Reactotron/Storybook content appears. On a rebuilt
   Android dev build verify Expo Router routes, dynamic params and RN fixture
   execute normally and ReactoCrown stays inert in a release build.

## Performance and privacy

- **SDK/wire bounds:** navigation snapshots default ≤100 nodes (ceiling 200),
  depth ≤16, params ≤32 items/1024-char strings/depth 8 and default 2 KiB
  (ceiling 8 KiB), names ≤128, paths ≤512, labels ≤256, action stack depth ≤64;
  event/batch/frame limits remain 64 KiB/192 KiB/256 KiB; snapshot safety guard
  56 KiB strips params then rejects oversized snapshots rather than sending
  invalid events. Unchanged states suppressed by fingerprint; same state
  re-normalization yields stable IDs; no full React Navigation state or
  unrelated app objects are serialized; only explicit ref/hook state is read.
  Transitions are observed only from bounded current-route changes; no extra
  navigation wrapper/interceptor is installed.
- **Storage bounds:** migration 7 caps route nodes default 200/session (1–200),
  history default 200/session (1–1000), param bytes default 4 KiB
  (256 B–16 KiB); newest snapshot replaces nodes; oldest history pruned;
  worker thread keeps SQLite off async runtime; retention/session deletion
  cascades navigation rows.
- **Frontend bounds:** route tree renders bounded nodes; history is fetched in
  100-row pages up to 200 via TanStack Query with `placeholderData:
keepPreviousData`; detail is selected from bounded state (no payload history
  in Zustand); live count triggers coalesce and debounce refresh by 250 ms;
  search debounces 250 ms; caches released on session/route leave.
- **Measurements this sprint:** no release benchmark claimed (Sprint 13 scope).
  Observed: 72 Rust crate tests pass, 83 SDK tests, 136 UI tests, 7 integration
  tests; Android Metro export 1,568 modules / 3.7 MB `.hbc` (vs Sprint 08 769
  modules / 2.1 MB due to Expo Router + React Navigation fixture + navigation
  inspector); web bundle 940.14 kB raw / 270.73 kB gzip vs Sprint 08 906.25 kB
  raw / 262.58 kB gzip (+~34 kB raw JS for Navigation UI and SDK sanitizers;
  existing chunk-size warning remains). No memory/CPU/FPS numbers are
  fabricated.
- **Privacy/security:** loopback-only bind unchanged; no LAN/TLS changes; no
  new Tauri capabilities/permissions; navigation events require `navigation`
  capability; only explicitly attached refs/custom sources or the Expo Router
  bridge are subscribed; default sensitive keys/configured fields/secrets and
  pairing credential are redacted in SDK before queueing and again in Rust
  storage (names/paths/labels/params); active path preserved under truncation;
  navigation events are bounded and never carry action code or remote control
  messages; historical/demo sessions are read-only and Refresh only re-reads
  local storage; no raw SQL/Filesystem/shell/generic evaluation or remote
  navigation channel; demo fixtures fictional/isolated; no telemetry/accounts.

## Known limitations and blockers

- **Figma visual acceptance blocked.** No Figma connection/frames in this
  environment; Navigation UI implemented from approved design brief section 14
  and existing design-system tokens/components. Owner comparison/frames
  required; visual deviations are not claimed fixed.
- **Native Tauri test link/run and GUI not verified here.** GTK/WebKit shared
  libraries are missing; workspace Clippy/`cargo check --all-targets` compiled
  the Tauri crate and navigation commands against temporary pkg-config stubs,
  but Tauri unit tests could not be linked/run and the native window/IPC
  round-trips were not manually exercised. `pnpm test`/`cargo test --workspace`
  fail at that link step in this environment; equivalent crate suites
  excluding `reactocrown` pass.
- **No Sprint 09 screenshots.** Headless Chromium remains blocked by missing
  GTK libraries; browser preview build verified via `pnpm build:web`.
- **Physical Android/Expo Router/React Navigation runtime workflow not run
  here.** The playground typechecks, Android Metro export succeeds (1,568
  modules) and real TS SDK `@reactocrown/navigation` ↔ Rust loopback
  integration passes, but no physical device/emulator install or native runtime
  execution was performed for the Expo Router routes, the React Navigation
  fixture, or the hook bridge. Sprint 09 adds new native dependencies
  (`expo-router`, safe-area-context, screens, linking, constants), so the
  installed dev client must be rebuilt once. iOS/Windows/macOS remain untested.
- **React Navigation completion requires owner runtime verification with its
  real fixture.** The real `@react-navigation/native` + native-stack +
  bottom-tabs fixture exists in `apps/playground/app/(tabs)/fixture.tsx`,
  typechecks and bundles, and the extension is unit-tested with real state
  shapes through a structural ref; it was not executed on a device here. Per
  the sprint exit gate, treat React Navigation as implemented and
  compile/export-verified, with runtime completion pending the owner's step 5.
  Expo Router full runtime verification similarly requires the owner's steps
  1–4; automated verification covers normalization, lifecycle tests and real
  socket transport with an injected ref state, not the rendered native app.
- **Expo Router metadata coverage:** active leaf pathname is attached from
  `usePathname()` (query/hash stripped); inactive routes receive a path only if
  the root navigation state supplies `route.path`. Navigator types/stack/tab
  indices are mapped only when `state.type`/indices are present; missing
  metadata is shown as not reported. Only the public
  `useRootNavigationState()`/`usePathname()` hooks and active path are
  inspected; no private routing tables, layouts' file paths or deep-link
  configuration are read.
- **React Navigation metadata coverage:** only an explicitly supplied ref
  (`getRootState`, `isReady`, `addListener("state")`) is read; no static API,
  global container discovery or navigation interception. Navigator type is
  inferred from public `state.type`; absent metadata is not fabricated.
- **History semantics are observational:** only `initial`, `route_change`
  (including params/path/replace changes) and observed `back` (focused stack
  index decrease or ancestor return) are classified. Original React Navigation
  action types such as NAVIGATE/PUSH/REPLACE/POP are not read or invented, no
  remote navigation action exists, and history is capped at default 200 rows
  per session with lazy UI pages of 100 up to 200; older entries are pruned by
  storage bounds.
- **Parameter/path redaction is best-effort:** sensitive parameter keys,
  configured fields/secrets, literal pairing credential and common text secret
  patterns are masked in SDK and storage; a sensitive free-form value embedded
  in an unrecognized field or dynamic path segment can remain unless matched by
  patterns/configured secrets. Redaction cannot guarantee detection of every
  secret format.
- **Deep/wide state bounds:** active paths deeper than 16 are rejected safely
  (no fabricated state); inactive branches/wide nodes beyond caps are dropped
  and marked `routesTruncated`; snapshots that still exceed event bounds are
  rejected rather than partially sent.
- Later sprint scope remains: Custom Commands inspector (10), full Sessions
  library/import/rename/search/retention (11), configurable
  Settings/capture/privacy/secure connections (12), final release benchmarks/
  packaging (13).

## Owner acceptance

**Pending.** Sprint 09 is submitted for owner functional and visual acceptance.
Use the numbered checklist above, rebuild the Android development client with
`pnpm playground:android`, verify the Expo Router workflow and the real React
Navigation fixture on a device/emulator, compare the Navigation inspector and
dialogs with the approved Figma Navigation frames, and report any visual or
behavioral defects before moving to Sprint 10. Do not start Sprint 10 until the
owner explicitly accepts this sprint or requests fixes.
