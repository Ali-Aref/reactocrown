# Sprint 07 — MMKV and AsyncStorage Storage inspector

**Date:** 2026-12-24  
**Status:** Completed for Sprint 07 functional scope on Linux (automated checks,
web bundle, Android Metro export and real TS SDK ↔ Rust storage metadata
integration); Figma visual acceptance blocked by missing Figma access/exports;
native Tauri window/package run and physical Android execution not verified
here; owner acceptance pending  
**Plan:** `docs/plans/project-plan.md` (Sprint 07 only; no Sprint 08+ work started)

## Goal and status

Delivered the complete first-party storage inspection vertical slice:

- created independent `@reactocrown/mmkv` (peer `react-native-mmkv >=3 <5`) and
  `@reactocrown/async-storage` (peer
  `@react-native-async-storage/async-storage >=2 <4`) packages that wrap
  explicitly supplied real storage instances;
- added the shared first-party storage extension in `@reactocrown/core` with
  provider registration, metadata publishing, lazy paginated key listing,
  lazy value fetching, sensitive masking/redaction, bounds and explicit
  allowlisted mutations off by default;
- added additive protocol v1 `storage.provider` events and correlated
  `control.storage_request`/`control.storage_response` list/get/add/edit/
  delete/clear messages with canonical schemas, shared fixtures and strict
  Rust/TypeScript validators;
- added SQLite migration 5 (`storage_providers`, `storage_keys`) with bounded
  capture, second-pass redaction, session/provider isolation, retention
  cascade, read-only history and sanitized `reactocrown.storage.v1` export;
- added server storage request correlation (32 pending global, 5 s timeout,
  mismatch rejection, disconnect cleanup, no auto retry);
- added typed Tauri commands (`list_storage_providers`, `query_storage_keys`,
  `refresh_storage_keys`, `get_storage_key_detail`, `fetch_storage_value`,
  `mutate_storage`, `export_session_storage`) and coalesced storage live
  triggers;
- built the complete desktop **Storage** route (`#/storage`) with provider/
  instance selector, searchable paged key/value preview/type/size/flags table,
  lazy Raw/JSON detail with copy controls, resizable detail inspector,
  confirmed add/edit/delete/clear dialogs, sanitized export and honest
  demo/history/error/unsupported states;
- extended the Expo playground with real MMKV + AsyncStorage providers,
  synthetic sample keys (including JSON, number, boolean, buffer, large and
  masked values), Storage lab controls and a next-connect mutation toggle
  limited to the MMKV test allowlist.

Verified automatically on Linux: formatting, ESLint, strict TypeScript across
8 workspace packages, Clippy across the workspace all-targets with
`-D warnings` (Tauri crate compiled against temporary pkg-config stubs), 123
desktop UI tests, 69 SDK package tests, 12 protocol contract tests (5 TS + 7
Rust), 67 Rust crate tests excluding the Tauri test binary (protocol 7, core
18, storage 23, server 19), 5 real TS SDK ↔ Rust loopback integration tests,
web production build and Android Metro export (721 modules). Native Tauri test
binary linking/window launch, browser screenshots and physical-device
execution were not possible in this environment; see limitations and owner
checklist.

## Figma references

**Figma access was unavailable in this session.** No Figma plugin/MCP
connection, file URL, frame node IDs or owner-provided PNG exports were
present. Per the execution contract, visual acceptance is explicitly
**blocked**; no claim of direct Figma frame fidelity is made.

Intended frames/names from `docs/plans/project-plan.md` Sprint 07 and
`docs/plans/figma-design.md` section 12/15/16/17/23, to be inspected by the
owner:

- Storage Inspector, provider/instance selector, key/value/type/size table,
  detail pane with raw/JSON view, search, refresh, copy/export controls,
  add/edit/delete dialogs, clear-instance confirmation, sensitive masking,
  empty/unsupported/light-mode equivalents (page 09 Storage Inspector; node
  IDs unavailable).
- Relevant shared component and edge-state variants from pages 01–02, 15–17
  (no connected app, connected without providers, no keys/no search results,
  masked, truncated, unsupported, historical read-only, storage error).

What was implemented without those references: the approved design brief
section 12 and the existing Figma-derived semantic tokens/shared components
(`PageHeader`, `ResizableInspector`, `EmptyState`, `FieldList`, `JsonView`,
`CodeBlock`, `Badge`, `Button`, `Dialog`, `Input`, `Select`, `Tabs`,
`CopyButton`, `DemoFixtureBadge`), flat borders, restrained teal accents and
compact rows. Table columns follow the brief (key, value preview, type, size,
flags); left provider panel lists provider/instance names and counts; right/
bottom detail inspector has raw/JSON tabs, key metadata and copy controls. No
gradients, glow, grids, decorative charts, oversized cards or new visual
language were introduced. Owner should compare the native window with the
approved Storage frames and report visual deviations before acceptance.

