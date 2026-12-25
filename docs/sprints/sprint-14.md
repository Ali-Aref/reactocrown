# Sprint 14 — Show sensitive values by default with Settings control

**Date:** 2026-12-25  
**Status:** Implemented for the feature plan `docs/plans/show-sensitive-values.md`
on Linux; automated checks pass; native desktop manual acceptance remains
pending on a real display/desktop host  
**Plan:** `docs/plans/show-sensitive-values.md`

## Implemented

- **Preferences schema v3:** added `revealSensitiveValues` default `true` in
  `apps/desktop/src/lib/preferences-schema.ts` and
  `apps/desktop/src-tauri/src/preferences.rs`; v1/v2 profiles migrate to
  `true`, explicit `false` is preserved, future schema versions are rejected.
- **Settings UI:** added the **Show sensitive values** toggle in Privacy &
  security with state-aware copy and cache clearing on change; updated built-in,
  custom-redaction and excluded-endpoint descriptions. Inspector notices now
  explain whether values are shown or masked.
- **Protocol:** added optional `revealSensitiveValues` to
  `control.capture_policy` across the JSON schema, shared fixtures, TS/Rust
  types/validators and server manager broadcast. Older SDK builds using strict
  exact-key validation must be rebuilt.
- **SDK:** `Redactor` supports `builtInDefaults`; SDK clients default to reveal
  (built-in defaults off) while explicit SDK `redaction` config, pairing-token
  literal masking and bounds remain active. Capture policy updates reconfigure
  the core redactor and notify first-party extensions through
  `ExtensionContext.redaction()` / `onRedactionChange()`. Zustand, storage,
  React Query and navigation extensions reconfigure live; mutation guards retain
  sensitive-key protection even in reveal mode.
- **Rust engine/storage:** `RedactionPolicy` and `StorageConfig` carry
  `reveal_sensitive_values`; all capture domains (logs/previews, network,
  state, storage, queries, navigation, commands) preserve raw values in reveal
  mode while still enforcing bounds, endpoint exclusions, pairing-token literal
  masking and mutation authorization. Exports and imports always redact
  (including direct storage exports).
- **Read-boundary masking:** `apps/desktop/src-tauri/src/privacy.rs` masks all
  historical raw list/detail/search/overview IPC reads and live log previews
  when the preference is off, using the active desktop redaction lists and
  pairing credential. Turning reveal back on restores stored raw rows;
  previously `[redacted]` values remain permanent.
- **Docs:** updated README, SDK integration guide, desktop README and
  architecture docs (settings/privacy, protocol, storage/log/network/state/
  query/navigation/commands/sessions/desktop-shell) plus the project-plan
  security note. Updated the SDK tarball smoke test to assert default reveal and
  pairing-credential masking.

## Automated verification

- `pnpm check` — pass (Prettier, rustfmt, ESLint, 10-package TypeScript,
  Clippy `-D warnings` for whole workspace including Tauri crate).
- `pnpm test:ui` — 30 files / 164 tests passed.
- `pnpm test:sdk` — 16 files / 97 tests passed.
- `pnpm test:contracts` — 5 TS protocol tests + 7 Rust fixture tests passed.
- `cargo test --workspace --exclude reactocrown` — pass; includes new reveal
  core/storage tests and Rust preferences schema tests.
- `cargo test -p reactocrown --lib` — 26 tests passed (preferences, privacy
  read-boundary, manager read masking/historical toggle).
- `pnpm test:integration` — 9 tests passed including real SDK ↔ dev-server
  reveal policy test.
- `pnpm build:web` — Vite production build passed (1,027.13 kB JS / 292.66 kB
  gzip).
- `pnpm build:sdk` — 8 tarballs built and independent offline smoke/type check
  passed (in this environment the existing pnpm `esbuild` bin shim was pointed
  temporarily at the packaged native binary because the shim tried to run the
  ELF as JavaScript; `node_modules` was restored afterward).

## Manual acceptance pending

Fresh-profile reveal checks across all inspectors, live Settings toggle against
the Android playground, restart/migration from a real v2 profile, pairing
credential absence checks, production-disabled Android export check and native
desktop packaging/manual flow should be performed on a real desktop/device host
following `docs/plans/show-sensitive-values.md` Section 9.
