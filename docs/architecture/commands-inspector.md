# Custom Commands inspector

> **Privacy default update:** Desktop preferences default to **Show sensitive
> values** on (`revealSensitiveValues: true`). The redaction/masking described
> below applies when that preference is off (plus explicit SDK redaction config,
> pairing-credential masking, bounds, excluded endpoints and mutation
> authorization, which remain active in both modes). Raw rows stored while reveal
> is on are masked at the desktop IPC boundary when the setting is turned off and
> remain on disk until sessions are deleted; exports and imports always redact.

Sprint 10 adds explicitly registered, typed development commands. A connected
application decides which commands exist; ReactoCrown never discovers arity,
evaluates JavaScript, runs shell commands or loads remote code.

## Wire contract (additive protocol v1)

- `command.registry` event (`Event::CommandRegistry`): replaces the session's
  registered command list with a bounded snapshot (`registryRevision`,
  `capturedAtMs`, `truncated`, up to 50 descriptors). Each descriptor has an
  `id` (`[A-Za-z0-9._:-]{1,64}`), name (64), description (256), permission
  flags (`destructive`, `mutating`), optional `shortcut` label (32) and up to
  16 parameter descriptors. Supported parameter types are `string`, `number`,
  `boolean` and `select`; select options are 1–32 unique bounded strings and
  are forbidden for other types.
- `control.command_request` (server → SDK): correlated `requestId`,
  `commandId` and a primitive-only `params` object (≤16 keys; boolean, finite
  number or string ≤1024 characters).
- `control.command_response` (SDK → server): correlated result or safe error.
  Success carries a bounded JSON result (≤16 KiB, ≤50 items, depth ≤8, strings
  ≤4096 characters) plus `resultTruncated`; failure carries a single-line
  error (≤256). Optional `durationMs` is bounded.
- Both Rust (`crates/protocol`) and TypeScript (`packages/protocol`) validate
  the same schema/fixtures. `schemas/v1/common.schema.json` and the client/
  server schemas contain the additions.

## SDK surface and lifecycle

`@reactocrown/core` (re-exported by `@reactocrown/react-native`) exposes
`client.registerCommand(definition): () => void`:

```ts
const unregister = client.registerCommand({
  id: "playground.toggleFlag",
  name: "Toggle fake development flag",
  description: "Sets a synthetic development flag.",
  shortcut: "Ctrl+Shift+G",
  permissions: { destructive: false, mutating: true },
  parameters: [{ name: "enabled", label: "Enabled", type: "boolean", required: true }],
  handler: ({ enabled }) => ({ enabled }),
});
```

- Registration validates id/name/description/parameter schema, rejects duplicate
  ids, more than 50 commands, control characters, unsupported types and
  invalid select options. `registerCommand` registers before connect so the
  handshake advertises the `commands` capability; late registration publishes a
  fresh registry snapshot.
- Unregistering is idempotent, removes only that registration and publishes an
  updated snapshot while connected. Welcoming a new session clears cached
  responses/in-flight ids and republishes the current registry.
- On `control.command_request` the SDK checks the live connection/session,
  deduplicates `requestId` (in-flight requests are ignored, completed
  responses are re-sent from a bounded 64-entry cache without re-running the
  handler), validates parameters against the registered descriptor and only
  then executes the handler. Unknown ids, validation failures, thrown errors
  and rejected promises become bounded, redacted errors.
- Handler results are serialized through the shared safe serializer with the
  configured redactor (sensitive keys, literal secrets, truncation markers) and
  bounded to the protocol result limits. Disabled mode registers nothing and
  never opens a socket.

## Engine, authorization and persistence

- `Core::handle_batch` accepts `command.registry` only from sessions that
  declared `Capability::Commands`, stores the current command-id set, passes
  the snapshot through second-pass redaction and persists it through SQLite;
  disconnect clears the live set. `Core::record_command_execution` records
  sanitized execution outcomes and broadcasts `CoreEvent::Commands`.
- `ServerControl::request_command` accepts only a live connected session whose
  registry currently contains the command id. Pending requests are bounded (16),
  correlate on request id and command id, and are never retried. A mismatch or
  duplicate/late response is ignored; a timeout records an `unknown`/`timeout`
  outcome; disconnect records an `unknown` outcome and fails the pending call
  instead of hanging. There is no generic action or remote code channel.
- SQLite migration 8 adds `command_registries`, `command_descriptors` and
  `command_executions` (FK cascade to sessions). Registry snapshots replace the
  previous list; execution history is idempotent per `(session_id, request_id)`,
  pruned oldest-first to `maxCommandHistory` default 200/max 1000, redacted
  again in storage and isolated per session. Stored outcomes include sanitized
  params, result/error, status (`success`, `error`, `timeout`, `unknown`),
  duration and timestamps. Historical sessions are read-only.
- Tauri commands expose only `get_command_registry(sessionId)`,
  `list_command_history(sessionId, limit?, offset?)` and
  `execute_command(sessionId, commandId, params, timeoutMs?)`. Execution
  re-validates session, capability, current registry membership and parameter
  schema before sending; timeout/disconnect return explicit unknown outcomes.
  `LiveUpdate::Commands { events }` is a coalesced count-only trigger.

## Desktop UI and playground

- `/commands` is a complete route: compact command table (name, description,
  parameter count, shortcut, Execute), search, session selector with Live/
  History/Demo badge, resizable command detail inspector with typed inputs
  (text/number/boolean/select), Execute button, confirmation dialog for
  destructive commands, loading/result/error/timeout-unknown states, copy
  result action and a Commands-only execution history tab with sanitized
  outcomes. Historical and demo commands are disabled and labeled read-only;
  missing capability, no-registered-commands, waiting, error and truncation
  states are explicit.
- The playground registers three commands before each connect:
  `playground.refreshConfig` (select scope + required reason, returns a
  synthetic token that must appear `[redacted]`), `playground.toggleFlag`
  (boolean enabled, updates the Zustand profile flag) and
  `playground.resetState` (destructive select scope, resets only synthetic
  store snapshots).

Figma visual acceptance for Sprint 10 is blocked because no Figma connection or
exports were available in this environment; the implementation follows the
approved design brief section 15 and the existing Figma-derived tokens and
shared components. See `docs/sprints/sprint-10.md`.