## Implemented

### Protocol v1 additive storage contract

- `schemas/v1/common.schema.json`: `storageValueType`,
  `storageSupportedType`, `storageWritableType`, `storageAdapter`,
  `storageOperation`, `storageUnsupportedReason`, `storageKey`,
  `storageJsonValue`, `storageWriteValue`, `storageProviderPayload`,
  `storageKeyRow`, `storageValueDetail`, `storageListPage`,
  `storageRequestPayload`, `storageResponsePayload`, event entry
  `storage.provider`.
- `schemas/v1/client-message.schema.json`: `control.storage_response` variant.
- `schemas/v1/server-message.schema.json`: `control.storage_request` variant.
- Shared fixtures:
  `client/valid/{batch-storage-provider,storage-response-list,storage-response-get,storage-response-mutation,storage-response-error}.json`,
  `client/invalid/{batch-storage-provider-bad-adapter,batch-storage-provider-bad-types,batch-storage-provider-mutations-inconsistent,storage-response-error-with-ok,storage-response-list-wrong-operation,storage-response-get-missing-item,storage-response-mutation-missing-changed,storage-response-list-provider-mismatch}.json`,
  `server/valid/{storage-request-list,storage-request-get,storage-request-edit,storage-request-clear}.json`,
  `server/invalid/{storage-request-list-with-key,storage-request-edit-bad-value-type,storage-request-get-missing-key,storage-request-mutation-object-value,storage-request-clear-with-value}.json`.
- `crates/protocol` and `packages/protocol`: matching wire types and strict
  validators for provider capability consistency, readable/writable type
  uniqueness, key bounds (1–256 printable unique allowed keys ≤64), storage
  JSON depth ≤8/values ≤32,768 chars/≤50 entries, write values ≤4096 chars,
  operation-specific request fields, request/response `ok`/`error`/result
  invariants, provider-ID matching and list pagination bounds. Provider IDs
  use the shared id pattern; search ≤128 chars; limit 1–50; offset ≤1,000,000.
- `docs/architecture/protocol.md` updated.

### Core SDK storage extension

- `packages/core/src/storage.ts`:
  - `createStorageExtension({ name?, providers, redaction?, maxKeysScanned?,
maxValueBytes?, previewChars? })` validates unique provider IDs/names/
    adapters/types, duplicate/oversized allowlists, mutation flags and
    required adapter methods.
  - publishes bounded `storage.provider` metadata on start and every connect/
    reconnect; contributes the `storage` capability;
  - `storage.list` lazily reads only the requested page after a bounded key
    scan (default 2,000, max 5,000), supports case-insensitive substring
    search, returns explicit `totalKeys`/`matchedKeys`/`scannedKeys`/
    `hasMore`/`nextOffset`/`keysTruncated` and builds `key`/`type`/`sizeBytes`/
    `preview`/flags rows;
  - `storage.get` lazily returns one bounded detail value
    (default 32 KiB, ceiling 48 KiB; string ≤32,768 chars; buffer base64
    prefix; unsupported marker);
  - masks sensitive key names (default sensitive names + camel/snake segments
    - `sensitivity.sensitiveKeys`) and literals to `[redacted]`, redacts JSON
      strings recursively for sensitive object keys/literal secrets, and
      reports type/size while never emitting raw sensitive values;
  - `storage.mutate` keeps mutations off unless a provider sets
    `mutations.enabled: true`, requires explicit operation flags /
    `allowedKeys` / `allowedValueTypes`, rejects sensitive keys, enforces add
    non-existence/edit existence/type preservation/primitive value rules,
    isolates providers and returns bounded redacted errors; clear requires
    `allowClear` and touches only the selected provider;
  - teardown/stop is inert for later actions; disabled SDK mode never starts
    extensions or calls adapters.
- `packages/core/src/client.ts` / `types.ts`: typed `storage.list`,
  `storage.get`, `storage.mutate` actions; `storage.provider` publication
  sanitized and size-checked before queueing; server storage requests routed
  only to a registered owning extension; missing handlers produce safe
  correlated errors; storage responses sanitized/bounded in core before
  sending; pairing credential/literal secrets redacted.
- `packages/core/src/index.ts`: exports the storage extension factory/types
  and sanitizers.

### `@reactocrown/mmkv` and `@reactocrown/async-storage`

