# Navigation inspector (Sprint 09)

> **Privacy default update:** Desktop preferences default to **Show sensitive
> values** on (`revealSensitiveValues: true`). The redaction/masking described
> below applies when that preference is off (plus explicit SDK redaction config,
> pairing-credential masking, bounds, excluded endpoints and mutation
> authorization, which remain active in both modes). Raw rows stored while reveal
> is on are masked at the desktop IPC boundary when the setting is turned off and
> remain on disk until sessions are deleted; exports and imports always redact.

Status: implemented on Linux with automated SDK/Rust/UI tests, loopback
integration, web bundle and Android Metro export verification. Figma visual
acceptance remains blocked (no Figma connection/exports in this environment);
see `docs/sprints/sprint-09.md`.

## First-party package

`@reactocrown/navigation` (`packages/navigation`) is an independent,
MIT-licensed workspace package. It exposes only explicit integrations using
supported public APIs and never reads private React Navigation internals or
changes application navigation behavior.

```ts
import {
  createExpoRouterNavigationExtension,
  createNavigationExtension,
  createReactNavigationExtension,
  normalizeNavigationState,
  type RawNavigationState,
  type ReactoCrownNavigationExtension,
} from "@reactocrown/navigation";
import { ExpoRouterNavigationBridge } from "@reactocrown/navigation/expo-router";

// Expo Router (hooks-backed, render once in the root layout):
const expoExtension = createExpoRouterNavigationExtension({
  name: "playground-expo-router", // optional, unique per client
  redaction: { fields: ["customerEmail"], secrets: ["synthetic-navigation-secret"] },
  maxNodes: 80,       // default 100, ceiling 200
  maxParamBytes: 2048 // default 2048, ceiling 8192
});
<ExpoRouterNavigationBridge extension={expoExtension} />;

// React Navigation (explicit NavigationContainer ref):
const ref = createNavigationContainerRef();
const rnExtension = createReactNavigationExtension({
  navigationRef: ref, // or a structural ref exposing isReady/getRootState/addListener("state")
  redaction: { ... },
});
<NavigationContainer ref={ref} onReady={() => rnExtension.report()}>
```

Custom hook-driven sources may alternatively supply `getState`, `subscribe`
and `getPathname` getters, or call `extension.report({ state, pathname })`
explicitly. `createNavigationExtension(provider, config)` is the shared
factory. Invalid names/configuration and missing sources fail visibly.

### Provider differences and public APIs

| Provider         | Public source                                                                               | What is captured                                                                                                                        | Not claimed                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Expo Router      | `useRootNavigationState()` and `usePathname()` via `ExpoRouterNavigationBridge`             | Nested root Stack/Tabs/Stack route tree, active path, dynamic route name, active leaf pathname, route params, timestamps                | Navigator type/stack/tab indices when absent from root state; web/server state; path for inactive routes |
| React Navigation | Explicit `NavigationContainerRef` `isReady()`, `getRootState()`, `addListener("state", cb)` | Nested navigator state tree (`state.type` mapped to root/stack/tabs/drawer/other), route names/params, stack/tab indices where reported | Static API or global container discovery; navigator metadata not present in state; route actions         |

The `navigation.integration` flags (`hierarchy`, `stack`, `tabs`, `params`) are
computed from what the captured state actually contains and republished when
they change. Missing metadata is never fabricated: absent navigator types
normalize to `root`/`other` without indices, paths appear only when supplied
by a route's `path` or the active Expo Router pathname, and unnamed routes use
the explicit placeholder `(unnamed route)`.

### Normalization, bounds and lifecycle

- Public state is normalized into a pre-order tree of `navigator` and `screen`
  nodes with stable 128-bit hashed IDs (`n_<32 hex>`), parent/depth hierarchy
  (depth cap 16), active-path markers, optional stack/tab indices and optional
  redacted params. Active route = deepest focused screen. A cap-satisfying tree
  always preserves the active path and current route.
- IDs are derived deterministically from parent state node and route key/index,
  so unchanged states re-normalize identically. Duplicate identical fingerprints
  are suppressed; a real snapshot change increments `stateRevision`.
- Params are bounded/redacted with the extension redactor plus default
  sensitive keys (including token/password/API tokens/cookies/authorization and
  newly added `apiToken`), configured fields/secrets and the SDK pairing token.
  Containers cap at 32 items, strings at 1024 chars, depth at 8, serialized
  params at `maxParamBytes` (default 2 KiB; ceiling 8 KiB); oversize becomes an
  explicit marker with `paramsTruncated`. Snapshot size is kept below 56 KiB;
  oversize snapshots strip params and then reject safely instead of sending an
  invalid event.
- Route names/paths are collapsed single-line printable text and redacted.
- `report()`/observations are cached while disconnected and published on
  `start`/`onConnect` (including reconnect/new sessions). Identical states do
  not duplicate events. A new session resets revision/history dedupe so the
  new session receives its initial integration, state snapshot and history.
