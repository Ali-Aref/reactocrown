# ReactoCrown release and packaging guide (Sprint 13)

Status: release candidate build/package documentation. The eight SDK packages
are published to npm under `@reactocrown` at `0.1.2` (including the
response capture update). Desktop app release
distribution, GitHub releases and an auto-update channel are not configured.

## Supported versions and platform matrix

| Component               | Supported / verified                                                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Node.js                 | 24.x pinned (`.nvmrc`, `package.json` engines; environment Node v24.14.0)                                                                                                                                                            |
| pnpm                    | 12.4.2 pinned                                                                                                                                                                                                                        |
| Rust                    | 1.100.1 pinned in `rust-toolchain.toml`; minimum declared 1.85                                                                                                                                                                       |
| Tauri                   | 2.13.1 core/CLI, `tauri-plugin-dialog` 2.9.0                                                                                                                                                                                         |
| Expo SDK / React Native | Expo SDK 58.1.5 / React Native 0.88.2 / React 19.3 in playground                                                                                                                                                                     |
| Linux                   | Build/check-tested on Arch-family Linux in Sprint 13 (see limitations); Ubuntu 24.04+ is the documented target. Native window/package build requires GTK 3, WebKitGTK 4.1, libsoup 3, librsvg and appindicator development packages. |
| Windows                 | Configured for Tauri NSIS/MSI targets through CI; not executed in this Linux environment.                                                                                                                                            |
| macOS                   | Configured for Tauri `.app`/`.dmg` targets through CI; minimum 10.15 declared; not executed here.                                                                                                                                    |
| iOS                     | Playground project has iOS config via Expo prebuild, but no iOS build/device test was run (requires macOS/Apple tooling).                                                                                                            |

Android physical/emulator runtime was verified in earlier sprints; Sprint 13
re-verified the production Android Metro export in this environment, not a
physical native run.

## Build commands

```bash
pnpm install --frozen-lockfile
pnpm check                  # format, lint, typecheck, Rust clippy (sequential typecheck if RAM limited)
pnpm test                   # UI + SDK + cargo tests (Tauri test binary needs desktop libs)
pnpm test:contracts
pnpm test:integration
pnpm build:web
pnpm build:sdk              # TS compile + ESM/declarations + tarballs + independent smoke test
pnpm bench                  # release storage/server/SDK benchmark suite
pnpm build:desktop          # local Tauri release package for the current OS
```

### Linux package

On a Linux host with the Tauri prerequisites installed:

```bash
pnpm build:desktop -- --bundles deb,appimage
```

The bundle configuration enables all native targets with Linux AppImage media
framework bundling disabled, macOS minimum 10.15 and Windows NSIS/MSI default
targets; auto-updater artifacts are explicitly disabled. Verify:

```bash
# example paths after a successful build
ls apps/desktop/src-tauri/target/release/bundle/deb/
ls apps/desktop/src-tauri/target/release/bundle/appimage/
sudo dpkg -i apps/desktop/src-tauri/target/release/bundle/deb/*.deb   # owner action
```

Install as a normal non-root user; launch from the desktop menu or the
installed binary. Uninstall with the platform package manager and confirm
app-data removal only if desired (`~/.local/share/dev.reactocrown.desktop` on
Linux; deleting this removes local sessions/preferences, not a forensic erase
guarantee).

**Environment limitation in this sprint run:** this machine has no GTK/WebKitGTK
development/runtime shared libraries and no `dpkg-deb`; `pnpm build:desktop`
and native test binary linking are blocked. The Tauri crate compiles and
clippy-checks with temporary pkg-config stubs, and frontend/UI/SDK/Rust crates
are tested. A native Linux `.deb`/AppImage was **not** produced or installed
here; CI on Ubuntu installs the real prerequisites and builds the debug native
binary. Owner must run the package build/install on a real Linux desktop and
verify the native window smoke.

### Other platforms

CI includes Windows and macOS jobs for JS checks/tests and Rust tests. To build
native artifacts on native runners:

```bash
# Windows runner: NSIS/MSI bundle
pnpm build:desktop -- --bundles nsis,msi
# macOS runner: app + dmg
pnpm build:desktop -- --bundles app,dmg
```

