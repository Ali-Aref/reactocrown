# Development prerequisites

This repository pins its toolchains in `.nvmrc`, `.node-version`, `package.json`
(`packageManager`), `rust-toolchain.toml` and `Cargo.lock`. Use the pinned stable
releases rather than upgrading one tool in isolation.

| Tool       | Pinned version | Notes                                                |
| ---------- | -------------- | ---------------------------------------------------- |
| Node.js    | 24.21.0        | Development and build tool only; not shipped         |
| pnpm       | 12.4.2         | Workspace package manager                            |
| Rust       | 1.100.1        | Stable toolchain with `rustfmt` and `clippy`         |
| Tauri CLI  | 2.13.1         | Installed through `@tauri-apps/cli` in the workspace |
| Tauri core | 2.13.1         | Rust crate pinned in `Cargo.lock`                    |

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

## First run

```bash
pnpm install
pnpm dev:desktop
```

`pnpm install` is pinned by `pnpm-lock.yaml`; `pnpm-lock.yaml` and `Cargo.lock`
are committed so a fresh checkout resolves the same dependency graph.
