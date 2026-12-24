# Sprint 06 — Zustand State inspector and first-party extension lifecycle

**Date:** 2026-12-24
**Status:** Completed for Sprint 06 functional scope on Linux (automated checks,
web bundle, Android Metro export and real TS SDK ↔ Rust state integration);
Figma visual acceptance blocked by missing Figma access/exports; native Tauri
window/package run and physical Android execution not verified here; owner
acceptance pending
**Plan:** `docs/plans/project-plan.md` (Sprint 06 only; no Sprint 07+ work started)

## Goal and status

Delivered the complete first-party Zustand state inspection vertical slice:

- finalized the typed extension lifecycle in `@reactocrown/core` (registration,
  capability/action allowlists, start/stop/teardown, reconnect hook, event
  publication with pre-queue sanitization and server action dispatch);
- created independent `@reactocrown/zustand` (peer dependency
  `zustand >=4.5 <6`; workspace tests use 5.1.1) supporting named stores,
  redacted bounded snapshots, coalesced path diffs with previous values,
  replacement-snapshot fallback, revisions, resync and explicitly enabled
  allowlisted primitive edits;
- added additive protocol v1 state events (`state.snapshot`, `state.update`)
  and correlated control messages (`control.state_edit`,
  `control.state_edit_result`, `control.state_resync`) with canonical schemas,
  shared fixtures and Rust/TypeScript validators;
- added SQLite migration 4 (`state_stores`, `state_changes`) with bounded
  current snapshots/history, second-pass redaction, revision-gap detection,
  resync recovery and retention cascade;
- added Rust server action routing (bounded outbound queue, 32 pending actions,
  5-second timeout, no automatic retry, pending cleanup on disconnect);
- added typed Tauri commands (`list_state_stores`, `get_state_store_detail`,
  `request_state_resync`, `edit_state`) and a count-only live state trigger;
- built the complete desktop **State** inspector route (store list/search,
  lazy typed tree, property search, expand/collapse, changed highlight,
  previous/current diffs, copy state/path/value, resizable detail inspector,
  automatic resync, confirmation edit dialog, demo/history/unsupported/error
  states);
- extended the Expo playground with two real Zustand stores (Cart read-only,
  Profile explicitly allowlisting `profile.displayName`), synthetic sensitive
  fields and State lab controls; updated docs.

Verified automatically on Linux: formatting, ESLint, strict TypeScript across
6 workspace packages, Clippy across the workspace all-targets with `-D
warnings` (Tauri crate compiled against temporary pkg-config stubs), 114
desktop UI tests, 59 SDK package tests, 12 protocol contract tests (5 TS + 7
Rust), 62 Rust crate tests excluding the Tauri test binary (protocol 7, core
17, storage 20, server 18), 4 real TS SDK ↔ Rust loopback integration tests,
web production build and Android Metro export. Native Tauri test binary
linking/window launch, browser screenshots and physical-device execution were
not possible in this environment; see limitations and owner checklist.

## Figma references

**Figma access was unavailable in this session.** No Figma plugin/MCP
connection, file URL, frame node IDs or owner-provided PNG exports were
present. Per the execution contract, visual acceptance is explicitly
**blocked**; no claim of direct Figma frame fidelity is made.

Intended frames/names from `docs/plans/project-plan.md` Sprint 06 and
`docs/plans/figma-design.md` sections 10–11, 18–21, 23, to be inspected by the
owner:

- State Inspector, store selector/list panel, expandable state tree, detail/diff
  panel, changed-value highlight, unsupported state, edit confirmation and
  light-mode equivalents (page 08 State Inspector; node IDs unavailable).
- Relevant shared component variants from pages 01–02 and edge states from page
  15 (no connected app, connected with no stores, no search results, redacted/
  truncated values, historical read-only, storage error).

What was implemented without those references: the approved design brief
section 11 and the existing Figma-derived semantic tokens/shared components
(`PageHeader`, `ResizableInspector`, `EmptyState`, `FieldList`, `JsonView`,
`Badge`, `Button`, `Dialog`, `Input`, `Select`, `CopyButton`, `DemoFixtureBadge`),
flat borders, restrained teal accent, overflow-based truncation and compact
rows. No gradients, glow, grids, decorative charts, oversized cards or new
visual language were introduced. Owner should compare the native window with
the approved State frames and report visual deviations before acceptance.

