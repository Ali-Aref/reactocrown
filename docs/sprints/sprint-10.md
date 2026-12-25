# Sprint 10 — Custom Commands

**Date:** 2026-12-25  
**Status:** Completed for Sprint 10 functional scope on Linux (automated checks,
web bundle, Android Metro export and real TS SDK ↔ Rust loopback integration);
Figma visual acceptance blocked by missing Figma access/exports; native Tauri
window/package run and physical-device runtime execution not verified here;
owner acceptance pending  
**Plan:** `docs/plans/project-plan.md` (Sprint 10 only; no Sprint 11+ work started)

## Goal and status

Delivered the custom-commands vertical slice:

- added `client.registerCommand({ id, name, description, parameters,
permissions, shortcut?, handler })` to `@reactocrown/core` (re-exported by
  `@reactocrown/react-native`) with idempotent unregister, unique-id and
  schema validation, and a small declarative parameter schema supporting
  `string`, `number`, `boolean` and `select` parameters (required flags,
  bounded labels/descriptions/options, optional shortcut label, destructive/
  mutating permission flags); unsupported types/schemas, duplicate ids and
  more than 50 commands are rejected; no eval, shell, arbitrary code or remote
  code loading exists;
- added additive protocol v1 `command.registry` events and correlated
  `control.command_request` / `control.command_response` messages with
  canonical JSON Schema definitions, shared valid/invalid fixtures and strict
  Rust/TS validators matching every bound;
- implemented SDK execution handling: per-session in-flight/cached request-id
  deduplication (re-sends the cached response without re-running the handler),
  registered-descriptor parameter validation, sync/async handlers, safe
  bounded/redacted results (16 KiB, depth 8, items 50, strings 4096) and safe
  bounded/redacted errors, with handlers isolated from SDK failures and
  disabled mode fully inert;
- server authorization and correlation: only live connected sessions that
  advertised `commands` and currently have the command id in their latest
  registry can execute; pending requests are bounded (16), correlated by
  request/command id, mismatched/late/duplicate responses are ignored, silent
  requests time out cleanly, disconnect fails pending calls and records an
  unknown outcome, and nothing is retried automatically;
- SQLite migration 8 adds `command_registries`, `command_descriptors` and
  `command_executions` (FK cascade to sessions) with registry replacement,
  idempotent request ids, `maxCommandHistory` default 200/max 1000 pruning,
  second-pass redaction of descriptors/params/results/errors and per-session
  isolation;
- typed Tauri commands `get_command_registry(sessionId)`,
  `list_command_history(sessionId, limit?, offset?)` and
  `execute_command(sessionId, commandId, params, timeoutMs?)` plus a
  coalesced `LiveUpdate::Commands { events }` trigger; desktop re-validates
  session, capability, current registry membership and parameter schema before
  sending;
- built the desktop **Commands** route (`#/commands`): compact registered
  command table with name, description, parameter count, shortcut badge and
  Execute action; search; live/history/demo session selector; resizable command
  detail inspector with typed parameter controls, validation, loading state,
  returned result JSON/copy, error, timeout/unknown-outcome notice (no auto
  retry) and destructive confirmation dialog; Commands-only sanitized
  execution-history tab with status/duration/timestamp/copy; explicit
  missing-capability, no-registered-commands, waiting, error, truncated,
  historical read-only and clearly labeled fictional demo states;
- registered three explicit playground commands before each connect:
  `playground.refreshConfig` (select scope + required reason, returns a
  synthetic `apiToken` that must be redacted), `playground.toggleFlag`
  (boolean enabled, updates the synthetic Zustand profile flag) and
  `playground.resetState` (destructive select scope, resets only synthetic
  store snapshots); added a **Custom commands lab · Sprint 10** card.

Automated verification on Linux: Prettier, ESLint, strict TypeScript across
10 workspace packages, 27 desktop UI test files / 141 tests, 15 SDK test files
/ 87 tests, TS + Rust protocol contract tests (5 TS + 7 Rust fixtures), 76
Rust tests excluding the Tauri test binary (protocol 7, core 21, storage 27,
server 21), 8 real TS SDK ↔ Rust loopback integration tests, production web
build and Android Metro export (1,570 modules / 3.7 MB Hermes bundle). Native
Tauri window launch/test-binary link and physical-device runtime execution
were not possible in this environment; see limitations and owner checklist.

