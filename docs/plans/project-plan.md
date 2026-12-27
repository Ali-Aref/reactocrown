# ReactoCrown — MVP Implementation Plan

**Status:** Approved Figma MVP assumed complete; ready for implementation  
**Product:** ReactoCrown  
**Architecture:** Tauri v2 + Rust + React + TypeScript  
**Delivery:** 13 independently testable sprints  
**Audience:** AI coding agents and the project owner

---

## 1. Product objective

Build an independent, lightweight, local-first desktop debugger for React Native and Expo. ReactoCrown should deliver a polished developer experience, efficient handling of large debugging sessions, predictable memory usage, and an extensible first-party SDK ecosystem.

The approved Figma design is the visual source of truth. Its design philosophy is **HUD Minimalism**: the technical color palette and precision of HUD, the simplicity of Linear and Zed, and the practical inspection workflows of Chrome DevTools and Proxyman.

Build from an empty repository. Reactotron is only a product reference, not a codebase or dependency. Do not fork it, copy its implementation, install its SDK, implement its protocol, or create a compatibility layer. ReactoCrown owns its protocol, SDKs, extensions, desktop engine, and release process.

### MVP scope

| Module            | Required outcome                                                                 |
| ----------------- | -------------------------------------------------------------------------------- |
| Application shell | Figma-matched desktop layout, responsive panels, light/dark/system themes        |
| Connection setup  | First-run onboarding, local server, authenticated client connections             |
| Overview          | Real session metrics, device information, recent errors and failed requests      |
| Logs              | Live console, filtering, structured objects, stack traces and export             |
| Network Requests  | Request list, headers, payloads, response, available timing and export           |
| State             | Zustand adapter, structured state inspection, diffs and optional supported edits |
| Storage           | MMKV and AsyncStorage adapters, key/value inspection and authorized actions      |
| Queries           | TanStack Query queries and mutations, supported cache actions                    |
| Navigation        | Expo Router / React Navigation routes, parameters and navigation history         |
| Commands          | First-party registration, typed parameters, execution and results                |
| Devices           | Multiple applications/devices, switching, reconnecting and capability discovery  |
| Sessions          | Persistent local history, reopening, importing, exporting and deletion           |
| Settings          | Appearance, connection, capture, retention, privacy, shortcuts and About         |
| SDK               | Independent TypeScript core and React Native SDK plus first-party extensions     |

### Explicit exclusions

- Storybook feature or integration (do not add a Storybook development dependency either).
- Image Overlay.
- Unified Timeline page or mixed logs/network timeline. **Logs and Network Requests must be separate primary navigation entries.** Navigation-specific history is allowed.
- Reactotron dependencies, SDK, protocol, compatibility instructions or migration adapters. Remove any such content left in the approved Figma onboarding design without changing its visual language.
- React component tree, JavaScript breakpoint debugger, dedicated performance profiler.
- AI chat, MCP server, public third-party extension marketplace, arbitrary extension code execution.
- Browser/headless server product, mobile companion app, web/Node.js SDKs, Redux integration, cloud sync, accounts, subscriptions and team collaboration.
- Automatic replay of captured network requests.

First-party extensions are part of the MVP; a public plugin authoring ecosystem is not. Do not introduce any excluded feature without explicit approval.

---

## 2. Instructions for the AI coding agent

### Execution contract — applies to every sprint

1. Execute **only the requested sprint**. Read this plan and previous sprint reports before modifying code. Inspect the repository; do not assume earlier sprints were completed.
2. **Take the design from the approved Figma file for every sprint.** Obtain the relevant frame references, component variants, tokens, dimensions, typography, spacing, iconography, layout behavior and interaction states using available Figma access or owner-provided exports. Record the exact frames in the sprint report. Do not invent a replacement UI or redesign approved screens. If access is missing, complete nonvisual work and explicitly mark visual acceptance as blocked; request the relevant Figma frames. Never claim design fidelity without inspecting the design.
3. Implement maintainable, readable, strongly typed code. Prefer existing shared components and packages, small focused functions, composition and clear boundaries. Avoid premature abstractions, duplicate implementations, giant components, unexplained constants, and unnecessary dependencies.
4. Keep the desktop app runnable at the end of every sprint. Each sprint must contain a working, manually demonstrable result, not just scaffolding. Mock/demo data must be clearly labeled and isolated from real sessions. Never substitute fixtures for required end-to-end live SDK functionality.
5. Add unit and integration tests as part of implementation. Run applicable formatting, lint, type checking, Rust tests, SDK tests, contract tests and previous sprint regression checks. Do not disable tests or weaken type safety just to pass CI.
6. Provide the project owner with exact run commands and a numbered manual acceptance checklist. Include actual test outcomes, screenshots where possible, known limitations, and anything that could not be verified. Do not mark an untested device or OS as supported.
7. Write a report to `docs/sprints/sprint-NN.md`. Update relevant documentation and keep the lockfiles committed to the repository. Do not publish packages, push commits, alter system security settings or install privileged dependencies without approval.
8. **Stop after completing the sprint and wait for owner acceptance.** Do not start the next sprint automatically. Fix issues found during owner testing before progressing.

### Figma implementation rules

- Use the approved Figma tokens as semantic CSS variables; avoid independently choosing colors, font sizes, borders or spacing. Use approved fonts and assets with appropriate licenses.
- Use React components matching the Figma component system. shadcn/ui is a starting point for accessible primitives, not a competing visual theme.
- Desktop-first; target 1440 × 900, then verify 1280 × 800, 1920 × 1080 and compact windows. Use the actual Figma constraints for minimum supported size.
- Match the actual title bar, sidebar, content panels, toolbar density, detail inspectors, and status bar. Preserve resize behavior, keyboard focus, scroll boundaries and accessibility.
- Use restrained teal accents and thin borders. No glow, gradients, decorative grids or heavy effects unless the owner explicitly revises the approved design.
- Implement dark, light and system modes from the same semantic token system. Do not hard-code dark styles throughout the codebase.
- Prefer real data and meaningful empty/loading/error/disconnected/unsupported states over decorative placeholders.

---

## 3. Technical decisions

### Technology stack

