import { Platform } from "react-native";
import * as Device from "expo-device";
import {
  createReactoCrown as createNativeReactoCrown,
  type ReactoCrownClient,
  type ReactoCrownConfig,
} from "@reactocrown/react-native";

export const PLAYGROUND_APP_NAME = "ReactoCrown Playground";
export const PLAYGROUND_APP_VERSION = "0.1.0";
export const DEFAULT_SERVER_URL = "ws://127.0.0.1:9090";

let entryGuarded = false;

interface SecureStoreModule {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
}

/**
 * SecureStore is optional at runtime so an older dev client without the
 * native module can still connect (without session resume storage).
 */
async function loadSecureStore(): Promise<SecureStoreModule | null> {
  try {
    return await import("expo-secure-store");
  } catch {
    return null;
  }
}

function createSessionStorage(
  sessionKey: string,
): NonNullable<ReactoCrownConfig["sessionStorage"]> {
  return {
    read: async () => {
      const secureStore = await loadSecureStore();
      if (!secureStore) {
        return null;
      }
      try {
        return await secureStore.getItemAsync(sessionKey);
      } catch {
        return null;
      }
    },
    write: async (token) => {
      const secureStore = await loadSecureStore();
      if (!secureStore) {
        return;
      }
      await secureStore.setItemAsync(sessionKey, token);
    },
  };
}

/** Called from index.ts inside an explicit `if (__DEV__)` guard. */
export function markEntryGuarded(): void {
  entryGuarded = true;
}

export function isDevelopmentBuild(): boolean {
  return typeof __DEV__ !== "undefined" && __DEV__;
}

export function isEntryGuarded(): boolean {
  return entryGuarded;
}

export interface PlaygroundDeviceInfo {
  platform: string;
  deviceName: string;
  osVersion: string;
  appName: string;
  appVersion: string;
}

export function getDeviceInfo(): PlaygroundDeviceInfo {
  const platform = typeof Platform.OS === "string" ? Platform.OS : "unknown";
  const modelName = typeof Device.modelName === "string" ? Device.modelName : null;
  const deviceName =
    (typeof Device.deviceName === "string" && Device.deviceName.length > 0
      ? Device.deviceName
      : null) ??
    modelName ??
    `${platform} device`;
  const osVersion =
    (typeof Device.osVersion === "string" && Device.osVersion.length > 0
      ? Device.osVersion
      : null) ?? String(Platform.Version ?? "unknown");
  return {
    platform,
    deviceName,
    osVersion,
    appName: PLAYGROUND_APP_NAME,
    appVersion: PLAYGROUND_APP_VERSION,
  };
}

export type PlaygroundDeviceProfile = "a" | "b";

export interface PlaygroundConnectionConfig {
  url: string;
  token: string;
  /** Bounded request/response body capture (on by default). */
  captureNetworkBodies?: boolean;
  /** Two stable synthetic identities for multi-device testing. */
  deviceProfile?: PlaygroundDeviceProfile;
}

let activeClient: ReactoCrownClient | null = null;

export function getActiveClient(): ReactoCrownClient | null {
  return activeClient;
}

export function disconnectActiveClient(): void {
  if (activeClient) {
    activeClient.disconnect();
  }
}

/**
 * Creates a fresh SDK client for the supplied connection settings. Returns null
 * in release builds where ReactoCrown must stay completely inert.
 */
export function configureClient(config: PlaygroundConnectionConfig): ReactoCrownClient {
  if (!isDevelopmentBuild()) {
    throw new Error("ReactoCrown is disabled in release builds.");
  }
  if (activeClient) {
    activeClient.disconnect();
    activeClient = null;
  }
  const info = getDeviceInfo();
  const profile = config.deviceProfile ?? "a";
  const profileLabel = profile === "b" ? "B" : "A";
  const url = config.url.trim();
  const endpointKey = Array.from(url, (character) =>
    character.charCodeAt(0).toString(16).padStart(4, "0"),
  ).join("");
  const sessionKey = `reactocrown.session.${profile}.${endpointKey}`;
  const sdkConfig: ReactoCrownConfig = {
    url,
    token: config.token.trim(),
    sessionStorage: createSessionStorage(sessionKey),
    enabled: true,
    client: {
      appName: info.appName,
      appVersion: info.appVersion,
      platform: info.platform,
      deviceName: `${info.deviceName} (Instance ${profileLabel})`,
      deviceId: `playground-instance-${profile}`,
      osVersion: info.osVersion,
    },
    capabilities: ["logs"],
    // Explicit opt-in to reversible console interception for the log lab.
    consoleCapture: true,
    // Opt-in reversible fetch/XHR capture. Bounded bodies are captured unless
    // disabled by the toggle on the connection card before connecting.
    networkCapture: {
      enabled: true,
      fetch: true,
      xhr: true,
      websocket: true,
      captureRequestBodies: config.captureNetworkBodies ?? true,
      captureResponseBodies: config.captureNetworkBodies ?? true,
    },
    queue: {
      // Bounded but large enough for the controlled 10,000-log burst test.
      maxEvents: 20_000,
      maxAgeMs: 60_000,
    },
    batching: {
      maxEvents: 100,
      maxBytes: 64 * 1024,
      intervalMs: 250,
    },
    reconnect: {
      enabled: true,
      minDelayMs: 500,
      maxDelayMs: 5000,
      maxAttempts: 5,
      jitter: 0.3,
    },
  };
  activeClient = createNativeReactoCrown(sdkConfig);
  return activeClient;
}
