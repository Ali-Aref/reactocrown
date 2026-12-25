# ReactoCrown SDK integration guide

ReactoCrown is development-only. Initialize the SDK behind an explicit
development guard and keep it inert in production builds (`enabled: false` or
`__DEV__ === false`). Never commit pairing credentials.

## 1. Build and install the SDK

The packages aren't published to npm. From the ReactoCrown repository root,
build the local package tarballs:

```bash
pnpm build:sdk
```

This compiles all eight first-party packages to ESM + declarations, rewrites
workspace dependencies to exact `0.1.0` versions, packs tarballs into
`dist/sdk-packages/`, and installs them into an independent offline smoke
project under `dist/sdk/smoke/` (no workspace aliases). The smoke project
asserts runtime imports, type resolution, disabled mode and redaction, and
prints `SDK tarball smoke test passed`.

Packages:

| Package                      | Purpose                                                             | Peer dependencies                                                                    |
| ---------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `@reactocrown/protocol`      | Wire types and validators                                           | none                                                                                 |
| `@reactocrown/core`          | Framework-independent client, transport, redaction, queue, batching | none                                                                                 |
| `@reactocrown/react-native`  | React Native/Expo entry point and metadata defaults                 | `react-native >=0.74 <1`                                                             |
| `@reactocrown/zustand`       | Zustand state inspector extension                                   | `zustand >=4.5 <6`                                                                   |
| `@reactocrown/mmkv`          | MMKV storage provider                                               | `react-native-mmkv >=3 <5`                                                           |
| `@reactocrown/async-storage` | AsyncStorage provider                                               | `@react-native-async-storage/async-storage >=2 <4`                                   |
| `@reactocrown/react-query`   | TanStack Query inspector extension                                  | `@tanstack/react-query >=5 <6`                                                       |
| `@reactocrown/navigation`    | Expo Router / React Navigation inspector                            | optional `expo-router >=58 <59`, `@react-navigation/native >=7 <8`, `react >=19 <20` |

For an existing React Native or Expo app using pnpm, add these entries to
`pnpm-workspace.yaml` at your app's workspace root. Adjust the paths to point
to your ReactoCrown checkout. These overrides resolve the SDK's transitive
dependencies without looking for unpublished packages on npm.

```yaml
overrides:
  "@reactocrown/core": "file:../reactocrown/dist/sdk-packages/reactocrown-core-0.1.0.tgz"
  "@reactocrown/protocol": "file:../reactocrown/dist/sdk-packages/reactocrown-protocol-0.1.0.tgz"
```

From your app directory, install the React Native package:

```bash
pnpm add file:../reactocrown/dist/sdk-packages/reactocrown-react-native-0.1.0.tgz
```

Install optional extensions from their tarballs the same way, using peer
versions compatible with your app. The generated
`dist/sdk/smoke/pnpm-workspace.yaml` shows the overrides for all packages.

## 2. Connect the app

In the ReactoCrown desktop app, start the embedded loopback server (default
`ws://127.0.0.1:9090`) and copy the current development pairing credential.
Android USB/emulator devices need `adb reverse tcp:9090 tcp:9090` and Metro
`adb reverse tcp:8081 tcp:8081`.

```ts
import { Platform } from "react-native";
import { createReactoCrown } from "@reactocrown/react-native";

const crown = __DEV__
  ? createReactoCrown({
      url: "ws://127.0.0.1:9090",
      token: "PASTE_DEV_PAIRING_CREDENTIAL", // dev-only credential from the desktop app
      enabled: __DEV__,
      client: {
        appName: "My Expo App",
        appVersion: "1.0.0",
        platform: Platform.OS,
        deviceName: "Pixel 8",
        deviceId: "my-expo-app-device",
        osVersion: String(Platform.Version),
      },
      capabilities: ["logs"], // extensions add their own capabilities when registered
      consoleCapture: true, // opt-in reversible console.* capture
      networkCapture: {
        enabled: true,
        fetch: true,
        xhr: true,
        // Bodies are captured by default within bounded limits; set these
        // fields to false to opt out.
      },
      redaction: {
        fields: ["customerEmail"],
        headers: ["x-tenant-secret"],
        queryParams: ["shareToken"],
      },
    })
  : null;

await crown?.connect();
crown?.info("Hello from ReactoCrown", { safe: "visible", password: "masked" });
```

Never put the pairing credential in the URL. The server accepts loopback URLs
only. Production builds (`__DEV__ === false`) and `enabled: false` create no
sockets, timers, interceptors or queued events.

## 3. First-party extensions

Register extensions before connecting so their capabilities are advertised:

```ts
import { createZustandStateExtension } from "@reactocrown/zustand";
const disposeState = crown.use(
  createZustandStateExtension({
    stores: [{ id: "cart", name: "Cart Store", store: useCartStore }],
  }),
);
```

- `@reactocrown/zustand`: named stores, bounded/redacted snapshots and diffs,
  optional explicitly allowlisted primitive edits.
- `@reactocrown/mmkv` / `@reactocrown/async-storage`: explicit real instances,
  lazy paginated keys/values, sensitive key masking, mutations off by default
  and limited to provider allowlists.
- `@reactocrown/react-query`: register one `QueryClient`; bounded metadata,
  lazy details and allowlisted cache actions off by default.
- `@reactocrown/navigation`: Expo Router bridge (`@reactocrown/navigation/expo-router`)
  or explicit React Navigation container ref; navigation-only history, no
  remote navigation actions.

## 4. Limits, privacy and troubleshooting

- SDK queues/batches are bounded; overflow is reported as dropped events.
- By default, desktop **Show sensitive values** is on and the capture policy
  tells SDKs to skip built-in and desktop-configured redaction so raw captured
  values are visible in the app. The pairing credential remains a literal secret
  and is never exposed. Explicit SDK `redaction` config (or
  `redaction.builtInDefaults: true`) is always honored.
- Turning **Show sensitive values** off broadcasts `control.capture_policy`
  with `revealSensitiveValues: false`; redaction then happens before queueing
  and again in the desktop engine, and historical raw rows are masked at the
  desktop read boundary. Desktop settings can still narrow SDK capture
  (message/payload/queue limits, allowing body capture off, excluded endpoints).
- Exports, imports and sanitized cURL remain redacted in both modes.
- Older strict-v1 SDK builds must be rebuilt after upgrading the desktop /
  protocol packages because `control.capture_policy` now carries
  `revealSensitiveValues`.
- Manual SDK capture toggles: `consoleCapture` default off; `networkCapture`
  default off; once network capture is enabled, request/response bodies are
  captured by default within bounded limits unless explicitly turned off.
- `unauthorized`: credential wrong/expired or device identity revoked. Copy the
  current credential from ReactoCrown and restore device authorization in
  Settings if revoked.
- `unsupported_protocol`: desktop and SDK protocol versions must both be v1.
- Timeout/disconnect during commands or inspector actions is reported as
  unknown and never retried automatically; inspect results visibly.
- Export sanitized archives from Sessions; pairing credentials and device
  aliases are never included.
- Local data storage stays in the OS app-data directory
  (`dev.reactocrown.desktop` on Linux/Windows/macOS) with SQLite and `0600`
  exports on Unix.
