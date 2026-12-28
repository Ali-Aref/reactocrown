# Contributing to ReactoCrown

Thanks for your interest in improving ReactoCrown. This guide covers the development workflow, coding standards and review expectations.

Please read the [Code of Conduct](CODE_OF_CONDUCT.md) before participating. For security issues, follow the [Security Policy](SECURITY.md) instead of opening a public issue.

## Before you start

- Check existing issues and pull requests to avoid duplicate work.
- For significant changes or new features, open an issue first so the approach can be agreed before you invest time in an implementation.
- Review the [MVP plan](docs/plans/project-plan.md) and the [design brief](docs/plans/figma-design.md). The MVP scope is deliberate; features listed as exclusions should not be added without prior approval.
- Read the latest sprint report in [docs/sprints/](docs/sprints/) to understand what is already implemented.

## Development setup

Prerequisites for Linux, Windows and macOS are listed in [docs/prerequisites.md](docs/prerequisites.md).

```bash
pnpm install
pnpm dev:desktop
```

Useful commands:

| Command              | Purpose                                                          |
| -------------------- | ---------------------------------------------------------------- |
| `pnpm dev:desktop`   | Run the Vite dev server and the native Tauri window              |
| `pnpm dev:web`       | Preview the UI in a browser at `http://127.0.0.1:1420`           |
| `pnpm check`         | Prettier, rustfmt, ESLint, TypeScript and Clippy checks          |
| `pnpm test`          | Vitest UI tests and Rust tests                                   |
| `pnpm format`        | Format the repository with Prettier and rustfmt                  |
| `pnpm build:web`     | Type-check and build the frontend bundle                         |
| `pnpm build:desktop` | Build the Tauri desktop binary and local bundles where supported |

See the [desktop README](apps/desktop/README.md#development) for additional
test commands, synthetic clients, SDK packaging and benchmarks. The browser
preview uses demo data and doesn't run the server.

### Test with the Android playground

Start the native desktop app. With an Android emulator or USB device listed
by `adb devices`, forward both Metro and the desktop server ports:

```bash
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
pnpm playground:android
```

For later launches, start Metro with `pnpm dev:playground` and open the
installed **ReactoCrown Playground** app. Copy the pairing credential from
the desktop app, connect to `ws://127.0.0.1:9090`, and send a sample log.
For network and query tests, run `pnpm dev:fixtures` in a separate terminal
and forward its port with `adb reverse tcp:7070 tcp:7070`.

## Workspace layout

| Directory          | Contents                                                     |
| ------------------ | ------------------------------------------------------------ |
| `apps/desktop/`    | React UI and Tauri backend                                   |
| `apps/playground/` | Expo development build for live testing                      |
| `crates/`          | Rust protocol, core, server and SQLite storage               |
| `packages/`        | TypeScript SDK, protocol and first-party extensions          |
| `schemas/`         | Protocol schemas and shared fixtures                         |
| `tools/`           | Fixture API, synthetic clients, benchmarks and SDK packaging |
| `docs/`            | Architecture, SDK integration, release and project history   |

## Making changes

1. Fork the repository and create a branch from `main`, for example `feat/log-filtering`, `fix/port-validation` or `docs/setup-guide`.
2. Keep each pull request focused on one logical change. Avoid mixing refactors, formatting churn and feature work.
3. Follow the existing architecture: co-locate tests beside source files, use the `@/` path alias for `apps/desktop/src`, and keep feature code under `apps/desktop/src/features/`.
4. Add or update tests for behavior changes. UI changes should include screenshots or a short recording showing light and dark themes where relevant.
5. Update documentation when you change commands, directory structure, configuration or user-facing behavior.
6. Use clear, imperative commit messages. Conventional Commits such as `feat:`, `fix:`, `docs:`, `test:` and `chore:` are preferred.

## Coding standards

- **TypeScript:** strict mode is enabled, including `noUncheckedIndexedAccess` and `noUnusedParameters`. Prefer explicit types over `any` and use `import type` for type-only imports.
- **React:** reuse the shared primitives in `apps/desktop/src/components/ui/` and the semantic design tokens in `apps/desktop/src/styles/index.css`. Do not hard-code colors or bypass the approved design system.
- **Formatting and linting:** Prettier, rustfmt, ESLint and Clippy are the source of truth. Run `pnpm format` and `pnpm check` before pushing.
- **Rust:** run `pnpm rust:check` and `pnpm rust:test`. Keep Tauri capabilities minimal and backend logic testable without a desktop window.
- **Data and privacy:** never commit real user data, credentials, tokens or machine-specific paths. Demo fixtures must stay fictional and avoid real sensitive-looking values.

## Verification

Run these before opening a pull request:

```bash
pnpm check
pnpm test
pnpm build:web
```

Rust-only changes should also pass `cargo test --workspace` and `cargo clippy --workspace --all-targets -- -D warnings`. If a check cannot run in your environment, say so in the pull request description.

## Pull requests

Describe what changed and why, link related issues, and list the checks you ran. Keep the pull request description concise and note any follow-up work. Maintainers may ask for changes to keep the architecture and scope consistent with the project plan.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
