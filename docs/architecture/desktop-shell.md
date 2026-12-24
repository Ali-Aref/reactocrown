# Desktop shell architecture (Sprint 01)

## Runtime shape

```text
Tauri window (native OS WebView)
  └── React 19 + TypeScript + Vite UI
        ├── Zustand stores: preferences, route, toasts
        ├── Radix primitives + local shadcn-style components
        └── Tauri IPC: load_preferences / save_preferences
              └── Rust backend (Tauri v2)
                    └── preferences.json in the OS app-data directory
```

There is no Node.js runtime, sidecar, local HTTP server or Electron process in
the shipped app. Vite and pnpm are build tools only.

## Process boundaries

- **Rust (`apps/desktop/src-tauri`)**: owns the native window, capabilities and
  the preferences file. `src/preferences.rs` validates and clamps every value,
  rejects malformed/oversized/future-schema files with safe messages, writes
  atomically via a temporary file and restricts the file to `0600` on Unix.
- **React UI (`apps/desktop/src`)**: renders the approved shell and handles only
  explicit, typed actions. Preferences are read and written through two typed
  commands (`load_preferences`, `save_preferences`); no path or raw file access
  is exposed to the webview.
- **Web preview**: when running through plain Vite (not Tauri), the same schema
  is validated in TypeScript and persisted to `localStorage`. The Tauri file
  remains authoritative in the desktop app. A localStorage mirror is also kept
  for instant no-flash theme paint on the next launch.

## Preferences schema (`schemaVersion: 1`)

| Field               | Type                      | Default   | Normalization            |
| ------------------- | ------------------------- | --------- | ------------------------ |
| `schemaVersion`     | `1`                       | `1`       | Future versions rejected |
| `theme`             | `dark \| light \| system` | `dark`    | Invalid → `dark`         |
| `sidebarCollapsed`  | boolean                   | `false`   | Invalid → `false`        |
| `inspectorPosition` | `right \| bottom`         | `right`   | Invalid → `right`        |
| `inspectorWidth`    | integer px                | `380`     | Clamped 320–760          |
| `inspectorHeight`   | integer px                | `300`     | Clamped 200–560          |
| `port`              | integer                   | `9090`    | 1024–65535 else `9090`   |
| `workspace`         | `welcome \| demo`         | `welcome` | Invalid → `welcome`      |

The Rust and TypeScript normalizers mirror each other and have separate unit
tests. The file is capped at 64 KiB; corrupt files fall back to defaults with a
visible error toast rather than blocking startup.

On Linux the preferences file lives at:

```text
~/.local/share/dev.reactocrown.desktop/preferences.json
```

(Tauri's `app_data_dir` for identifier `dev.reactocrown.desktop`.)

## Tauri security configuration

- `apps/desktop/src-tauri/capabilities/default.json` uses an explicit allow-list:
  `core:event:allow-listen`, `core:event:allow-unlisten` and window permissions
  for start-dragging, minimize, toggle-maximize, internal-toggle-maximize,
  close and is-maximized — only what the custom title bar and resize listener
  use. `core:default` is not granted. No filesystem, shell, HTTP, opener,
  dialog or process plugins are installed.
- Production CSP: `default-src 'self'`; `script-src 'self'`; `style-src 'self'
'unsafe-inline'` (required for React/Radix style attributes); `img-src 'self'
data:`; `font-src 'self' data:`; `connect-src 'self' ipc: http://ipc.localhost`;
  `object-src 'none'`; `base-uri 'self'`; `form-action 'none'`;
  `frame-ancestors 'none'`.
- A separate `devCsp` allows Vite's inline refresh preamble, HMR WebSocket and
  loopback dev server only during development.
- `withGlobalTauri` is left disabled. Captured content is never rendered as
  HTML; the demo JSON viewer renders text nodes only. No remote web content is
  loaded in the privileged window.

## Frontend structure

- **Routing**: a small typed hash router (`app/router.ts`, `app/navigation.ts`)
  with route metadata, `hashchange`/`popstate` sync and workspace alignment.
  Each primary feature is a separate route (`#/logs`, `#/network-requests`,
  `#/welcome`, `#/settings`, planned routes render clear upcoming states).
- **Preferences store** (`app/preferences-store.ts`): Zustand store; guarded
  hydration, optimistic normalized updates, async persistence with error toasts.
- **Theme** (`lib/theme.ts`, `lib/use-resolved-theme.ts`): semantic CSS variables
  switched on `data-theme`; `system` subscribes to `prefers-color-scheme` via
  `useSyncExternalStore`; cached theme applies before React mounts to avoid a
  flash.
- **Shared UI** (`components/`): primitives (Button, Input, Select, Switch,
  Tabs, Tooltip, Dialog, Badge, Kbd, IconButton) live under `components/ui/`;
  presentation components include Logo, StatusDot, JsonView, CodeBlock,
  CopyButton, FieldList, EmptyState, PageHeader, DemoFixtureBadge,
  TechnicalBadges and ResizableInspector.
- **Fixtures** (`features/demo/`): everything fictional lives under this folder
  and is imported only by the two demo screens and sidebar counts. Filtering and
  summary math are pure functions with unit tests. Removing a fixture integration
  later only requires replacing the two page data sources.

## Inspectors

`ResizableInspector` is controlled by the page (width/height come from the
preferences store). It supports:

- right or bottom docking (persisted `inspectorPosition`),
- pointer dragging with a 16 px keyboard step, Shift ×3 and Home/End bounds,
- `role="separator"` with `aria-orientation`, `aria-valuemin/max/now`,
- pinned header (title, dock toggle, close) and optional action footer,
- independent scrolling; Network detail manages its tab scroll region itself.

## Testing layers in Sprint 01

| Layer                     | Location                                       | Covers                                                                                        |
| ------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Pure schema/filter/format | `src/**/*.test.ts`                             | Normalization, fixture filters, summary math, formatting                                      |
| Component / theme         | `src/components/*.test.tsx`, `src/features/**` | Theme switching, port validation, welcome screen, logs, network, settings, inspector resize   |
| App integration (jsdom)   | `src/app/app.test.tsx`                         | First-run flow, routing, dialog, persistence across remount, shortcuts, palette, system theme |
| Rust unit tests           | `src-tauri/src/preferences.rs`                 | Defaults, clamping, JSON validation, oversize, corrupt file, schema version, round-trip       |
| Browser visual QA         | `docs/screenshots/sprint-01/`                  | Chromium captures at 1440×900 and 1024×700 vs Figma                                           |
| Native window smoke       | Sprint 01 report                               | Tauri release/dev binary launch on Linux                                                      |

Native macOS/Windows behavior is not claimed from jsdom or Linux results.

## Planned extension points (not implemented in Sprint 01)

- Sprint 02 adds `crates/{protocol,core,server,storage}`, `packages/{protocol,core,react-native}`,
  `schemas/` and the Axum WebSocket server on loopback port 9090 with pairing.
- Sprint 03 adds SQLite storage and replaces the demo Logs source with the
  bounded live query layer; the Logs shell already separates list metadata,
  detail rendering and pure filtering.
- Sprint 05 replaces demo device metadata with real session/capability data;
  the sidebar device selector and title bar connection status are already
  isolated components.
- Sprint 12 turns the planned Settings categories into real controls.
