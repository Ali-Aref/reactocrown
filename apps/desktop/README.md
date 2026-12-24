# ReactoCrown Desktop

The Tauri v2 desktop application for ReactoCrown, a local-first debugger for
React Native and Expo applications. The UI is React and TypeScript; the native
shell and preference persistence are Rust.

Sprint 01 delivers the desktop shell, design system, demo workspace and
settings. Live device connections, capture, sessions and SDKs arrive in later
sprints; see the [MVP plan](../../docs/plans/project-plan.md).

## Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Radix UI primitives,
  Zustand.
- **Desktop:** Tauri 2, Rust, serde, and the platform webview.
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
- `src-tauri/` — Rust backend, `load_preferences` and `save_preferences`
  commands, minimal capabilities, icons and `tauri.conf.json`.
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
pnpm rust:test                                # Rust unit tests
pnpm check                                    # Formatting, lint, types and Rust checks
```

## Security notes

- The webview has no filesystem, shell, HTTP, opener or remote-content
  capabilities. The only Tauri commands exposed are `load_preferences` and
  `save_preferences`.
- The app is loopback-only with no telemetry, accounts or cloud sync in this
  sprint. Demo fixtures are fictional and redact sensitive-looking values.
- Preferences are validated JSON stored in the OS app-data directory, with a
  localStorage mirror used for fast theme paint and browser previews.

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the pull request workflow and
[docs/README.md](../../docs/README.md) for architecture notes and plans.
