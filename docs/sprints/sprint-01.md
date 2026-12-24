# Sprint 01 — Foundation, design system and desktop shell

**Date:** 2026-12-24
**Status:** Completed for Sprint 01 scope on Linux; visual acceptance pending owner
**Plan:** `docs/plans/project-plan.md` (Sprint 01 only; no Sprint 02 work started)

## Goal and status

Delivered a runnable Tauri v2 desktop application for Linux with the approved
HUD Minimalism design system, dark/light/system themes, a first-launch setup
screen, and a clearly labeled demo workspace with separate Logs and Network
Requests routes.

Completed on the Linux desktop environment (Ubuntu 26.04, X11/XWayland and
Wayland sessions available):

- Independent Git repository initialized on `main`, pnpm 12 + Turbo workspace,
  Cargo workspace, Tauri v2 app, pinned Node/pnpm/Rust toolchains and committed
  lockfiles (`pnpm-lock.yaml`, `Cargo.lock`).
- Approved Figma frames were read directly from the open `ReactoCrown` Figma
  file through the Figwright plugin, and screenshots were saved for comparison.
- Semantic tokens, theme provider (dark/light/system + live OS changes), shared
  accessible primitives, title bar, sidebar, status bar, resizable/dockable
  inspector, command palette, device dialog, settings shell and first-launch
  screen.
- Validated local preferences in Rust (JSON in the OS app-data directory),
  typed IPC from React, minimal Tauri capabilities and a strict production CSP.
- First-launch screen and demo workspace with distinctly fictional fixture data.
  Logs and Network Requests are separate primary navigation entries; other
  in-scope routes show explicit not-yet-implemented states.
- Unit, component, integration, Rust and CI configuration. No Reactotron SDK,
  protocol, dependency, naming or compatibility copy exists in the codebase.

Not completed / not verified in Sprint 01:

- Full local bundle installers (`pnpm build:desktop`) were not verified; the
  release binary was built and run with `tauri build --no-bundle`.
- Native 1440×900 window geometry could not be observed unmodified on this
  machine because the owner's tiling window manager resizes/tiles new windows.
  Layouts were verified at exact 1440×900, 1280×800, 1920×1080 and 1024×700 in
  Chromium screenshots and in the real Tauri window at WM-selected sizes.
- Windows and macOS were not run. CI jobs are added for basic cross-platform
  checks but have not executed on GitHub Actions.
- Native `save_preferences` was not exercised through automated native UI input
  (XTest pointer/keyboard injection did not reach the KWin Wayland window
  reliably). Native `load_preferences` was verified end to end; save/load logic
  is covered by Rust tests and the frontend IPC path is identical.
- Idle process-tree memory exceeds the plan's aspirational <100 MB target. See
  "Performance and privacy".

## Figma references

**File:** `ReactoCrown` (open in Figma desktop, read via Figwright plugin 0.7.0
against server 0.8.1; the plugin reported a version-skew warning, reads were
cross-checked against exported PNGs). Reference captures are saved in
`docs/screenshots/sprint-01/figma-ref-*.png`.

| Area              | Page / frame                                                                                              | Node IDs                                                                                                                                | What was used                                                                                                                                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Brand             | 00 — Cover / Brand logo system                                                                            | `2:30728`, `2:30729`                                                                                                                    | Original crown + terminal baseline mark; title bar mark (`2:33067`/`2:33068` vectors) recreated as SVG (`components/Logo.tsx`, app icon, favicon)                                                                                                |
| Foundations       | 01 — Design foundations                                                                                   | `2:31226`                                                                                                                               | Semantic variables from `ReactoCrown — Color` (`VariableCollectionId:1:6`), light collection (`1:33`), spacing/radius (`1:60`); typography scale and focus rules                                                                                 |
| Component library | 02 — Component library                                                                                    | `1:95`                                                                                                                                  | Labels for Button, IconButton, Input, Select, Switch, Badge, NavItem, Tabs, Dialog, CommandPalette, Tooltip, Toast, EmptyState, WindowTitleBar, StatusBar (matched as shared primitives; not every component state was implemented in Sprint 01) |
| Application shell | 03 — Application shell                                                                                    | `2:33023` (1440×900), `2:33024` (1280×800), `2:33025` (1920×1080), `2:33026` (1024×700 compact), `2:33027` (anatomy), sidebar `2:33078` | Title bar 40 px, sidebar 216/52 px, status bar 26 px, workspace header 71 px, toolbar 42 px, inspector right 380 px default, nav groups/icons/count styling, 4px base spacing, 1px borders, 3–5 px radii                                         |
| Logs              | 06 — Logs (`2:36370`; header `2:36414`, toolbar `2:36415`, level filters `2:36416`, body `2:36417`)       | `2:36370`                                                                                                                               | Header badge placement, search/source/pause/auto-scroll/wrap/timestamp toolbar layout, level pill strip, 30 px dense rows, table footer, 380 px inspector with message/source/stack/data sections and pinned copy actions                        |
| Network Requests  | 07 — Network Requests (`2:37021`; header `2:37065`, summary `2:37066`, toolbar `2:37067`, body `2:37068`) | `2:37021`, `2:37066`, `2:37067`                                                                                                         | Five-metric collapsible summary strip, search/method/status/type/pause/preserve/columns toolbar, request table columns and state colors, inspector summary/tabs/footer                                                                           |
| Connection setup  | 04 — Connection setup (`2:35430` first launch waiting; `2:35431` connection states board)                 | `2:35430`, `2:35431`                                                                                                                    | 440 px brand sidebar with brand mark, local server card, waiting card, demo action, troubleshooting; 1000 px right setup column with step cards and code blocks                                                                                  |
| Settings          | 14 — Settings (`2:41229` Appearance; `2:41230` remaining categories reference listed)                     | `2:41229`                                                                                                                               | Category rail + active indicator, Appearance heading, theme cards, panel settings card, planned-state treatment                                                                                                                                  |
| Light mode        | 16 — Light mode (`2:42904` Logs, `2:42905` Network Requests; `2:42906`/`2:42907` listed)                  | `2:42904`, `2:42905`                                                                                                                    | Light semantic values (`#F3F6F8`, `#EAEEF1`, `#FFFFFF`, `#DCF2ED`, `#0E8574`, etc.) and contrast/checked state reflections                                                                                                                       |
| Tokens            | `ReactoCrown — Color`, `ReactoCrown — Color / Light`, `ReactoCrown — Spacing & Radius`                    | Variable IDs in `VariableCollectionId:1:6`, `1:33`, `1:60`                                                                              | Exact dark/light token values, including syntax colors (`#9BE7A8`, `#7DD3FC`, etc.)                                                                                                                                                              |