- New `packages/mmkv/` (`@reactocrown/mmkv`, private, MIT): peer dependency
  `react-native-mmkv >=3 <5` (workspace playground installs 4.3.2);
  `createMmkvStorageProvider` wraps one explicit instance
  (`getAllKeys`, `contains`, `getString`/`getNumber`/`getBoolean`/`getBuffer`,
  `set`, `remove` or legacy `delete`, `clearAll`), reports
  `readableTypes: ["string","number","boolean","buffer"]`,
  `writableTypes: ["string","number","boolean"]`, truncates returned strings/
  buffers to the read budget with byte-size reporting, encodes buffer base64
  prefixes, and preserves types on writes. Also exports
  `createMmkvStorageExtension` convenience factory.
- New `packages/async-storage/` (`@reactocrown/async-storage`, private, MIT):
  peer dependency `@react-native-async-storage/async-storage >=2 <4`
  (playground installs bundled 2.2.0); `createAsyncStorageProvider` wraps the
  explicitly supplied AsyncStorage implementation (`getAllKeys`, `getItem`,
  `setItem`, `removeItem`, `clear`), reports string read/write types only,
  bounds returned strings and rejects non-string writes. Also exports
  `createAsyncStorageExtension`.
- Unit tests: `packages/core/test/storage.test.ts` (6), plus
  `packages/mmkv/test/mmkv.test.ts` (2) and
  `packages/async-storage/test/async-storage.test.ts` (2) covering config
  validation, lazy reads/pagination/search, masking/redaction, large values,
  buffers, unsupported values, mutation allowlists/rejections/type
  preservation/provider isolation/teardown/response sanitization and adapter
  operations.

### Rust core, server, storage and Tauri integration

- `crates/core/src/lib.rs`: handles `storage.provider` events after validating
  the session's `storage` capability, de-duplicates/counts, sanitizes with the
  pairing token as a literal secret and persists via storage; emits
  `CoreEvent::Storage`. Added capability/redaction/persistence and rejection
  tests.
- `crates/storage/src/storage_inspector.rs` + migration 5 in `lib.rs`:
  - `storage_providers` and `storage_keys` tables with FK cascade; existing
    v1–v4 databases migrate in place;
  - `StorageConfig` bounds normalized: providers/session default 16 (1–64),
    keys/provider default 5,000 (1–20,000), value bytes default 32 KiB
    (1–48 KiB), preview 160 (32–192), export keys default 2,000 (1–20,000);
  - second-pass sanitization: redact literal secrets/pairing credential,
    sensitive key names/segments, sensitive JSON keys and literal strings in
    values; masked keys persist only `[redacted]`; oversized values become an
    explicit truncated marker with `truncated=true`;
  - worker commands: insert providers, list provider summaries with captured
    counts, query paged keys with search/case-insensitive ordering/offset/
    limit (≤50) and matched/total/captured counts, get stored detail with
    optional previously captured value (`null` when never fetched), apply
    listed key pages/keysets with pruning, apply lazy value detail, delete one
    key, clear one provider's keys, export `reactocrown.storage.v1` capped by
    export limit with `truncated` flag and session summary;
  - tests cover migration 5 tables, metadata/key redaction, paging/search,
    masking/large/unsupported/buffer rows, detail redaction/truncation/reopen,
    provider isolation, pruning to config bound, delete/clear and export.
- `crates/server/src/lib.rs`: `PendingStorageRequests` registry (max 32
  global) with session/provider/operation-associated oneshot replies;
  `ServerControl::request_storage` sends a bounded control request through the
  connection outbound queue, waits up to the caller timeout (manager uses 5 s),
  ignores mismatched provider/operation responses without dropping the pending
  entry, removes pending entries on timeout/disconnect and never retries.
  Socket loop resolves validated `control.storage_response` messages. Added
  server test for correlation, mismatch ignore, timeout, disconnect and
  unknown-session rejection.
- `apps/desktop/src-tauri/src/server_manager.rs` / `lib.rs`: typed commands
  and validations:
  - `list_storage_providers(sessionId)`,
  - `query_storage_keys(query)` (persisted, scoped),
  - `refresh_storage_keys(sessionId, providerId, search?, offset?, limit?)`
    (live storage-capable session only, persists page, flushes storage),
  - `get_storage_key_detail(sessionId, providerId, key)`,
  - `fetch_storage_value(sessionId, providerId, key)` (live fetch, persists
    detail, flushes storage),
  - `mutate_storage(sessionId, providerId, operation, key?, valueType?,
value?)` (validates operation/key/primitive type/value, requires live
    storage capability, updates/clears persisted rows, flushes; returns safe
    error on SDK rejection),
  - `export_session_storage(sessionId)` writes sanitized JSON atomically under
    `app-data/exports/reactocrown-storage-*.json` mode `0600`;
  - `LiveUpdate::Storage { events }` count-only coalesced trigger from
    `CoreEvent::Storage`; manager unit test added and compile-checked.
