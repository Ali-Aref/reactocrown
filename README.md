# ReactoCrown

**Take control of your runtime.**

ReactoCrown is an independent, local-first desktop debugger for React Native and
Expo. This repository is at **Sprint 01 — Foundation, design system and desktop
shell** of the approved MVP plan. It delivers a native Tauri v2 window, the
approved HUD Minimalism design system, dark/light/system themes, a
first-launch setup screen, a clearly labeled fictional demo workspace with
Logs and Network Requests shells, and local preference persistence.

Sprint 01 does **not** include a connection server, pairing, live device
capture, session persistence or any Reactotron protocol, SDK or compatibility
code. The connection server and SDK arrive in Sprint 02.

## Quick start

Prerequisites are documented in [`docs/prerequisites.md`](docs/prerequisites.md).

```bash
pnpm install
pnpm dev:desktop
```

`pnpm dev:desktop` starts Vite on `127.0.0.1:1420` and opens the native
ReactoCrown window through Tauri. It does not start Electron, a browser tab or a
Node.js sidecar.

To preview the same UI in a browser without the native window:

```bash
pnpm dev:web
# then open http://127.0.0.1:1420
```

## What works in Sprint 01

- Native Tauri v2 desktop window (1440 × 900 default, minimum 1024 × 700) with a
  custom title bar, window controls and drag region.
- Semantic design tokens from the approved Figma file (`ReactoCrown`, pages
  00–03 and 16), mapped to CSS variables in
  `apps/desktop/src/styles/index.css`.
- Dark, Light and System appearance modes. System mode follows live OS changes.
- First-launch screen (`#/welcome`) with loopback endpoint, port preference,
  planned SDK setup preview, demo workspace action and troubleshooting. Excluded
  Reactotron compatibility copy and insecure LAN instructions have been removed.
- Demo workspace (`#/logs`, `#/network-requests`) using fictional, source-controlled
  fixture data only. Both routes are separate primary navigation entries with
  their own tables, search/filter controls, resizable detail inspectors and a
  combined dock/close/drag/keyboard resize model.
- Sidebar with approved navigation groups, fixture counts, collapse toggle
  (button or `Ctrl/Cmd+B`) and honest server status.
- Status bar showing server, port, live device count, session, capture state,
  fixture event count and version.
- Settings (`#/settings`): Appearance (theme, sidebar, inspector position/size),
  Connection (saved port and derived WebSocket address), About, and clear
  planned states for settings that arrive in Sprint 12.
- Command palette (`Ctrl/Cmd+K`) for navigation, workspace actions, layout reset
  and theme switching; `Ctrl/Cmd+F` focuses screen search where available and
  opens the palette elsewhere; `Ctrl/Cmd+1/2/3` navigates primary screens;
  `Escape` closes the detail inspector.
- Preferences stored as validated JSON in the OS app-data directory by the Rust
  backend (`load_preferences` / `save_preferences`), with a localStorage mirror
  for fast theme paint and browser previews.
- Minimal Tauri capabilities and a strict production CSP: no filesystem, shell,
  HTTP, opener or remote-content permissions are granted to the webview.

Every fixture row is fictional and is marked **Demo fixture** in the UI. There is
no telemetry, account, cloud sync or network access in this build.

## Commands