## Figma references

**Figma access was unavailable in this session.** No Figma plugin/MCP
connection, file URL, frame node IDs or owner-provided PNG exports were
present. Per the execution contract, visual acceptance is explicitly
**blocked**; no claim of direct Figma frame fidelity is made.

Intended frames/names from `docs/plans/project-plan.md` Sprint 10 and
`docs/plans/figma-design.md` section 15, to be inspected by the owner:

- Custom Commands list, parameter form, confirmation dialog,
  executing/success/error/timeout states and no-commands/no-registered-commands
  states (node IDs unavailable).
- Shared component and edge-state variants from pages 01–02, 15–17
  (live/history/demo; destructive confirmation; unknown outcome; truncated;
  read-only; missing capability).

What was implemented without those references: approved design brief section
15 and the existing Figma-derived semantic tokens/shared components
(`PageHeader`, `Tabs`, `ResizableInspector`, `EmptyState`, `FieldList`,
`JsonView`, `Badge`, `Button`, `Input`, `Select`, `Switch`, `Dialog`,
`CopyButton`, `DemoFixtureBadge`), flat borders, restrained teal accents, mono
metadata and compact rows. The Commands route uses a compact table + contextual
resizable detail inspector and a Commands-only history tab, with explicit
confirmation and honest empty/loading/error/unknown-outcome/read-only states.
No gradients, glow, decorative grids, unified timeline or new visual language
were introduced. Owner should compare the native window with the approved
Custom Commands frames and report visual deviations before acceptance.

## Implemented

### Protocol v1 additive command contract

- `schemas/v1/common.schema.json`: `commandParameterType`,
  `commandParameterDescriptor`, `commandDescriptor`, `commandRegistryPayload`,
  `commandParamValue`, `commandRequestPayload`, `commandResponsePayload` and
  event variant `command.registry`; client/server schemas add
  `control.command_response` / `control.command_request`.
- Shared fixtures:
  `client/valid/{batch-command-registry,command-response,command-response-error}.json`,
  `client/invalid/{batch-command-duplicate-id,batch-command-bad-param-type,batch-command-select-missing-options,batch-command-extra-field,command-response-missing-result,command-response-error-with-ok}.json`,
  `server/valid/command-request.json`,
  `server/invalid/{command-request-object-param,command-request-bad-param-name}.json`.
- `packages/protocol` and `crates/protocol`: matching wire types/constants and
  strict validators: bounded ids/names/descriptions/labels/options/shortcuts,
  unique command ids and parameter names, select options only for selects,
  primitive-only request params, result JSON depth/items/string/16KiB bounds,
  error single-line ≤256, duration ≤1h, response ok/error consistency,
  registry ≤50 descriptors and event/frame bounds. `docs/architecture/protocol.md`
  updated.

### Core SDK and command registration/execution

- New `packages/core/src/commands.ts`: `normalizeCommandDefinition`,
  `validateCommandParams`, `sanitizeCommandDescriptor`,
  `sanitizeCommandResult`, `buildCommandErrorMessage` and exported public
  parameter/command definition types.
- `packages/core/src/{types,client,index}.ts`:
  - `ReactoCrownClient.registerCommand(definition)` validates and registers
    unique commands, returns an idempotent unregister function, adds the
    `commands` capability to handshakes when registrations exist, and publishes
    bounded sanitized `command.registry` snapshots on welcome/registration/
    unregistration. Registration before connect and late registration both
    work; disabled mode registers nothing.
  - handles `control.command_request` only while connected, clears response/
    in-flight caches on a new session, deduplicates request ids (bounded
    64-entry response cache), validates params against the registered
    descriptor, executes sync/async handlers, and sends validated
    `control.command_response` messages with bounded/redacted results/errors.
    Handler exceptions/rejections are isolated and redacted.
  - new unit tests `packages/core/test/commands.test.ts` (4 tests):
    registration validation/registry snapshot/unregister/duplicate rejection,
    execution/param validation/redaction/duplicate request id dedupe,
    invalid input/unknown id/thrown error redaction, disabled inertness and
    direct parameter schema checks.

### Rust core, storage, server and Tauri integration

