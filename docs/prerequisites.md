# Development prerequisites

This repository pins its toolchains in `.nvmrc`, `.node-version`, `package.json`
(`packageManager`), `rust-toolchain.toml` and `Cargo.lock`. Use the pinned stable
releases rather than upgrading one tool in isolation.

| Tool         | Pinned version | Notes                                                  |
| ------------ | -------------- | ------------------------------------------------------ |
| Node.js      | 24.21.0        | Development and build tool only; not shipped           |
| pnpm         | 12.4.2         | Workspace package manager                              |
| Rust         | 1.100.1        | Stable toolchain with `rustfmt` and `clippy`           |
| Tauri CLI    | 2.13.1         | Installed through `@tauri-apps/cli` in the workspace   |
| Tauri core   | 2.13.1         | Rust crate pinned in `Cargo.lock`                      |
| Expo SDK     | 58.1.5         | Stable SDK for the playground development build        |
| React Native | 0.88.2         | Peer dependency for `@reactocrown/react-native`        |
| TypeScript   | 5.9.3          | Workspace type checking (playground uses the root pin) |

Rust is installed with `rustup`; the repository's `rust-toolchain.toml` selects
the compiler automatically. `rustup` installs into the user account and does
not require elevated privileges.

## Linux (Ubuntu 24.04+/26.04, the verified platform)

Tauri v2 on Linux compiles against GTK 3 and WebKitGTK 4.1. Install the system
development packages before running Rust checks:

```bash
sudo apt-get update
sudo apt-get install -y \
  build-essential curl wget file pkg-config libssl-dev \
  libgtk-3-dev libwebkit2gtk-4.1-dev libjavascriptcoregtk-4.1-dev \
  libsoup-3.0-dev librsvg2-dev libayatana-appindicator3-dev
```

A running graphical session (X11 or Wayland) is required to open the desktop
window. Headless CI machines can run every check and test without a display; a
native window smoke test needs a display server.

## Arch Linux

Tauri v2 needs GTK 3 and WebKitGTK 4.1 development packages. On Arch:

```bash
sudo pacman -Syu --needed \
  base-devel curl wget file pkgconf openssl \
  gtk3 webkit2gtk-4.1 libsoup3 librsvg libayatana-appindicator
```

`webkit2gtk-4.1` provides both `libwebkit2gtk-4.1.so` and
`libjavascriptcoregtk-4.1.so`. A running graphical session is required to open
the desktop window.

## Windows

- Install the Microsoft C++ Build Tools with the "Desktop development with C++"
  workload.
- Install WebView2 (preinstalled on current Windows 10/11).
- Install the pinned Node.js, enable pnpm with `corepack enable`, and install
  Rust with `rustup` (MSVC toolchain).
- Run `pnpm install`, then `pnpm check` and `pnpm dev:desktop`.

Windows has not been run in this environment; CI is configured for basic checks
but is not a substitute for manual verification.

## macOS

- Install Xcode Command Line Tools.
- Install the pinned Node.js, enable pnpm with `corepack enable`, and install
  Rust with `rustup`.
- Run `pnpm install`, then `pnpm check` and `pnpm dev:desktop`.

macOS (WebKit, native window chrome and app bundling) has not been run in this
environment.

## Android development build (playground)

The ReactoCrown Playground is a real Expo development build using Expo SDK
58.1.5, React Native 0.88.2, React 19.3 and `expo-dev-client`. It needs:

- JDK 21 (`java -version` in this environment; Expo/Gradle 9.4 builds against it).
- Android SDK with platform `android-36` and build tools (this environment used
  platform 36 / build-tools 36.0.0 and 37.0.0 from the installed SDK; Expo
  prebuild's Gradle files select the versions they require), plus `adb` on
  `PATH` and `ANDROID_HOME`/`ANDROID_SDK_ROOT` set.
- A USB-connected Android device with USB debugging enabled or an Android
  emulator. The verified Sprint 02 device was a physical Android 16 arm64 phone
  over USB (`adb devices` shows it as `device`), not an emulator.

```bash
pnpm install
pnpm playground:android        # expo run:android: prebuild, Gradle, install dev client
adb reverse tcp:8081 tcp:8081  # Metro
adb reverse tcp:9090 tcp:9090  # ReactoCrown desktop loopback server (or configured port)
pnpm dev:playground            # expo start --dev-client for later launches
```

Native `android/` and `ios/` folders are generated locally by `expo prebuild`
and are ignored by Git. No Mac/iOS build was tested in this Linux environment.
No Android SDK components, system packages or security settings are changed by
the repository; install prerequisites with normal developer tooling.

## First run

```bash
pnpm install
pnpm dev:desktop
```

`pnpm install` is pinned by `pnpm-lock.yaml`; `pnpm-lock.yaml` and `Cargo.lock`
are committed so a fresh checkout resolves the same dependency graph.

Verify the SDK/server contract and integration from the repository root:

```bash
pnpm test                 # desktop UI + SDK packages + Rust workspace tests
pnpm test:contracts       # shared protocol fixtures in TS and Rust
pnpm test:integration     # builds dev_server and runs the real TS SDK over WebSocket
```

## Database

ReactoCrown uses bundled SQLite through `rusqlite`, compiled by the Rust
toolchain, so no system SQLite package is required. A working C compiler
(included with the Rust C toolchain setup above) is needed. No separate
database service runs.
