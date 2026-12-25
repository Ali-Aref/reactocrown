# MMKV / AsyncStorage Storage Inspector (Sprint 07)

> **Privacy default update:** Desktop preferences default to **Show sensitive
> values** on (`revealSensitiveValues: true`). The redaction/masking described
> below applies when that preference is off (plus explicit SDK redaction config,
> pairing-credential masking, bounds, excluded endpoints and mutation
> authorization, which remain active in both modes). Raw rows stored while reveal
> is on are masked at the desktop IPC boundary when the setting is turned off and
> remain on disk until sessions are deleted; exports and imports always redact.

## Scope and boundaries

Sprint 07 adds read-mostly inspection of explicitly registered development
storage providers:

- independent first-party adapter packages `@reactocrown/mmkv` and
  `@reactocrown/async-storage` use real library instances supplied by the app;
- the shared `createStorageExtension` in `@reactocrown/core` registers one or
  more providers under the `storage` capability and publishes only bounded
  provider metadata until the desktop asks for a key page or value;
- paginated key metadata lists and lazy value fetches are requested over
  correlated control messages; no full-store value snapshot is pushed;
- mutations (add/edit/delete/clear) are off by default, require an explicitly
  enabled provider allowlist, supported writable types, a live connected
  storage-capable session and a confirmation dialog; historical/demo data is
  read-only;
- sensitive keys/values are masked in the SDK before transmission, again by
  the Rust storage layer and before export; SecureStore, unrelated MMKV
  instances and unrelated AsyncStorage keys are never read automatically.

There is no generic storage RPC, arbitrary key pattern, binary editing,
Reactotron compatibility layer, Redux integration, replay or remote code
loading.

## Package contracts

### `@reactocrown/mmkv` (peer `react-native-mmkv >=3 <5`)

`createMmkvStorageProvider({ providerId, name, instance, sensitivity?, mutations? })`
wraps one supplied MMKV instance (`createMMKV(...)` in playground v4.3.2;
`react-native-nitro-modules` 0.37.2 is installed as its required peer).
`readableTypes` are `string`, `number`, `boolean`, `buffer`; `writableTypes`
are `string`, `number`, `boolean`. A read checks `getString`/`getNumber`/
`getBoolean`/`getBuffer` without coercing types, reports UTF-8 byte size and
truncates returned payloads to the requested read budget. Writes call `set`
with the matching primitive type; deletes use `remove` (or legacy `delete`);
clear uses `clearAll`. Buffers are returned as bounded base64 previews and
are not editable.

### `@reactocrown/async-storage` (peer `@react-native-async-storage/async-storage >=2 <4`)

`createAsyncStorageProvider({ providerId, name, storage, sensitivity?, mutations? })`
wraps the explicitly supplied AsyncStorage implementation (playground uses the
default export from 2.2.0). `readableTypes` and `writableTypes` are `string`
only. It lists keys with `getAllKeys`, lazily reads with `getItem`, writes
with `setItem` only for string values, removes with `removeItem` and clears
with `clear`. Tests use structural fakes without native modules.

### Shared `createStorageExtension({ name?, providers, redaction?, maxKeysScanned?, maxValueBytes?, previewChars? })`

- `name` defaults to `storage-inspector`; duplicate provider IDs, invalid
  names/adapters/types, duplicate/oversized allowlists or missing mutation
  methods throw during factory creation.
- Provider metadata is published as `storage.provider` on `start` and on every
  `onConnect` (including reconnects) and contributes the `storage` capability
  to `control.hello`.
- Extension actions are `storage.list`, `storage.get` and `storage.mutate`.
  Only one owner of those actions may be registered; pass multiple providers
  to one storage extension when combining MMKV and AsyncStorage.
- Teardown sets a disposed flag and after teardown list/get/mutate return safe
  errors without touching storage; the disabled SDK path never starts
  extensions or calls adapters.

`@reactocrown/mmkv` and `@reactocrown/async-storage` also export convenience
single-provider extension factories (`createMmkvStorageExtension`,
`createAsyncStorageExtension`) for apps that only use one integration.

## Lazy listing and bounds

- `listKeys()` scans at most `maxKeysScanned` keys (default 2,000, ceiling
  5,000), deduplicates/sorts case-insensitively, counts `totalKeys` and
  filters by the optional substring search (≤128 chars). Only the requested
  page (`limit` 1–50, default 25; `offset` ≤1,000,000) reads values, using a
  1,024-byte read budget; `hasMore`/`nextOffset` and `keysTruncated` are
  explicit.
- Each listed key returns `key`, `type`, `sizeBytes`, a single-line preview
  (default 160, ceiling 192 chars), and `masked`/`truncated`/flags;
  unsupported values carry an explicit `unsupportedReason`
  (`unreadable|unsupported_type|read_error`).
- `storage.get` reads one selected key with a detail budget (default 32 KiB,
  ceiling 48 KiB). String values are bounded to 32,768 characters, JSON
  values to depth 8/50 entries, buffers to base64 prefixes; truncation is
  flagged with the original reported size.
- `storage.list` never loads full values for all keys and no storage data is
  sent until requested by the desktop.