### Approved deviations and exclusions (intentional)

- **Reactotron content removed.** The approved first-launch Figma frame contains
  a "Reactotron compatibility" step card and a drop-in configuration block.
  Sprint 01 does not render or reference it; a "Local-first by design" card in
  the same visual style replaces it. No Reactotron packages, protocol,
  compatibility code or copy exist in the repository or UI.
- **Insecure LAN instructions removed.** Figma's "Physical device / SAME WI-FI"
  card and troubleshooting line were replaced with a USB/ADB loopback card and
  an explicit "Local-network connections are not available" state. No insecure
  LAN fallback is shown.
- **Honest Sprint 01 status instead of live Figma states.** Figma shows
  `Running`, `LIVE`, `Streaming`, `Pixel 8 connected`, real counts and
  `Restart server`. Sprint 01 has no server or SDK, so the UI shows
  `Not started`, `Waiting for a connection`, `Demo fixture`, `Fixture preview ·
no live capture`, `Server not started`, `0 live devices`, `Capture:
unavailable` and `Sprint 02` preview badges. The Figma "Restart server"
  button is replaced by a working `Save port` action.
- **Fixture identity.** Fictional app identity is "Ledger Lantern (Demo)" on
  "Pixel 8 Emulator (fictional)" rather than Figma's Orbit Tasks, preventing a
  demo fixture from being mistaken for a real session.
- **SDK copy.** Setup snippets use the planned independent ReactoCrown API
  (`createReactoCrown({ url })`, `.connect()`), are labelled preview/Sprint 02,
  and are not claimed to be published or final.
- **Settings scope.** Accent color, density, font size, startup behavior,
  capture, privacy and shortcut customization are deliberately not active
  controls; they are shown as arriving in Sprint 12 (or as Sprint 12 planned
  categories). Category rail width is 224 px instead of ~208 px so
  "Capture & performance" is not truncated after removing Figma's right-side
  slot; this is a small layout deviation.
- **Inspectors.** Both demo screens use the shared 380 px default width, right
  or bottom docking and a dock-toggle button in the header (Figma's 440 px
  Network inspector uses a "more" button; the plan explicitly asks for
  right/bottom switchable, resizable panels). Network details keep the same
  Overview / Headers / Payload / Response / Timing tabs.
- **Figma frames not used as direct sources.** Command palette, device dialog,
  upcoming-route states and planned settings panels have no dedicated approved
  frame inspected in the Figma file; they were assembled from the approved shell,
  dialog, badge and empty-state language. Light-mode Overview was not
  implemented because Overview is a not-yet-implemented route in Sprint 01.
- **Figma variable names → CSS names.** Mapped to existing project names
  (`bg/app` → `--background`, `bg/panel` → `--surface`, etc.) with matching
  values; syntax variables are first-class tokens `--syntax-key`, etc.

## Implemented

### Toolchain and repository

- `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.nvmrc`, `.node-version`,
  `rust-toolchain.toml`, root `Cargo.toml` and committed lockfiles.
- Root scripts: `dev:desktop`, `dev:web`, `build:desktop`, `build:web`,
  `typecheck`, `test`, `test:ui`, `lint`, `format`, `format:check`,
  `rust:fmt:check`, `rust:clippy`, `rust:test`, `rust:check`, `check`.
