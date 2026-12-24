import {
  createReactoCrown as createCoreReactoCrown,
  type ReactoCrownClient,
  type ReactoCrownConfig,
} from "@reactocrown/core";
import { Platform } from "react-native";

export * from "@reactocrown/core";

export const REACT_NATIVE_SDK_VERSION = "0.1.0";

function platformLabel(): string {
  const os = Platform.OS;
  if (os === "android") {
    return "Android";
  }
  if (os === "ios") {
    return "iOS";
  }
  return os.length > 0 ? os.charAt(0).toUpperCase() + os.slice(1) : "React Native";
}

/**
 * React Native / Expo entry point. The default transport uses the React Native
 * WebSocket API. Production builds stay inert because `@reactocrown/core`
 * disables itself when `__DEV__ === false`.
 */
export function createReactoCrown(config: ReactoCrownConfig): ReactoCrownClient {
  const platformName = typeof Platform.OS === "string" ? Platform.OS : "unknown";
  const osVersion = String(Platform.Version ?? "unknown");
  return createCoreReactoCrown({
    ...config,
    client: {
      name: "@reactocrown/react-native",
      version: REACT_NATIVE_SDK_VERSION,
      platform: platformName,
      osVersion,
      deviceName: `${platformLabel()} device`,
      ...config.client,
    },
  });
}

export type { ReactoCrownClient, ReactoCrownConfig };