## Redaction and masking

- Sensitive key names (case/punctuation-insensitive exact keys such as
  `password`, `token`, `secret`, `apiKey`, `authorization`, `cookie`, plus
  camel/snake segments such as `apiToken`) and provider `sensitiveKeys` are
  masked: the row preview and value become `[redacted]` with `masked: true`,
  while type/size metadata may still be reported. Sensitive keys cannot be
  added/edited/deleted even if an allowlist accidentally lists them.
- Non-sensitive string values are passed through the core redactor; strings
  that parse as JSON objects/arrays are recursively redacted for sensitive
  object keys and literal secrets (invalid JSON is treated as plain text).
  Configured literal secrets and the pairing credential are masked in values,
  previews, keys, provider metadata and error text. Decoder/redaction is
  best-effort defense in depth, not a guarantee to detect arbitrary secrets.
- The Rust storage layer repeats key/path/sensitive-name and literal-secret
  redaction before persisting provider metadata, listed keys and fetched
  values; masked keys never store raw values, and exports contain only stored
  sanitized data.

## Mutations

- Default: `mutations` omitted or `{ enabled: false }` rejects every mutation
  with `Storage mutations are disabled for this provider.`; the UI shows
  disabled Add/Clear controls and read-only detail reasons.
- Explicit: `mutations: { enabled: true, allowedKeys, allowedValueTypes,
allowAdd?, allowEdit?, allowDelete?, allowClear? }`. At least one operation
  and the matching adapter methods must exist; add/edit require at least one
  allowed key and writable type.
- Add requires the key not to exist; edit requires it to exist and preserves
  the existing value type; delete requires it to exist; clear requires
  `allowClear`. Keys must be allowlisted and not sensitive. Values must match
  the declared type (`string` ≤4096 chars/16 KiB, finite `number`, `boolean`)
  and are validated again in the manager and protocol before reaching the
  adapter. Result errors are bounded/single-line/redacted.
- Desktop mutations require: live connected session, `storage` capability,
  provider `mutationsEnabled`, the specific operation flag, selected key in
  the allowlist, non-masked/non-unsupported type, and a confirmation dialog
  (delete/clear destructive). Successful mutations toast an acknowledgement,
  refresh the provider/key page and selected detail; failures stay visible in
  the dialog and change nothing. No automatic retry of mutation requests.

## Wire contract (protocol v1 additive)

Canonical schemas/fixtures live in `schemas/v1/` and `schemas/fixtures/`.

- Event `storage.provider` (`StorageProviderPayload`): `providerId`, `name`,
  `adapter` (`mmkv|async-storage`), `readableTypes` (unique supported subset
  of `string|number|boolean|buffer`), `writableTypes` (subset of
  `string|number|boolean`), `mutationsEnabled`, `allowedKeys` (≤64, unique,
  1–256 printable), `canAdd`, `canEdit`, `canDelete`, `canClear`. Flags must
  be consistent with `mutationsEnabled`, allowlists and writable types.
  Events require the session's `storage` capability.
- Server→client `control.storage_request`: `requestId`, `providerId`,
  `operation` (`list|get|add|edit|delete|clear`) and operation-specific fields
  only (`list`: optional search/offset/limit; `get`/`delete`: key; `add`/`edit`:
  key/valueType/value; `clear`: none). Unknown fields or cross-operation fields
  are rejected.
- Client→server `control.storage_response`: `requestId`, `providerId`,
  `operation`, `ok`, optional `error`, `list` (list ok), `item` (get ok) and
  `changed` (mutation ok). Error is required with `!ok` and forbidden with
  `ok`; result fields must match the operation; list `providerId` must match.
- Rust server keeps at most 32 pending storage requests globally, sends them
  through the bounded per-connection outbound queue, correlates by
  `requestId` and rejects mismatched provider/operation results while leaving
  the pending request open. Requests time out after 5 seconds without retry,
  fail pending waiters on disconnect and ignore late/duplicate responses.
  The desktop manager validates identifiers/keys/search/operations/primitive
  types again and requires a live storage-capable session.

## Rust storage: migration 5

- `storage_providers` (session cascade): provider metadata, readable/writable
  types JSON, mutations flag/allowlist/capability flags, `total_keys`,
  `keys_truncated`, `refreshed_at_ms`, `updated_at_ms`.
- `storage_keys` (provider FK cascade): key, value type, size, preview,
  masked/truncated flags, unsupported reason, optional full sanitized value
  JSON, updated time; primary key `(session_id, provider_id, storage_key)` and
  a provider index for case-insensitive keyset/offset paging.
- `StorageConfig` bounds: providers/session default 16 (1–64), keys/provider
  default 5,000 (1–20,000), value bytes default 32 KiB (1–48 KiB), preview 160
  (32–192), export keys default 2,000 (1–20,000). Existing v1–v4 databases
  migrate in place; retention/session deletion cascades providers/keys.