- Navigation history is derived only from observed current-route changes:
  - `initial` when a session first publishes state;
  - `back` only when a common stack navigator's focused index decreases or the
    new current route is an ancestor of the previous active path;
  - `route_change` for every other observed current-route/path/param change.
    No stack pop/push action is invented when the provider did not report it.
- `stop()`/teardown unsubscribes ref/custom listeners and clears caches
  idempotently; disabled SDK mode never starts extensions, and extension errors
  are isolated.

## Wire protocol (additive v1)

Events: `navigation.integration`, `navigation.state`, `navigation.action`.
There are no server-to-client navigation command/action messages in the MVP.
Canonical JSON Schema definitions/fixtures live in `schemas/v1/` and
`schemas/fixtures/client/{valid,invalid}/`; strict TS/Rust validators enforce
navigator/screen conditional fields, unique node IDs, parent/depth closure,
current route existence/active screen, previous route references, printable
text, bounds, history transition invariants and event sizes. Navigation events
require the session's `navigation` capability. See `docs/architecture/protocol.md`.

## SQLite persistence

Migration 7 adds `navigation_integrations`, `navigation_states`,
`navigation_nodes` and `navigation_history` with FK cascade to sessions.
`StorageConfig` adds:

| Setting                      | Default | Clamp     |
| ---------------------------- | ------- | --------- |
| `max_navigation_routes`      | 200     | 1–200     |
| `max_navigation_history`     | 200     | 1–1000    |
| `max_navigation_param_bytes` | 4 KiB   | 256–16384 |

The newest state snapshot replaces the session's route tree (active-path and
bounded nodes retained, overflow marks `routesTruncated`). History inserts are
idempotent by `(session_id, event_id)`, ordered newest-first and pruned beyond
the per-session cap. Names, paths, params and action labels/paths get a second
redaction pass (sensitive keys, common text secret patterns, literal secrets in
core) plus bounds/truncation markers. Session deletion/retention cascades all
navigation rows. Unknown sessions fail visibly; sessions stay isolated.

## Tauri commands and live channel

Typed read-only commands in `apps/desktop/src-tauri/src/server_manager.rs`
(no SQL, filesystem, shell or navigation execution): `get_navigation_integration`,
`get_navigation_state`, `list_navigation_history(sessionId, limit?, offset?)`
(limit 1–200, offset bounded). `CoreEvent::Navigation` produces a coalesced
`LiveUpdate { kind: "navigation", events }` count trigger; the frontend stores
only `receivedNavigationEvents`/`liveNavigationRevision`.

## Desktop Navigation inspector

`features/navigation/NavigationPage.tsx` adds `/navigation` separate from
Logs/Network/State/Storage/Queries. It includes:

- session selector and Live/History/Demo badge, fictional demo fixtures in
  `features/demo/demo-navigation.ts`, missing-capability/missing-integration/
  waiting/loading/error/empty states, Refresh from local storage only;
- **Route tree** view with expandable/collapsible nested hierarchy, current/
  previous/active-path/params/truncated badges, stack/tab indices when present,
  search matching names/paths/params with ancestor preservation, and honest
  route-tree truncation notice;
- **Action history** view confined to navigation (explicitly not a
  cross-feature view) with kind badges, from→to labels/paths, timestamp,
  stack depth, route selection and lazy load-older paging up to 200 rows;
- resizable right/bottom detail inspector (`NavigationDetail.tsx`) with
  overview (provider capabilities, current/previous, counts) or selected node
  metadata (kind, parent, depth, path, indices, copy controls), redacted param
  JSON with copy/truncation notes, route-specific recent transitions and
  provider-accurate notes; no remote navigation controls ever appear.

## Playground

`apps/playground` now uses Expo Router (`main: expo-router/entry`) with
`app/_layout.tsx` (root Stack + entry guard + `PlaygroundNavigationProvider`
and `ActiveNavigationBridge`), `app/(tabs)/_layout.tsx` (Setup, Tasks, RN
fixture tabs), `app/(tabs)/tasks/_layout.tsx` (nested Stack),
`app/(tabs)/tasks/index.tsx` and `app/(tabs)/tasks/[id].tsx` (dynamic route
with synthetic sensitive params, push/replace/setParams/back controls). Setup
includes the preserved labs and a **Navigation lab · Sprint 09** card with a
next-connect source toggle (Expo Router default or React Navigation fixture).
The **RN fixture** tab is a real `@react-navigation/native` +
`@react-navigation/native-stack` + `@react-navigation/bottom-tabs` fixture
captured through an explicitly attached `createNavigationContainerRef()`.
Only one navigation extension is registered per connection; both routes are
synthetic and read-only in ReactoCrown.