- `crates/core/src/lib.rs`: accepts `command.registry` only when the session
  declared `Capability::Commands`, tracks the session's current command ids,
  second-pass sanitizes/persists registry events and emits
  `CoreEvent::Commands`; `is_command_registered` gates server authorization;
  `record_command_execution(CommandExecutionInput)` stores sanitized history
  (including timeout/unknown outcomes) and emits the live event; disconnect
  clears the live command set. Added a core test for persistence/redaction/
  capability denial/history.
- New `crates/storage/src/command.rs` + migration 8 in `lib.rs`:
  - `command_registries`, `command_descriptors`, `command_executions` with FK
    cascade to sessions; existing v1–v7 DBs upgrade in place.
  - `StorageConfig` adds `max_command_history` default 200 (clamp 1–1000).
  - registry snapshots replace the session command list; execution history is
    idempotent on `(session_id, request_id)`, pruned oldest-first, and
    second-pass sanitized (sensitive keys, literal/pattern secrets, result
    bounds/truncation markers, error cleanup).
  - worker commands for insert registries/executions, get registry and list
    history; tests cover migration 8 tables, sanitization, caps, duplicate
    request ids, pagination, registry replacement, session isolation and
    unknown-session errors.
- `crates/server/src/lib.rs`: `ServerControl::request_command` checks live
  connection + registered command id, bounded pending command map, correlated
  command/response matching, timeout recording (`timeout` + unknown message)
  and disconnect `fail_session` recording (`unknown`) while failing pending
  callers; new `ServerActionError::{CommandNotRegistered, DuplicateRequest}`;
  server test covers unregistered id, wrong session, correlated roundtrip,
  mismatched response ignored, timeout + late response ignored, and disconnect
  cleanup. `examples/dev_server.rs` prints `COMMANDS` for visibility.
- `apps/desktop/src-tauri/src/server_manager.rs` / `lib.rs`:
  - typed read-only `get_command_registry`, `list_command_history(session_id,
limit?, offset?)` and `execute_command(session_id, command_id, params,
timeout_ms?)`.
  - desktop-side `validate_command_params` re-validates the stored descriptor
    schema (unknown/missing/type/select checks) before sending; execution
    requires live `commands` capability + registry membership; timeout and
    response-lost return explicit `timeout`/`unknown` result DTOs with no
    retry; live `LiveUpdate::Commands { events }` count trigger; compile-checked
    Tauri crate.

### Desktop Commands inspector and demo fixture

- `apps/desktop/src/features/connection/connection-types.ts`/
  `connection-store.ts`: `LiveUpdate` commands variant,
  `receivedCommandEvents`/`liveCommandRevision` counters (store test updated).
- `apps/desktop/src/features/commands/`:
  - `command-types.ts`, `command-ipc.ts`, `command-format.ts`: typed DTOs
    matching Rust camelCase output, typed IPC wrappers and status/result
    formatting.
  - `CommandsPage.tsx`: session selector + Live/History/Demo badge, debounced
    refetch on live command revisions, releaseSessionQueries on session/route
    switch/leave, loading/error/empty/missing-capability/waiting/no-commands
    states, Refresh, search, compact registered-command table (name,
    description, parameter count, shortcut, Execute), resizable detail
    inspector with typed parameter inputs, client-side validation before IPC,
    destructive confirmation dialog with cancel/confirm, loading/result/error/
    timeout-unknown states, copy result, and a Commands-only sanitized history
    tab with copy action. Historical/demo sessions are disabled/read-only.
  - `CommandsPage.test.tsx` (4 tests): fictional demo read-only list/detail/
    history/copy with no IPC calls; live typed validation + parameterized
    execution/result/history refresh; destructive cancel + confirm + timeout
    unknown outcome with no retry; missing capability + historical read-only
    execution disabled + history copy.
- `apps/desktop/src/features/demo/demo-commands.ts`: isolated fictional
  registered commands and execution history, clearly labeled read-only.
- `apps/desktop/src/app/navigation.ts`, `features/shell/AppShell.tsx`:
  `/commands` is a complete primary route (removed from upcoming);
  `app.test.tsx` route integration test added.

### Playground custom commands lab