- Queries are scoped by session+provider: provider summaries with captured key
  counts, paged persisted key metadata (search + offset + 50-row limit),
  stored detail (metadata plus previously captured value/`masked` redaction),
  delete single key and clear provider keys after confirmed mutations, and
  `reactocrown.storage.v1` sanitized export capped by `max_storage_export_keys`
  with a `truncated` flag. No cross-session/provider SQL is reachable from the
  webview.

## Desktop IPC and Storage inspector

Typed Tauri commands (no raw SQL/file/generic shell access):

| Command                                                                      | Purpose                                                                    |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `list_storage_providers(sessionId)`                                          | Persisted registered provider summaries/counts for a session               |
| `query_storage_keys(query)`                                                  | Persisted paged key metadata/search for a session+provider                 |
| `refresh_storage_keys(sessionId, providerId, search?, offset?, limit?)`      | Live request for a key page, persisted then returned                       |
| `get_storage_key_detail(sessionId, providerId, key)`                         | Stored metadata plus previously fetched sanitized value (`null` if absent) |
| `fetch_storage_value(sessionId, providerId, key)`                            | Live lazy fetch for one key, persisted then returned                       |
| `mutate_storage(sessionId, providerId, operation, key?, valueType?, value?)` | Explicitly enabled correlated mutation with safe outcome                   |
| `export_session_storage(sessionId)`                                          | Write sanitized `reactocrown.storage.v1` under `app-data/exports/` (0600)  |

`LiveUpdate` adds a coalesced count-only `{ kind: "storage", events }` trigger
(no payloads); `connection-store` tracks `receivedStorageEvents`/
`liveStorageRevision` so provider metadata refreshes after connect/reconnect.

Route `#/storage` (`apps/desktop/src/features/storage/`):

- PageHeader with `Storage` title, Live/History/Demo badge, session selector,
  Refresh and Export actions; storage health and error banners.
- Left provider panel: registered providers with adapter, provider ID, mode
  badge (`edit`/`ro`), captured/total counts and readable types; provider
  selection resets key selection/offset.
- Main panel: provider header with adapter badge, mutation mode, readable/
  writable types, Add key/Clear controls (disabled with explicit titles unless
  live + enabled + operation allowed), search, matched/total/captured counts,
  Prev/Next paging, truncation warning, and bounded key/value preview/type/
  size/flags table. Only the visible page is loaded; selecting a row lazily
  fetches full detail.
- Resizable right/bottom inspector: provider overview when no key is selected
  (fields, readable/writable types, mode, mutation allowlist, scan-limit
  banner); for a key shows key/type/size/captured time/flags, sensitive-mask
  and unsupported/buffer banners, Raw/JSON tabs (JSON strings parsed and
  pretty-printed; raw text otherwise), copy key/value, captured-preview or
  not-captured historical value, read-only reasons, and confirmed Edit
  value/Delete key dialogs with type-aware inputs and visible validation/
  adapter errors. Add key and Clear provider use confirmed dialogs too.
- Demo fixture (`features/demo/demo-storage.ts`): fictional MMKV and
  AsyncStorage providers with masked/truncated/unsupported/buffer examples,
  clearly labeled and read-only. Historical sessions show persisted sanitized
  metadata/values read-only; values not previously fetched show an explicit
  “not captured” state rather than invented data.

## Playground integration

- `apps/playground/src/storage.ts` explicitly creates one real MMKV instance
  (`createMMKV({ id: "playground-mmkv" })`) and passes the default
  AsyncStorage export to their provider wrappers; registers both under one
  `playground-storage` extension before connect.
- Synthetic keys: `playground.welcome`, `playground.retryCount` (number 3),
  `playground.darkMode` (boolean), `playground.config` (JSON string),
  `playground.note`, `playground.apiToken` (sensitive), `playground.large`
  (~large bounded), `playground.binary` (64-byte buffer); AsyncStorage
  `@playground/profile` (JSON string), `@playground/note`,
  `@playground/password` (sensitive), `@playground/large`. `playground.extra`
  is the allowlisted add key.
- **Storage lab · Sprint 07** card: a toggle to enable test mutations on next
  connect (default off; MMKV allowlists note/retryCount/darkMode/extra and
  allows add/edit/delete/clear; AsyncStorage stays read-only), Populate
  storage, Update app values, Rotate fake secrets and Add extra key buttons
  with a status line. Device identity lists `storage` and both provider IDs.
- Rebuild the Android development client after installing the new native
  dependencies (`react-native-mmkv`, `react-native-nitro-modules`,
  `@react-native-async-storage/async-storage`); see Sprint 07 report.

## Verification and limitations

Automated coverage spans protocol schemas/fixtures/validators in TS+Rust,
core storage extension/list/get/mutation/redaction/isolation tests, MMKV and
AsyncStorage adapter tests, Rust migration 5/storage pagination/detail/
mutation/export/retention tests, core capability/redaction persistence, server
request correlation/mismatch/timeout/disconnect tests, real SDK ↔ Rust
loopback integration, desktop demo/live/history/mutation/error UI tests and
manager command compile checks. Native Tauri execute/window and physical
Android device builds were not runnable in this Linux environment; Figma
frames were unavailable so visual acceptance remains owner-verified. See the
Sprint 07 report for exact commands/outcomes and owner checklist.