| Layer                     | Selected technology                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| Desktop shell             | Tauri v2, native OS WebView                                                                     |
| Desktop UI                | React, TypeScript (strict), Vite                                                                |
| Styling / components      | Tailwind CSS, shadcn/ui, approved Figma tokens                                                  |
| Icons                     | Lucide React, matched to Figma                                                                  |
| UI routing                | Lightweight client-side routing; use TanStack Router if justified by navigation needs           |
| UI state                  | Zustand for transient UI preferences and selection                                              |
| Data access               | TanStack Query for typed Tauri command results, bounded caches                                  |
| Large lists / tables      | TanStack Virtual + TanStack Table                                                               |
| JSON / text               | Lazy JSON tree; CodeMirror 6 only where raw viewing/editing requires it                         |
| Forms / validation        | React Hook Form and Zod for nontrivial forms and SDK configuration                              |
| Rust async / server       | Tokio, Axum WebSockets                                                                          |
| Rust serialization        | Serde / serde_json                                                                              |
| Persistence               | SQLite via rusqlite; dedicated database worker, migrations, WAL where supported                 |
| Rust errors / diagnostics | thiserror, tracing; redact diagnostics                                                          |
| Mobile SDK                | Independent TypeScript packages, React Native WebSocket API                                     |
| Protocol                  | Versioned JSON messages over WebSocket; shared schemas and contract tests                       |
| Workspace                 | pnpm, Turborepo, Cargo workspace                                                                |
| Testing                   | Vitest, React Testing Library, Rust tests, deterministic simulator, Expo dev build              |
| UI automation             | Browser-level component tests; native-window smoke tests using available Tauri platform tooling |
| CI                        | GitHub Actions (Linux, Windows, macOS as runners permit)                                        |

Use stable, mutually compatible releases. Pin the toolchain and dependency versions in Sprint 01. Do not move an existing Expo project to a beta SDK merely for ReactoCrown; the playground should use an explicitly chosen stable supported Expo version. Verify native extension compatibility before installing it with Expo's supported tooling. Do not introduce Electron, Spring Boot, NestJS or a Node.js sidecar into the shipped desktop app. Node.js is a development/build tool only for the desktop product.

### Repository layout (target, not all directories must exist on day one)

```text
reactocrown/
├── apps/
│   ├── desktop/                  # React UI and Tauri application
│   │   ├── src/
│   │   │   ├── app/              # App shell, routes, providers
│   │   │   ├── components/       # Shared approved UI components
│   │   │   ├── features/         # Logs, network, state, etc.
│   │   │   ├── lib/              # Typed IPC and shared utilities
│   │   │   └── styles/           # Figma-derived tokens
│   │   └── src-tauri/
│   └── playground/              # Real Expo dev-build testing application
├── crates/
│   ├── protocol/                 # Rust wire types, validation
│   ├── core/                     # Ingestion and domain logic, independent of Tauri
│   ├── server/                   # WebSocket connection service
│   └── storage/                  # SQLite migrations and repository layer
├── packages/
│   ├── protocol/                 # TypeScript wire types and validation
│   ├── core/                     # Framework-independent client transport
│   ├── react-native/             # React Native SDK, logs, network, commands
│   ├── zustand/
│   ├── mmkv/
│   ├── async-storage/
│   ├── react-query/
│   └── navigation/
├── schemas/                      # Canonical wire schemas and shared fixtures
├── tools/                        # Fake clients, local fixture API and replay tooling
├── benchmarks/
├── docs/
│   ├── architecture/
│   ├── plans/
│   ├── sprints/
│   └── sdk/
├── Cargo.toml
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── README.md
└── LICENSE                       # MIT License
```

Keep Rust services modular without introducing microservices. The Tauri process owns the embedded engine. Keep the core independent of Tauri so it can be unit tested without a desktop window and reused later if needed. No separate daemon/headless product is required for the MVP.

### Runtime architecture

```text
Expo / React Native development application
  -> @reactocrown/react-native + optional first-party adapters
  -> safe serialization + redaction + bounded event queue
  -> versioned WebSocket protocol
  -> Rust server: authorization, connection lifecycle, limits, validation
  -> Rust core: normalized events and session-scoped processing
  -> SQLite worker: bounded batched persistence + indexed queries
  -> Tauri commands / bounded streaming channels
  -> React UI: metadata pages, virtualized rows, lazy details
```

Use Tauri commands for explicit queries and actions. Use Tauri channels for bounded, batched live updates; do not send every incoming event as an independent global frontend event. Add a subscription lifecycle and cursors so reopening an inspector does not duplicate or lose rows silently. Never expose a raw SQL or generic shell-execution command to the UI. The UI uses IPC for desktop data, not a second local HTTP backend.

### Protocol and SDK contract

- Canonical JSON Schema files under `schemas/` are the wire-contract source of truth. Generate TS types where practical; maintain Rust Serde types with shared positive/negative fixtures and strict contract tests. Detect drift in CI.
- Define a versioned envelope with message type, unique event or request ID, negotiated session identity, sequence number where applicable, timestamp, and bounded payload. Server assigns authoritative session scope after handshake. Never trust a client-supplied device/session ID for authorization.
- Handshake negotiates version, client metadata and capabilities. Include heartbeat, disconnect, reconnect, event batches, acknowledgements as needed, and correlated command responses. Specify retry/deduplication behavior and loss accounting explicitly; do not promise exactly-once delivery.
- Namespaced event families: `log.*`, `network.*`, `state.*`, `storage.*`, `query.*`, `navigation.*`, `command.*`. Session/device lifecycle messages are control messages, not a unified timeline UI.
- Use JSON initially. Evaluate binary formats and compression only if benchmarks identify a real bottleneck.
- SDK extensions have a typed registration and teardown lifecycle, capability declarations, event publishing, and allowlisted actions. No arbitrary evaluation or automatic execution of downloaded plugin code.
- Export a simple public client API: `createReactoCrown(config)`, `connect()`, `disconnect()`, `use(extension)`, log methods, and typed `registerCommand(...)`. Confirm final signatures with the agent's implementation and document them; do not publish unstable APIs prematurely.
- React Native SDK contains logs, network instrumentation, and custom commands. State, storage, query and navigation integrations are optional first-party packages with compatible peer dependency ranges. No required native module for the core SDK.

### Security and privacy (mandatory from Sprint 02)