## Implemented

### Protocol v1 additive state contract

- `schemas/v1/common.schema.json`: `stateJsonValue`, `statePath`,
  `stateChange`, `stateSnapshotPayload`, `stateUpdatePayload`,
  `stateEditPayload`, `stateResyncPayload`, `stateEditResultPayload` and event
  entries for `state.snapshot`/`state.update`.
- `schemas/v1/client-message.schema.json`: `control.state_edit_result` variant.
- `schemas/v1/server-message.schema.json`: `control.state_edit` and
  `control.state_resync` variants.
- New shared fixtures:
  `client/valid/{batch-state-snapshot,batch-state-update,state-edit-result}.json`,
  `client/invalid/{batch-state-edit-in-snapshot,batch-state-update-delete-value,state-edit-result-error-with-ok}.json`,
  `server/valid/{state-edit,state-resync}.json`,
  `server/invalid/{state-edit-object-value,state-resync-bad-store}.json`.
- `crates/protocol` and `packages/protocol`: matching wire types and strict
  validators for store IDs, names, safe-integer revisions (1–9,007,199,254,740,991),
  state JSON depth/string/container limits, escaped paths, change
  set/delete rules, primitive edit values (string ≤1024), result ok/error
  invariants and resync payloads. State events remain ≤64 KiB.
- `docs/architecture/protocol.md` updated.

### Core SDK extension lifecycle and state publication

- `packages/core/src/types.ts`: typed `ExtensionActionType` (`state.edit`,
  `state.resync`), payload/outcome types, `handleAction`, `onConnect`,
  `PublishableEvent` state variants.
- `packages/core/src/client.ts`:
  - `use()` validates unique name, known unique capabilities and action
    allowlists, requires `handleAction` for declared actions, rejects duplicate
    action ownership across active extensions.
  - Start teardown is isolated/idempotent, late async start teardown still runs
    after stop, errors during start remove the registration, and an old
    unregister cannot remove a later same-name registration.
  - `onConnect` runs on welcome and when registered while already connected.
  - `publish()` sanitizes/bounds state snapshots and updates (redaction,
    string/container/depth limits, size checks) before queueing; invalid payloads
    return `null`.
  - Server `control.state_edit`/`control.state_resync` route only to a
    registered allowlisted handler; failures produce bounded redacted results;
    missing handlers return an unsupported error; unknown actions cannot be
    registered. State update batches flush before the correlated edit result.
  - Disabled mode (`enabled: false` or `__DEV__ === false`) starts no
    extensions, handles no actions and opens no socket/timers/queue.
- `packages/core/src/index.ts`: exports new types/constants.

### `@reactocrown/zustand`

- New workspace package `packages/zustand/` (`@reactocrown/zustand`, private,
  MIT): peer dependency `zustand >=4.5 <6`; dependencies `@reactocrown/core` and
  `@reactocrown/protocol`; workspace dev/playground `zustand` 5.1.1 (lockfile
  updated).
- `src/paths.ts`: escaped dot-path format/parse, exact/`*` allowlist and
  sensitive-path matching, immutable value reads/updates preserving sibling
  functions/references, sensitive-path masking, bounded nested diff
  computation (`set`/`delete`, previous/current, array-length fallback,
  null on bounds/root changes).
- `src/index.ts`: `createZustandStateExtension(config)` and
  `ZustandStoreLike`; registers named stores with public
  `getState`/`subscribe`/`setState`, publishes initial/connect/resync
  snapshots, masks configured sensitive paths plus core redaction, coalesces
  rapid synchronous updates via microtask into one revision diff, falls back
  to replacement snapshots when change/byte/truncation limits are exceeded,
  handles revisions and expected-revision conflicts, rejects disabled/
  disallowed/sensitive/typed-invalid/validator-failing edits, applies allowed
  primitive edits immutably via `setState(nextState, true)`, and unsubscribes
  all stores on teardown.
- `packages/zustand/test/paths.test.ts` and `zustand.test.ts` cover path
  escaping/matching, masking, diffs/bounds, raw immutable updates, real
  Zustand `create()` stores, redacted snapshots, capability advertisement,
  coalescing, nested diffs, resync, replacement fallback, successful edit
  ordering/result, all rejection cases and teardown/action removal.