- `crates/server/examples/dev_server.rs`: prints `STORAGE` for integration
  harness visibility.

### Desktop Storage inspector and demo fixtures

- `apps/desktop/src/features/connection/connection-types.ts` /
  `connection-store.ts`: `LiveUpdate` storage variant,
  `receivedStorageEvents` and `liveStorageRevision` counters (tested).
- `apps/desktop/src/features/storage/`:
  - `storage-types.ts`, `storage-ipc.ts`: typed DTOs and invoke adapters
    (`list_storage_providers`, `query_storage_keys`, `refresh_storage_keys`,
    `get_storage_key_detail`, `fetch_storage_value`, `mutate_storage`,
    `export_session_storage`).
  - `StoragePage.tsx`: Live/History/Demo badge, session selector, Refresh and
    Export actions, storage health/error banners, left provider list with
    adapter/ID/mode/counts/readable types, provider toolbar with
    mutation/truncation badges and Add key/Clear controls disabled with
    explicit reasons unless live + enabled + operation allowed, debounced key
    search, matched/total/captured counts, Prev/Next paging, truncation
    warning, accessible bounded key table (key, value preview, type, size,
    flags) and resizable right/bottom `ResizableInspector` detail; session/
    device switches reset selection/search/page and release session-scoped
    query caches; live count triggers refresh provider metadata.
  - `StorageDetail.tsx`: provider summary with readable/writable types/mode/
    allowlist/scan-limit notice when no key selected; selected key shows key/
    type/size/captured time/flags, masked/unsupported/buffer/truncation
    notices, Raw/JSON tabs (JSON strings pretty-printed), copy key/value,
    historical not-captured state, read-only reasons, confirmed Edit value
    and Delete key dialogs with strict type-aware input, local validation and
    visible adapter errors; no mutation controls for demo/history/disabled/
    masked/disallowed/unsupported cases.
  - Confirmed Add key and Clear provider dialogs with visible local/adapter
    errors, cancel paths, success toasts/acknowledgements and list/detail/
    provider refresh.
- `apps/desktop/src/features/demo/demo-storage.ts`: isolated fictional MMKV
  and AsyncStorage demo providers with masked/truncated/unsupported/buffer
  examples, clearly labeled and read-only.
- `app/navigation.ts`, `features/shell/AppShell.tsx`: `/storage` is now a
  complete primary route (removed upcoming placeholder); summary updated.
- Tests: `StoragePage.test.tsx` (8 tests) covering demo read-only/search/tabs,
  live lazy fetch/search/pagination, unsupported capability and provider/key
  errors/retry, historical read-only/not-captured, confirmed add/edit/delete/
  clear and cancel, mutations-disabled default, masked values, validation and
  adapter rejection errors and sanitized export; `app.test.tsx` route
  integration; `connection-store.test.ts` storage trigger counters.

### Playground and docs

- `apps/playground/package.json`: added workspace packages
  `@reactocrown/mmkv`, `@reactocrown/async-storage`; native dependencies
  `react-native-mmkv@4.3.2`, `react-native-nitro-modules@0.37.2`,
  `@react-native-async-storage/async-storage@2.2.0`.
- `apps/playground/src/storage.ts`: lazy real `createMMKV({ id:
"playground-mmkv" })` instance and default AsyncStorage export registered
  together under one storage extension before connect; synthetic seeding of
  `playground.welcome`, `playground.retryCount` (number 3),
  `playground.darkMode` (boolean), `playground.config` (JSON string),
  `playground.note`, `playground.apiToken` (sensitive), `playground.large`,
  `playground.binary` (64-byte buffer), AsyncStorage `@playground/profile`
  (JSON string), `@playground/note`, `@playground/password` (sensitive),
  `@playground/large`; `playground.extra` add target; update/secret-rotation/
  extra-key helpers; mutation toggle enables only MMKV allowlisted keys/types
  and operations (AsyncStorage always read-only).
- `apps/playground/App.tsx`: seeds synthetic storage before connect, registers
  storage extension alongside state extension, tears down both on reconnect/
  unmount, adds **Storage lab · Sprint 07** card with mutation toggle and
  Populate/Update/Rotate/Add buttons + status line, updates capabilities/
  providers identity rows and manual instructions.
- New `docs/architecture/storage-inspector.md`; updated
  `docs/architecture/{protocol,desktop-shell}.md`, `README.md`,
  `docs/README.md`, `apps/desktop/README.md`. No excluded features added.

## Architecture and dependency decisions