- Development-only. SDK initialization must be guarded at the application entry point and internally; disabled mode must not open sockets, capture data, register interceptors or start timers. Verify production bundle/runtime behavior; do not assume a `__DEV__` option alone removes every import from the release bundle.
- Default server bind: loopback only, configurable port (initially 9090). Require explicit client pairing/authorization even on loopback. Keep pairing credentials out of URLs, logs and exports; use OS-backed credential storage when persisting desktop secrets. Rate-limit handshake attempts and expire pairing credentials.
- Android emulator/USB device can use ADB reverse with a loopback connection. Local-network mode is opt-in and must use authenticated encrypted transport with properly trusted certificates, tested on supported clients. Do not disable TLS validation or system security to make it work.
- Capture metadata by default; capture bodies and potentially sensitive state/storage values only with explicit development opt-in and documented limits. Redact before buffering, transmitting or persisting. Redact auth headers, cookies, tokens, passwords, PINs, personal data and configured query/body/storage fields. Masking in the UI is not a substitute for SDK-side redaction. Avoid claiming generic redaction catches every secret.
- Use safe synthetic data in the playground. Never use real banking customers, credentials, or live payment endpoints.
- **Post-MVP update — Show sensitive values:** see [show-sensitive-values.md](../plans/show-sensitive-values.md). The approved default now captures/displays sensitive application values with a Settings toggle (`revealSensitiveValues`, default true). Turning it off restores the redaction behavior above for new captures, masks historical raw values at the desktop read boundary, and broadcasts `control.capture_policy.revealSensitiveValues=false`. Pairing credentials, excluded endpoints, bounds, mutation authorization, exports and imports remain protected/redacted in both modes; Copy cURL includes captured request headers (including authentication) unless masked as `[redacted]`. Raw rows captured while reveal is on remain on disk when the toggle is turned off until sessions are deleted.
- **Post-MVP update — Bodies captured by default:** once SDK network capture is enabled, request bodies have a 16 MiB default cap and responses have no separate default body cap beyond the 32 MiB protocol event. Body capture can still be explicitly disabled per SDK config or by the desktop `allowNetworkBodyCapture` setting. Explicit smaller caps, `too_large` omission, excluded endpoints and pairing-credential masking remain in effect.
- Bound message sizes, queue lengths, nesting depth, payload sizes, per-client rates, database growth and command results. Reject malformed/unsupported messages safely. No unbounded retry queue.
- Treat every received value as untrusted text; never render captured HTML or evaluate JavaScript. Apply restrictive Tauri capabilities/CSP, no generic filesystem/shell access, no remote web content in privileged windows.
- Inspector mutations and commands are off by default. Allow only actions explicitly registered/enabled by the connected SDK, verify selected session and capability, show confirmation where destructive, and record safe local outcomes. Historical sessions are read-only.

---

## 4. Performance engineering requirements

Implement these constraints incrementally, not just during final optimization.

| Area           | Design rule                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| SDK overhead   | Cheap early filters; bounded serialization; batch on count/time/byte limits; isolate instrumentation errors            |
| Disconnection  | Bounded offline queue; exponential backoff with jitter; report dropped data                                            |
| Rust ingestion | Bounded queues and concurrency; controlled overload behavior; avoid blocking the async runtime with SQLite             |
| Storage        | Batch writes, migrations, indexed session/time lookups, cursor pagination, retention and disk limits                   |
| Payloads       | Store metadata separately from large detail bodies; fetch details only when selected; truncate explicitly              |
| Frontend       | Never store entire history or full payloads in Zustand; cache only bounded pages in TanStack Query                     |
| Rendering      | Virtualize large tables, lazy-expand trees, coalesce live refreshes; no expensive animation loops                      |
| Lifecycle      | Unsubscribe, abort pending queries, clean up timers and sockets; release resources on device switches and window close |
| Observability  | Record queue depth, drops, ingestion rate, query latency and resource usage without storing sensitive content          |

### Initial engineering targets (to benchmark, not guarantees)

| Metric                  | Proposed target                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| Cold desktop startup    | Aim for under 2 seconds on documented reference hardware                                                       |
| Idle desktop memory     | Aim for under 100 MB total process-tree footprint where feasible; measure platform WebView overhead separately |
| Long session            | At least 100,000 stored events with responsive list navigation                                                 |
| Sustained ingest        | Aim for 1,000 small events/second for 60 seconds with documented workload and loss behavior                    |
| Connected clients       | Exercise at least 10 synthetic clients; confirm isolation and bounded memory                                   |
| Indexed metadata search | Aim for p95 under 100 ms on the reference dataset; measure end-to-end separately                               |
| Live view latency       | Aim for p95 under 250 ms at ordinary load                                                                      |
| UI responsiveness       | Target 60 FPS during normal scrolling where hardware allows; measure frame times under load                    |
| Mobile SDK              | Compare idle, logging, network and state workloads with SDK on/off; report JS memory/CPU/latency overhead      |
| Disk                    | Enforce configurable retention and payload quotas; demonstrate cleanup and disk-full behavior                  |

Measure release builds, with hardware, OS, SDK versions, data sizes and capture settings recorded. Count WebView child processes and avoid double-counting shared memory where measurable (e.g., PSS on Linux). Use repeatable tests, not screenshot-based estimates. Set final release gates after measuring the Sprint 01 baseline. Any missed target needs a documented reason and owner approval; never fabricate benchmark results.

---

## 5. Sprint-by-sprint roadmap

| Sprint | Goal                                        | Owner can test                                          |
| ------ | ------------------------------------------- | ------------------------------------------------------- |
| 01     | Foundation and application shell            | Native window, Figma fidelity, themes and layout        |
| 02     | Protocol, core SDK and live connection      | Connect real Expo app, receive first live log           |
| 03     | Persistent Logs inspector                   | Filter, inspect and reopen captured logs                |
| 04     | Network Requests inspector                  | Inspect real successful and failed test requests        |
| 05     | Devices and Overview                        | Switch devices and inspect accurate session metrics     |
| 06     | Zustand State inspector                     | Inspect actual state changes and supported edits        |
| 07     | Storage inspector                           | Inspect MMKV and AsyncStorage data                      |
| 08     | TanStack Query inspector                    | Observe cache and supported query actions               |
| 09     | Navigation inspector                        | Inspect routes, params and navigation actions           |
| 10     | Custom Commands                             | Run authorized typed development actions                |
| 11     | Sessions and history                        | Save, reopen, export and import local sessions          |
| 12     | Settings, privacy and connection hardening  | Configure real behavior, retention and secure transport |
| 13     | Quality, performance and release candidates | Test complete app and local installable packages        |

### Sprint 01 — Foundation, design system and desktop shell

**Goal:** Deliver a runnable Tauri desktop application that matches the approved visual design and establishes the development toolchain.

**Figma handoff:** Take the approved Cover/identity, Design Foundations, Component Library, Application Shell, First Launch and Light Mode frames from Figma. Extract semantic colors, fonts, icons, layouts, title bar, sidebar, status bar and reusable controls. Match the actual frames rather than creating a new interpretation of HUD.

**Implementation**