### Rust core, server, storage and Tauri integration

- `crates/core/src/lib.rs`: state events validated against the session's
  `state` capability, de-duplicated, counted, sanitized (including pairing
  credential literal), persisted and emitted as `CoreEvent::State`.
  Added `is_session_connected` and `session_has_capability`.
- `crates/storage/src/state.rs` + `lib.rs`: migration 4 `state_stores` and
  `state_changes` (cascade with sessions), snapshot/update/detail/list
  worker commands, second-pass redaction of sensitive keys/paths/literal
  secrets, bounded snapshots (48 KiB), values (8 KiB), stores/session (64),
  bounded history (default 200/store, latest 100 returned), duplicate/stale
  revision ignore, gap detection/resync flag, snapshot recovery, truncation
  marker, and retention cascade. `StorageConfig` normalized new fields.
- `crates/server/src/lib.rs`: per-connection bounded outbound channel (32) and
  pending state action registry (32 global); `ServerControl::request_state_edit`
  correlates `requestId` to a oneshot with timeout and no retry;
  `request_state_resync` sends a trigger; pending waiters fail on disconnect;
  socket loop handles `control.state_edit_result` and drains outbound messages.
- `apps/desktop/src-tauri/src/server_manager.rs` / `lib.rs`: `list_state_stores`,
  `get_state_store_detail`, `request_state_resync`, `edit_state` with
  identifier/path/primitive validation, connected-session + capability checks,
  storage flush after successful edits, and `LiveUpdate::State { events }`
  coalesced count trigger (no state payloads in channel). New compile-checked
  manager state/validation test.
- `crates/server/examples/dev_server.rs` prints `STATE` on state capture for
  integration harness visibility.

### Desktop State inspector and demo fixtures

- `apps/desktop/src/features/connection/connection-types.ts` /
  `connection-store.ts`: `LiveUpdate` `state` variant, `receivedStateEvents`
  and `liveStateRevision`.
- `apps/desktop/src/features/state/`:
  - `state-types.ts`, `state-ipc.ts`: typed DTOs and invoke adapters.
  - `state-path.ts`: shared escaped path parser/formatter, allowlist matching,
    value lookup, typed edit input parser (strict string/number/boolean),
    search visibility, recent path sets and latest diff lookup.
  - `StateTree.tsx`: lazy expandable typed tree with property search,
    expand/collapse all, syntax tokens, recent-change highlight, editable-path
    marker, sensitive/masked display, selection and accessible controls.
  - `StateDetail.tsx`: selected path/type/badges, copy path/value, current and
    previous/current diff views, last-modification metadata, read-only reasons
    and confirmation edit dialog with type-aware input, validation errors and
    explicit **Confirm edit** action.
  - `StatePage.tsx`: session selector, Live/History/Demo badges, Refresh/Resync,
    searchable store list with size/update count/last update/revision/mode,
    main tree/snapshot header with Copy state, resizable/dockable detail
    inspector, automatic one-shot resync on revision gaps, confirmed edit
    flow/toasts, storage/resync error banners, demo/empty/unsupported/loading/
    error/historical states, device/session reset and session query cache
    release.
- `apps/desktop/src/features/demo/demo-state.ts`: isolated fictional demo
  stores and change/diff history, clearly labeled `Demo fixture`, read-only.
- `app/navigation.ts` / `features/shell/AppShell.tsx`: State is a complete
  primary route (removed Sprint 06 upcoming placeholder).
- Tests: `state-path.test.ts` (5), `StatePage.test.tsx` (6) covering demo
  tree/search/diffs/read-only, live allowlisted edit confirmation and refresh,
  local invalid input + adapter rejection, historical read-only refresh,
  unsupported capability, automatic gap resync, storage error/retry and manual
  resync failure; `app.test.tsx` route integration test.

### Playground and docs

- `apps/playground/src/stores.ts`: real `create()` Zustand Cart Store
  (read-only, nested item/checkout state, fake password/session secret, action
  functions) and Profile Store (edits enabled only for `profile.displayName`
  with blank/`blocked-by-validator` rejection, fake `apiToken`, nested
  profile/preferences/flags).
