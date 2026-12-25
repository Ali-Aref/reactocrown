# Sprint 13 — Performance, QA, documentation and release candidates

**Date:** 2026-12-25  
**Status:** Completed for Sprint 13 functional/QA/documentation/package-artifact
scope on Linux (full automated checks, benchmarks, SDK tarball build + independent
smoke/type-check, and production Android Metro export pass); native Linux
`.deb`/AppImage production/install and Windows/macOS/iOS runtime verification are
blocked in this environment; Figma visual acceptance remains blocked; owner
acceptance pending  
**Plan:** `docs/plans/project-plan.md` (Sprint 13)

## Goal and status

Delivered the QA, benchmark, SDK packaging, release documentation and CI
readiness work for the MVP:

- **Benchmarks:** added `crates/storage/examples/bench.rs`,
  `crates/server/examples/bench_server.rs`, `tools/benchmarks/run.mjs` and root
  `pnpm bench`. Repeatedly measures 100,000-event SQLite ingestion/search/page/
  reopen, 10-client authenticated loopback ingest at 1,000 events/s for 60 s
  with SQLite attached, and SDK logging overhead disabled vs enabled. Actual
  results are in `docs/benchmarks/sprint-13.json` and summarized in
  `docs/benchmarks/sprint-13.md`.
- **SDK package artifacts:** added `tools/sdk/build-packages.mjs` and root
  `pnpm build:sdk`. Compiles all eight first-party packages to ESM + declarations,
  rewrites relative declaration imports and `workspace:*` dependencies, packs
  local tarballs under `dist/sdk-packages/` with checksums, and installs them
  into an independent offline project (no workspace aliases) with a minimal
  react-native stub to run runtime import/redaction/disabled-mode checks and a
  strict NodeNext TypeScript check.
- **Distribution config and docs:** Tauri bundle metadata finalized
  (publisher/homepage/license/min macOS 10.15/AppImage media framework off/
  `createUpdaterArtifacts: false`); added `docs/release.md`,
  `docs/sdk/integration.md`, `docs/benchmarks/sprint-13.md` (+ JSON),
  `docs/figma-fidelity.md` and `benchmarks/README.md`; updated README,
  desktop README, docs index, protocol/settings docs and CI workflow (SDK smoke
  build, production playground export, short benchmark regression smoke).
- **Regression/QA coverage:** existing Sprint 01–12 suite plus Sprint 12 settings,
  capture-policy, privacy, revocation and production-disabled tests re-run;
  production playground export checked for the disabled release screen string.
- **Release audit:** reviewed Tauri capabilities/CSP (unchanged minimal
  capabilities, no filesystem/shell/HTTP/opener/dialog webview permissions,
  CSP restrictive), dependency licenses (`docs/licenses.md`, no GPL/AGPL runtime
  dependencies found), telemetry/accounts absent, and package publishing left
  disabled/owner-approved only.

## Figma references

**Figma access was unavailable from Sprint 05 through Sprint 13** (no
plugin/MCP connection, URL, node IDs or owner exports). Visual acceptance
remains **blocked**; `docs/figma-fidelity.md` records the Sprint 13 design-brief
QA review, blocked frames and owner review items. No direct Figma fidelity is
claimed for later screens; Sprints 01–04 references are recorded in their
reports/screenshots.

## Implemented

- `crates/storage/examples/bench.rs` — release storage benchmark.
- `crates/server/examples/bench_server.rs` + `crates/server/Cargo.toml` dev
  dependency on storage — silent loopback benchmark server with optional SQLite.
- `tools/benchmarks/run.mjs` + `package.json` `bench` script.
- `packages/*/tsconfig.build.json` (8 files) + `tools/sdk/build-packages.mjs` +
  `package.json` `build:sdk` script.
- `apps/desktop/src-tauri/tauri.conf.json` finalized bundle metadata.
- `.github/workflows/ci.yml` — SDK tarball build/smoke, production playground
  export, benchmark regression smoke, cross-platform SDK smoke step.
- `package.json` — sequential typecheck concurrency to avoid low-memory OOM.
- `docs/release.md`, `docs/sdk/integration.md`, `docs/benchmarks/sprint-13.md`,
  `docs/benchmarks/sprint-13.json`, `docs/figma-fidelity.md`,
  `benchmarks/README.md`, Sprint 13 doc/README updates.

## Architecture and dependency decisions