- Initialize the independent Git repository, pnpm/Turbo workspace, Cargo workspace and Tauri v2 React/TS app. Document Linux prerequisites (including WebKitGTK), Windows and macOS prerequisites; do not change sandbox policies.
- Pin supported Node/pnpm/Rust toolchains, configure strict TypeScript, formatting, lint, Cargo clippy and test tasks. Create CI for basic checks.
- Implement shared design tokens, theme provider (dark/light/system), accessible primitives, app shell, navigation, responsive/resizable panels, sidebar collapse, title bar and status bar.
- Implement first-launch screen and demo workspace with distinctly labeled fictional fixture data. Render Logs and Network Requests as separate routes with basic Figma-derived empty/list shells. Other routes may show a clear not-yet-implemented state rather than fake functioning controls.
- Set initial narrow Tauri capabilities, CSP and app-data directory strategy. Keep preferences local. Capture baseline release build startup and process-tree memory.

**Automated checks:** typecheck, lint, component/theme tests, route smoke tests, Rust build and initial CI.

**Owner acceptance test**

- [ ] Run `pnpm install` and `pnpm dev:desktop`; native ReactoCrown window opens without Electron or a Node runtime sidecar.
- [ ] Compare the shell, first launch and demo screens directly with approved Figma frames.
- [ ] Change theme, collapse sidebar, resize window and inspect 1440 × 900 and compact layouts; restart and confirm persisted preferences.
- [ ] Navigate to separate Logs and Network Requests entries. No Timeline, Storybook or Image Overlay.
- [ ] Verify keyboard focus and that demo data is visibly labeled.

**Exit gate:** Working desktop shell, reproducible setup, visual acceptance and baseline measurements recorded. No real device connectivity promised yet.

### Sprint 02 — Independent protocol, connection server and core SDK

**Goal:** Connect a real Expo development application to ReactoCrown and display its first authenticated live log event.

**Figma handoff:** Take First Launch/Connection Setup, device selector, connection status, pairing dialog and connecting/disconnected/reconnecting/port-error states from Figma. Replace any Reactotron-compatible setup copy with the new ReactoCrown SDK instructions.

**Implementation**

- Build canonical v1 schemas, TS protocol package and Rust wire types with shared valid/invalid fixtures. Define handshake, capabilities, event batches, heartbeat, version rejection, reconnect and sequence/loss semantics in `docs/architecture/protocol.md`.
- Build Tokio/Axum loopback WebSocket server (9090 default), authentication/pairing, handshake rate limits, bounded queues, max frame size, per-connection cancellation and graceful shutdown. Do not enable LAN mode yet.
- Implement `@reactocrown/core`: transport abstraction, lifecycle, bounded offline queue, safe serialization, redaction, batching and reconnect with jitter. Implement `@reactocrown/react-native` connection and explicit `info()`/`log()` API; disabled mode is inert.
- Create real Expo playground development build, SDK workspace integration, connection configuration screen and sample-log button. Use a stable supported Expo SDK, not a beta upgrade. Add a deterministic synthetic client for contract and load tests.
- Connect Tauri commands/channels to device status and a small bounded live preview. Status bar and onboarding reflect the actual server state. Show port conflict and unsupported protocol clearly.

**Automated checks:** cross-language schema fixtures, unauthorized/oversized/malformed messages, reconnect, queue overflow, disabled SDK and handshake-to-UI integration. Test client teardown and duplicate connect calls.

**Owner acceptance test**

- [ ] Start `pnpm dev:desktop`; observe real server status and pairing setup.
- [ ] Build/start playground using documented commands (`pnpm playground:android`, then `pnpm dev:playground` for later launches). For Android connected via ADB, run `adb reverse tcp:9090 tcp:9090` with the selected port and use loopback host in the playground.
- [ ] Pair using the generated development credential and press the playground's sample-log button; see the actual log and correct device identity in ReactoCrown.
- [ ] Restart the app/server, observe reconnect, and confirm invalid credentials or incompatible protocol are rejected.
- [ ] Occupy the listening port temporarily and verify the Figma error state; release it and reconnect.

**Exit gate:** Actual SDK-to-Rust-to-Tauri-to-React communication works on the tested Android setup. No Reactotron packages, protocol or compatibility code. Full persistent logs arrive next sprint. Record iOS as untested unless tested on macOS/device.

### Sprint 03 — SQLite event storage and Logs inspector

**Goal:** Deliver the first complete, production-quality debugging workflow: capture and inspect real application logs with bounded memory and persistence.

**Figma handoff:** Take Logs, toolbar/filter variants, log row, details/stack trace, pause/auto-scroll, empty/error/no-results and export states from Figma.

**Implementation**

- Add SQLite migrations for applications/devices/sessions and captured log events. Use a dedicated database worker with batched writes, indexed session/time queries, cursor pagination and a configurable retention baseline. Persist only sanitized, bounded data. Handle storage errors visibly.
- Define normalized log types, severity, timestamps, source, structured arguments and safe stack traces. Implement explicit logging plus opt-in reversible console interception preserving original console behavior. Prevent recursive capture, duplicate hooks after Fast Refresh, and serialization errors with circular/large objects.
- Build complete Logs screen: level/source filters, text search, timestamp options, live pause/resume, auto-scroll, word wrap, selected-row inspector, expandable values, copy, stack trace, repeated-message grouping where adjacent events qualify, clear and sanitized export. Preserve capture while live view is paused and label it accurately; clear removes only the scoped logs and requires appropriate confirmation.
- Use TanStack Virtual and metadata-only pages. Load full detail on demand and cap client caches. Coalesce live updates and surface loss/truncation indicators.
- Extend playground with all log levels, nested/circular objects, an error stack and controlled burst generation.

**Automated checks:** storage migrations/reopen, cursor boundaries, session scoping, redaction, retention, serialization, listener lifecycle, filter/search and a high-volume fixture test.

**Owner acceptance test**

- [ ] Connect playground, generate logs of each level and verify filtering, search and counts against generated data.
- [ ] Inspect nested objects and stack traces, copy values and test long messages.
- [ ] Pause live view, generate events, resume; toggle auto-scroll and verify no duplicates or hidden loss.
- [ ] Generate at least 10,000 synthetic logs; scroll/search and confirm UI remains responsive. Inspect process memory and drop indicators.
- [ ] Restart desktop and verify previously saved logs can be reopened through a basic last-session selector; export sanitized logs and clear only the selected session's logs.

**Exit gate:** Real logs persist across restarts, filtering and inspection work, and measured high-volume behavior is documented. Full session library follows in Sprint 11.

### Sprint 04 — Network Requests inspector

**Goal:** Deliver a separate flagship network debugging screen backed by real SDK instrumentation.