| Command                                    | Status        | Purpose                                                        |
| ------------------------------------------ | ------------- | -------------------------------------------------------------- |
| `pnpm install`                             | Available     | Install workspace dependencies from the lockfile               |
| `pnpm dev:desktop`                         | Available     | Run Vite + the native Tauri desktop window                     |
| `pnpm dev:web`                             | Available     | Browser preview of the same UI (development only)              |
| `pnpm check`                               | Available     | Prettier, rustfmt, ESLint, TypeScript and Clippy checks        |
| `pnpm test`                                | Available     | Vitest component/integration tests + Rust unit tests           |
| `pnpm test:ui`                             | Available     | Vitest only                                                    |
| `pnpm rust:check`                          | Available     | `cargo fmt --check` + `cargo clippy -D warnings`               |
| `pnpm rust:fmt`                            | Available     | Format Rust code with rustfmt                                  |
| `pnpm rust:test`                           | Available     | `cargo test --workspace`                                       |
| `pnpm build:web`                           | Available     | Type-check and build the frontend bundle                       |
| `pnpm build:desktop`                       | Available     | Tauri release build (binary and local bundles where supported) |
| `pnpm format` / `pnpm format:check`        | Available     | Write / verify Prettier and rustfmt formatting                 |
| `pnpm dev:playground`                      | Sprint 02+    | Expo playground dev server — not created yet                   |
| `pnpm playground:android`                  | Sprint 02+    | Build/run the Expo playground development build                |
| `pnpm dev:fixtures`                        | Sprint 04+    | Local deterministic fixture HTTP API — not created yet         |
| `pnpm test:contracts` / `test:integration` | Sprint 02+    | Cross-language contract and integration suites                 |
| `pnpm bench` / `pnpm build:sdk`            | Sprint 02+/13 | Benchmarks and SDK packaging                                   |

## Keyboard shortcuts (Sprint 01)

| Shortcut           | Action                                                                     |
| ------------------ | -------------------------------------------------------------------------- |
| `Ctrl/Cmd + K`     | Open or close the command palette                                          |
| `Ctrl/Cmd + F`     | Focus Logs or Network search; open command palette elsewhere               |
| `Ctrl/Cmd + 1/2/3` | Navigate to Overview / Logs / Network Requests                             |
| `Ctrl/Cmd + B`     | Collapse or expand the sidebar                                             |
| `Escape`           | Close the detail inspector (or the open dialog/select)                     |
| Arrow keys         | Move through command palette results or resize a focused inspector divider |

## Workspace layout

```text
apps/desktop/            React + Vite frontend
  src/app/               routing, providers, preferences store, toasts
  src/components/        shared UI primitives and approved shell pieces
  src/features/          feature modules (shell, welcome, logs, network, settings, palette, …)
  src/lib/               typed helpers, schema, formatting, theme, platform, clipboard
  src/test/              Vitest setup and helpers
  src-tauri/             Tauri v2 Rust backend, capabilities, icons, preferences
docs/
  architecture/          architecture notes
  plans/                 MVP product plan and Figma design brief
  prerequisites.md       Linux, Windows and macOS setup
  sprints/sprint-01.md   Sprint 01 completion report
  screenshots/           visual QA captures
schemas/                 planned canonical protocol schemas (Sprint 02)
packages/                planned TypeScript SDK packages (Sprint 02+)
```

The target layout for later sprints is documented in the
[MVP plan](docs/plans/project-plan.md). Empty directories are only created when
they contain real work.

## Design source of truth

The approved ReactoCrown Figma file was inspected directly through the Figma
plugin connection. Sprint 01 uses the Cover/brand mark, Design foundations,
Component library, Application shell, Connection setup, Logs, Network Requests,
Settings and Light mode frames. Exact node IDs, deviations and visual notes are
listed in [`docs/sprints/sprint-01.md`](docs/sprints/sprint-01.md).

## Privacy and security posture

- Loopback only; no LAN server mode exists in this sprint.
- No telemetry, accounts or cloud sync.
- The webview has no filesystem, shell, HTTP, opener or remote-content
  capabilities. The only app commands are `load_preferences` and
  `save_preferences`.
- The approved Figma onboarding included Reactotron compatibility copy and
  insecure LAN steps. Both were deliberately removed, not implemented.
- Sprint 01 captures no runtime data from any application. Demo rows live in
  source under `apps/desktop/src/features/demo/demo-data.ts`.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before
opening a pull request, follow the [Code of Conduct](CODE_OF_CONDUCT.md), and
report security issues privately as described in the
[Security Policy](SECURITY.md). The full documentation index is in
[docs/README.md](docs/README.md).

## License

ReactoCrown is licensed under the [MIT License](LICENSE).