- `apps/playground/App.tsx`: registers the state extension before connect,
  tears it down on replacement/unmount, adds **State lab · Sprint 06** buttons
  (nested item, cycle step, 25-update burst, rotate fake secrets, profile name,
  toggle flag) and updates device identity/instructions; dependency added to
  playground `package.json`.
- New `docs/architecture/state-inspector.md`; updated
  `docs/architecture/{desktop-shell,protocol}.md`, `README.md`,
  `docs/README.md`, `apps/desktop/README.md`. No excluded features added.

## Architecture and dependency decisions

| Layer           | Decision / change                                                                                                                                              | Why / trade-off                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Protocol        | Additive v1 events/control messages with shared schema/fixture/validator coverage                                                                              | Keeps v1 compatibility while making state inspection and edits explicit, bounded and bidirectional; unknown fields still reject loudly.         |
| Extensions      | Typed allowlisted actions (`state.edit`, `state.resync`), isolated lifecycle, unique action ownership                                                          | Finalizes first-party extension contract without dynamic code loading, marketplace or generic execution channels.                               |
| Zustand adapter | Separate package, peer `zustand >=4.5 <6`, structural public store API, diff + replacement snapshot fallback                                                   | No required native module or Zustand runtime dependency in core; bounded wire/storage volume even for rapidly changing or deeply nested stores. |
| Redaction       | SDK key/path/literal-secret masking before queue plus Rust second-pass key/path/secret redaction                                                               | Defense in depth for e.g. `apiToken`/`sessionSecret`; still documented best-effort, not a universal secret detector.                            |
| Storage         | New migration 4 tables + dedicated worker commands, cascade deletion, bounded history pruning                                                                  | Keeps SQLite off async runtime, preserves v1–v3 upgrade path, controls disk growth, session isolation and historical read-only behavior.        |
| Revision/resync | Monotonic revisions; stale ignored; gaps flagged without applying; snapshots reset; UI auto-resync once per `(session, store, revision)`                       | Never silently corrupt current state after missed updates; avoids resync storms while keeping recovery automatic.                               |
| Edits           | Live-session + capability + adapter allowlist + sensitive/type/revision/custom validation + UI confirmation; 5 s timeout, no auto-retry, primitive values only | Prevents accidental mutation, arbitrary property injection or replay; immutable raw state update preserves sibling functions/references.        |
| Live channel    | `LiveUpdate::State { events }` count trigger only; UI refetches bounded metadata from SQLite                                                                   | Avoids pushing full state snapshots into global frontend state/channel; bounded caches and coalesced updates.                                   |
| Demo data       | Isolated `features/demo/demo-state.ts` with read-only fictional stores/change history                                                                          | Clearly labeled, cannot be edited/exported, allows browser preview visual inspection without substituting fixtures for live SDK behavior.       |

Explicit exclusions respected: no Reactotron protocol/SDK/compatibility,
Redux adapter, Storybook, Image Overlay, unified timeline, replay, AI/MCP,
marketplace or dynamic extension code; Logs and Network Requests remain
separate primary routes.

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust 1.85+/Cargo;
native Linux build needs GTK/WebKit development packages; Android dev build
needs JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop          # native desktop app; embedded server auto-starts (9090)
pnpm dev:fixtures         # optional deterministic fixture API on 127.0.0.1:7070
pnpm dev:web              # browser preview with labeled demo fixtures only

# Existing Android dev client:
pnpm dev:playground       # Metro on 8081
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
adb reverse tcp:7070 tcp:7070

# Synthetic multi-device clients remain available:
pnpm dev:clients -- --token <pairing-credential> --clients 2
```

Checks and tests:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, 6-package TS typecheck, workspace Clippy
pnpm test:ui                     # Desktop Vitest UI suite (23 files / 114 tests)
pnpm test:sdk                    # SDK package tests incl. @reactocrown/zustand (9 files / 59 tests)
pnpm test:contracts              # TS + Rust shared protocol fixtures
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests (4 tests)
cargo test --workspace --exclude reactocrown   # Rust crates (62 tests; see Tauri link note)
pnpm build:web
pnpm --filter @reactocrown/playground export:android
```

