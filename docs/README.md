# ReactoCrown Documentation

Start with the root [README](../README.md) to connect your React Native app.
See the [desktop README](../apps/desktop/README.md#development) to run
ReactoCrown from source and [CONTRIBUTING.md](../CONTRIBUTING.md) to test the
playground or work on the project.

## Guides

- [Prerequisites](prerequisites.md) — Linux, Windows and macOS development
  setup.
- [Desktop architecture](architecture/desktop-shell.md) — desktop shell,
  embedded server manager, IPC/channel bridge and security boundaries.
- [Protocol v1 and connection security](architecture/protocol.md) — wire
  contract, pairing, bounds, loss semantics and SDK surface.
- [Log storage and Logs inspector](architecture/log-storage.md) — SQLite
  worker, schema, bounds, cursors, retention, export, console hook and Logs UI.
- [Network capture and Network Requests inspector](architecture/network-capture.md) —
  network wire events, opt-in fetch/XHR/Axios and WebSocket lifecycle
  instrumentation, bounded SQLite network storage, loopback fixture API and
  the Network Requests UI.
- [Multi-device lifecycle and Overview](architecture/devices-overview.md) —
  device identity/reconnect rules, local aliases, active-device switching,
  Overview aggregates/charts and synthetic client tooling.
- [Zustand State inspector and extension lifecycle](architecture/state-inspector.md) —
  typed extension contract, `@reactocrown/zustand`, state protocol events and
  edit control messages, SQLite migration 4, Tauri commands and State UI.
- [Storage inspector](architecture/storage-inspector.md) — `@reactocrown/mmkv`
  and `@reactocrown/async-storage` providers, lazy paginated keys/values,
  confirmed allowlisted mutations, storage protocol messages, SQLite migration
  5, Tauri commands, Storage UI and playground storage lab.
- [TanStack Query inspector](architecture/query-inspector.md) —
  `@reactocrown/react-query`, bounded query/mutation metadata, lazy bounded
  details, allowlisted refetch/invalidate/reset/remove actions,
  SQLite migration 6, Tauri commands and the Queries UI/playground lab.
- [Navigation inspector](architecture/navigation-inspector.md) —
  `@reactocrown/navigation`, explicit Expo Router hook bridge and React
  Navigation ref integration, bounded nested route hierarchy/params,
  navigation-only observed history, SQLite migration 7, Tauri commands and the
  Navigation UI/playground routes/fixture.
- [Custom Commands inspector](architecture/commands-inspector.md) —
  `client.registerCommand`, explicit typed parameter schemas, bounded registry
  snapshots and correlated execution results, live-session authorization,
  confirmation/unknown-outcome handling, SQLite migration 8, Tauri commands and
  the Commands UI/playground lab.
- [Sessions library and archives](architecture/sessions.md) — session
  lifecycle/status/recovery, rename/delete/retention/quotas, est. disk usage,
  `reactocrown.session.v1` bounded export/import with Rust-only scoped dialogs,
  FTS5 indexed Logs/Network search and feature-separated command palette results.
- [Settings, privacy and secure connections](architecture/settings-and-privacy.md) —
  preferences schema, runtime application to storage/SDK/server, capture
  policy control message, exclusion rules, revocation, pairing TTL, local data
  deletion and Settings UI.
- [Dependency licenses](licenses.md) — Sprint 12/13 runtime license audit.
- [SDK integration guide](sdk/integration.md) — independent Expo app setup with
  local tarballs, extensions, limits, privacy and troubleshooting.
- [Release and packaging guide](release.md) — platform matrix, build/package
  commands, SDK tarballs, security checklist and known launch issues.
- [Figma fidelity report](figma-fidelity.md) — Sprint 13 QA review and blocked
  visual acceptance items.
- [Sprint 13 benchmark report](benchmarks/sprint-13.md) — measured storage/server/SDK
  results, environment and target comparison (raw JSON alongside).
- [Desktop app README](../apps/desktop/README.md) — desktop-specific layout,
  commands and security notes.

## Plans

- [Plans index](plans/README.md) — how planning documents are used.
- [MVP project plan](plans/project-plan.md) — product scope, architecture,
  sprint roadmap and quality gates.
- [Figma design brief](plans/figma-design.md) — approved HUD Minimalism visual
  direction and design requirements.

## Sprint reports

- [Sprint 01](sprints/sprint-01.md) — foundation, design system and desktop
  shell.
- [Sprint 02](sprints/sprint-02.md) — protocol, core SDK, server and live
  connection.
- [Sprint 03](sprints/sprint-03.md) — SQLite log storage and Logs inspector.
- [Sprint 04](sprints/sprint-04.md) — network capture and Network Requests
  inspector.
- [Sprint 05](sprints/sprint-05.md) — multi-device lifecycle, local aliases and
  real Overview.
- [Sprint 06](sprints/sprint-06.md) — Zustand State inspector, first-party
  extension lifecycle and state persistence.
- [Sprint 07](sprints/sprint-07.md) — MMKV and AsyncStorage storage inspector,
  lazy paginated inspection, confirmed mutations and storage persistence.
- [Sprint 08](sprints/sprint-08.md) — TanStack Query inspector, `@reactocrown/react-query`,
  bounded cache metadata/details, allowlisted cache actions and playground lab.
- [Sprint 09](sprints/sprint-09.md) — Navigation inspector,
  `@reactocrown/navigation`, Expo Router bridge + React Navigation ref
  integration, bounded route hierarchy/params/history, SQLite migration 7 and
  nested playground routes/RN fixture.
- [Sprint 10](sprints/sprint-10.md) — Custom Commands inspector,
  `client.registerCommand`, typed parameter forms, destructive confirmation,
  correlated timeout/no-retry outcomes, SQLite migration 8 and playground lab.
- [Sprint 11](sprints/sprint-11.md) — Sessions library, lifecycle/recovery and
  retention quotas, versioned bounded session archives with Rust-only native
  dialogs, FTS5 indexed Logs/Network search and scoped command palette groups.
- [Sprint 12](sprints/sprint-12.md) — Settings schema v2, capture/privacy policy
  enforcement, SDK capture policy control channel, revocation/pairing lifetime
  and complete Settings UI.
- [Sprint 13](sprints/sprint-13.md) — QA/regression coverage, release benchmarks,
  SDK package/tarball smoke build, release/CI documentation and platform audit
  (native Linux package/device run blocked in this environment).
- [Sprint 14](sprints/sprint-14.md) — raw sensitive-value capture preference,
  Settings toggle, capture-policy field and SDK/engine propagation tests.
- [Sprint 15](sprints/sprint-15.md) — request/response body capture enabled by
  default within bounded limits, playground toggle default and desktop copy.
- [Sprint 16](sprints/sprint-16.md) — full network capture without truncation:
  large bearer headers/bodies/URLs/arrays retained with raised protocol and
  storage safety ceilings and `too_large` omission above caps.
- [WebSocket connections in Network Requests](sprints/websocket-connections.md) —
  opt-in SDK WebSocket lifecycle capture, additive protocol events, storage
  migration 11, desktop filter/detail/live rows, fixture `WS /v1/ws` endpoint
  and playground controls (desktop server `0.2.0`).
- [Sprint 01 visual captures](screenshots/sprint-01/) — application and
  reference screenshots.
- [Sprint 02 Figma references](screenshots/sprint-02/) — approved connection
  setup and connection states captures.
- [Sprint 03 Figma references](screenshots/sprint-03/figma/) — approved Logs,
  toolbar, inspector and edge-state captures.
- [Sprint 04 captures](screenshots/sprint-04/) — Network Requests preview and
  verification captures (Figma frames inspected via Figwright before plugin
  disconnect; see the sprint report for references).

Plans describe intended work; sprint reports record what was actually
delivered. When they disagree, the code and latest sprint report reflect the
current state.
