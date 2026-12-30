# ReactoCrown SDK integration guide

ReactoCrown is development-only. Initialize the SDK behind an explicit
development guard and keep it inert in production builds (`enabled: false` or
`__DEV__ === false`). Never commit pairing credentials.

## 1. Install the SDK

Install the React Native/Expo entry point from npm:

```bash
pnpm add @reactocrown/react-native
```

`@reactocrown/core` and `@reactocrown/protocol` are installed automatically as
transitive dependencies. Add optional extensions only for the libraries your
app uses:

```bash
pnpm add @reactocrown/zustand @reactocrown/mmkv @reactocrown/async-storage @reactocrown/react-query @reactocrown/navigation
```

Packages are published on npm under the `@reactocrown` scope:

| Package                      | Purpose                                                                 | Peer dependencies                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `@reactocrown/protocol`      | Wire types and validators                                               | none                                                                                 |
| `@reactocrown/core`          | Framework-independent client, transport, serialization, queue, batching | none                                                                                 |
| `@reactocrown/react-native`  | React Native/Expo entry point and metadata defaults                     | `react-native >=0.74 <1`                                                             |
| `@reactocrown/zustand`       | Zustand state inspector extension                                       | `zustand >=4.5 <6`                                                                   |
| `@reactocrown/mmkv`          | MMKV storage provider                                                   | `react-native-mmkv >=3 <5`                                                           |
| `@reactocrown/async-storage` | AsyncStorage provider                                                   | `@react-native-async-storage/async-storage >=2 <4`                                   |
| `@reactocrown/react-query`   | TanStack Query inspector extension                                      | `@tanstack/react-query >=5 <6`                                                       |
| `@reactocrown/navigation`    | Expo Router / React Navigation inspector                                | optional `expo-router >=58 <59`, `@react-navigation/native >=7 <8`, `react >=19 <20` |

For local development against a ReactoCrown checkout, `pnpm build:sdk` compiles
all eight packages to ESM + declarations, rewrites workspace dependencies to
exact `0.1.3` versions, packs tarballs into `dist/sdk-packages/`, and runs an
independent smoke test under `dist/sdk/smoke/`. Install a local tarball with
`pnpm add file:../reactocrown/dist/sdk-packages/reactocrown-react-native-0.1.3.tgz`;
the generated smoke project shows overrides for all packages.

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
        websocket: true, // opt-in, desktop server 0.2.0+ required
        // Set captureRequestBodies or captureResponseBodies to false to opt out.
      },
    })
  : null;

await crown?.connect();
crown?.info("Hello from ReactoCrown", { safe: "visible", password: "example-value" });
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

- `@reactocrown/zustand`: named stores, bounded snapshots and diffs,
  optional explicitly allowlisted primitive edits.
- `@reactocrown/mmkv` / `@reactocrown/async-storage`: explicit real instances,
  lazy paginated keys/values, mutations off by default
  and limited to provider allowlists.
- `@reactocrown/react-query`: register one `QueryClient`; bounded metadata,
  lazy details and allowlisted cache actions off by default.
- `@reactocrown/navigation`: Expo Router bridge (`@reactocrown/navigation/expo-router`)
  or explicit React Navigation container ref; navigation-only history, no
  remote navigation actions.

## Keep your session across reloads

Use the updated SDK and desktop together. Set `sessionStorage` to a secure
storage adapter in your development-only client config. For Expo apps using
`expo-secure-store`:

```ts
import * as SecureStore from "expo-secure-store";

const sessionKey = "reactocrown.session.9090";
const crown = createReactoCrown({
  url: "ws://127.0.0.1:9090",
  token: pairingCredential,
  sessionStorage: {
    read: () => SecureStore.getItemAsync(sessionKey),
    write: (token) => SecureStore.setItemAsync(sessionKey, token),
  },
});
```

Use a separate key per debugger endpoint and independently running app profile.
Keep the same key when the pairing credential changes. This stores only the
session token; pairing still happens on every connection. Metro `r` and app and
debugger restarts keep the same session, and resuming a still-live session
closes its previous socket. **Sessions → Delete** removes the captured session
and makes the next successful connection start fresh. Clearing the app's
secure storage also makes it start fresh. Storage failures are best-effort: the
SDK still connects, starting fresh when no token can be read. Existing
integrations without an adapter continue to create a session per connection.

## 4. Limits, privacy and troubleshooting

- SDK queues/batches are bounded; overflow is reported as dropped events.
- Captured application values — including tokens, authorization headers, passwords,
  bodies, state, storage values, query keys/details, navigation parameters and
  command results — are shown as captured within the configured bounds. The
  pairing credential is never written to captured data, exports or preferences.
- Desktop capture settings can narrow SDK capture (message/payload/queue limits,
  allowing body capture off, excluded endpoints). Excluded endpoints are dropped
  before capture.
- Exports and imports preserve captured values within bounds. Copy cURL includes
  captured request headers (including authentication) and body.
- Manual SDK capture toggles: `consoleCapture` default off; `networkCapture`
  default off; once network capture is enabled, request/response bodies are
  captured by default, while WebSocket lifecycle capture stays off unless
  `websocket: true` is set. WebSocket capture records connection lifecycle
  metadata only (sanitized endpoint, open/close state, time to open, lifetime
  and close code) and requires desktop server `0.2.0` or newer. Older desktops
  keep receiving HTTP events only; Socket.IO message/frame bodies are not
  captured. Requests default to a 16 MiB body cap; responses have
  no separate default cap and must fit in the 32 MiB protocol event with headers
  and JSON encoding. `maxResponseBodyBytes` can set a smaller limit. Oversized
  bodies are omitted, and older partial captures must be made again using the
  updated SDK and desktop.
- `unauthorized`: credential wrong/expired or device identity revoked. Copy the
  current credential from ReactoCrown and restore device authorization in
  Settings if revoked.
- `unsupported_protocol`: desktop and SDK protocol versions must both be v1.
- Timeout/disconnect during commands or inspector actions is reported as
  unknown and never retried automatically; inspect results visibly.
- Export session archives from Sessions; pairing credentials and device
  aliases are never included.
- Local data storage stays in the OS app-data directory
  (`dev.reactocrown.desktop` on Linux/Windows/macOS) with SQLite and `0600`
  exports on Unix.