**Figma handoff:** Take Network Requests table, compact summary, method/status labels, filter bar, selected-row states and right/bottom inspector variants. Use approved Overview, Headers, Payload, Response and Timing tabs, including pending, failed, redacted, unavailable and oversized response states.

**Implementation**

- Create network start/completion/failure/cancellation messages with correlation IDs. Add SQLite network metadata and sanitized detail storage, indexed by session and request ID. Handle out-of-order/duplicate completion, unfinished requests and disconnects.
- Implement opt-in reversible Fetch and XMLHttpRequest instrumentation in the RN SDK; verify Axios through supported underlying adapters. Avoid double-capturing fetch implemented via XHR. Preserve original response, cancellation, errors and application behavior. Do not consume the app's response stream; cap or skip unsupported/large/streaming payloads rather than reading arbitrary data in full.
- Metadata by default: method, sanitized URL, status, duration, available size and timestamps. Body capture is opt-in and bounded; redact headers and JSON/query/form fields before transmission. Clearly label unsupported native networking, unavailable size and timings. Do not invent DNS/TLS/TTFB breakdowns.
- Build real request table with search, method/status/type filters, sorting, column resize/visibility, pause/resume live view, preservation preference, clear and export. Implement detail tabs, safe JSON/raw view, lazy payload loading, copy URL and sanitized cURL export. No request replay. Never include secret headers in export.
- Create deterministic local fixture HTTP API for 200, 201, 404, 500, timeout/cancel, delayed and oversized cases. Use fictional data and a documented dev-only local port; configure ADB reverse for that port as needed.

**Automated checks:** Fetch/XHR/Axios behavior and deduplication, abort/error, redaction, truncation, response readability, request correlation, SQL filtering and detail loading.

**Owner acceptance test**

- [ ] Trigger successful, failed, delayed and cancelled requests from the playground. Verify each appears once with correct state and duration.
- [ ] Inspect headers, request body, response and available timing. Confirm metadata-only defaults; enable synthetic body capture explicitly and inspect it.
- [ ] Send fake authorization/cookie/password/PIN values and confirm they never appear in captured SQLite data, UI or exports.
- [ ] Test a large response, ensure original app receives its full result while the inspector shows truncation/unavailable state and does not freeze.
- [ ] Filter, sort, resize columns, reposition inspector, copy sanitized cURL, and restart/reopen captured data. Logs remain separate.

**Exit gate:** Real test requests are correctly correlated, instrumented without altering app behavior, and captured safely. Document coverage limits rather than claiming visibility into all native traffic.

### Sprint 05 — Device management and real Overview

**Goal:** Support multiple applications/devices and expose reliable metrics for the selected debugging session.

**Figma handoff:** Take device switcher/management dialog, connected/reconnecting/disconnected states, Overview metrics, application information, activity charts and recent error/request sections from Figma.

**Implementation**

- Extend authenticated connection/session lifecycle for multiple concurrent clients, stable identity, local display aliases, reconnect, disconnect/revoke, connection duration and reported capabilities. Use distinct session scope per client; define reconnection versus new session rules.
- Implement device selector, management dialog, clear active context and unavailable integration indicators. Isolate cached data, subscriptions and async requests during rapid device switches.
- Build actual Overview aggregates from SQLite/core counters: log count, warnings/errors, network count, failures, pending, duration, connected count, recent errors/failed requests, lightweight bounded activity and status charts. Use “Not reported” for missing SDK/device metadata. No unified timeline.
- Add multiple-client test tooling with distinct names, session IDs, synthetic logs and requests; add playground configuration for two device instances.

**Automated checks:** concurrent client isolation, reconnect identity, stale responses, aggregate correctness, device switch cancellation and disconnect permissions.

**Owner acceptance test**

- [ ] Connect two distinct playgrounds or one playground plus a synthetic client. Verify both connections and capability indicators.
- [ ] Generate different logs/network traffic; switch between devices quickly and verify no mixed rows or counts.
- [ ] Compare Overview metrics against known generated events; open a recent error/request in its correct inspector.
- [ ] Disconnect one client, reconnect and verify expected session behavior. Other device remains unaffected.
- [ ] Run a 10-client synthetic smoke test and observe status, memory and error handling.

**Exit gate:** Reliable multi-device isolation and real Overview; no static analytics placeholders in live mode.

### Sprint 06 — Zustand State inspector and first-party extension lifecycle

**Goal:** Inspect actual application state using our own modular Zustand integration.

**Figma handoff:** Take State Inspector, store selector, expandable tree, detail/diff panel, changed-value highlight, unsupported state and edit confirmation frames from Figma.

**Implementation**

- Finalize typed first-party extension lifecycle (register, capabilities, start, stop, event publication, supported actions), without a marketplace or dynamic code execution. Create `@reactocrown/zustand` with Zustand as a compatible peer dependency.
- Register named stores, obtain bounded/redacted initial snapshots, subscribe to changes, batch or coalesce updates, and include revisions. Use bounded diffs or replacement snapshots as appropriate; support resync when a revision is missed. Unsubscribe on teardown/Fast Refresh.
- Add SQLite/current-state storage with controlled history for previous values and diffs. Never serialize functions or arbitrary application objects without safe handling. Mask configured sensitive paths before they leave the client.
- Implement list of registered stores, search, typed lazy tree, previous/current values and diff where captured, copy value/path, refresh and supported read-only inspection. Optional developer-enabled state edits must use an adapter-defined allowlist and validated values; no arbitrary property or code execution.
- Add playground with multiple stores and controls for frequent updates, nested objects and a fake sensitive field.

**Automated checks:** subscription teardown, snapshot/diff reconstruction, revision gaps, circular values, redaction, disabled edits, invalid edits and session isolation.

**Owner acceptance test**

- [ ] Register two playground Zustand stores and observe real initial state, then modify fields in the app.
- [ ] Verify nested values, types, changed values and diffs; search and copy a path.
- [ ] Generate rapid updates and reconnect; verify final state matches the app and UI remains responsive.
- [ ] Confirm fake secrets are masked before capture, and edits are unavailable by default.
- [ ] Enable one explicitly allowed synthetic edit, confirm it from the inspector, and verify the actual app state updates. Invalid values fail safely.

**Exit gate:** First-party extension contract tested, Zustand working end to end; no Redux or compatibility adapters.

### Sprint 07 — MMKV and AsyncStorage inspector

**Goal:** Provide safe, efficient inspection of registered development storage instances.

**Figma handoff:** Take Storage Inspector, provider/instance selector, key/value table, detail pane, search, edit/delete dialogs, sensitive-value and empty/unsupported states from Figma.

**Implementation**