| Layer          | Decision / change                                                                                                                                   | Why / trade-off                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Packages       | Separate `@reactocrown/mmkv` and `@reactocrown/async-storage` peer-dependent packages accepting explicit instances                                  | Keeps core SDK free of native modules; no SecureStore/unrelated instances; fake structural adapters test in Node while playground uses real libraries.           |
| Shared runtime | One `createStorageExtension` in `@reactocrown/core` holds provider list and owns storage actions                                                    | Avoids duplicate protocol/redaction/action code and fits unique action ownership; multiple providers combine in one extension without action conflicts.          |
| Protocol       | Additive v1 `storage.provider` event + `control.storage_request`/`control.storage_response`                                                         | On-demand lazy list/get and correlated mutations; strict operation-specific validation rejects field confusion and mismatches; existing messages unchanged.      |
| Native deps    | `react-native-mmkv 4.3.2` + `react-native-nitro-modules 0.37.2`; `@react-native-async-storage/async-storage 2.2.0` (Expo bundled)                   | Current compatible stable releases for Expo/RN 0.88; requires native dev-client rebuild. MMKV v4 renamed delete→remove, adapter supports legacy delete fallback. |
| Redaction      | SDK masks sensitive keys/JSON strings/literal secrets; Rust repeats key/JSON/secret pass; `masked` flag explicit                                    | Defense in depth; sensitive live values never transmitted/persisted as raw; best-effort detection documented.                                                    |
| Bounds         | Keys scan default 2,000/max 5,000; page 25 default/max 50; preview 160/max 192; detail 32 KiB default/max 48 KiB; config caps keys/providers/export | Prevents full-store/eager loads or unbounded SQLite/wire payloads while keeping inspection usable; explicit `keysTruncated`/`truncated` surfacing.               |
| Mutations      | Off by default; explicit provider allowlist/type/operation flags; live+capability+confirmation; no auto retry                                       | Safe local-first posture; rejects disallowed/sensitive/type-mismatch operations; historical/demo read-only; clear scoped to one provider.                        |
| Storage        | SQLite migration 5 two tables, FK cascade, provider-scoped queries, lazy detail value persistence                                                   | Existing v1–v4 DBs upgrade in place, worker stays off async runtime, retention cleans up, historical values only shown if previously fetched.                    |
| UI             | Dedicated `/storage` route with bounded page table + resizable inspector + demo fixture                                                             | Keeps Logs/Network separate, matches existing State/Network patterns/tokens, virtualizes via page cap instead of huge table, honest states/errors.               |

Explicit exclusions respected: no Storybook, Image Overlay, unified timeline,
Reactotron protocol/SDK/compatibility, SecureStore read, Redux, arbitrary
extension load/eval, request replay, cloud sync/accounts/telemetry or generic
shell/SQL/file channel.

## How to run

Prerequisites: `docs/prerequisites.md` (Node 24/pnpm 12/Rust 1.85+/Cargo;
native Linux build needs GTK/WebKit development packages; Android dev build
needs JDK 21 + Android SDK + `adb`).

```bash
pnpm install
pnpm dev:desktop            # native desktop app; embedded server auto-starts (9090)
pnpm dev:fixtures           # optional deterministic fixture API on 127.0.0.1:7070
pnpm dev:web                # browser preview with labeled demo fixtures only

# Rebuild the Android dev client once after the new native storage deps:
pnpm playground:android
# Later Metro launches:
pnpm dev:playground
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
adb reverse tcp:7070 tcp:7070   # if also exercising Network lab

# Synthetic multi-device clients remain available:
pnpm dev:clients -- --token <pairing-credential> --clients 2
```

Checks and tests:

```bash
pnpm check                       # Prettier, rustfmt, ESLint, 8-package TS typecheck, workspace Clippy
pnpm test:ui                     # Desktop Vitest UI suite (24 files / 123 tests)
pnpm test:sdk                    # SDK package tests (12 files / 69 tests)
pnpm test:contracts              # TS + Rust shared protocol fixtures
pnpm test:integration            # dev_server harness + real TS SDK ↔ Rust tests (5 tests)
cargo test --workspace --exclude reactocrown   # Rust crates (67 tests; see Tauri link note)
pnpm build:web
pnpm --filter @reactocrown/playground export:android
```

Environment note: Rust 1.100.1 was available via
`PATH="$HOME/.cargo/bin:$PATH"`. GTK/WebKit development/runtime libraries are
absent, so workspace Tauri compile/compile-test checks used temporary
`/tmp/opencode/pkgconfig-stub` `.pc` files (`PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`).
No system packages, security settings or repository dependency versions were
changed beyond the new workspace/native storage dependencies and lockfile.

## Automated verification

Executed on 2026-12-24 (Linux; Rust via `PATH="$HOME/.cargo/bin:$PATH"`,
workspace Clippy/Tauri compile with `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`):