- No new runtime dependencies were added. Benchmarks use Rust release examples
  and Node's built-in WebSocket/fetch; the benchmark script orchestrates the
  release examples. SDK packaging uses the existing TypeScript compiler plus the
  already-present esbuild binary (from Vite's dependency tree) to emit
  self-contained ESM while keeping peer dependencies external.
- SDK staging manifests remove `private`, expose `main/module/types/exports`,
  keep compatible peer ranges, rewrite workspace ranges to exact `0.1.0`, and
  include LICENSE/README. Tarballs are build artifacts under gitignored `dist/`;
  no npm publish or auto-update channel exists.
- CI keeps the existing Linux/Windows/macOS matrix and adds packaging/export/
  benchmark smoke checks; native release package installation remains an owner
  verification step on a real desktop.

## How to run

```bash
pnpm install
pnpm dev:desktop
pnpm dev:web
pnpm dev:playground
pnpm playground:android
pnpm build:sdk          # local tarballs + independent offline smoke/typecheck
pnpm bench              # full release benchmarks (writes benchmarks/local/latest.json)
node tools/benchmarks/run.mjs --seconds 5 --storage-logs 5000 --sdk-iterations 2000
pnpm build:desktop      # native package on a host with GTK/WebKit prerequisites
```

## Automated verification

Executed on 2026-12-25 (Linux; Rust via `$HOME/.cargo/bin`; Tauri checks with
`PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub`; no system packages changed):

| Command                                                                                                  | Outcome                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub pnpm check`                                                | Pass — Prettier/rustfmt clean, ESLint clean, 10/10 workspace strict TypeScript (sequential), Clippy zero warnings including Tauri crate                                                                                                               |
| `pnpm test:ui`                                                                                           | Pass — 29 files / 154 tests                                                                                                                                                                                                                           |
| `pnpm test:sdk`                                                                                          | Pass — 16 files / 91 tests                                                                                                                                                                                                                            |
| `pnpm test:contracts`                                                                                    | Pass — 1 TS file / 5 tests + 7 Rust fixture tests                                                                                                                                                                                                     |
| `cargo test --workspace --exclude reactocrown`                                                           | Pass — 86 tests (core 21+2, protocol 7, server 23, storage 30+2)                                                                                                                                                                                      |
| `pnpm test:integration`                                                                                  | Pass — real TS SDK ↔ Rust loopback 8 tests                                                                                                                                                                                                            |
| `pnpm build:web`                                                                                         | Pass — Vite 7.3.8; JS 1,024.10 kB raw / 291.82 kB gzip; CSS 63.73 kB / 20.13 kB gzip (chunk-size warning only)                                                                                                                                        |
| `pnpm build:sdk`                                                                                         | Pass — 8 tarballs built/packed; independent offline install smoke passed (imports/redaction/disabled mode) + NodeNext strict type check passed                                                                                                        |
| `pnpm bench` (full default run)                                                                          | Pass — storage 100k logs @ 9,732 logs/s; search p95 41.6 ms; server 1,002 events/s for 60.08 s, 60,200 accepted, 0 dropped/rejected/duplicates, ack p95 2.30 ms, peak RSS 13.9 MB; SDK enabled ~94.7k logs/s (10.56 µs/call), disabled ~2.34M calls/s |
| `pnpm --filter @reactocrown/playground export:android`                                                   | Pass — 1,570 modules, 3.7 MB Hermes bundle; disabled release screen copy ("Capture is disabled in release builds") present in export                                                                                                                  |
| `PKG_CONFIG_PATH=/tmp/opencode/pkgconfig-stub cargo check -p reactocrown --all-targets`                  | Pass — Tauri crate and all targets compile-check                                                                                                                                                                                                      |
| `pnpm test` single wrapper                                                                               | Not completed as one command here: its `cargo test --workspace` includes the Tauri test binary, which cannot link without GTK/WebKit shared libraries in this environment; layers were run individually above                                         |
| `pnpm build:desktop` / native Linux package install / Windows/macOS builds / physical Android or iOS run | Not run — no GTK/WebKit runtime/dev libraries or `dpkg-deb` here, and no device/display/macOS/Windows runner available. Owner must build/install the Linux release candidate on a real desktop and verify other platforms on native CI/runners.       |

## Manual acceptance checklist

Use synthetic/fictional data only.

1. **Linux release candidate.** On a Linux desktop with GTK 3/WebKitGTK 4.1
   prerequisites, run `pnpm install && pnpm build:desktop -- --bundles deb,appimage`
   (or build on Ubuntu 24.04+ with CI). Install the `.deb`/AppImage as a normal
   non-root user, launch ReactoCrown, verify it opens without Electron/Node
   sidecar, pair the playground (ADB reverse 8081/9090), and complete the full
   workflow: logs, network (fixture API), state, storage, queries, navigation,
   an approved command, device switching, Overview, session export/import and
   reopen.
2. **Fresh install and upgrade.** Start with a clean app-data profile; verify
   first launch, settings defaults and DB creation. Then open a profile created
   by an earlier sprint/build (or copy preferences with `schemaVersion: 1`) and
   confirm preferences migrate safely and the SQLite DB upgrades while previous
   sessions/logs remain readable. Verify schemaVersion 3 preferences fall back
   to safe defaults with a visible error.
3. **Restart/disconnected/invalid import/privacy/production-disabled.** Restart
   the app and confirm sessions/settings persist; stop the server and verify
   disconnected states; import a malformed/oversized session archive and verify
   an error without partial data; generate synthetic secrets/oversized events
   with custom redaction and excluded endpoint rules; run the production-disabled
   playground bundle and confirm no connection/capture attempts.
4. **SDK tarballs in a clean Expo app.** Run `pnpm build:sdk`, install the local
   tarballs into an independent Expo project following `docs/sdk/integration.md`
   (no workspace aliases), connect using the desktop pairing credential, verify a
   first log appears and production guard keeps it inert. Confirm package names
   are not published and require owner approval/availability check.
5. **Benchmark review.** Review `docs/benchmarks/sprint-13.md` and
   `docs/benchmarks/sprint-13.json`; re-run `pnpm bench` on the release machine
   and compare storage/server/SDK numbers with targets and Sprint 01 baseline.
   Re-measure native desktop startup/idle memory and package size on the real
   desktop (the earlier Sprint 01 baseline was ~199 MB idle PSS, above the
   aspirational <100 MB target, dominated by WebKitGTK). Verify responsive
   high-volume UI with 100k synthetic logs and bounded storage quotas.
6. **Platform results/limitations.** Review `docs/release.md` for Windows/macOS
   CI packaging instructions and explicit untested iOS/macOS/Windows status; do
   not claim support solely from compilation. Review `docs/licenses.md`,
   `docs/figma-fidelity.md` and known limitations before any public release.
7. **Figma review.** Compare all screens (especially Settings, light mode and
   later inspectors) with approved Figma frames since Figma access was unavailable
   from Sprint 05 onward.

## Performance and privacy

Measured release results are recorded in `docs/benchmarks/sprint-13.md`:
100,000 stored events insert at ~9.7k/s, indexed search p95 ~41.6 ms (target
<100 ms), 10-client 1,000 events/s for 60 s achieved 1,002/s with zero drops and
2.3 ms ack p95, server peak RSS 13.9 MB, storage example RSS 19.3 MB. SDK
enabled logging overhead ~10.6 µs/call (94.7k/s) vs disabled 0.43 µs/call in
Node with a fake transport. Desktop native startup/memory could not be
re-measured here and remains an owner verification item; Sprint 01 native
baseline was ~199 MB idle PSS. Benchmarks use synthetic data only and clean up
temporary DBs.

Privacy/security audit: loopback-only bind, pairing credential memory-only/expiring/
rate-limited, device revocation/restore still requires current credential,
custom redaction/exclusions applied in SDK capture policy and Rust engine before
SQLite/export, production-disabled SDK inert (tested), no telemetry/accounts/
cloud/updater, minimal Tauri capabilities/CSP and no webview filesystem/shell/
dialog permissions, archives bounded/sanitized/non-forensic-deletion notice,
license audit completed with no GPL/AGPL runtime dependencies found. `/tmp` and
benchmark local outputs only contain synthetic data; no secrets or personal data
were committed.

## Known limitations and blockers

- **Figma visual acceptance remains blocked** for Sprints 05–13 (no Figma
  access/exports).
- **Native Linux package build/install not verified here:** missing GTK/WebKit
  shared libraries and `dpkg-deb`; Tauri crate compiles/clippy-checks with
  pkg-config stubs only. No `.deb`/AppImage artifact or native window smoke was
  produced/installed in this environment, and `pnpm test`'s Tauri test binary
  cannot link. Owner must build/install/test on a real Linux desktop.
- **Windows/macOS/iOS not built/run here**; CI jobs cover JS/Rust checks and
  native build commands are documented in `docs/release.md`. Physical Android
  runtime was not re-run in Sprint 13; production Android Metro export passed.
- **LAN authenticated TLS remains unimplemented** (loopback/ADB only; no
  insecure fallback).
- **Desktop startup/memory and physical-device SDK CPU/memory were not
  re-measured**; benchmark numbers cover storage/server/JS SDK overhead only.
- **Package names/publishing not approved/checked against npm registry**; no
  tarballs were published. Tarballs are generated under gitignored `dist/`.
- **Public release requires owner approval**; no auto-updater or signed
  publishing infrastructure is configured.

## Owner acceptance

**Pending.** Sprint 13 is submitted for owner release-candidate review and
acceptance. Public release/publishing requires separate owner approval.