- Create separate `@reactocrown/mmkv` and `@reactocrown/async-storage` packages using compatible peer dependencies. Register actual instances/providers explicitly. Install compatible native packages in the playground with Expo tooling and rebuild the development client as required.
- Define capability-aware paginated key listing, value fetching and refresh. Fetch details lazily; bound item sizes, serialization and key counts. Do not read SecureStore or unrelated instances automatically. Report which data types each adapter can access.
- Build storage provider selector, key/value preview/type/size table, search, refresh, raw/JSON detail, copy and sanitized export. Show unsupported types and masked values explicitly.
- Implement optional developer-enabled add/edit/delete/clear actions limited to the registered provider, supported data types and explicitly allowed keys; confirmation for destructive actions, result acknowledgement and refresh. Preserve read-only mode by default. Use synthetic storage keys only in playground tests.

**Automated checks:** adapter operations, pagination, type preservation, redaction, large values, rejection of disallowed operations and provider isolation.

**Owner acceptance test**

- [ ] Build the playground development client with actual MMKV and AsyncStorage; populate sample values from the app.
- [ ] Inspect both providers, search keys, open JSON and primitive values, and verify types and size reporting where supported.
- [ ] Test large/masked values and confirm no eager full-store load or secret leakage.
- [ ] Verify mutations are disabled by default; enable a test instance and exercise edit/delete/clear confirmations against fictional keys.
- [ ] Switch devices and restart desktop; stored history, if captured, is read-only and clearly labeled.

**Exit gate:** Both integrations work with real storage libraries on the tested Expo build; unsupported platform/version limitations documented.

### Sprint 08 — TanStack Query inspector

**Goal:** Inspect real query and mutation caches and perform explicitly supported development cache actions.

**Figma handoff:** Take Queries and Mutations tabs, status indicators, query list, details, cache actions, error and missing-integration states from Figma.

**Implementation**

- Build `@reactocrown/react-query` against the supported TanStack Query public APIs. Register a QueryClient, subscribe to query/mutation cache changes, send bounded snapshots/updates, and dispose subscriptions reliably. Use a stable serialized query identity; do not depend on private internal structures.
- Capture status, fetch status, stale/fresh state, active/inactive/observer information and timestamps when available. Bound and redact query keys, cached data, mutation variables and errors; avoid accidental full-cache copies every tick.
- Build query/mutation lists, filters/search, lazy cache detail, status and error displays. Show missing adapter or unavailable information clearly.
- Support explicit refetch/invalidate/reset/remove actions when permitted by the client and query state; confirmation for destructive operations. No arbitrary mutation execution or replay. Tie result to the selected client/query and refresh cache view.
- Extend playground with successful, slow, failed, stale and inactive queries plus synthetic mutations against the fixture API.

**Automated checks:** lifecycle, status mapping, snapshot resync, redaction, action authorization, action results and query/client isolation.

**Owner acceptance test**

- [ ] Register the real playground QueryClient and verify query and mutation states during success, loading, failure and stale transitions.
- [ ] Inspect cached values and metadata, search/filter, and verify query keys and errors are sanitized.
- [ ] Enable allowed cache actions and test refetch/invalidate/remove; check actual app cache behavior.
- [ ] Switch devices, disconnect, and verify historical data cannot trigger commands.

**Exit gate:** TanStack Query integration works against real public APIs with no dependency on Reactotron or Expo DevTools plugins.

### Sprint 09 — Expo Router / React Navigation inspector

**Goal:** Provide accurate route inspection and navigation-specific history.

**Figma handoff:** Take Navigation Inspector, route tree, stack/tabs, current route, parameters and navigation action history frames from Figma.

**Implementation**

- Implement `@reactocrown/navigation` with explicit integrations using supported Expo Router and React Navigation hooks/APIs. Capture current route and available navigation state through stable public interfaces. Document differences in capabilities; never fabricate unavailable stack or actions.
- Send initial state and bounded route-change/action records, including redacted parameters and timestamps. Avoid navigation interception that changes app behavior; clean up listeners on remount.
- Build nested hierarchy, active route, previous route, stack/tab details, parameter inspector and navigation-only history with lazy rows. Provide clear unsupported/missing capability states. No global Timeline and no arbitrary remote navigation in MVP.
- Add nested Expo Router routes in the playground and, if needed, a small dedicated React Navigation fixture. Test dynamic routes and tab/stack transitions.

**Automated checks:** nested route normalization, missing metadata, param redaction, listener teardown, history cap and reconnect snapshots.

**Owner acceptance test**

- [ ] Navigate across nested screens, tabs and dynamic routes in the Expo playground and verify current route updates.
- [ ] Compare available hierarchy and stack with the real app. Inspect parameters and confirm sensitive test parameters are removed.
- [ ] Use back navigation and reload; verify no duplicate listeners or invented actions.
- [ ] Verify missing integrations have appropriate Figma empty states and that navigation history remains confined to this feature.

**Exit gate:** Expo Router verified; React Navigation support only marked complete if tested with its real fixture. Document any API limitations.

### Sprint 10 — Custom Commands

**Goal:** Allow a paired developer to run explicitly registered, typed development actions and inspect their outcomes safely.

**Figma handoff:** Take Custom Commands list, parameter form, confirmation dialog, executing/success/error/timeout and no-commands states from Figma.

**Implementation**

- Add SDK command registration/unregistration with unique IDs, descriptions, supported parameter types/schema, permission flags and optional shortcut metadata. Reject unsupported schema or duplicate IDs; no arbitrary eval, shell execution or remote code loading.
- Add correlated command request/result protocol, per-session authorization, input validation on both sides, request deduplication, execution timeout, bounded response and safe error reporting. Never automatically retry a possibly executed mutation after a timeout; show unknown outcome where applicable.
- Build command list, typed parameter inputs, destructive confirmation, loading state, returned result, safe execution history within Commands and copy action. Disable when disconnected, historical or unsupported. Register explicit commands in the playground: refresh demo config, toggle a fake development flag, reset fictional state.
- Add state/storage/query action results to the shared command infrastructure only where it reduces duplication without breaking existing flows.

**Automated checks:** schema validation, unsupported IDs, wrong session, expired authorization, duplicates, timeout, cancellation/disconnect behavior and redacted results.

**Owner acceptance test**

- [ ] Connect and verify only registered commands appear; execute a parameterized harmless command and observe the app result.
- [ ] Try invalid input, thrown error and slow command; verify correct errors and no automatic rerun.
- [ ] Test destructive confirmation and cancel it; confirm nothing executes until approved.
- [ ] Disconnect or open a historical session; command controls become unavailable.

