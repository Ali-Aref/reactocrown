import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { markEntryGuarded } from "../src/crown";
import { ActiveNavigationBridge, PlaygroundNavigationProvider } from "../src/navigation";
import { C } from "../src/theme";

// Development-only entry guard preserved under Expo Router: the SDK itself also
// checks __DEV__ internally and remains inert in release builds.
if (typeof __DEV__ !== "undefined" && __DEV__) {
  markEntryGuarded();
}

export default function RootLayout() {
  return (
    <PlaygroundNavigationProvider>
      <StatusBar style="light" />
      <ActiveNavigationBridge />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: C.bg },
        }}
      />
    </PlaygroundNavigationProvider>
  );
}
