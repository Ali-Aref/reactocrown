import { registerRootComponent } from "expo";
import App from "./App";
import { markEntryGuarded } from "./src/crown";

// ReactoCrown is development-only. The SDK checks __DEV__ internally as well;
// this entry guard makes the playground's intent explicit and avoids enabling
// capture when a release build is accidentally produced.
if (typeof __DEV__ !== "undefined" && __DEV__) {
  markEntryGuarded();
}

registerRootComponent(App);