Environment note: this sandbox started without Rust in `PATH`; Rust 1.100.1
was available via rustup at `$HOME/.cargo/bin`. GTK/WebKit development/runtime
libraries are absent, so workspace Tauri compile/Clippy checks used temporary
`/tmp/opencode/pkgconfig-stub` `.pc` files (`PKG_CONFIG_PATH=...`). No system
packages, security settings or repository dependency versions were changed
beyond the workspace `zustand`/`@reactocrown/zustand` entries in the lockfile.

## Automated verification

Executed on 2026-12-24 (Linux; Rust via `PATH="$HOME/.cargo/bin:$PATH"`,
workspace Clippy/Tauri compile with `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`):

| Command                                                      | Outcome                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                                 | Pass — Prettier/rustfmt clean, ESLint clean, 6-package strict TS typecheck (protocol, core, react-native, zustand, desktop, playground), workspace Clippy all-targets `-D warnings` (Tauri crate compiled without link)                                                                                                                                                                |
| `pnpm test:ui`                                               | Pass — 23 files / 114 tests (added state-path 5, StatePage 6, app route 1; all prior Logs/Network/Overview/Devices/Connection/Settings tests pass)                                                                                                                                                                                                                                     |
| `pnpm test:sdk`                                              | Pass — 9 files / 59 tests (added zustand path 6 + extension 6, core extension lifecycle/state publication 6; all prior SDK tests pass)                                                                                                                                                                                                                                                 |
| `pnpm test:contracts`                                        | Pass — 1 TS file / 5 tests + Rust protocol 7 tests, including all new valid/invalid state fixtures                                                                                                                                                                                                                                                                                     |
| `cargo test --workspace --exclude reactocrown`               | Pass — 62 tests: protocol 7, core 17 (incl. state capability/redaction persistence), storage 20 (incl. state snapshot/diff/history/redaction/gap/resync/bounds/reopen/retention/cascade), server 18 (incl. state edit/resync correlation/timeout/not-connected)                                                                                                                        |
| `pnpm test:integration`                                      | Pass — 1 file / 4 tests (live log/rejection, network lifecycle, added real Zustand-style state snapshot/update over real Rust loopback socket with redaction, reconnect)                                                                                                                                                                                                               |
| `pnpm build:web`                                             | Pass — Vite 7.3.8; JS 809.66 kB raw / 241.10 kB gzip; CSS 57.81 kB / 19.26 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                                                                                                                                                                                            |
| `pnpm --filter @reactocrown/playground export:android`       | Pass — Metro bundled 671 modules (1.8 MB Hermes `.hbc`) including Zustand stores/extension                                                                                                                                                                                                                                                                                             |
| `cargo check -p reactocrown --all-targets` (stub pkg-config) | Pass — Tauri crate + new manager state test compile/type-check including generated capabilities/config                                                                                                                                                                                                                                                                                 |
| `cargo test --workspace` / `pnpm rust:test`                  | Blocked at Tauri test binary link — `rust-lld` cannot find `gdk_x11_3_0`, `webkit2gtk-4_1`, `libsoup_3_0`, `javascriptcoregtk_4_1`, `gtkx_3_0`, `atk`, `gdk_3_0`, `pango`, `gdk_pixbuf_2_0`, `gio_2_0`, `gobject_2_0`, `cairo`/`cairo-gobject`, `glib_2_0` shared libraries. Tauri unit tests (including new manager state test) compile-checked but could not be linked/executed here |
| Browser preview screenshots                                  | Not run — same environment lacks GTK shared libraries for headless Chromium as in Sprint 05; no Sprint 06 visual captures saved                                                                                                                                                                                                                                                        |
| Physical Android/Expo State lab run                          | Not run here — requires connected Android device/emulator + development client; owner checklist covers it                                                                                                                                                                                                                                                                              |

## Manual acceptance checklist

Use only synthetic data. Start from repository root after `pnpm install`.

1. **Start apps.** Run `pnpm dev:desktop` and start/launch the playground
   development build (`pnpm dev:playground` after initial install; forward
   ports with `adb reverse`). In **Connection setup** copy the per-run pairing
   credential and paste it in the playground.
2. **Register stores/connect.** Press **Connect** in the playground and confirm
   the device identity shows capabilities `logs, network, state` plus store
   IDs `playground-cart` and `playground-profile`. In ReactoCrown open
   **State** and confirm `Cart Store` and `Profile Store` appear in the store
   list with state size, update count, last update and revision; Cart Store
   shows read-only and Profile Store shows edits enabled / allowlist chip
   `profile.displayName`.