- Strict TypeScript (strict, no unchecked indexed access, unused checks,
  `verbatimModuleSyntax`), ESLint 9 flat config with React hooks/refresh rules,
  Prettier, rustfmt and clippy (`-D warnings`), Vitest + React Testing Library.
- CI workflow at `.github/workflows/ci.yml` (Ubuntu full checks/tests/build;
  Windows/macOS JS checks + Rust tests configured, not yet executed).
- Documentation: `README.md`, `docs/prerequisites.md`,
  `docs/architecture/desktop-shell.md`, this report.
- `LICENSE` is the MIT License selected by the owner; package manifests are
  `private` with `MIT` license metadata and the Settings About screen shows
  `MIT License`.

### Frontend (`apps/desktop/src`)

- `styles/index.css`: exact Figma dark and light semantic tokens (surfaces,
  borders, text, accent, status, syntax), Tailwind v4 theme mapping, base
  typography (Inter interface, Chakra Petch brand/headings, JetBrains Mono
  technical), focus-visible outline, scrollbar and reduced-motion rules. No
  gradients, glow, decorative grids or glass effects.
- `components/`: Button, Input, Select, Switch, Tabs, Tooltip, Dialog, Badge,
  Kbd/IconButton, Logo, StatusDot, JsonView (safe text-only syntax highlighting),
  CodeBlock, CopyButton, FieldList, EmptyState, PageHeader, DemoNotice,
  TechnicalBadges (log levels, HTTP methods, request states), ResizableInspector
  (pointer + keyboard resize, dock toggle, pinned footer).
- `features/shell/`: TitleBar (first-run and workspace variants), WindowControls
  (Tauri window API; informative toast in browser preview), Sidebar (expanded
  and collapsed modes; device selector; groups Workspace / Inspectors / Tools /
  System; fixture counts; collapse and expand controls), StatusBar,
  `useKeyboardShortcuts`, `useWindowControls`.
- `features/welcome/WelcomePage.tsx`: approved split first-launch layout with
  brand panel, local server card (copyable loopback address, validated port
  save), waiting card, demo action, footer, setup steps (install preview,
  planned client snippet, Android emulator loopback, USB physical device,
  local-first security) and troubleshooting.
- `features/logs/`: Figma-derived Logs shell with working search, source select,
  level filter pills with counts, row selection, sort-free metadata table,
  detail inspector, copy message/stack/JSON, dock/resize/close, clear filters
  and empty state. Future capture controls are visibly disabled with Sprint 03
  labels/tooltips.
- `features/network/`: Figma-derived Network Requests shell with derived fixture
  summary, collapsible summary strip, working search, method/status/type
  filters, table, detail inspector with Overview/Headers/Payload/Response/Timing
  tabs, pending/failed/cancelled/304/redacted/large-preview states, copy URL,
  disabled cURL/export with Sprint 04 tooltips, dock/resize/close.
- `features/settings/SettingsPage.tsx`: Appearance (theme cards, sidebar switch,
  inspector position/size reset), Connection (port + derived address), About
  (version, runtime, MIT license and third-party attributions), and clear
  Sprint 12 states for General, Capture & performance, Privacy & security and
  Keyboard shortcuts.
- `features/palette/CommandPalette.tsx`: navigation, workspace actions, layout
  reset, theme actions; keyboard navigation, active descendant, empty state.
- `features/devices/DeviceDialog.tsx`: current demo workspace, server not
  started, loopback address copy, no live devices state, connection setup /
  open demo actions.
- `features/upcoming/UpcomingPage.tsx`: explicit not-yet-implemented state for
  Overview (Sprint 05), State (06), Storage (07), Queries (08), Navigation (09),
  Commands (10) and Sessions (11) with links to the working demo shells.
- `features/demo/`: synthetic fixtures (14 logs covering all levels incl. stack
  traces/nested data; 10 requests covering 200/201/304/422/500, failed, pending,
  cancelled, fetch/XHR, redacted values, truncated preview note), pure filters,
  summary math and fixture labels.
- `app/`: hash router, preference store (guarded hydration, normalized updates,
  error toasts), Toaster, App bootstrap/splash, keyboard shortcut hook.
- `lib/`: schema normalization mirrored with Rust, theme helpers and cache,
  clipboard with fallback, formatting, platform detection, technical colors.

### Rust backend (`apps/desktop/src-tauri`)

- `src/preferences.rs`: `AppPreferences` schema v1; defaults matching the UI
  (dark, 380 px inspector, 300 px height, port 9090, welcome workspace);
  normalization (clamps, invalid port reset, unsupported future schema
  rejection); 64 KiB file limit; corrupt/oversize/invalid errors with safe user
  messages; atomic write via temp file + rename; `0600` permissions on Unix;
  Tauri commands `load_preferences` / `save_preferences`. 11 unit tests.