| Command                                                    | Outcome                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                               | Pass — Prettier/rustfmt clean, ESLint clean, 8-package strict TS typecheck (protocol, core, react-native, zustand, mmkv, async-storage, desktop, playground), workspace Clippy all-targets `-D warnings` (Tauri crate compiled without link)                                                                                                                                             |
| `pnpm test:ui`                                             | Pass — 24 files / 123 tests (added StoragePage 8, app route 1 over Sprint 06's 114 total; all prior Logs/Network/Overview/State/Devices/Connection/Settings tests pass)                                                                                                                                                                                                                  |
| `pnpm test:sdk`                                            | Pass — 12 files / 69 tests (added core storage 6, mmkv 2, async-storage 2 over Sprint 06's 59; all prior SDK tests pass)                                                                                                                                                                                                                                                                 |
| `pnpm test:contracts`                                      | Pass — 1 TS file / 5 tests + Rust protocol 7 tests, covering all new valid/invalid storage provider/request/response fixtures                                                                                                                                                                                                                                                            |
| `cargo test --workspace --exclude reactocrown`             | Pass — 67 tests: protocol 7, core 18 (incl. storage capability/redaction persistence), storage 23 (incl. migration 5, pagination/search, redaction/masking, details/reopen, bounds/prune, delete/clear/export/isolation), server 19 (incl. storage request correlation, mismatch ignore, timeout, disconnect)                                                                            |
| `pnpm test:integration`                                    | Pass — 1 file / 5 tests (previous log/network/state/reconnect plus real storage extension handshake, `storage` capability + `STORAGE` event over real loopback socket)                                                                                                                                                                                                                   |
| `pnpm build:web`                                           | Pass — Vite 7.3.8; JS 856.67 kB raw / 251.96 kB gzip; CSS 58.22 kB / 19.34 kB gzip; existing `>500 kB` chunk warning remains (not an error)                                                                                                                                                                                                                                              |
| `pnpm --filter @reactocrown/playground export:android`     | Pass — Metro bundled 721 modules (1.9 MB Hermes `.hbc`) including `@reactocrown/mmkv`, `@reactocrown/async-storage`, `react-native-mmkv`/nitro/AsyncStorage imports                                                                                                                                                                                                                      |
| `cargo check -p reactocrown --all-targets` / Clippy (stub) | Pass — Tauri crate + new storage manager command/validation test compile/type-check including generated capabilities/config                                                                                                                                                                                                                                                              |
| `cargo test --workspace` / `pnpm rust:test`                | Blocked at Tauri test binary link — `rust-lld` cannot find `gdk_x11_3_0`, `webkit2gtk-4_1`, `libsoup_3_0`, `javascriptcoregtk-4_1`, `gtkx_3_0`, `atk`, `gdk_3_0`, `pango`, `gdk_pixbuf_2_0`, `gio_2_0`, `gobject_2_0`, `cairo`/`cairo-gobject`, `glib_2_0` shared libraries. Tauri unit tests (including new storage manager test) compile-checked but could not be linked/executed here |
| Browser preview screenshots / physical Android run         | Not run — environment lacks GTK shared libraries for headless Chromium and has no connected Android device/emulator; no Sprint 07 screenshots or native-window verification captured                                                                                                                                                                                                     |

## Manual acceptance checklist

Use only synthetic data. Start from repository root after `pnpm install`.

1. **Rebuild the playground dev client with actual storage libraries.**
   Run `pnpm playground:android` (or `expo prebuild`/dev-client rebuild) so the
   Android development client includes `react-native-mmkv 4.3.2`,
   `react-native-nitro-modules 0.37.2` and
   `@react-native-async-storage/async-storage 2.2.0`. Start ReactoCrown with
   `pnpm dev:desktop`, then launch the playground (`pnpm dev:playground` for
   later launches; `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:9090
tcp:9090`). Paste the per-run pairing credential and press **Connect**.
2. **Populate and inspect both real providers.** Use **Storage lab · Sprint
   07** → **Populate storage** or seed automatically on Connect. In ReactoCrown
   open **Storage**. Verify **Playground MMKV** reports readable types
   `string, number, boolean, buffer`, writable types `string, number, boolean`
   and **AsyncStorage (default)** reports `string` only. Confirm counts
   (captured/total), provider/instance IDs, and that only the default
   AsyncStorage and one `playground-mmkv` instance are represented (no
   SecureStore/unrelated instances).
3. **Search, page and inspect lazily.** Search keys (e.g. `note`, `config`,
   `playground`), page with Prev/Next (populate more keys if needed), and
   verify the table columns key/value preview/type/size/flags. Confirm values
   are not fetched until you select a row; select `playground.note`,
   `playground.retryCount`, `playground.darkMode`, `playground.config` and
   `@playground/profile`; verify primitive types, JSON pretty view/raw view,
   copy key/value and size reporting. Confirm `playground.binary` shows a
   buffer preview/base64 read-only note and any unsupported fixture/demo row
   shows an explicit unsupported state.
4. **Verify large/masked values and no leakage.** Inspect `playground.large` /
   `@playground/large` and confirm truncation/byte-size reporting without UI
   freeze. Confirm `playground.apiToken` and `@playground/password` show
   `masked`/`[redacted]` and the raw synthetic secret text never appears in
   the table, detail, toast, drill-down, or exported file. Press **Rotate fake
   secrets** in the playground and verify values remain masked after refresh.
   In a live session confirm only the requested key page/selected detail is
   fetched; no eager full-store load is visible.
5. **Confirm read-only default and exercise confirmed mutations.** Before
   connecting, verify **Enable test storage mutations** defaults off. On a
   read-only connection verify Add/Clear are disabled and selecting a key
   shows read-only reasons with no Edit/Delete buttons. Disconnect, turn the
   toggle on, reconnect, and verify only **Playground MMKV** enables
   allowlisted mutations (`playground.note`, `playground.retryCount`,
   `playground.darkMode`, `playground.extra`) while AsyncStorage and other
   keys stay read-only. Exercise **Add key** (`playground.extra`), **Edit
   value** (type preserved), **Delete key** and **Clear provider**; cancel at
   least one confirmation and confirm nothing changes. Try invalid input/
   disallowed key or raw secret/type mismatch and verify errors stay visible
   with no app change. After successful mutations verify toast acknowledgement,
   refreshed table/detail and actual playground storage changed. (Populate
   storage again after clear if continuing.)
6. **Switch devices and verify history/restart behavior.** Connect/switch a
   second device or session, inspect that provider selection/caches reset and
   devices never mix. Disconnect, open the stored historical session
   (**History** badge): providers/keys and previously fetched values are
   read-only; keys never opened while live show the explicit not-captured
   state; Refresh only reads local metadata. Restart desktop and reopen the
   stored session; confirm history remains read-only and clearly labeled.
   Open a prior session whose client lacked the storage extension/demo fixture
   and confirm clear unsupported/empty/demo states; demo fixture is fictional,
   read-only and cannot mutate/export.
7. **Export and regression.** Export a live/stored session and inspect the
   written `reactocrown.storage.v1` JSON under `app-data/exports/` (mode
   `0600` on Unix): metadata plus only previously captured sanitized values,
   masked values `[redacted]`, no raw fake secrets, no pairing credential and
   bounded/truncated flag. Re-run Logs, Network Requests, State and Overview
   flows to confirm no regressions or mixed timelines. Compare Storage screens/
   dialogs with approved Figma Storage frames once available and report visual
   deviations.

## Performance and privacy

- **Wire/SDK bounds:** storage provider metadata is bounded (≤64 allowed keys,
  ≤4 readable/≤3 writable types, name ≤64); key scans capped at 2,000 default
  / 5,000 ceiling; page size 25 default / 50 max; key length ≤256; previews
  160 default / 192 max; detail value 32 KiB default / 48 KiB ceiling and
  string ≤32,768 chars/containers ≤50/depth ≤8; write values ≤4096 chars /
  16 KiB; extension sanitizes responses and payload events again before wire
  queue/serialization; existing 64 KiB event/256 KiB frame limits apply.
- **Storage bounds:** migration 5 providers/session default 16 (1–64),
  keys/provider default 5,000 (1–20,000), value bytes 32 KiB default (1–48
  KiB), preview 160 (32–192), export keys 2,000 default (1–20,000); listed
  pages/keys/details/delete/clear/export run on the existing dedicated SQLite
  worker with bounded command channel; retention/session deletion cascades
  storage rows; stored keys pruned oldest-first when exceeding config bound.
- **Frontend bounds:** provider list is small/bounded; key table is limited to
  the requested page (≤50 rows), not virtualized but bounded; detail/detail
  caches keyed by session/provider/key with 1 s stale/gc 30 s and session query
  cache released on leaving/switching sessions; live storage channel sends a
  coalesced count trigger only (no payloads); provider refresh debounced
  150 ms; search debounced 250 ms.
- **Measurements this sprint:** no release benchmark claimed (Sprint 13
  scope). Observed: 67 Rust crate tests in ~1.2 s combined (storage suite
  ~1.2 s), 123 UI tests, 69 SDK tests, 5 integration tests; Playground Android
  Metro export 721 modules (1.9 MB `.hbc`, +50 modules/0.1 MB vs Sprint 06
  due to MMKV/nitro/AsyncStorage); web bundle +~47 kB raw JS vs Sprint 06
  (856.67 vs 809.66 kB; new inspector/protocol/storage UI). No memory/CPU/FPS
  numbers are fabricated.
- **Privacy/security:** loopback-only bind unchanged; no LAN/TLS changes; no
  new Tauri capabilities/permissions; only explicitly supplied providers are
  registered; storage capture is opt-in via extension registration and
  handshake `storage` capability; docs state SecureStore is never read;
  sensitive keys/values/literal secrets/pairing credential masked in SDK and
  again in Rust storage/export with explicit `masked` flags; large/unsupported/
  truncated/buffer states explicit; mutations off by default, live+capability
  gated, allowlist/key/type/op checked in adapter and manager, confirmation
  required, no auto retry, history/demo read-only; no generic property/storage
  RPC/SQL/shell/eval channel; errors redacted in SDK/storage; demo fixtures
  fictional/isolated; no telemetry/accounts.

## Known limitations and blockers

- **Figma visual acceptance blocked.** No Figma connection/frames in this
  environment; Storage UI implemented from the approved design brief section
  12 and existing tokens/components. Owner comparison/frames required; visual
  deviations are not claimed fixed.
- **Native Tauri test link/run and GUI not verified here.** GTK/WebKit shared
  libraries are missing; workspace Clippy/`cargo check --all-targets` compiled
  the Tauri crate and new storage manager test using temporary pkg-config
  stubs, but the actual window, IPC invoke round-trips and Tauri unit tests
  could not be linked/executed. `pnpm test`/`pnpm rust:test` fail at that link
  step in this environment; equivalent crate suites excluding `reactocrown`
  pass.
- **No Sprint 07 screenshots.** Headless Chromium remains blocked by missing
  GTK libraries; browser preview build verified via `pnpm build:web`.
- **Physical Android/Expo storage workflow not run here.** Playground
  typechecks, Android Metro export succeeds (721 modules) and the real TS SDK
  storage extension ↔ Rust loopback integration passes, but no physical
  device/emulator install or real `react-native-mmkv`/AsyncStorage native
  execution was performed. A native dev-client rebuild with the new modules is
  required before owner testing; iOS/Windows/macOS remain untested.
- **Native module requirements:** `react-native-mmkv 4.3.2` requires
  `react-native-nitro-modules 0.37.2` and a development build (not Expo Go).
  Peer range allows `react-native-mmkv >=3 <5` with structural support for
  both `remove` and legacy `delete`, but only 4.3.2 was installed/inspected
  here; other versions/platforms remain unverified. AsyncStorage tested with
  Expo-bundled 2.2.0 (peer `>=2 <4`), other versions unverified.
- **History captures only what was requested while live.** Provider metadata
  persists when the SDK connects, and key rows persist as pages are listed;
  full values persist only after a key is lazily fetched. Historical sessions
  never fetch live values and show explicit not-captured states for missing
  values. Keys removed/filtered without a page listing may remain in captured
  history until a later listing/delete/clear/session prune; provider `total_keys`
  reflects the most recent listed page result, while `captured_keys` counts
  persisted rows.
- **AsyncStorage in playground is read-only.** The mutation toggle enables
  explicitly allowlisted MMKV only to demonstrate provider-scoped mutations;
  the AsyncStorage wrapper supports allowlisted string writes when an app
  configures it, but the playground intentionally does not.
- **Editing constraints:** only string/number/boolean writes; buffer/binary
  and unsupported values and masked sensitive keys are read-only; edit must
  preserve existing value type; add requires allowlisted key/type and
  non-existence; clear is provider-level and destructive. JSON content in
  string storage is presented via Raw/JSON parsing, not re-typed as an object
  (underlying string type is preserved).
- **Redaction is best-effort:** sensitive key names/segments, configured
  sensitive keys, default sensitive JSON keys and configured literal secrets
  are masked; arbitrary secret formats inside strings or keys not matching
  these policies are not guaranteed to be detected. Key names themselves are
  redacted for literal secrets, though normal key names remain visible.
- **No secure storage:** SecureStore is not read, listed or supported by
  design.
- **Later sprint scope remains:** TanStack Query, Navigation and Custom
  Commands inspectors (08–10), full Sessions library/import (11), configurable
  Settings/capture/privacy/LAN controls (12), final release benchmarks/
  packaging (13).

## Owner acceptance

**Pending.** Sprint 07 is submitted for owner functional and visual acceptance.
Restart the desktop server/app if needed, rebuild the Expo development client
with the new native storage dependencies, and compare the Storage inspector/
dialogs against the approved Figma Storage frames. Report any visual or
behavioral defects before moving to Sprint 08. Do not start Sprint 08 until
the owner explicitly accepts this sprint or requests fixes.