- `apps/playground/src/commands.ts`: registers `playground.refreshConfig`,
  `playground.toggleFlag` and `playground.resetState` before each connect and
  returns an idempotent teardown that unregisters all three; restores captured
  initial synthetic store snapshots for destructive resets and toggles the
  real synthetic profile flag; returns a redacted synthetic `apiToken` for
  verification.
- `apps/playground/app/(tabs)/index.tsx`: registers/tears down commands with
  each connection, adds the **Custom commands lab · Sprint 10** card and
  updates the capability list / manual instructions.

## Architecture and dependency decisions

| Layer      | Decision / change                                                                                                                                                            | Why / trade-off                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK API    | `client.registerCommand(...)` returning unregister; declarative parameters limited to string/number/boolean/select; optional `permissions` flags/shortcut label              | Small explicit typed surface, no JSON-Schema engine or eval; enough for typed dev actions while keeping validation deterministic on both sides.                |
| Wire       | `command.registry` snapshot event + correlated `control.command_request`/`command_response`; primitive-only params and bounded/redacted results                              | Registry replacement handles unregister and reconnect cleanly; correlated control messages cannot be confused with captured events; no generic action channel. |
| Auth/retry | Server requires live session + `commands` capability + id in latest registry; pending bound 16; no automatic retry after timeout/disconnect (unknown outcome)                | Matches local-first pairing and explicit-action rules; avoids duplicate side effects; UI honestly reports unknown outcomes.                                    |
| Storage    | Migration 8 three tables, cascade FKs, registry replacement, idempotent execution request ids, history cap default 200/max 1000, second-pass redaction                       | Bounded growth and per-session isolation consistent with earlier inspectors; keeps the worker off the async runtime; historical sessions stay read-only.       |
| IPC/UI     | Typed Tauri commands + coalesced live count trigger; `/commands` table + resizable detail + confirmation dialog + Commands-only history tab; fictional isolated demo fixture | Preserves explicit IPC boundary and no raw SQL/shell; separates command history from a global timeline; demo cannot execute.                                   |
| Playground | Three explicit commands with harmless/parameterized/destructive/redaction coverage; resets captured initial store snapshots                                                  | Gives owner acceptance a real end-to-end path without arbitrary code; `apiToken` demonstrates SDK/storage redaction in results.                                |

Explicit exclusions respected: no Storybook, Image Overlay, unified timeline,
Reactotron protocol/SDK/compatibility, Redux adapter, arbitrary extension
code/eval/shell execution, remote code loading, request/mutation replay,
cloud sync/accounts/telemetry, SecureStore reading or generic SQL/file/shell
channel. State/storage/query action flows were left on their existing tested
paths rather than refactored through commands (no duplication reduction was
needed without risking regressions).

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust 1.85+/Cargo;
native Linux build needs GTK/WebKit development packages; Android dev build
needs JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop            # native desktop app; embedded server auto-starts (9090)
pnpm dev:fixtures           # optional deterministic fixture API on 127.0.0.1:7070
pnpm dev:web                # browser preview with labeled demo fixtures only

pnpm playground:android     # only needed after native dependency changes
pnpm dev:playground
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
adb reverse tcp:7070 tcp:7070   # only needed for Query/Network labs

pnpm dev:clients -- --token <pairing-credential> --clients 2
```

Checks and tests:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, 10-package TS typecheck, workspace Clippy
pnpm test:ui                     # Desktop Vitest UI suite (27 files / 141 tests)
pnpm test:sdk                    # SDK package tests (15 files / 87 tests)
pnpm test:contracts              # TS + Rust shared protocol fixtures
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests (8 tests)
cargo test --workspace --exclude reactocrown   # Rust crates (76 tests; see Tauri link note)
pnpm build:web
pnpm --filter @reactocrown/playground export:android
```

Environment note: Rust 1.100.1 was installed into the user home toolchain on
this fresh environment (no system packages or privileged changes). Workspace
Clippy/checks for the Tauri crate use temporary pkg-config stubs when
WebKitGTK development metadata is unavailable; no system libraries or security
settings were modified. The desktop test binary still cannot link without the
real WebKitGTK shared libraries.

## Automated verification

Executed on 2026-12-25 (Linux; Rust via `PATH="$HOME/.cargo/bin:$PATH"`):