- `tauri.conf.json`: productName ReactoCrown, identifier
  `dev.reactocrown.desktop`, window 1440×900/min 1024×700, decorations off,
  CSP + devCsp, bundle metadata/icons. `capabilities/default.json` uses an
  explicit allow-list instead of `core:default`: `core:event:allow-listen`,
  `core:event:allow-unlisten` and window permissions for start-dragging,
  minimize, toggle-maximize, internal-toggle-maximize, close and is-maximized.
- `icons/`: regenerated desktop icons from the approved crown mark
  (`icon.svg`/`icon.png` + Tauri platform icon set); unused Android/iOS icon
  folders removed.

### Baseline and configuration files

- `.gitignore` excludes `node_modules`, `dist`, `target`, generated Tauri
  schemas and local benchmark output; lockfiles and docs screenshots are tracked.
- `benchmarks/local/` is reserved for local measurement output.

## Architecture and dependency decisions

| Layer          | Decision / pinned version                                                                                                                                                                            | Why                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime        | Tauri `2.13.1`, `tauri-build 2.8.1`                                                                                                                                                                  | Approved desktop shell; native OS WebView, no Node sidecar                                                                                                       |
| UI             | React `19.3.1`, react-dom `19.3.1`                                                                                                                                                                   | Stable current React with matching types                                                                                                                         |
| Language/build | TypeScript `5.9.3`, Vite `7.3.8`, `@vitejs/plugin-react 5.2.0`                                                                                                                                       | Stable mutually compatible set, strict mode, fast dev/build                                                                                                      |
| Styling        | Tailwind CSS `4.3.5`, `@tailwindcss/vite 4.3.5`, CVA, clsx, tailwind-merge                                                                                                                           | CSS-variable semantic theming; no runtime style engine                                                                                                           |
| Primitives     | Radix Dialog `1.3.6`, Dropdown Menu `2.3.1`, Select `2.5.1`, Slot `1.5.4`, Switch `1.4.6`, Tabs `1.2.6`, Tooltip `1.5.1`                                                                             | Accessible focus/keyboard behavior for dialogs, selects, tabs, switches and tooltips; only dialog, select, switch, tabs, tooltip and slot are currently consumed |
| Icons          | Lucide React `0.577.0`                                                                                                                                                                               | Matches approved outline icon library                                                                                                                            |
| UI state       | Zustand `5.1.1`                                                                                                                                                                                      | Small transient preference/route/toast stores; no history/payloads stored globally                                                                               |
| Fonts          | `@fontsource-variable/inter 5.3.2`, `@fontsource-variable/jetbrains-mono 5.3.1`, `@fontsource/chakra-petch 5.3.1`                                                                                    | Approved typefaces bundled locally with OFL licensing; no runtime font CDN                                                                                       |
| Tauri API/CLI  | `@tauri-apps/api 2.13.0`, `@tauri-apps/cli 2.13.1`                                                                                                                                                   | Typed window API and CLI for dev/build                                                                                                                           |
| Tests          | Vitest `4.1.12`, jsdom `26.1.0`, Testing Library React `16.3.3`, jest-dom `6.10.0`, user-event `14.6.15`, @testing-library/dom `10.4.2`                                                              | Component/theme/route/keyboard tests                                                                                                                             |
| Quality        | ESLint `9.39.5`, `@eslint/js 9.39.5`, typescript-eslint `8.77.0`, react-hooks `7.1.1`, react-refresh `0.5.8`, eslint-config-prettier `10.2.0`, globals `17.15.1`, Prettier `3.10.3`, Turbo `2.11.17` | Lint/format/task pipeline                                                                                                                                        |
| Rust           | serde `1.0.230`, serde_json (resolved `1.0.x` in lockfile)                                                                                                                                           | Preferences serialization; no server, storage or async runtime added prematurely                                                                                 |

Deferred intentionally: TanStack Query/Virtual/Table (no async IPC queries or
large lists yet; Sprint 03/05), React Hook Form/Zod (only small validated port
forms; Sprint 02+ when SDK config/pairing forms exist), React Router/TanStack
Router (the typed hash router is tiny and sufficient), Capacitor/Expo packages
(Sprint 02), Storybook and Electron (excluded).

No Reactotron dependency, source, protocol, icon or naming is present.

### Local build environment note

This machine had no Rust toolchain and no system `-dev` packages for WebKitGTK/
GTK (no passwordless admin). To verify native compilation without changing
system configuration, I installed Rust 1.100.1 with `rustup` in the user account
and built against a temporary userland-extracted copy of the standard Ubuntu
development packages outside the repository via `PKG_CONFIG_SYSROOT_DIR` and
`PKG_CONFIG_PATH`.
No system packages, sudo settings or security policies were modified. The
repository documentation lists the normal `apt-get install` prerequisites for a
developer machine and CI; none of the temporary sysroot paths are committed to
the repository.

## How to run

Standard developer commands (see `docs/prerequisites.md` for OS prerequisites):

```bash
pnpm install
pnpm dev:desktop       # starts Vite on 127.0.0.1:1420 + native Tauri window
```

