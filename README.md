# ReactoCrown

ReactoCrown is a local-first debugger for React Native and Expo. Use the desktop
app to inspect logs, network requests, Zustand state, MMKV and AsyncStorage,
TanStack Query, and Expo Router or React Navigation. Captured sessions stay on
your machine.

<p align="center">
  <img src="docs/screenshots/readme/network-requests.png" alt="ReactoCrown Network Requests screen showing request statuses, timings and the selected request's formatted JSON response" width="100%" />
</p>

## Screenshots

Screenshots show the built-in demo workspace with fictional data.

| **Overview** — session metrics, activity and status breakdown                                                                                                                                    | **Logs** — filters, stack traces and structured data                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![ReactoCrown Overview showing session metrics, request activity, error distribution and HTTP status distribution](docs/screenshots/readme/overview.png)](docs/screenshots/readme/overview.png) | [![ReactoCrown Logs showing filters, a selected error log with stack trace and structured data](docs/screenshots/readme/logs.png)](docs/screenshots/readme/logs.png)                                    |
| **State** — expandable Zustand tree, changed paths and value diff                                                                                                                                | **Storage** — MMKV and AsyncStorage keys with masked and truncated flags                                                                                                                                |
| [![ReactoCrown State inspector showing an expanded Zustand store with changed paths and a selected value](docs/screenshots/readme/state.png)](docs/screenshots/readme/state.png)                 | [![ReactoCrown Storage inspector showing MMKV keys, redacted and truncated flags, and a selected key's formatted JSON value](docs/screenshots/readme/storage.png)](docs/screenshots/readme/storage.png) |
| **Queries** — TanStack Query cache states and cached data                                                                                                                                        | **Navigation** — Expo Router hierarchy, current route and parameters                                                                                                                                    |
| [![ReactoCrown Queries inspector showing query states, fetch status and cached data for the selected query](docs/screenshots/readme/queries.png)](docs/screenshots/readme/queries.png)           | [![ReactoCrown Navigation inspector showing the route hierarchy, current route and redacted route parameters](docs/screenshots/readme/navigation.png)](docs/screenshots/readme/navigation.png)          |
| **Commands** — registered custom commands and typed parameters                                                                                                                                   | **Settings** — appearance, density and inspector preferences                                                                                                                                            |
| [![ReactoCrown Commands screen showing registered commands and typed parameters for the selected command](docs/screenshots/readme/commands.png)](docs/screenshots/readme/commands.png)           | [![ReactoCrown Settings screen showing theme, typography, density and panel preferences](docs/screenshots/readme/settings.png)](docs/screenshots/readme/settings.png)                                   |

## Use ReactoCrown with your app

### 1. Open ReactoCrown and install the SDK

Start the [native desktop app](apps/desktop/README.md#development) and copy the
pairing credential from **Connection setup**. The default server URL is
`ws://127.0.0.1:9090`.

Install the SDK in your React Native or Expo app from npm:

```bash
pnpm add @reactocrown/react-native
```

Optional inspectors are published under the same scope:

```bash
pnpm add @reactocrown/zustand @reactocrown/mmkv @reactocrown/async-storage @reactocrown/react-query @reactocrown/navigation
```

See the [SDK guide](docs/sdk/integration.md#1-install-the-sdk) for package
details and local tarball builds.

### 2. Connect and send a log

On an Android emulator or USB-connected device, forward the desktop port:

```bash
adb reverse tcp:9090 tcp:9090
```

If you changed the desktop port, use it in both the forwarding command and the
SDK URL. The server is loopback-only; connecting directly over Wi-Fi isn't supported.

Add this to your app and call `connectReactoCrown` from a development-only setup
screen or button. Pass the pairing credential at runtime instead of putting it
in source code or in the URL.

```ts
import { createReactoCrown } from "@reactocrown/react-native";

export async function connectReactoCrown(pairingCredential: string) {
  if (!__DEV__) return;

  const crown = createReactoCrown({
    url: "ws://127.0.0.1:9090",
    token: pairingCredential,
    client: { appName: "My React Native App" },
  });

  await crown.connect();
  crown.info("Hello from my app");
  return crown;
}
```

Open **Logs** in ReactoCrown to see the message. Keep the returned client for
logging during the session and call `disconnect()` when you're done. See the
[SDK guide](docs/sdk/integration.md) for console and network capture, optional
inspectors, and connection troubleshooting.

## Privacy

ReactoCrown is local-first: the server binds loopback only and captured sessions
stay on your machine. Out of the box, **Show sensitive values** is on, so
captured tokens, authorization headers, passwords, storage values, query keys and
other sensitive values are displayed in the app. Turn it off in **Settings →
Privacy & security** to mask new captures and hide previously stored raw values
in the app. Pairing credentials, excluded endpoints, exports and imports remain
redacted in both modes. Copy cURL includes captured request headers (such as
Authorization and Cookie) unless they were masked as `[redacted]`. Turning the
toggle off does not
scrub raw rows already stored on disk; delete sessions to remove them.

## More resources

- [Run the desktop app from source](apps/desktop/README.md#development)
- [Platform prerequisites](docs/prerequisites.md), including [Arch Linux](docs/prerequisites.md#arch-linux)
- [Run and test with the bundled Android playground](CONTRIBUTING.md#test-with-the-android-playground)
- [Contributing and workspace layout](CONTRIBUTING.md)
- [Architecture and release documentation](docs/README.md)

ReactoCrown is licensed under the [MIT License](LICENSE).
