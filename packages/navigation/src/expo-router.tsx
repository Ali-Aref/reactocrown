import { useEffect } from "react";
import { usePathname, useRootNavigationState } from "expo-router";
import type { RawNavigationState, ReactoCrownNavigationExtension } from "./index";

/**
 * Explicit Expo Router bridge built only on supported public hooks:
 * `useRootNavigationState()` and `usePathname()`. Render once inside the root
 * layout; the extension stays inert until registered on a ReactoCrown client.
 */
export function ExpoRouterNavigationBridge({
  extension,
}: {
  extension: ReactoCrownNavigationExtension;
}) {
  const rootState = useRootNavigationState();
  const pathname = usePathname();
  useEffect(() => {
    if (!rootState) {
      return;
    }
    extension.report({
      state: rootState as unknown as RawNavigationState,
      pathname,
    });
  }, [extension, rootState, pathname]);
  return null;
}