3. **Inspect real initial state, nested values, redaction.** Expand `profile`,
   `preferences`, `flags`, `checkout` and `items`; verify types, syntax colors
   and current values. Confirm `password`, `checkout.sessionSecret` and
   `apiToken` show `[redacted]` and the raw synthetic secrets never appear in
   the UI. Use **Search state properties** to find `subtotal`/`displayName`;
   use **Expand all** / **Collapse all**; copy state, path and value.
4. **Generate real diffs and coalescing.** Press **Update nested item**,
   **Cycle step**, **Toggle flag** and **Update profile name**; verify changed
   rows highlight, detail shows previous/current diff and last modification
   metadata, and revision/update counts advance. Press **Burst 25 updates** and
   confirm Cart Store advances by one coalesced revision (`sequence` reaches
   the new value) without freezing. Press **Rotate fake secrets** and verify
   no raw fake secrets appear anywhere and masked values remain `[redacted]`.
5. **Verify revision gap / resync.** For a live session click **Resync** and
   observe the toast plus fresh snapshots. (The automatic one-shot gap resync
   path is covered by automated tests and visible resync-needed banner; it is
   hard to force manually without dropping an update.) Confirm refresh on a
   historical session refetches local metadata without requiring a connected
   device.
6. **Confirm edits and rejections.** On live Profile Store select
   `profile.displayName`, press **Edit value**, try blank or
   `blocked-by-validator` and confirm the dialog shows an error with no app
   change; then enter a valid name, press **Confirm edit**, and verify the real
   playground state action/store updates and the State inspector refreshes the
   value and diff. Verify Cart Store and non-allowlisted paths (e.g.
   `profile.role`) and `apiToken` show read-only reasons with no Edit button;
   verify historical and demo sessions cannot edit.
7. **History/demo/unsupported/error states.** Disconnect one client and reopen
   its stored state session: confirm **History** badge, read-only detail
   reasons, and no edit controls. Open the fictional **Demo fixture** session
   selector entry: verify clearly labeled fictional stores, changed-path diffs
   and read-only behavior. With a client that omits the state extension,
   confirm **State inspection not enabled** appears; demo remains available
   from its button.
8. **Multi-device isolation.** Connect two clients/devices with different store
   values, switch active device in the sidebar, and confirm store lists,
   snapshots, diffs and edit permissions never mix; rapid switching resets
   selection and cancels stale reads. Verify editing one device never changes
   the other.
9. **Persistence/retention sanity.** Modify stores, restart desktop and reopen
   the previous session: confirm captured state snapshots/changes come from
   local SQLite and remain read-only when historical. Verify state rows are
   removed when their session is deleted/expired in a test profile (or inspect
   a test SQLite copy), and confirm no state data appears in logs/network
   exports.
10. **Regression and checks.** Re-run Logs, Network Requests and Overview flows
    to confirm existing behavior remains separate and intact; run the automated
    commands above. Compare state screens/dialogs with approved Figma State
    frames once accessible and report visual deviations.

## Performance and privacy

- **Wire/SDK bounds:** state snapshots ≤64 KiB event limit and SDK capture
  default 16 KiB (ceiling 24 KiB), strings ≤4096 chars, containers ≤50
  entries, depth ≤6 in capture (protocol depth ≤8), updates ≤50 changes and
  ≤20 KiB serialized diff before replacement snapshot fallback, default/cap 24
  changes/update, coalesced microtask updates, bounded offline queue unchanged.
- **Storage bounds:** migration 4 state stores ≤64/session, snapshots ≤48 KiB
  default (clamped 1–48 KiB), values ≤8 KiB, change history ≤200 rows/store
  default (clamped 1–1000), detail returns latest ≤100 changes; all state rows
  cascade with session retention; SQLite worker remains off the async runtime
  and serializes bounded snapshots/metadata. `state_changes` index supports
  latest-history reads.
- **Frontend bounds:** store list query keyed by session, detail query keyed by
  session+store with 30 s gc and 1 s stale time, live state channel carries only
  a coalesced event count, refresh debounced (300 ms) on live triggers and
  resync requests deduplicated per `(session, store, revision)`; device/session
  switches reset local state and release session-scoped query caches. Tree
  renders lazily by expansion depth and snapshot size is bounded.