Browser-only visual preview (same UI, preferences in localStorage):

```bash
pnpm dev:web           # http://127.0.0.1:1420
```

Verification commands:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:ui           # Vitest (13 files / 59 tests)
pnpm rust:check        # cargo fmt --check + cargo clippy -D warnings
pnpm test              # pnpm test:ui + cargo test --workspace (11 Rust tests)
pnpm check             # format + lint + typecheck + rust:check
pnpm build:web
pnpm --filter @reactocrown/desktop tauri build --no-bundle   # verified release binary
pnpm build:desktop     # full tauri build; bundles not verified yet
```

The intended commands from the plan that are **not available yet** (their
features start in later sprints): `pnpm dev:playground`,
`pnpm playground:android`, `pnpm dev:fixtures`, `pnpm test:contracts`,
`pnpm test:integration`, `pnpm bench`, `pnpm build:sdk`.

Linux preferences path (created on first preference change):

```text
~/.local/share/dev.reactocrown.desktop/preferences.json
```

The repository has no remote configured and nothing was pushed. A local Git
commit contains this sprint's work.

## Automated verification

Executed on 2026-12-24 in this repository. Native Rust commands used the
userland sysroot environment described above; normal developer machines only
need the documented apt packages.

| Command                                                      | Outcome                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`                                          | Pass — "All matched files use Prettier code style"                                                                                                                                                                                                                                                                                                                                      |
| `pnpm lint`                                                  | Pass — 0 errors, 0 warnings (ESLint 9.39.5)                                                                                                                                                                                                                                                                                                                                             |
| `pnpm typecheck`                                             | Pass — `tsc -p tsconfig.json --noEmit && tsc -p tsconfig.node.json --noEmit` via Turbo                                                                                                                                                                                                                                                                                                  |
| `pnpm test:ui`                                               | Pass — 13 test files, 59 tests                                                                                                                                                                                                                                                                                                                                                          |
| `cargo fmt --all -- --check`                                 | Pass                                                                                                                                                                                                                                                                                                                                                                                    |
| `cargo clippy --workspace --all-targets -- -D warnings`      | Pass — 0 warnings                                                                                                                                                                                                                                                                                                                                                                       |
| `cargo test -p reactocrown`                                  | Pass — 11 tests; main/doc test binaries have 0 tests                                                                                                                                                                                                                                                                                                                                    |
| `pnpm build:web`                                             | Pass — Vite 7.3.8; JS 533.92 kB raw / 162.44 kB gzip, CSS 52.83 kB / 18.51 kB gzip; fonts emitted as separate woff2 assets. Rollup warns JS chunk >500 kB (not treated as an error; code splitting can follow when more routes load real feature code)                                                                                                                                  |
| `pnpm --filter @reactocrown/desktop tauri build --no-bundle` | Pass — release binary `target/release/reactocrown` 4.0 MB; clean compile ~1m59s, final rebuild ~44s                                                                                                                                                                                                                                                                                     |
| `pnpm dev:desktop`                                           | Pass — Vite ready on `127.0.0.1:1420`, debug Tauri window opened (first run compiled debug app in ~2s after dependencies existed; window found after ~4s including tooling). Verified with X11 GDK backend because the desktop's Wayland session screen was not capturable via X11 screenshot tooling at that moment; a normal Wayland launch also started the process and Vite server. |
| Native release smoke                                         | Pass — release binary opened a viewable native window; pre-seeded `preferences.json` (`workspace: demo`, `theme: light`, `port: 9191`) launched directly into the light Logs workspace with `Port 9191` in the sidebar/status bar, proving native `load_preferences` IPC and CSP worked. Screenshot: `native-release-prefs-loaded-light.png`.                                           |
| Native save IPC                                              | Not fully automated — XTest/XWarp pointer and key injection under KWin Wayland did not reliably drive Chromium WebKit focus; Rust round-trip/save tests and frontend save path tests pass. Manual acceptance step covers UI persistence.                                                                                                                                                |
| Figma read                                                   | Pass with warning — Figwright plugin 0.7.0 older than server 0.8.1; all used reads returned expected node structure and screenshots; no writes were made to Figma.                                                                                                                                                                                                                      |

Tests cover: schema defaults/normalization/port parsing, fixture filters and
summary math, formatting/theme helpers, ResizableInspector keyboard/pointer/dock
behavior, JsonView safe rendering, PortField validation and toasts, welcome copy
and truthfulness checks, Logs search/source/level/selection/copy/Escape/dock and
closing an inspector whose selected row is filtered out, Network summary
collapse/search/method/status/type/tab states/pending/failed/redacted/304/copy/
Escape/dock and filtered-row selection handling, Settings theme live-system
switching/sidebar/inspector/port/about/planned states, Tauri IPC adapter
success/failure/cache-ordering paths (mocked runtime bridge), and App
integration for first-launch → demo, separate Logs/Network routes, first-launch
device dialog state, workspace switching, theme and layout persistence across
remount, keyboard shortcuts, command palette, collapsed-sidebar status
accessibility and live system theme changes.

