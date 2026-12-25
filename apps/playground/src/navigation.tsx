/* eslint-disable react-refresh/only-export-components -- context module exports its provider and hook together */
import { createNavigationContainerRef } from "@react-navigation/native";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import {
  createExpoRouterNavigationExtension,
  createReactNavigationExtension,
  type ReactoCrownNavigationExtension,
} from "@reactocrown/navigation";
import { ExpoRouterNavigationBridge } from "@reactocrown/navigation/expo-router";
import type { RawNavigationState } from "@reactocrown/navigation";

export type PlaygroundNavigationSource = "expo-router" | "react-navigation";

/** Shared ref for the dedicated React Navigation fixture screen. */
export const playgroundReactNavigationRef =
  createNavigationContainerRef<Record<string, object | undefined>>();

const NAVIGATION_REDACTION = {
  fields: ["customerEmail"],
  secrets: ["synthetic-navigation-secret"],
};

function createExpoRouterExtension(): ReactoCrownNavigationExtension {
  return createExpoRouterNavigationExtension({
    name: "playground-expo-router",
    redaction: NAVIGATION_REDACTION,
    maxNodes: 80,
    maxParamBytes: 2048,
  });
}

function createReactNavigationFixtureExtension(): ReactoCrownNavigationExtension {
  return createReactNavigationExtension({
    name: "playground-react-navigation-fixture",
    navigationRef: {
      isReady: () => playgroundReactNavigationRef.isReady(),
      getRootState: () =>
        playgroundReactNavigationRef.isReady()
          ? (playgroundReactNavigationRef.getRootState() as unknown as RawNavigationState)
          : undefined,
      addListener: (event, callback) => playgroundReactNavigationRef.addListener(event, callback),
    },
    redaction: NAVIGATION_REDACTION,
    maxNodes: 80,
    maxParamBytes: 2048,
  });
}

interface PlaygroundNavigationContextValue {
  extension: ReactoCrownNavigationExtension;
  rotateExtension: (source: PlaygroundNavigationSource) => ReactoCrownNavigationExtension;
}

const PlaygroundNavigationContext = createContext<PlaygroundNavigationContextValue | null>(null);

export function PlaygroundNavigationProvider({ children }: { children: ReactNode }) {
  const [extension, setExtension] = useState<ReactoCrownNavigationExtension>(() =>
    createExpoRouterExtension(),
  );
  const rotateExtension = useCallback((source: PlaygroundNavigationSource) => {
    const next =
      source === "react-navigation"
        ? createReactNavigationFixtureExtension()
        : createExpoRouterExtension();
    setExtension(next);
    return next;
  }, []);
  const value = useMemo(() => ({ extension, rotateExtension }), [extension, rotateExtension]);
  return (
    <PlaygroundNavigationContext.Provider value={value}>
      {children}
    </PlaygroundNavigationContext.Provider>
  );
}

export function usePlaygroundNavigation(): PlaygroundNavigationContextValue {
  const value = useContext(PlaygroundNavigationContext);
  if (!value) {
    throw new Error("usePlaygroundNavigation must be used inside PlaygroundNavigationProvider.");
  }
  return value;
}

/** Renders the Expo Router hook bridge only while the Expo Router extension is active. */
export function ActiveNavigationBridge() {
  const { extension } = usePlaygroundNavigation();
  if (extension.provider !== "expo-router") {
    return null;
  }
  return <ExpoRouterNavigationBridge extension={extension} />;
}