**Exit gate:** Authorized real command execution works with bounded results and no generic execution channel.

### Sprint 11 — Sessions, persistence, import/export and search

**Goal:** Manage complete local debugging sessions without requiring a connected application.

**Figma handoff:** Take Sessions library, active/historical distinction, rename/delete, import/export, historical workspace, storage usage and relevant search states from Figma.

**Implementation**

- Complete session lifecycle and metadata: name, app/device, platform, start/end, counts, disk size and status. Define crash recovery and reconnect behavior; mark interrupted requests/sessions accurately.
- Build session library with pagination/search, rename, open and delete. Use the existing inspector layouts for historical data; show unavailable uncaptured data instead of reconstructing it. Never permit remote commands, editing or refetch from history.
- Define versioned portable export format with sanitized metadata and captured details only. Implement bounded streaming import/export, schema validation, version compatibility and import size limits. Use scoped Tauri file dialogs; reject malformed files and unsafe paths, no arbitrary code execution. No cross-session secret or credential export.
- Implement indexed search within Logs/Network and scoped command palette navigation as approved. Maintain separate pages, not an aggregated timeline. If approved Figma includes global search results, return feature-separated result groups with bounded metadata only.
- Enforce per-session and overall retention rules, clear/delete behavior, disk usage and cleanup; explain that deletion from the app is not a guarantee of forensic erasure.

**Automated checks:** migrations, export/import round trip, duplicate import strategy, corrupt/oversized import, deleted-session cache invalidation, recovery, storage limits and historical read-only actions.

**Owner acceptance test**

- [ ] Create two live sessions, disconnect and reopen each from the library after desktop restart.
- [ ] Verify logs/network and previously captured inspector data, counts, historical indicators and disabled remote actions.
- [ ] Export one sanitized session, import it into a clean test profile, and compare expected data and totals.
- [ ] Rename/delete a test session and verify its data disappears from normal UI/search; ensure other session remains intact.
- [ ] Try an invalid import and low retention threshold; verify clear error/cleanup behavior without freezing.

**Exit gate:** Complete local session workflow, safe export/import and bounded storage. No cloud synchronization.

### Sprint 12 — Settings, privacy, secure connections and final MVP interactions

**Goal:** Make every exposed setting functional and ensure capture and connection controls are secure, understandable and persistent.

**Figma handoff:** Take Settings categories, privacy/capture controls, connection authorization dialogs, shortcuts, About, remaining light-mode frames and edge states from Figma.

**Implementation**

- Implement typed/versioned settings and safe defaults. Appearance (theme, supported accent/density/font preferences), launch preferences, shortcuts, connection port/start/stop, capture limits, retention and privacy rules must change real behavior. Hide/disable any unsupported preference and report why; no decorative settings switches.
- Apply capture configuration to SDK through a narrowly defined, authorized control channel where supported; client-side limits always win over remote requests to widen capture. Redaction remains active before queue/transmission; changes do not retroactively restore redacted data. Document whether changing rules affects old captures.
- Finish pairing, revocation, expired tokens, reconnect, rate limits and connection error copy. Implement optional LAN mode only with authenticated TLS, verified server certificate trust on RN and explicit opt-in. Test on a trusted local network. If secure physical-device setup cannot be completed, ship loopback/ADB mode only, hide LAN controls and record owner-approved limitation. Never offer insecure LAN as a fallback.
- Add production SDK integration guidance and test disabled mode in release build; verify no sockets/interceptors/timers and investigate bundle exclusion. Complete privacy documentation, local data management, command palette, keyboard shortcuts, error boundaries, toasts and Figma accessibility/contrast states.
- Review dependency licenses, network exposure and Tauri IPC permissions. Implement no telemetry by default and no account requirement.

**Automated checks:** settings migration, invalid port, server restart, persisted settings, policy precedence, revoke/reauth, LAN security where enabled, production-disabled runtime, privacy regression fixtures and unsupported capability UI.

**Owner acceptance test**

- [ ] Change theme, density, font size, shortcuts and supported startup preferences; restart and verify persistence.
- [ ] Change port, reconnect and revoke a paired device; verify it cannot send data without reauthorization.
- [ ] Configure payload/retention limits and redaction rules, generate synthetic secrets/oversized events, and inspect persisted/exported data.
- [ ] Verify local-only default; if LAN is implemented, pair a physical device over authenticated TLS and reject an untrusted certificate/client. Otherwise confirm LAN is unavailable rather than insecure.
- [ ] Run production-disabled playground build and verify ReactoCrown receives no captured events or connection attempts.
- [ ] Review remaining Figma states, keyboard navigation and About/licenses page.

**Exit gate:** MVP settings and privacy are functional. All security-critical limitations and any deferred secure LAN support are explicitly approved before release work.

### Sprint 13 — Performance, QA, documentation and release candidates

**Goal:** Deliver a tested, installable MVP with independently usable SDK packages, repeatable benchmarks and release documentation.

**Figma handoff:** Reopen all approved Figma frames and interactive flows. Compare actual screens in both themes and target window sizes; fix fidelity, alignment, typography, interaction and edge-state defects without redesigning approved flows.

**Implementation**

- Run full regression suite; add missing test coverage for protocol drift, reconnection, high traffic, invalid data, privacy, concurrent sessions, persistence and production-disabled SDK. Test fresh install and upgrade/migration from earlier local builds.
- Run repeatable release-build benchmarks defined in Section 4, including 100,000 stored events, 1,000 small events/sec workload, ten clients, large payloads, repeated inspector/device switching and long idle/reconnect cycles. Compare against Sprint 01 baseline; profile and address measured bottlenecks. Verify queues/caches/disk quotas remain bounded. Report dropped events and actual latency, not just throughput.
- Audit Tauri capabilities/CSP, dependencies and licenses, token handling, import limits, redaction, SDK package artifacts and release build behavior. Fix release-blocking defects. Use only synthetic data.
- Configure Tauri distribution for Linux, Windows and macOS. Produce local Linux package(s) appropriate for supported distro; verify install/uninstall and normal non-root launch without disabling security. Build other OS artifacts on native CI/runners and test on actual systems where available. Do not claim cross-platform support solely because compilation passes.
- Prepare npm package builds, types, exports, peer dependency ranges, package smoke tests and local tarballs. Install a tarball into an independent test Expo project and validate setup without workspace aliases. Keep package names subject to owner approval; do not publish to npm/GitHub automatically.
- Document quick start, SDK integration, each extension, connection/pairing, limits, troubleshooting, supported OS/Expo/RN/library versions, privacy and release process. Include Figma fidelity report, benchmark results, known issues and launch checklist. No auto-updater unless separately approved and signed infrastructure is available.