- **Measurements this sprint:** no new release benchmark claimed (Sprint 13
  scope). Observed: 62 Rust crate tests in ~4 s combined, 114 UI tests, 59 SDK
  tests, 4 integration tests; Playground Android Metro export 671 modules
  (~1.8 MB `.hbc`); web bundle +~37 kB raw JS versus Sprint 05 (new inspector/
  protocol types). No memory/CPU/FPS numbers are fabricated.
- **Privacy/security:** loopback-only bind unchanged; no LAN/TLS changes; no
  new Tauri capabilities/permissions; state capture is opt-in via extension
  registration and handshake `state` capability; `control.state_edit`/resync
  require connected state-capable sessions and are rejected in history/unknown
  sessions; inputs validated again in manager/protocol/adapter; edits require
  explicit allowlist + confirmation and are primitive strict-type only; no
  generic property mutation/SQL/shell/arbitrary code channel; errors and
  snapshots redacted in SDK and storage; demo fixtures fictional/isolated;
  no telemetry/accounts.

## Known limitations and blockers

- **Figma visual acceptance blocked.** No Figma connection/frames in this
  environment; State UI implemented from the approved design brief and existing
  tokens/components. Owner comparison/frames required; visual deviations are
  not claimed fixed.
- **Native Tauri test link/run and GUI not verified here.** GTK/WebKit shared
  libraries are missing; workspace Clippy/`cargo check --all-targets` compiled
  the Tauri crate and new manager test using temporary pkg-config stubs, but
  the actual window, IPC invoke round-trips and Tauri unit tests could not be
  linked/executed. `pnpm test`/`pnpm rust:test` fail at that link step in this
  environment; equivalent crate suites excluding `reactocrown` pass.
- **No Sprint 06 screenshots.** Headless Chromium remains blocked by missing
  GTK libraries; browser preview build was verified via `pnpm build:web`.
- **Physical Android/Expo manual State workflow not run here.** Playground
  typechecks and Android Metro export succeeds (671 modules) and the real TS
  SDK ↔ Rust state event path passes integration; no device install/interaction
  was performed. iOS/Windows/macOS remain untested.
- **Register state extension before connecting:** the `state` capability is
  negotiated in `control.hello`; registering after a connection is already
  established requires reconnect before state events are accepted (events
  otherwise rejected safely). Playground registers before connect.
- **Edit limits by design:** only primitive string/number/boolean/null values
  can be edited, with strict type match to the current value; object/array/
  function/root edits are rejected. Sensitive keys/paths cannot be edited even
  if listed. Zustand peer support is `>=4.5 <6` and relies on public
  `getState`/`subscribe`/`setState`.
- **Deleted paths:** captured delete changes are stored and diffs for existing
  paths are inspectable; because the tree lists properties present in the
  current snapshot, a deleted path is not selectable from the tree after
  deletion (its history remains in bounded storage). No state export/clear UI
  in this sprint (Sessions/Settings scope in Sprint 11–12).
- **State events in Overview:** Overview metrics remain log/network/device
  aggregates; state stores/changes are not counted in Overview panels.
- **Resync gap flow** relies on SDK snapshots; if a resync response is dropped
  by the offline queue/connection loss, the banner remains and the user can
  press **Resync** again or reconnect (fresh snapshots on connect).
- **Redaction is best-effort:** configured keys/paths/literal secrets and
  common sensitive key names are masked; unknown arbitrary secret shapes are
  not guaranteed to be detected and snapshot truncation reports markers rather
  than retaining full data.
- **Later sprint scope remains:** Storage, TanStack Query, Navigation, Custom
  Commands (07–10), full Sessions library/import/export (11), configurable
  Settings/capture/privacy/LAN controls (12), final release benchmarks/
  packaging (13).

## Owner acceptance

**Pending.** Sprint 06 is submitted for owner functional and visual acceptance.
Please compare the State inspector and edit confirmation against the approved
Figma State frames and report any visual or behavioral defects before moving
to Sprint 07. Do not start Sprint 07 until the owner explicitly accepts this
sprint or requests fixes.