No Windows/macOS artifact was produced or runtime-tested in this environment.

## SDK package build and local tarballs

`pnpm build:sdk` (`tools/sdk/build-packages.mjs`):

1. Type-checks/emits declarations and bundles ESM with esbuild for
   `@reactocrown/{protocol,core,react-native,zustand,mmkv,async-storage,react-query,navigation}`.
2. Rewrites `.d.ts` relative imports for NodeNext consumers and replaces
   `workspace:*` dependencies with the exact SDK release version.
3. Packs tarballs under `dist/sdk-packages/` and writes checksums to
   `dist/sdk/build-report.json`.
4. Creates an independent offline project under `dist/sdk/smoke/`, installs the
   tarballs without workspace aliases (including a minimal `react-native` stub
   for the smoke), runs runtime import/redaction/disabled-mode assertions and a
   strict NodeNext TypeScript check.

`dist/` is gitignored; tarballs are build artifacts for local verification. The
published npm packages are built from the same staging manifests; publish them
from each staged package directory with `pnpm publish --access public`. See
[SDK integration](sdk/integration.md).

## Benchmarks

`pnpm bench` runs release-build synthetic workloads and writes
`benchmarks/local/latest.json` (or `--out <path>`). Results for this sprint are
recorded in [benchmarks/sprint-13.md](benchmarks/sprint-13.md) with the
environment, drop counts, p95 latencies and limitations. CI runs a short
regression smoke with reduced workload; full runs are manual/release tasks.

## Security and privacy release checklist

- Loopback-only `127.0.0.1` server; no LAN/TLS fallback; pairing credential
  required in `control.hello`, in-memory only, expiring, rate-limited; device
  revocation works and restore still requires the current credential.
- Tauri capabilities remain minimal (custom title bar/window events only); no
  filesystem/shell/HTTP/opener/dialog permissions for the webview. Native
  session archive dialogs run in Rust only; no path crosses IPC.
- CSP stays restrictive with no remote content.
- Redaction applies before SDK queueing and again in Rust storage/export;
  sensitive headers/fields/query params and pairing credential are masked;
  desktop custom rules/excluded endpoints apply to new captures; exported
  archives exclude credentials/device aliases/other sessions.
- Production-disabled SDK creates no sockets/timers/interceptors/queue events;
  automated tests cover explicit disabled and `__DEV__ === false` modes.
- No telemetry, analytics, accounts, cloud sync, updater requests or remote
  web content. Dependencies audited in [licenses.md](licenses.md).
- Delete-all-local-data requires confirmation, rejects live devices and states
  deletion is not forensic erasure.
- Always test with fictional synthetic data.

## Upgrade/migration notes

- Preferences `schemaVersion: 1 → 2` migrates in place with defaults for new
  fields; future versions are rejected and replaced safely. File remains `0600`
  on Unix and capped at 64 KiB.
- SQLite migrations 1–9 upgrade existing databases in place; startup recovery
  marks unclean live sessions/pending requests interrupted.
- Port settings restart the embedded server; pairing credential is per-run and
  never persisted.
- Local profiles from earlier sprints retain preferences/DB in the same app-data
  directory; back up that directory before installing a new build if data must
  be preserved.

## Known launch issues / limitations

- Figma access was unavailable from Sprint 05–13; visual fidelity acceptance is
  blocked pending owner comparison (see [figma-fidelity.md](figma-fidelity.md)).
- Native Tauri Linux package install and Windows/macOS packaging were not
  executed in this environment; only compile/clippy checks with stubs and
  frontend/SDK/Rust tests ran.
- LAN mode (authenticated TLS) is intentionally not implemented; loopback/ADB
  only, no insecure fallback.
- Physical Android/Expo runtime and iOS were not re-run in Sprint 13; the
  production Android Metro export passed.
- Idle desktop memory baseline from Sprint 01 was ~199 MB PSS (WebKitGTK
  dominated), above the aspirational <100 MB target; no new native memory
  measurement was possible without a runnable desktop window. Storage/server
  benchmark RSS/PSS-to-RSS figures are recorded separately.
- SDK packages are published to npm under `@reactocrown` at `0.1.2`; no GitHub
  release or auto-update channel has been published.
