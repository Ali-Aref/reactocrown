# ReactoCrown Desktop

The Tauri v2 desktop application for ReactoCrown, a local-first debugger for
React Native and Expo applications. The UI is React and TypeScript; the native
shell and preference persistence are Rust.

Sprint 02 adds the embedded loopback WebSocket server, pairing credential UI,
real connection states, a bounded live log preview and device dialog backed by
Tauri commands/channels. Persistent logs, network capture, inspectors and
sessions arrive in later sprints; see the [MVP plan](../../docs/plans/project-plan.md)
and [protocol contract](../../docs/architecture/protocol.md).

## Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Radix UI primitives,
  Zustand.
- **Desktop:** Tauri 2, Rust, Tokio/Axum WebSocket server on loopback, and the
  platform webview. The server core lives in `crates/{protocol,core,server}` and
  is independent of Tauri.
- **Tests:** Vitest and React Testing Library for the UI; Cargo tests for Rust.

## Layout

- `src/app/` — entry routing, providers, preferences store and toasts.
- `src/components/` — shared UI primitives in `ui/` plus reusable presentation
  components.
- `src/features/` — feature modules such as shell, welcome, logs, network,
  settings, connection, devices, palette, demo fixtures and upcoming screens.
- `src/lib/` — formatting, theme, preferences schema, platform helpers and
  clipboard utilities.
- `src/styles/index.css` — approved dark/light semantic design tokens and the
  Tailwind theme mapping.
- `src/test/` — Vitest setup and test helpers. Tests are co-located beside
  source files as `*.test.ts` or `*.test.tsx`.
- `src-tauri/` — Rust backend, `load_preferences`/`save_preferences`,
  `server_manager.rs` (server lifecycle, pairing rotation, live channel bridge)
  and commands `get_server_status`, `start_server`, `stop_server`,
  `rotate_pairing_token`, `disconnect_device`, `subscribe_live`.
- `public/` — static frontend assets.

## Development

Install prerequisites from [docs/prerequisites.md](../../docs/prerequisites.md),
then run these from the repository root:

```bash
pnpm install
pnpm dev:desktop
```

Useful commands:

```bash
pnpm dev:web                                  # Browser preview at http://127.0.0.1:1420
pnpm test:ui                                  # Vitest UI tests
pnpm --filter @reactocrown/desktop test       # UI tests only
pnpm --filter @reactocrown/desktop typecheck  # TypeScript checks
pnpm test:sdk                                 # Protocol/SDK package tests
pnpm test:contracts                           # TS + Rust shared protocol fixtures
pnpm test:integration                         # Real TS SDK ↔ Rust loopback server
pnpm rust:test                                # Rust workspace tests
pnpm check                                    # Formatting, lint, types and Rust checks
```

## Security notes

- The webview has no filesystem, shell, HTTP, opener or remote-content
  capabilities; its capabilities remain limited to the custom title bar and
  window events. Typed commands expose preferences, server status/actions and
  the bounded live channel only — no raw SQL, file access or shell.
- The embedded server binds `127.0.0.1` only and requires the per-run pairing
  credential in the handshake. The credential is held in memory only (never
  persisted, logged, put in URLs or exported), expires after 30 minutes and
  can be regenerated. Failed handshakes are rate-limited.
- Demo fixtures remain fictional and clearly labeled; live preview logs are
  bounded in memory and shown separately from demo fixture rows. Persistent
  capture, export and session storage are not implemented in Sprint 02.
- Preferences are validated JSON stored in the OS app-data directory, with a
  localStorage mirror used for fast theme paint and browser previews.

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the pull request workflow and
[docs/README.md](../../docs/README.md) for architecture notes and plans.
