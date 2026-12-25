# Zustand State Inspector and first-party extension lifecycle (Sprint 06)

> **Privacy default update:** Desktop preferences default to **Show sensitive
> values** on (`revealSensitiveValues: true`). The redaction/masking described
> below applies when that preference is off (plus explicit SDK redaction config,
> pairing-credential masking, bounds, excluded endpoints and mutation
> authorization, which remain active in both modes). Raw rows stored while reveal
> is on are masked at the desktop IPC boundary when the setting is turned off and
> remain on disk until sessions are deleted; exports and imports always redact.

## Scope and boundaries

Sprint 06 delivers the first complete application-state inspection workflow:
Zustand stores register through the independent `@reactocrown/zustand`
extension, the Rust core validates/correlates state events and bounded actions,
SQLite stores the current snapshot plus controlled change history, and the
desktop State route renders a searchable lazy tree, detail inspector,
previous/current diffs and optional allowlisted edits.

It is intentionally narrow:

- No Redux or other state adapters, no Reactotron protocol/SDK/compatibility
  layer, no plugin marketplace and no downloaded or dynamic code execution.
- Edits are off by default at every layer. An application must explicitly
  configure an adapter allowlist, and the UI edits only primitive values at
  paths that survive validation and confirmation.
- Only forward state snapshots and bounded path diffs cross the wire. There is
  no arbitrary evaluation channel, property browser mutation command or raw SQL
  access.

## Wire contract additions (protocol v1, additive)

Canonical schemas remain the source of truth under `schemas/v1/`; shared valid
and invalid fixtures under `schemas/fixtures/` drive both Rust and TypeScript
contract tests (`pnpm test:contracts`).

### Events (client → server in `event.batch`)

`state.snapshot` payload:

- `storeId`: id (1–64 chars, `[A-Za-z0-9._:-]`).
- `name`: 1–64 printable single-line characters.
- `revision`: safe integer ≥1 (`9007199254740991` maximum).
- `snapshot`: bounded JSON value (depth ≤8, containers ≤50 items/properties,
  strings ≤4096 chars).
- `editable`: boolean (default false).
- `allowedPaths`: optional ≤16 escaped dot-paths (1–256 chars, no control
  characters).
- `truncated`: optional boolean indicating a bounded/truncated snapshot.

`state.update` payload:

- `storeId`, `revision`.
- `changes`: 1–50 entries `{ path, kind: "set" | "delete", previous?, value? }`.
  `set` requires `value`; `delete` must not include `value`; both values and
  previous values obey the bounded state JSON rules.

State paths use escaped dot notation shared with the SDK and UI: `\.` `\\`
`\*` escape literal characters, `.` separates segments, and `*` matches one
segment in allowlists/sensitive paths.

Each event still must fit the existing 64 KiB event and 256 KiB frame limits.
The state events are accepted only for connected sessions that declared the
`state` capability in `control.hello`; otherwise the event is rejected and
counted in the batch ack.

### Control messages (server ↔ client)

| Message                     | Direction       | Purpose / payload                                                                                                                                         |
| --------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `control.state_resync`      | server → client | `{ requestId, storeId? }`; asks the SDK to publish fresh snapshot(s). Fire-and-forget trigger.                                                            |
| `control.state_edit`        | server → client | `{ requestId, storeId, path, value, expectedRevision? }`; `value` must be a JSON primitive with strings ≤1024 chars.                                      |
| `control.state_edit_result` | client → server | `{ requestId, storeId, path, ok, error?, revision? }`; errors are 1–256 single-line chars; `error` is forbidden when `ok` is true and required otherwise. |

The Rust server tracks at most 32 pending edit requests globally, sends
through a bounded per-connection outbound channel (capacity 32), correlates by
`requestId`, times out after 5 seconds without automatic retry, drops pending
waiters on disconnect and ignores late/duplicate results. The desktop manager
validates identifiers, paths and primitive values again, requires a connected
session with the `state` capability, and never accepts a client-supplied
session identity for authorization.

## Extension lifecycle (`@reactocrown/core`)

`client.use(extension)` now implements a typed first-party extension contract:

- Registration validates a unique non-empty name (1–64 chars), known unique
  capabilities, a known unique `actions` allowlist (`"state.edit"`,
  `"state.resync"`), and requires `handleAction` when actions are declared.
  Two active extensions cannot own the same action.
- `start(context)` may return a teardown function or a promise resolving to
  one. Teardown is isolated from SDK errors, is idempotent, and still runs when
  asynchronous start resolves after unregistration (Fast Refresh safe). An old
  unregister closure cannot tear down a later re-registration of the same
  name.
- `context.publish(event)` accepts typed log/device/state events through the
  normal bounded queue and redaction path. State payloads are sanitized and
  bounds-checked before enqueueing; oversized/invalid payloads return `null`
  instead of entering the queue.
- `onConnect` runs on every welcome (including reconnects) so adapters can
  publish fresh snapshots.
- Server actions are dispatched only to a registered extension that declared
  and implements that action type; missing handlers receive a bounded failure
  result, while unknown action types cannot be registered.