### Post-review hardening

A follow-up review pass tightened several details within Sprint 01 scope:

- Narrowed Tauri capabilities from `core:default` to an explicit allow-list of
  event-listen/unlisten and window drag/minimize/maximize/close/is-maximized
  permissions (including `internal-toggle-maximize` for title-bar double-click).
- The inspector now closes automatically when the current filter hides the
  selected Log or Network row instead of showing a hidden item.
- The device dialog distinguishes first-launch setup ("No workspace open") from
  the fictional demo workspace instead of always claiming the demo workspace is
  active.
- Collapsed-sidebar server status is keyboard-focusable with an accessible
  label; `Kbd` and `IconButton` primitives now live under `components/ui/`;
  duplicate fixture badges were consolidated into `DemoFixtureBadge`.
- In Tauri mode the localStorage mirror is only updated after the native save
  succeeds, so a failed write cannot leave a mismatched fast-start cache.
- Added tests for IPC success/failure paths, filtered-row inspector closing,
  first-launch device dialog state, collapsed status accessibility and private
  Unix preference-file permissions. Verified on a clean Sprint 01 worktree:
  13 Vitest files / 59 tests passed, 11 Rust tests passed, clippy with
  `-D warnings` and rustfmt checks passed. The release binary was rebuilt and
  launched after capability narrowing; pre-seeded light/demo/port-9191
  preferences loaded from the Rust store and rendered the expected workspace.

Skipped/unavailable: Windows/macOS native runs, GitHub Actions execution, full
installer bundling (`pnpm build:desktop`), real device/Expo testing (not part of
Sprint 01), native UI pointer automation for save verification.

## Manual acceptance checklist

Run from the repository root after installing prerequisites in
`docs/prerequisites.md`. If you use a tiling window manager, expect the window
to be tiled rather than 1440×900; test floating/tiled sizes and compare the
exact-size screenshots in `docs/screenshots/sprint-01/` with Figma references.

1. **Install and launch.** Run `pnpm install` then `pnpm dev:desktop`. Confirm a
   native ReactoCrown window opens and no Electron browser or Node.js runtime
   sidecar is part of the app (`ps` should show the Rust `reactocrown` binary
   and WebKit processes, not `electron` or a server listening beyond Vite's dev
   port 1420).
2. **Compare first launch with Figma.** Compare `#/welcome` with
   `figma-ref-first-launch.png` (and app capture `app-welcome-1440x900.png`):
   440 px brand panel, server card, waiting card, demo action, setup steps,
   troubleshooting. Confirm there is no Reactotron compatibility card/code and
   no insecure "same Wi-Fi" LAN snippet; the physical-device card states that
   local-network mode is unavailable.
3. **Port validation and persistence.** In first launch, enter `80` and click
   `Save port`: an inline error appears and the value is not saved. Enter e.g.
   `9191`, click `Save port`: address, waiting subline, `adb reverse` commands
   and client example all update to 9191; toast confirms. Restart the app and
   confirm `Port 9191` persists and `~/.local/share/dev.reactocrown.desktop/
preferences.json` exists with `"port": 9191` (and no secrets).
4. **Open the demo workspace.** Click `Open demo workspace`. Confirm the Logs
   screen loads with the title bar reading `Demo workspace / Demo fixture
(fictional)`, sidebar groups (Workspace, Inspectors, Tools, System), fixture
   counts, `Demo fixture` badges, `Demo device`, `Fixture preview · no live
capture`, and `Server not started` / `0 live devices` / `Capture:
unavailable` statuses. Confirm there is no Timeline, Image Overlay or
   Storybook entry.
5. **Logs inspector.** Use search, source select and level pills (All 14, Trace
   2, Debug 3, Info 5, Warning 2, Error 2), select rows, inspect message,
   structured JSON and wrapped stack trace, copy message/stack/JSON (toast and
   clipboard), toggle docking between right and bottom, resize by dragging the
   divider or focusing it and using arrow keys/Home/End, close with X or
   Escape, and reopen by selecting a row. Confirm `Pause`, `Auto-scroll`, wrap,
   timestamp, export and session selector are visibly disabled with explanatory
   tooltips/`Sprint 03` labels.
6. **Network Requests inspector.** Switch to Network Requests via the sidebar
   (separate route). Verify summary values 10 total / 3 failed / 1 pending /
   183 ms / 29.7 KB, collapse/expand summary, search, method/status/type
   filters, empty state + `Clear filters`, and select different rows. Inspect
   all tabs (Overview, Headers, Payload, Response, Timing); verify pending
   (`/v1/recommendations?limit=4`), failed network request
   (`DELETE /v1/cart/items/17`), 304/XHR (`/v1/profile/theme`), redacted
   `[redacted]` values in payload, truncated-preview note on the catalog
   response, copy URL, and that `Copy cURL`/`Export` are disabled with Sprint
   04 labels.