**Automated checks:** full CI matrix, Rust and TypeScript tests, contract and integration tests, packaged SDK smoke tests, release build, benchmark regression checks and available platform smoke tests.

**Owner acceptance test**

- [ ] Install the Linux release candidate on Ubuntu, launch as normal user, pair the playground and complete the full Figma MVP workflow.
- [ ] Capture logs and requests; inspect state, storage, queries and navigation; execute an approved custom command; switch devices and reopen/export/import a session.
- [ ] Test fresh install, upgrade, restart, disconnected mode, invalid import, privacy controls and production-disabled SDK.
- [ ] Review recorded memory/CPU/startup/search/ingestion benchmarks and compare with target budgets. Verify responsive high-volume UI and bounded storage.
- [ ] Install the locally packed SDK into a clean Expo application and follow the README without monorepo-only setup.
- [ ] Review Windows/macOS/iOS results or explicit untested status; review release blockers and package-name availability.

**Exit gate:** Owner-approved release candidate, tested platform matrix, reproducible packaging, benchmark report, documented limitations and no unresolved critical security/data-integrity defects. Public release/publishing requires separate approval.

---

## 6. Developer commands and test strategy

Create stable root scripts incrementally. The following are the intended command names, not claims that they already exist. In the sprint report, list which are available and their exact invocation.

```bash
pnpm install
pnpm dev:desktop           # Tauri native development window
pnpm dev:playground        # Expo Metro development server
pnpm playground:android    # Build/run Android development client
pnpm playground:ios        # Build/run iOS development client on macOS
pnpm dev:fixtures          # Synthetic local test API and/or clients
pnpm check                 # Formatting check, lint, TS typecheck and Rust checks
pnpm test                  # Unit and component tests plus Rust tests
pnpm test:contracts        # Rust/TypeScript wire fixtures
pnpm test:integration      # SDK/server/storage end-to-end tests
pnpm bench                 # Repeatable performance workloads
pnpm build:desktop         # Local release package for current OS
pnpm build:sdk             # Compile and package SDK libraries
```

For Android USB/emulator testing (change the port if configured differently):

```bash
adb devices
adb reverse tcp:9090 tcp:9090
# Use adb -s DEVICE_SERIAL reverse ... when multiple devices are connected.
# Reverse the local fixture API port as well when testing network capture.
```

The playground's development-only connection configuration must use the authorized desktop pairing credential. Do not hard-code reusable production credentials into SDK examples. iOS simulator/device tests require supported Apple tooling; Linux cannot compile a native iOS development build locally.

### Test layers

| Layer                      | Purpose                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------ |
| Rust unit tests            | Validation, normalization, authorization, retention and domain invariants            |
| TS SDK unit tests          | Lifecycle, serializer, batching, redaction, capture and extension teardown           |
| Shared contract fixtures   | Compatible envelopes and invalid cases across Rust and TS                            |
| Server/storage integration | Real loopback WebSocket, concurrent clients, SQLite migrations, restart and overload |
| React UI tests             | Filters, states, selection, accessible keyboard interactions and detail rendering    |
| Actual Expo playground     | Verify mobile runtime behavior, real library integrations and native dev builds      |
| Native desktop smoke       | App startup, dialogs, IPC, packaging and platform-specific WebView behavior          |
| Performance                | Repeatable synthetic load plus real-device SDK overhead measurements                 |

Do not treat passing browser component tests or synthetic transport tests as evidence that an untested native runtime works.

---

## 7. Required sprint completion report

After each sprint, create `docs/sprints/sprint-NN.md` using this structure:

```markdown
# Sprint NN — Title

## Goal and status

Completed / partially completed / blocked, with explanation.

## Figma references

Frame names/links or node IDs, inspected variants, and visual QA results.
List any inaccessible frames or approved deviations.

## Implemented

Concrete working features and important files/modules changed.

## Architecture and dependency decisions

New dependencies, why they are needed, versions, trade-offs and migrations.

## How to run

Exact commands, prerequisites and safe test configuration.

## Automated verification

Commands executed, actual outcomes, failures and skipped checks.

## Manual acceptance checklist

Numbered actions, expected visible behavior and test data.

## Performance and privacy

Measured observations, known limits, data-handling checks, regressions.

## Known limitations and blockers

Explicitly list unimplemented or unverified behavior and affected platforms.

## Owner acceptance

Pending / accepted / changes requested. Do not self-approve on behalf of owner.
```

Attach screenshots or saved visual comparison references where available. The final agent response should summarize the report, explain how the owner can test the result immediately, and stop. No next sprint until explicit acceptance.

## 8. Suggested prompt to execute each sprint

Copy this prompt into your coding agent, changing the sprint number and adding your approved Figma file link:

> Read `ReactoCrown_MVP_Implementation_Plan.md` and the existing repository. Execute **Sprint 01 only**. Take the approved design directly from Figma: [FIGMA_FILE_LINK]. Follow the sprint's goal, Figma handoff, implementation requirements, automated checks, and acceptance criteria. Preserve the existing architecture and previous accepted work. Write clean, readable, typed, maintainable code and add meaningful tests. Prioritize low memory usage, responsive rendering, and safe local-first data handling. Do not invent UI or claim tests that you did not run. Do not use any Reactotron SDK, compatibility layer, or copied source. At the end, run all applicable checks, create the sprint report, provide exact launch commands and a manual test checklist, explain blockers or limitations, and stop for my approval. Do not start the next sprint.

For subsequent sprints, include the previous sprint report and tell the agent which sprint was accepted. If testing reveals defects, ask it to fix the current sprint before moving on.

---

## 9. Technical references

Use official documentation when validating implementation details and dependency compatibility. Do not blindly install the newest version of every package.

- Tauri v2: https://v2.tauri.app/
- Tauri streaming channels: https://v2.tauri.app/develop/calling-frontend/
- Expo monorepos: https://docs.expo.dev/guides/monorepos/
- Expo development builds: https://docs.expo.dev/develop/development-builds/introduction/
- Local Expo builds: https://docs.expo.dev/guides/local-app-development/
- Visual reference (not a replacement for approved Figma): https://seantheme.com/hud-react/ai

**Planning assumptions:** The Figma MVP is already approved, but its actual frames were not provided for this implementation plan. The implementing agent must inspect them during each sprint. Dependency versions, package-name availability, secure LAN feasibility and non-Linux platform test access remain to be validated. The roadmap prioritizes working vertical slices, independent SDK ownership and measurable performance over adding speculative features.