- Disabled mode (`enabled: false` or `__DEV__ === false`) is fully inert:
  extensions are not started, no actions are handled and no socket/timer/queue
  is created.

`@reactocrown/core` also exports the typed action/payload/outcome types used
by first-party packages.

## `@reactocrown/zustand`

Package location: `packages/zustand/`; peer dependency `zustand >=4.5 <6`
(tested with the workspace's 5.1.1). It uses Zustand's public store shape
(`getState`, `subscribe`, and `setState` for allowlisted edits), not private
internals.

```ts
const unregister = client.use(
  createZustandStateExtension({
    name: "playground-zustand-state", // optional, defaults to "zustand-state"
    redaction: { fields: ["customerEmail"] }, // passed to core's redactor
    stores: [
      {
        storeId: "playground-cart",
        name: "Cart Store",
        store: useCartStore,
        sensitivePaths: ["checkout.sessionSecret"], // masked before publish
      },
      {
        storeId: "playground-profile",
        name: "Profile Store",
        store: useProfileStore,
        sensitivePaths: ["apiToken"],
        edits: {
          enabled: true, // must be explicit; default false
          allowedPaths: ["profile.displayName"], // exact path or single-segment '*'
          validate: ({ value }) =>
            typeof value === "string" && value.trim().length === 0
              ? "Display name cannot be blank."
              : null,
        },
      },
    ],
  }),
);
```

Behavior:

- **Registration order:** register the extension before calling `connect()` so
  the handshake advertises `state` and initial snapshots are accepted. Calling
  it after a connection is established requires reconnecting for the new
  handshake capability.
- **Initial snapshots / revisions:** each store publishes a `state.snapshot`
  with a monotonic revision; each connection/reconnect publishes fresh
  snapshots via `onConnect`. Revisions increment by one for every snapshot or
  update.
- **Safe capture + redaction:** raw state is converted through the core's
  bounded serializer (circular references, functions, errors, limits), masked
  by configured sensitive paths and the core redactor (default sensitive keys
  plus configured fields/secrets), and bounded by per-store
  `maxSnapshotBytes` (default 16 KiB, ceiling 24 KiB). Sensitive values never
  enter the queue.
- **Coalescing and diffs:** synchronous/rapid updates are coalesced in a
  microtask into one revision with path-level `set`/`delete` changes (including
  previous values). If a diff exceeds `maxChangesPerUpdate` (default/cap 24),
  serialized change bytes exceed 20 KiB, the snapshot is truncated, or root
  shape changes, the adapter publishes a replacement `state.snapshot` instead.
  Masked fields that change only in their hidden value produce no diff/event.
- **Resync:** `state.resync` (all stores or one store) publishes a fresh
  replacement snapshot with the next revision. `state.edit` validates and
  applies allowlisted edits synchronously. State update batches are flushed
  before the correlated edit result so storage ordering stays coherent.
- **Edits are opt-in and validated:** `edits.enabled` must be true and
  `allowedPaths` non-empty. Only primitive values matching the existing
  runtime type (string/number/boolean/null) are allowed; object/array/function
  edits are rejected. Sensitive keys/paths are rejected even if listed.
  `expectedRevision` must match the adapter's current revision. The custom
  `validate` hook may reject with a message (bounded and redacted).
  `setState(nextState, true)` receives an immutable raw-state update that
  preserves sibling functions and object references; validation/state errors
  never mutate the app store.
- **Teardown:** unregistering unsubscribes every store and suppresses pending
  coalesced publishes. Store instances own no subscription after teardown and
  Fast Refresh cannot duplicate listeners.

## Rust core and storage

`crates/core` normalizes state events in `handle_batch`: capability check,
per-session event de-duplication, server receive timestamp, metadata counters
and storage enqueue. `crates/storage/src/state.rs` performs a second-pass
redaction (sensitive JSON keys, sensitive path segments, configured literal
secrets including the pairing credential), truncation and bounded writes.

SQLite migration 4 adds:

- `state_stores` (unique `session_id, store_id`): name, current revision,
  current `snapshot_json`, byte size, truncation flag, editable flag, allowlist
  JSON, update count, resync-required flag, last update time.
- `state_changes` (FK to `state_stores`/session cascade): revision, path, kind,
  previous/current JSON, event/receive timestamps. History is pruned to
  `max_state_changes_per_store` (default 200, clamped 1–1000) after updates;
  detail returns the latest 100 changes.

Bounds/config (`StorageConfig`): `max_state_stores_per_session` default 64
(1–256), `max_state_snapshot_bytes` default 48 KiB (1 KiB–48 KiB),
`max_state_value_bytes` default 8 KiB (512 B–8 KiB). Over-limit snapshots are
stored as an explicit truncated marker with `snapshot_truncated = true`.
Existing v1–v3 databases migrate in place; session retention deletes state rows
through `ON DELETE CASCADE`.

Revision handling:

- Update revision `N + 1` applies changes to the current snapshot atomically
  and records change rows.
- Duplicate/stale revisions (`<=` current) are ignored.
- A gap (`> N + 1`) is never applied; `resync_required` is set and the old
  snapshot is preserved until a replacement snapshot arrives.
- A snapshot resets revision/resync state. Changes that cannot be applied
  (e.g. a truncated marker) also flag `resync_required`.
- State metadata/history is scoped per session; no cross-session reads exist.

## Desktop IPC and live bridge

Typed Tauri commands (no raw SQL/file/system access):

| Command                                                          | Purpose                                                                       |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `list_state_stores(sessionId)`                                   | Bounded store summaries for a session                                         |
| `get_state_store_detail(sessionId, storeId)`                     | Current snapshot + latest ≤100 captured changes                               |
| `request_state_resync(sessionId, storeId?)`                      | Sends an authorized server→client resync trigger for a live connected session |
| `edit_state(sessionId, storeId, path, value, expectedRevision?)` | Sends a correlated state edit request and returns the SDK's bounded result    |

`ServerManager` validates inputs, requires a connected session with the `state`
capability for live actions, awaits the correlated result (5 s timeout) and
flushes the SQLite worker after a successful edit before returning so an
immediate UI refresh sees the applied snapshot. `subscribe_live` adds a
coalesced `{ kind: "state", events }` count trigger (no state payloads in the
channel); the frontend debounces refetches of authoritative SQLite metadata.

## Desktop State inspector

Route `#/state` (`apps/desktop/src/features/state/`):

- **Header/toolbar:** Live/History/Demo badges, session selector, Real/History
  subtitle, Refresh/Resync button (disabled for demo/unsupported, read-only
  refetch for history), and storage/resync error banners.
- **Store panel (left):** searchable registered store list with name, store ID,
  state size, update count, last update time, revision and read-only/edit/
  resync badges.
- **Tree (main):** lazy expandable typed JSON tree with property names, type
  labels, syntax colors, search by property name (auto-expands matches),
  Expand/Collapse all, selection, sensitive/truncated display, recent-change
  highlight and editable-path marker. Copy-state writes bounded JSON to the
  clipboard; no captured content is rendered as HTML.
- **Detail inspector (resizable/dockable `ResizableInspector`):** store summary
  when no path is selected; for a selected path it shows current value,
  latest captured previous value, set/delete diff, last modification/revision
  metadata, copy path/value, and an editing section that explains why an edit
  is unavailable or exposes Edit only when live + capable + adapter-enabled +
  allowlisted + primitive. The edit dialog shows the path, current value, new
  value input (type-aware), validation errors and explicit **Confirm edit**
  action. Errors remain visible in the dialog and state does not change when
  rejected.
- **States:** browser-preview/demo uses clearly labeled fictional fixtures
  (`features/demo/demo-state.ts`, read-only, no IPC), desktop rejects storage
  errors with Retry, explains missing `state` capability, empty registered
  stores, missing store detail, and automatically requests one resync per
  `(session, store, revision)` when `resyncRequired` appears. Rapid device
  switches reset selection/path and release session-scoped query caches.

## Playground integration

`apps/playground/src/stores.ts` defines two real Zustand stores registered
before connect through `createPlaygroundStateExtension()`:

- `playground-cart` (Cart Store, read-only): nested checkout/items/total,
  actions kept as functions, fake `password` (default key redaction) and
  `checkout.sessionSecret` (sensitive path).
- `playground-profile` (Profile Store, edits enabled only for
  `profile.displayName`): nested profile/preferences/flags, fake `apiToken`
  (sensitive path), validator rejecting blank names and
  `blocked-by-validator`, and action functions preserved by edits.

The State lab card has buttons for nested item/total updates, checkout step
cycling, 25 rapid synchronous updates (coalescing), rotating fake secrets,
profile name updates and flag toggles. Device identity lists the `state`
capability and both store IDs. Teardown runs when unmounting or replacing the
client; release builds stay inert.

## Verification and known limitations

- Automated coverage: Rust protocol fixtures, storage state/redaction/
  revision-gap/history bounds/reopen/retention tests, core capability/state
  persistence tests, server state edit/resync correlation/timeout tests, SDK
  extension lifecycle/state sanitization tests, `@reactocrown/zustand` path/
  diff/redaction/edit validation/coalescing/resync/teardown tests, real
  TS SDK↔Rust loopback integration for state snapshots/updates, desktop demo/
  live/historical/edit/resync/error UI tests and full regression suites.
- Figma frames for the State Inspector are unavailable in this environment;
  visual acceptance is blocked and must be compared by the owner against the
  approved frames. The implementation uses the approved design brief and
  existing semantic tokens/components only.
- Native Tauri window/package launch and physical Android device execution are
  not available in this environment; see the Sprint 06 report for exact
  verification outcomes and owner checklist.
- Adapter limits are explicit: Zustand peer range `>=4.5 <6`; only primitive
  strict-type edits; no object/array/function edits or arbitrary replace;
  deleted paths are represented in captured change history but the tree only
  lists paths present in the current snapshot; edits require a live session
  and are unavailable in history/demo; callbacks/streams not representable as
  JSON are rendered as bounded markers. Redaction is best-effort defense in
  depth, not a guarantee to find every secret.