7. **Theme and layout in Settings.** Open Settings → Appearance. Switch between
   Dark, Light and System; for System, change the OS appearance and confirm the
   app updates live. Toggle `Collapse sidebar`, change inspector position to
   Bottom, reset inspector size, and inspect Connection (port/address) and About
   (version, MIT License, attributions). Click General, Capture &
   performance, Privacy & security and Keyboard shortcuts and confirm each shows
   a clear "arrives in Sprint 12" state rather than fake controls.
8. **Persistence across restart.** Choose Light theme, collapse sidebar, set
   inspector position Bottom, pick a different inspector size, then close and
   relaunch. Confirm theme, collapsed sidebar, inspector docking and size, port
   and last workspace are restored from the local preferences file.
9. **Sidebar and window chrome.** Use the sidebar collapse/expand controls and
   `Ctrl/Cmd+B`; confirm the sidebar collapses to the 52 px icon rail with
   tooltips, expands again, and the preference persists. Test title-bar drag
   region, double-click maximize/restore (desktop), minimize, maximize/restore
   and close controls. Under a floating/tiled WM verify layouts at 1440×900,
   1280×800, 1920×1080 and the 1024×700 compact size; compare with saved
   screenshots and Figma references.
10. **Command palette and shortcuts.** Press `Ctrl/Cmd+K`: search for screens and
    actions, navigate with arrows + Enter, try `Theme: Light`/`Theme: Dark`/
    `Theme: System`, `Toggle sidebar`, `Reset layout preferences`, `Open devices
& connection`, and confirm the no-results state. Verify `Ctrl/Cmd+F` focuses
    Logs/Network search (and opens palette elsewhere), `Ctrl/Cmd+1/2/3`
    navigates Overview/Logs/Network Requests, and `Escape` closes the inspector
    or open dialog. Tab through controls and confirm visible focus outlines.
11. **Devices dialog and workspace switching.** Open the sidebar device selector:
    confirm `Devices & connection`, `Local server not started`, no live devices,
    copyable loopback address, and that the demo workspace is marked fictional.
    Use `Connection setup` to return to first launch (sidebar/status bar absent)
    and `Open demo workspace` to return; confirm the last workspace persists on
    restart. Confirm planned routes (Overview, State, Storage, Queries,
    Navigation, Commands, Sessions) show clear planned Sprint labels and no fake
    metrics or enabled actions.
12. **Privacy and visual comparison.** Confirm every visible data row is
    fictional and demo-labeled, there are no real credentials/secrets, no
    telemetry/account/cloud UI, and Tauri capabilities/CSP contain no generic
    filesystem, shell or HTTP permission. Compare all saved app captures in
    `docs/screenshots/sprint-01/` against the corresponding
    `figma-ref-*.png` captures and report any visual change requests.

## Performance and privacy

### Release baseline (Linux, X11 GDK backend, tiling WM)

Measured on the final `target/release/reactocrown` binary (4.0 MB) with no
preferences file, 3 sequential launches. The owner's KWin tiling window manager
sized the window at 1767×1022 for all three runs instead of the configured
1440×900; this affects rendered pixel count and memory.

| Metric                                             | Run 1    | Run 2    | Run 3    | Median / summary               |
| -------------------------------------------------- | -------- | -------- | -------- | ------------------------------ |
| Time from process launch to mapped/viewable window | 0.077 s  | 0.145 s  | 0.101 s  | 0.101 s median (0.077–0.145 s) |
| Idle total process-tree PSS (7 s after launch)     | 198.9 MB | 197.8 MB | 198.7 MB | 198.7 MB median                |
| Total process-tree RSS                             | 483.8 MB | 482.7 MB | 483.7 MB | 483.7 MB median                |

Process tree per run: `reactocrown` ~62.9 MB PSS, WebKitNetworkProcess ~17.7 MB
PSS, WebKitWebProcess ~122.7 MB PSS (3 processes; no Electron/Node sidecar).
Startup to "window viewable" is well under the 2 s aspiration; this measures
native window mapping, not full WebKit first-contentful paint. Release packaging
strips symbols and uses LTO/opt-level s/panic abort.

**Memory target:** the plan's aspirational idle target is <100 MB total
process-tree footprint (with WebView overhead measured separately). Measured
total is ~199 MB PSS, dominated by WebKitGTK's WebProcess (~123 MB) and
NetworkProcess (~18 MB) even before any capture/session work. The target is
**not met** in Sprint 01. It should be revisited in Sprint 13 with release-build
profiling, WebKit process/feature tuning that does not weaken security,
keepalive versus replacement trade-offs, and owner agreement on a platform-aware
budget; no target was fabricated.

Other targets (1,000 events/s, 100,000 stored events, 10 clients, indexed
search <100 ms, live latency <250 ms, 60 FPS) require capture/storage/server
work and are not measurable in Sprint 01; no benchmark claims are made.

### Privacy and security checks performed

- Preferences file contains only `schemaVersion`, theme, sidebar/layout sizes,
  port and workspace preference. No secrets, tokens or captured app data.
