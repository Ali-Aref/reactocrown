# ReactoCrown

**Take control of your runtime.**

ReactoCrown is an independent, local-first desktop debugger for React Native and
Expo. It pairs a Tauri v2 desktop app with a small TypeScript SDK to inspect
logs, network requests, state, storage, queries, navigation and custom commands
over an authenticated loopback connection.

- Loopback-only WebSocket server with per-run pairing credentials
- Logs, Network Requests, Overview, State (Zustand), Storage (MMKV and
  AsyncStorage), Queries (TanStack Query), Navigation (Expo Router and React
  Navigation), Commands, Devices and a persistent Sessions library
- Independent TypeScript core and React Native SDK with first-party extensions
- Local SQLite persistence with retention limits, redaction and session
  import/export
- Light, dark and system themes with a quiet HUD-style interface
- No telemetry, accounts, cloud sync or Reactotron compatibility layer

## Quick start

Prerequisites: Node.js 24.21.0, pnpm 12.4.2 and Rust 1.100.1. On Linux, Tauri
also needs GTK 3 and WebKitGTK 4.1 development packages. See
[`docs/prerequisites.md`](docs/prerequisites.md) for the full list on Linux,
Windows, macOS and Android.

```bash
pnpm install
pnpm dev:desktop
```

`pnpm dev:desktop` opens the native ReactoCrown window and starts the embedded
server on `127.0.0.1:9090` (configurable; `127.0.0.1` only). The window shows
the server status, the development pairing credential and live connection
state.

For a browser-only UI preview without the server:

```bash
pnpm dev:web   # http://127.0.0.1:1420
```

### Connect the Expo playground

The repository includes a real Expo development-build playground for testing
the full flow on an Android device or emulator:

```bash
pnpm playground:android        # first time: build and install the dev client
pnpm dev:playground            # later launches: Metro only
adb reverse tcp:8081 tcp:8081
adb reverse tcp:9090 tcp:9090
```

Start the local fixture API for the network and query labs:

```bash
pnpm dev:fixtures              # 127.0.0.1:7070, fictional data
```

Then reveal the pairing credential in ReactoCrown, enter it in the playground
with the server URL `ws://127.0.0.1:9090`, and connect. Synthetic multi-device
clients are available through `pnpm dev:clients`.

SDK integration outside the playground is documented in
[`docs/sdk/integration.md`](docs/sdk/integration.md).

## Commands

| Command                   | Purpose                                                    |
| ------------------------- | ---------------------------------------------------------- |
| `pnpm dev:desktop`        | Run the native Tauri desktop app                           |
| `pnpm dev:web`            | Browser preview of the UI (no server binding)              |
| `pnpm playground:android` | Build and install the Expo Android development client      |
| `pnpm dev:playground`     | Start Metro for the playground                             |
| `pnpm dev:fixtures`       | Local fixture HTTP API on `127.0.0.1:7070`                 |
| `pnpm dev:clients`        | Synthetic protocol clients for multi-device testing        |
| `pnpm check`              | Formatting, lint, type checks and Clippy                   |
| `pnpm test`               | UI, SDK and Rust tests                                     |
| `pnpm test:contracts`     | Shared protocol fixture tests in TypeScript and Rust       |
| `pnpm test:integration`   | Real TypeScript SDK over WebSocket against the Rust server |
| `pnpm build:web`          | Build the desktop frontend bundle                          |
| `pnpm build:desktop`      | Build the Tauri release application                        |
| `pnpm build:sdk`          | Build and pack the SDK packages with an offline smoke test |
| `pnpm bench`              | Repeatable storage, server and SDK benchmarks              |

## Workspace layout

```text
apps/
  desktop/           React + TypeScript UI and Tauri v2 backend
  playground/        Expo SDK development-build test application
crates/
  protocol/          Rust wire types and validators
  core/              Sessions, pairing, event normalization
  storage/           SQLite worker, migrations, search, archives
  server/            Tokio/Axum loopback WebSocket server
packages/
  protocol/          @reactocrown/protocol
  core/              @reactocrown/core
  react-native/      @reactocrown/react-native
  zustand/           @reactocrown/zustand
  mmkv/              @reactocrown/mmkv
  async-storage/     @reactocrown/async-storage
  react-query/       @reactocrown/react-query
  navigation/        @reactocrown/navigation
schemas/             Canonical protocol JSON schemas and fixtures
tools/               Fixture API, synthetic clients, benchmarks, SDK packaging
docs/                Architecture, plans, SDK and release documentation
```

## Documentation

- [`docs/architecture/`](docs/architecture/) — protocol, storage and inspector
  architecture
- [`docs/sdk/integration.md`](docs/sdk/integration.md) — integrating the SDK
- [`docs/release.md`](docs/release.md) — packaging and release checklist
- [`docs/prerequisites.md`](docs/prerequisites.md) — platform prerequisites
- [`docs/sprints/`](docs/sprints/) — sprint implementation history and manual
  acceptance checklists

## Privacy and security

- The server binds `127.0.0.1` only. Every handshake must present the per-run,
  expiring development pairing credential in the first frame; credentials never
  appear in URLs, logs, exports or preferences.
- Data is redacted in the SDK before queueing and again in Rust before SQLite
  persistence or export. Custom redaction rules and excluded endpoints apply to
  new captures; existing stored data is never rewritten.
- Inspection features are opt-in through explicit capability registration.
  Cache and storage mutations are disabled by default, allowlisted and
  confirmed; no feature exposes arbitrary code execution.
- Captured data stays in local SQLite under the OS app-data directory with
  bounded retention. Session archives contain one sanitized session only.
- The Tauri webview has minimal capabilities with no filesystem, shell, HTTP or
  opener permissions.
- No telemetry, analytics, accounts, cloud sync or update checks are present.

## License

ReactoCrown is licensed under the [MIT License](LICENSE).
