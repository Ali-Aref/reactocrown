# Sprint 14 — raw value capture (superseded)

**Date:** 2026-12-25  
**Status:** Superseded — the toggle, custom filter lists and capture-mode plumbing were later removed so captured values are always shown within bounds.
Native desktop manual acceptance remains pending on a real display/desktop host.

## Implemented

- **Preferences schema v3:** added `rawValueCapture` (removed) default `true` in
  `apps/desktop/src/lib/preferences-schema.ts` and
  `apps/desktop/src-tauri/src/preferences.rs`; v1/v2 profiles migrate to
  `true`, explicit `false` is preserved, future schema versions are rejected.
- **Settings UI:** added the **raw value capture** toggle in Privacy &
  security with state-aware copy and cache clearing on change; updated built-in,
  custom-bounding and excluded-endpoint descriptions. Inspector notices now
  explain whether values are shown or bounded.
- **Protocol:** added optional `rawValueCapture` (removed) to
  `control.capture_policy` across the JSON schema, shared fixtures, TS/Rust
  types/validators and server manager broadcast. Older SDK builds using strict
  exact-key validation must be rebuilt.
- **SDK:** `Serializer` supports `builtInDefaults`; SDK clients default to raw capture
  (built-in defaults off) while explicit SDK `bounding` config, pairing-token
  literal bounding and bounds remain active. Capture policy updates reconfigure
  the core serializer and notify first-party extensions through
  extension capture-policy hooks (removed). Zustand, storage,
  React Query and navigation extensions reconfigure live; mutation guards retain
  sensitive-key protection even in raw capture mode.
- **Rust engine/storage:** `ValueBoundingPolicy` and `StorageConfig` carry
  `raw_value_capture` (removed); all capture domains (logs/previews, network,
  state, storage, queries, navigation, commands) preserve raw values in raw capture
  mode while still enforcing bounds, endpoint exclusions, pairing-token literal
  bounding and mutation authorization. Exports and imports always bound
  (including direct storage exports).
- **Read-boundary bounding:** a desktop presentation filter (removed) bounds all
  historical raw list/detail/search/overview IPC reads and live log previews
  when the preference is off, using the active desktop bounding lists and
  pairing credential. Turning raw capture back on restores stored raw rows;
  previously `captured value` values remain permanent.
- **Docs:** updated README, SDK integration guide, desktop README and
  architecture docs (settings/privacy, protocol, storage/log/network/state/
  query/navigation/commands/sessions/desktop-shell) plus the project-plan
  security note. Updated the SDK tarball smoke test.

## Automated verification

- `pnpm check` — pass (Prettier, rustfmt, ESLint, 10-package TypeScript,
  Clippy `-D warnings` for whole workspace including Tauri crate).
- `pnpm test:ui` — 30 files / 164 tests passed.
- `pnpm test:sdk` — 16 files / 97 tests passed.
- `pnpm test:contracts` — 5 TS protocol tests + 7 Rust fixture tests passed.
- `cargo test --workspace --exclude reactocrown` — pass; includes new raw capture
  core/storage tests and Rust preferences schema tests.
- `cargo test -p reactocrown --lib` — 26 tests passed (preferences, privacy
  read-boundary, manager read bounding/historical toggle).
- `pnpm test:integration` — 9 tests passed including real SDK ↔ dev-server
  raw capture policy test.
- `pnpm build:web` — Vite production build passed (1,027.13 kB JS / 292.66 kB
  gzip).
- `pnpm build:sdk` — 8 tarballs built and independent offline smoke/type check
  passed (in this environment the existing pnpm `esbuild` bin shim was pointed
  temporarily at the packaged native binary because the shim tried to run the
  ELF as JavaScript; `node_modules` was restored afterward).

## Manual acceptance pending

Fresh-profile raw capture checks across all inspectors, live Settings toggle against
the Android playground, restart/migration from a real v2 profile, pairing
credential absence checks, production-disabled Android export check and native
desktop packaging/manual flow should be performed on a real desktop/device host
on a fresh profile.