- Inbound preferences are size-limited, schema-validated/clamped and written
  atomically with `0600` permissions on Unix; malformed/future files produce a
  safe user-facing error and default state, not a crash.
- Webview permissions limited to core plus window actions needed by the custom
  title bar. No opener, fs, shell, http, dialog or process capability is
  installed. CSP blocks remote scripts, frames, objects and non-loopback
  connections; demo JSON is rendered as text nodes only.
- Demo fixtures are stored only in source under `features/demo/`; values that
  look like auth tokens/headers use the literal `[redacted]`/`[redacted fixture]`
  placeholders and no real endpoint (`api.demo.invalid`).
- The approved Figma Reactotron compatibility content and insecure LAN setup
  were audited and removed; tests assert absence of Reactotron, Storybook,
  Timeline, Image Overlay and insecure-LAN copy in rendered shell/first-launch
  screens.
- No telemetry, analytics, update checks, accounts or network calls are present
  in the desktop app.

## Known limitations and blockers

- **Tiling window manager:** the native window is tiled/resized by the owner's
  KWin session (observed geometries include 1767×1022, 1025×700, 1024×1022), so
  the configured 1440×900 launch size cannot be judged visually on this desktop
  without a floating-window rule or another environment. Exact-size layout
  verification therefore uses browser captures at 1440×900, 1280×800,
  1920×1080 and 1024×700 plus native smoke at tiled sizes.
- **Native automation:** pointer/keyboard injection through Xwayland/KWin was
  not reliable enough to automate a native click; native `load_preferences` was
  verified end to end via inspector screenshot, and `save_preferences` remains a
  manual acceptance check. Unit tests cover Rust save/load round-trip.
- **Build environment:** native compilation in this session required a
  userland-extracted sysroot because the machine lacks Rust and GTK/WebKit dev
  packages and sudo. A clean developer/CI run with the documented apt packages
  was not executed here. The repository's toolchain pins and CI config are ready
  for that verification.
- **Release packaging:** `tauri build --no-bundle` passed; full bundle output
  (`pnpm build:desktop`: deb/rpm/AppImage etc.) was not verified. Sprint 13 owns
  release candidates/packaging; do not claim installable packages yet.
- **Platform coverage:** only Linux (Ubuntu 26.04, WebKitGTK 2.52.6, GTK 3.24.52)
  was run. Windows, macOS, iOS and physical Android/Expo runtime were not
  tested in Sprint 01; iOS/Android are not supported claims. CI matrix jobs for
  Windows/macOS are configured but unexecuted.
- **Figma tooling:** Figwright plugin version (0.7.0) lags its server (0.8.1)
  and warned that reads are unverified; outputs were visually checked against
  screenshots. Frames `2:41230`, `2:42906`, `2:42907` and detailed prototype
  flows were not used beyond listing; command palette/device dialog/upcoming
  states were built from shell language rather than specific frames.
- **Deliberate scope gaps:** no live server/SDK/pairing, no live logs capture,
  no network capture, no storage of captured data, no session library, no state/
  storage/query/navigation/commands, no import/export, no capture/privacy
  settings (all remain later-sprint work or visible planned states). Logs/
  Network are in-memory fixture shells, not functional inspectors yet.
- **Memory target missed** as described above; owner acceptance/decision needed
  on platform-aware budget or further optimization.
- **Large JS chunk warning** from Vite (533.92 kB raw); not a functional failure,
  can be code-split as features grow.

## Owner acceptance

**Pending.** Sprint 01 is submitted for owner testing and visual acceptance.
Do not start Sprint 02 until the owner explicitly accepts this sprint or
requests fixes.

### Screenshot index (`docs/screenshots/sprint-01/`)

App captures (Chromium 1440×900, 1280×800, 1920×1080, 1024×700; exact tokens and
fixtures as shipped):

- `app-welcome-1440x900.png`, `app-welcome-1024x700.png`
- `app-logs-dark-1440x900.png`, `app-logs-light-1440x900.png`,
  `app-logs-dark-1280x800.png`, `app-logs-dark-1920x1080.png`,
  `app-logs-compact-1024x700.png`
- `app-network-dark-1440x900.png`, `app-network-light-1440x900.png`,
  `app-network-dark-1280x800.png`, `app-network-dark-1920x1080.png`
- `app-settings-1440x900.png`
- `native-dev-first-launch.png` (real Tauri window, X11 backend, tiled by KWin)
- `native-release-prefs-loaded-light.png` (release binary loading Rust
  preferences: light theme, demo workspace, port 9191)

Figma reference captures:

- `figma-ref-brand-logo-system.png`, `figma-ref-design-foundations.png`
- `figma-ref-application-shell-logs.png`, `figma-ref-shell-compact-1024.png`
- `figma-ref-first-launch.png`, `figma-ref-connection-states.png`
- `figma-ref-logs.png`, `figma-ref-network-requests.png`
- `figma-ref-light-logs.png`, `figma-ref-light-network.png`
- `figma-ref-settings.png`