| Command                                                                       | Outcome                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                                                                   | Pass — ESLint clean with zero warnings                                                                                                                                                                                                                                |
| `pnpm exec prettier --check .`                                                | Pass — all matched files formatted                                                                                                                                                                                                                                    |
| `pnpm typecheck`                                                              | Pass — 10-package strict TypeScript typecheck (protocol, core, react-native, zustand, mmkv, async-storage, react-query, navigation, desktop, playground)                                                                                                              |
| `pnpm test:ui`                                                                | Pass — 27 files / 141 tests (added CommandsPage 4 + app Commands route 1 over Sprint 09's 136; all prior suites pass)                                                                                                                                                 |
| `pnpm test:sdk`                                                               | Pass — 15 files / 87 tests (added core commands 4 over Sprint 09's 83)                                                                                                                                                                                                |
| TS protocol fixtures (`vitest packages/protocol`)                             | Pass — 1 file / 5 tests covering all new valid/invalid command fixtures                                                                                                                                                                                               |
| `cargo test --workspace --exclude reactocrown`                                | Pass — 76 tests: protocol 7 fixtures, core 21 (incl. command persistence/redaction/capability denial), storage 27 (incl. migration 8, caps, idempotence, isolation, sanitization), server 21 (incl. command authorization/roundtrip/timeout/disconnect/late response) |
| `cargo clippy --workspace --exclude reactocrown --all-targets -- -D warnings` | Pass — zero warnings                                                                                                                                                                                                                                                  |
| `pnpm test:integration`                                                       | Pass — 1 file / 8 tests (all prior tests plus real `@reactocrown/react-native` command registration handshake advertising `commands` and registry batch over real loopback socket; synthetic secret absent from harness logs)                                         |
| `pnpm build:web`                                                              | Pass — Vite 7.3.8; JS 972.26 kB raw / 277.42 kB gzip; CSS 62.14 kB / 19.87 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                                                                           |
| `pnpm --filter @reactocrown/playground export:android`                        | Pass — Metro bundled 1,570 modules incl. `@reactocrown/core` command registration; Hermes `.hbc` 3.7 MB; 26 assets emitted including Expo Router assets                                                                                                               |
| Tauri crate check/clippy + `cargo test -p reactocrown`                        | See below — WebKitGTK development/runtime libraries are absent; Tauri test-binary link is blocked in this environment. Tauri crate compile/clippy result is recorded in the final verification note.                                                                  |
| Browser preview screenshots / physical Android run                            | Not run — no connected Android device/emulator and no browser screenshot harness used; no Sprint 10 screenshots or native-window/device runtime verification captured                                                                                                 |

## Manual acceptance checklist

Use only synthetic data. Start from repository root after `pnpm install`.

1. **Start desktop and connect playground.** Run `pnpm dev:desktop`; copy the
   pairing credential from Connection setup. Run `pnpm dev:playground` (and
   once `pnpm playground:android` only if the development client is missing),
   with `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:9090 tcp:9090`.
   Paste the credential and press **Connect**. Confirm the Setup screen shows
   **Custom commands lab · Sprint 10** with exactly three registered commands.
2. **Inspect registered commands only.** Open **Commands** in ReactoCrown.
   Confirm only **Refresh demo config**, **Toggle fake development flag** and
   **Reset fictional state** appear, with descriptions, parameter counts,
   shortcut (`Ctrl+Shift+R`) and Execute actions. Select **Refresh demo
   config**; verify description, typed parameter inputs (Configuration scope
   select, Reason text), Execute button and the live/read-only state. Compare
   against approved Figma Custom Commands frames when available.
3. **Validate typed input and execute a harmless parameterized command.** Leave
   **Reason** blank and press Execute; confirm the inline error appears and no
   request is sent. Enter `synthetic refresh`, keep scope `demo`, press Execute;
   verify the executing state, then Success badge, duration, returned JSON with
   `apiToken` shown as `[redacted]` and `reason` visible, and copy result. Open
   **Execution history**: the new success entry appears with the command name,
   timestamp, duration and copy action; confirm it is not a general timeline.
4. **Toggle the fake flag and inspect the app result.** Select **Toggle fake
   development flag**, toggle **Enabled** and press Execute. Verify Success and
   returned `experimentalSync` state in ReactoCrown, and check the playground
   Setup card/State inspector reflects the toggled synthetic profile flag.
5. **Destructive confirmation and cancel safety.** Select **Reset fictional
   state** and press Execute: confirm **Run destructive command?** dialog
   appears. Press **Cancel** and verify no execution/history entry was added.
   Press Execute again and confirm **Run command**; verify Success, reset
   synthetic store sequences, and a sanitized history entry. Check the
   playground store values reset (State inspector).
6. **Errors/unknown outcomes/no rerun.** Add or use a playground command that
   throws (or temporarily change a handler to throw/return a rejected promise);
   verify bounded, redacted error display with no stack/secret leakage. For a
   timeout test, temporarily block a handler or disconnect during execution;
   verify the UI shows **Timed out · outcome unknown** / **Outcome unknown**
   and the explicit no-automatic-retry note, with no automatic retry. Confirm
   invalid parameters are rejected on both desktop and SDK sides.
7. **Historical, demo, disconnected and unsupported states.** Disconnect the
   playground or open a historical session with captured commands: confirm
   Execute controls are disabled, the read-only note appears and history is
   inspectable/copyable. Open a session without the `commands` capability to
   see **Custom commands not enabled**, and an app with capability but no
   registered commands to see the no-registered-commands state. Open the
   fictional **Demo fixture**: confirm Demo badge, fictional/read-only labels,
   disabled Execute actions and no IPC execution. Check long result/payload
   truncation indicators if bounds are exceeded.

## Performance and privacy

- Command registrations are bounded (50 descriptors, 16 parameters each,
  32 select options) and published only on welcome/registration/unregistration;
  the registry snapshot uses the existing bounded batched event queue. Pending
  server requests are bounded to 16 and pending storage/control maps to fixed
  caps; handlers run only on explicit execute and results are bounded/redacted
  before leaving the SDK.
- Parameters are primitive-only and validated on desktop and SDK against the
  registered descriptor; results/errors are redacted for sensitive keys,
  configured fields/secrets and text token patterns before transmission and
  again before SQLite persistence. History is capped (default 200, max 1000
  per session) and scoped to the session; no pairing credential or export path
  is exposed to command payloads. Redaction remains best-effort, not a claim to
  catch every secret.
- Commands never use eval, shell execution, dynamic imports or downloaded code.
  Historical sessions and the demo fixture cannot trigger anything in a
  connected application. No raw SQL/file/shell IPC is exposed.

## Known limitations and blockers

- **Figma visual acceptance is blocked:** no Figma connection/export was
  available, so the Commands UI was built from the approved brief section 15
  and existing tokens/components. Owner must compare the native window with
  approved Custom Commands frames and report visual deviations.
- **Native Tauri runtime/package verification not performed here:** WebKitGTK
  4.1 development/runtime libraries are unavailable in this environment; the
  Tauri test binary cannot link. Playground commands were verified through
  unit/contract/real-socket integration and Android Metro export, not a
  physical Android runtime or the native desktop window.
- **Shortcut metadata is display-only:** `shortcut` is registered, validated,
  stored and shown as a badge, but Sprint 10 does not bind global/app
  keybindings to command execution (no accidental execution path).
- **No command input objects/arrays or enum-with-value options:** supported
  typed parameters are limited to string, number, boolean and select; this is
  deliberate for deterministic primitive wire validation. Commands can return
  bounded JSON objects/arrays.
- **No edit/retry/delete action for command history:** history is append-only
  in this sprint and read-only for historical sessions; full session
  library/export/import/cleanup arrives in Sprint 11.
- Command result timeout/disconnect outcomes are recorded as `timeout`/
  `unknown` and never retried automatically; the app may still have executed
  the command, which the UI states explicitly.
- State/storage/query action flows were not refactored onto commands; they
  retain their existing tested action paths.

## Owner acceptance

**Pending.** Sprint 10 is submitted for owner functional and visual acceptance.
Use the numbered checklist above, rebuild/launch the desktop app and playground,
compare the Commands list/detail/confirmation/history states with the approved
Figma Custom Commands frames when available, and report any visual or
behavioral defects before moving to Sprint 11. Do not start Sprint 11 until the
owner explicitly accepts this sprint or requests fixes.
