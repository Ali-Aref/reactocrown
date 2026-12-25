import { describe, expect, it } from "vitest";
import type { ExtensionContext, PublishableEvent } from "@reactocrown/core";
import { buildNavigationRedactor, resolveNavigationBounds } from "@reactocrown/core";
import type {
  NavigationActionPayload,
  NavigationIntegrationPayload,
  NavigationStatePayload,
} from "@reactocrown/protocol";
import {
  createExpoRouterNavigationExtension,
  createReactNavigationExtension,
  normalizeNavigationState,
  type RawNavigationState,
} from "../src/index";

function nestedState(overrides: Partial<RawNavigationState> = {}): RawNavigationState {
  return {
    type: "stack",
    index: 1,
    routes: [
      {
        key: "home-key",
        name: "Home",
      },
      {
        key: "details-key",
        name: "Details",
        path: "/details/42",
        params: {
          id: "42",
          password: "raw-navigation-password",
          customerEmail: "synthetic@example.invalid",
          note: "synthetic-nav-secret",
          safe: "visible",
        },
        state: {
          type: "tab",
          index: 1,
          routes: [
            { key: "overview-key", name: "Overview" },
            {
              key: "activity-key",
              name: "Activity",
              params: { token: "raw-navigation-token", page: 2 },
            },
          ],
        },
      },
    ],
    ...overrides,
  };
}

function expoState(): RawNavigationState {
  return {
    type: "stack",
    index: 0,
    routes: [
      {
        key: "tabs-key",
        name: "(tabs)",
        state: {
          type: "tabs",
          index: 1,
          routes: [
            { key: "index-key", name: "index" },
            {
              key: "tasks-key",
              name: "tasks",
              state: {
                type: "stack",
                index: 1,
                routes: [
                  { key: "tasks-index-key", name: "index" },
                  {
                    key: "task-detail-key",
                    name: "task/[id]",
                    params: {
                      id: "42",
                      apiToken: "raw-dynamic-token",
                      customerEmail: "synthetic@example.invalid",
                      note: "synthetic-nav-secret",
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    ],
  };
}

const bounds = resolveNavigationBounds({ maxNodes: 100, maxParamBytes: 2048 });
const redactor = buildNavigationRedactor({
  redaction: {
    fields: ["customerEmail"],
    secrets: ["synthetic-nav-secret"],
    builtInDefaults: true,
  },
});

describe("navigation state normalization", () => {
  it("normalizes nested stacks, tabs, params and redaction without inventing metadata", () => {
    const snapshot = normalizeNavigationState(nestedState(), {
      provider: "react-navigation",
      redactor,
      bounds,
    });
    expect(snapshot).not.toBeNull();
    const nodes = snapshot!.nodes;
    const screens = nodes.filter((node) => node.kind === "screen");
    const navigators = nodes.filter((node) => node.kind === "navigator");
    expect(navigators.map((node) => node.navigatorType)).toEqual(["stack", "tabs"]);
    expect(screens.map((node) => node.name)).toEqual(["Home", "Details", "Overview", "Activity"]);
    const details = screens.find((node) => node.name === "Details")!;
    const home = screens.find((node) => node.name === "Home")!;
    const overview = screens.find((node) => node.name === "Overview")!;
    const activity = screens.find((node) => node.name === "Activity")!;
    expect(home.active).toBe(false);
    expect(details.active).toBe(true);
    expect(activity.active).toBe(true);
    expect(overview.active).toBe(false);
    expect(home.stackIndex).toBe(0);
    expect(details.stackIndex).toBe(1);
    expect(details.tabIndex).toBeUndefined();
    expect(overview.tabIndex).toBe(0);
    expect(activity.tabIndex).toBe(1);
    expect(details.path).toBe("/details/42");
    expect(activity.path).toBeUndefined();
    expect(details.parentId).toBe(navigators[0]!.nodeId);
    expect(activity.parentId).toBe(navigators[1]!.nodeId);
    expect(navigators[1]!.parentId).toBe(details.nodeId);
    expect(details.depth).toBe(1);
    expect(activity.depth).toBe(3);
    expect(snapshot!.currentRouteId).toBe(activity.nodeId);
    expect(snapshot!.activePathIds).toEqual([
      navigators[0]!.nodeId,
      details.nodeId,
      navigators[1]!.nodeId,
      activity.nodeId,
    ]);
    expect(snapshot!.stackDepth).toBe(1);
    expect(snapshot!.capabilities).toEqual({
      hierarchy: true,
      stack: true,
      tabs: true,
      params: true,
    });

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("raw-navigation-password");
    expect(serialized).not.toContain("raw-navigation-token");
    expect(serialized).not.toContain("synthetic@example.invalid");
    expect(serialized).not.toContain("synthetic-nav-secret");
    expect(details.params).toEqual({
      id: "42",
      password: "[redacted]",
      customerEmail: "[redacted]",
      note: "[redacted]",
      safe: "visible",
    });
    expect(activity.params).toEqual({ token: "[redacted]", page: 2 });
    expect(home.params).toBeUndefined();
    expect(home.paramsTruncated).toBe(false);

    // Stable identities across unchanged re-normalization.
    const again = normalizeNavigationState(nestedState(), {
      provider: "react-navigation",
      redactor,
      bounds,
    });
    expect(again!.nodes.map((node) => node.nodeId)).toEqual(nodes.map((node) => node.nodeId));
  });

  it("normalizes Expo Router nested routes using the pathname for the active leaf", () => {
    const snapshot = normalizeNavigationState(expoState(), {
      provider: "expo-router",
      redactor,
      bounds,
      pathname: "/tasks/42?token=raw-query-token#hash",
    });
    expect(snapshot).not.toBeNull();
    const leaf = snapshot!.current;
    expect(leaf.kind).toBe("screen");
    expect(leaf.name).toBe("task/[id]");
    expect(leaf.path).toBe("/tasks/42");
    expect(leaf.active).toBe(true);
    expect(leaf.stackIndex).toBe(1);
    expect(leaf.params).toEqual({
      id: "42",
      apiToken: "[redacted]",
      customerEmail: "[redacted]",
      note: "[redacted]",
    });
    expect(snapshot!.nodes.map((node) => node.name)).toEqual([
      "Root",
      "(tabs)",
      "Tabs",
      "index",
      "tasks",
      "Stack",
      "index",
      "task/[id]",
    ]);
    expect(snapshot!.nodes.filter((node) => node.navigatorType === "tabs")).toHaveLength(1);
    expect(
      snapshot!.nodes.filter((node) => node.parentId === undefined).map((node) => node.depth),
    ).toEqual([0]);
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("raw-dynamic-token");
    expect(serialized).not.toContain("raw-query-token");
    // Only the active leaf receives the hook-provided pathname; other routes
    // do not receive fabricated paths.
    expect(snapshot!.nodes.filter((node) => node.path !== undefined)).toHaveLength(1);
  });

  it("reports missing navigator metadata honestly instead of inventing stack or tab indices", () => {
    const snapshot = normalizeNavigationState(
      {
        index: 0,
        routes: [
          { key: "plain-key", name: "Plain" },
          { key: "second-key", name: "Second" },
        ],
      },
      { provider: "react-navigation", redactor, bounds },
    );
    expect(snapshot).not.toBeNull();
    const [navigator, first] = snapshot!.nodes;
    expect(navigator!.navigatorType).toBe("root");
    expect(first!.stackIndex).toBeUndefined();
    expect(first!.tabIndex).toBeUndefined();
    expect(snapshot!.stackDepth).toBeUndefined();
    expect(snapshot!.capabilities.stack).toBe(false);
    expect(snapshot!.capabilities.tabs).toBe(false);

    const unnamed = normalizeNavigationState(
      {
        routes: [{ params: { value: 1 } }],
      },
      { provider: "expo-router", redactor, bounds },
    );
    expect(unnamed).not.toBeNull();
    expect(unnamed!.current.name).toBe("(unnamed route)");
    expect(
      normalizeNavigationState({ routes: [] }, { provider: "react-navigation", redactor, bounds }),
    ).toBeNull();
    expect(
      normalizeNavigationState({}, { provider: "react-navigation", redactor, bounds }),
    ).toBeNull();
  });

  it("enforces node, param, depth and size bounds with explicit truncation", () => {
    const wideRoutes = Array.from({ length: 30 }, (_, index) => ({
      key: `route-${index}`,
      name: `Screen ${index}`,
      params: {
        index,
        blob: "x".repeat(1500),
      },
    }));
    const wide = normalizeNavigationState(
      { type: "tabs", index: 20, routes: wideRoutes },
      {
        provider: "react-navigation",
        redactor,
        bounds: resolveNavigationBounds({ maxNodes: 12, maxParamBytes: 256 }),
      },
    );
    expect(wide).not.toBeNull();
    expect(wide!.nodes.length).toBeLessThanOrEqual(12);
    expect(wide!.nodes.some((node) => node.nodeId === wide!.currentRouteId)).toBe(true);
    expect(wide!.current.name).toBe("Screen 20");
    expect(wide!.routesTruncated).toBe(true);
    expect(wide!.current.paramsTruncated).toBe(true);
    expect(JSON.stringify(wide!.current.params)).toContain("truncated");
    // Active child path is preserved and parents come before children.
    const indexById = new Map(wide!.nodes.map((node, index) => [node.nodeId, index]));
    for (const node of wide!.nodes) {
      if (node.parentId) {
        expect(indexById.get(node.parentId)!).toBeLessThan(indexById.get(node.nodeId)!);
      }
    }

    // Deep inactive structure beyond protocol depth is truncated safely.
    let deep: RawNavigationState = {
      routes: [{ key: "leaf-key", name: "Leaf" }],
    };
    for (let depth = 0; depth < 20; depth += 1) {
      deep = {
        type: "stack",
        index: 0,
        routes: [
          {
            key: `nested-${depth}`,
            name: `Nested ${depth}`,
            state: deep,
          },
        ],
      };
    }
    const deepSnapshot = normalizeNavigationState(
      {
        type: "stack",
        index: 0,
        routes: [
          { key: "active-leaf-key", name: "Active leaf" },
          { key: "deep-key", name: "Deep branch", state: deep },
        ],
      },
      { provider: "react-navigation", redactor, bounds },
    );
    expect(deepSnapshot).not.toBeNull();
    expect(deepSnapshot!.current.name).toBe("Active leaf");
    expect(Math.max(...deepSnapshot!.nodes.map((node) => node.depth))).toBeLessThanOrEqual(16);
    expect(deepSnapshot!.routesTruncated).toBe(true);
    // An active path deeper than the protocol limit is rejected rather than fabricated.
    expect(
      normalizeNavigationState(deep, { provider: "react-navigation", redactor, bounds }),
    ).toBeNull();
  });
});

interface CapturedContext {
  context: ExtensionContext;
  published: PublishableEvent[];
  setSession: (sessionId: string) => void;
  setState: (state: "connected" | "connecting" | "disconnected") => void;
}

function createContext(sessionId = "sess_nav_1"): CapturedContext {
  let session = sessionId;
  let state: "connected" | "connecting" | "disconnected" = "connected";
  const published: PublishableEvent[] = [];
  const context: ExtensionContext = {
    clientInfo: { name: "@reactocrown/react-native", version: "0.1.0" },
    capabilities: ["navigation"],
    status: () =>
      ({
        state,
        sessionId: state === "connected" ? session : null,
        attempt: 0,
        maxAttempts: 5,
        lastError: null,
        lastRejectionCode: null,
        reconnectDelayMs: null,
        queueSize: 0,
        queueBytes: 0,
        droppedEvents: 0,
        server: null,
      }) as unknown as ReturnType<ExtensionContext["status"]>,
    publish: (event) => {
      if (state !== "connected") {
        return null;
      }
      published.push(event);
      return `evt-${published.length}`;
    },
    redaction: () => ({ builtInDefaults: false, fields: [], headers: [], queryParams: [] }),
    onRedactionChange: () => () => undefined,
    info: () => undefined,
  };
  return {
    context,
    published,
    setSession: (next) => {
      session = next;
    },
    setState: (next) => {
      state = next;
    },
  };
}

function stateEvents(published: PublishableEvent[]): NavigationStatePayload[] {
  return published
    .filter((event) => event.type === "navigation.state")
    .map((event) => (event as { payload: NavigationStatePayload }).payload);
}

function actionEvents(published: PublishableEvent[]): NavigationActionPayload[] {
  return published
    .filter((event) => event.type === "navigation.action")
    .map((event) => (event as { payload: NavigationActionPayload }).payload);
}

function integrationEvents(published: PublishableEvent[]): NavigationIntegrationPayload[] {
  return published
    .filter((event) => event.type === "navigation.integration")
    .map((event) => (event as { payload: NavigationIntegrationPayload }).payload);
}

function createFakeRef(initial: RawNavigationState) {
  let state = initial;
  const listeners = new Set<() => void>();
  let listenerAdds = 0;
  return {
    ref: {
      isReady: () => true,
      getRootState: () => state,
      addListener: (_event: "state", callback: () => void) => {
        listenerAdds += 1;
        listeners.add(callback);
        return () => {
          listeners.delete(callback);
        };
      },
    },
    update(next: RawNavigationState) {
      state = next;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    listenerCount: () => listeners.size,
    listenerAdds: () => listenerAdds,
  };
}

describe("navigation extension lifecycle", () => {
  it("publishes initial state, coalesces duplicates and records transitions and back history", () => {
    const fake = createFakeRef(nestedState());
    const extension = createReactNavigationExtension({
      navigationRef: fake.ref,
      redaction: {
        fields: ["customerEmail"],
        secrets: ["synthetic-nav-secret"],
        builtInDefaults: true,
      },
    });
    const captured = createContext();
    const teardown = extension.start?.(captured.context);
    expect(typeof teardown).toBe("function");
    expect(fake.listenerAdds()).toBe(1);
    expect(fake.listenerCount()).toBe(1);

    expect(integrationEvents(captured.published)).toEqual([
      { provider: "react-navigation", hierarchy: true, stack: true, tabs: true, params: true },
    ]);
    expect(stateEvents(captured.published)).toHaveLength(1);
    const firstState = stateEvents(captured.published)[0]!;
    expect(firstState.stateRevision).toBe(1);
    expect(firstState.currentRouteId).toBe(
      firstState.nodes.find((n) => n.name === "Activity")!.nodeId,
    );
    expect(firstState.previousRouteId).toBeUndefined();
    expect(actionEvents(captured.published)).toEqual([
      expect.objectContaining({
        kind: "initial",
        toLabel: "Activity",
        toRouteId: firstState.currentRouteId,
      }),
    ]);
    expect(JSON.stringify(captured.published)).not.toContain("raw-navigation-password");

    // Re-reporting the identical reference state must not duplicate events.
    extension.report();
    expect(stateEvents(captured.published)).toHaveLength(1);
    expect(actionEvents(captured.published)).toHaveLength(1);

    // Navigate to the first stack screen (back to a previous ancestor).
    fake.update({
      type: "stack",
      index: 0,
      routes: [
        {
          key: "home-key",
          name: "Home",
          params: { tab: "home" },
        },
        nestedState().routes![1]!,
      ],
    });
    let states = stateEvents(captured.published);
    expect(states).toHaveLength(2);
    const secondState = states[1]!;
    expect(secondState.stateRevision).toBe(2);
    const homeNode = secondState.nodes.find((node) => node.name === "Home")!;
    expect(secondState.currentRouteId).toBe(homeNode.nodeId);
    expect(secondState.previousRouteId).toBe(firstState.currentRouteId);
    let actions = actionEvents(captured.published);
    expect(actions).toHaveLength(2);
    expect(actions[1]).toMatchObject({
      kind: "back",
      fromLabel: "Activity",
      toLabel: "Home",
      toRouteId: homeNode.nodeId,
    });

    // Push forward to a different tab/screen -> route_change.
    fake.update(nestedState({ index: 0 }));
    states = stateEvents(captured.published);
    expect(states).toHaveLength(3);
    const homeLeaf = states[2]!.nodes.find((node) => node.name === "Home")!;
    expect(states[2]!.currentRouteId).toBe(homeLeaf.nodeId);
    actions = actionEvents(captured.published);
    expect(actions).toHaveLength(3);
    expect(actions[2]).toMatchObject({ kind: "route_change", fromLabel: "Home", toLabel: "Home" });

    // Forward again to Details + Activity should be route_change.
    fake.update(nestedState());
    actions = actionEvents(captured.published);
    expect(actions).toHaveLength(4);
    expect(actions[3]).toMatchObject({
      kind: "route_change",
      fromLabel: "Home",
      toLabel: "Activity",
    });

    // Teardown removes the ref listener and is idempotent.
    extension.stop?.();
    extension.stop?.();
    expect(fake.listenerCount()).toBe(0);
    const publishedBefore = captured.published.length;
    fake.update(nestedState({ index: 0 }));
    extension.report();
    expect(captured.published.length).toBe(publishedBefore);
    expect(fake.listenerAdds()).toBe(1);
  });

  it("publishes reconnect snapshots for new sessions without duplicate listeners and stays inert before connect", () => {
    const state = nestedState();
    const extension = createExpoRouterNavigationExtension({
      redaction: {
        fields: ["customerEmail"],
        secrets: ["synthetic-nav-secret"],
        builtInDefaults: true,
      },
    });
    const captured = createContext();
    captured.setState("connecting");
    const teardown = extension.start?.(captured.context);
    // Observations before a connected session are cached, not published.
    extension.report({ state, pathname: "/details/42" });
    expect(captured.published).toHaveLength(0);

    captured.setState("connected");
    extension.report({ state, pathname: "/details/42" });
    expect(stateEvents(captured.published)).toHaveLength(1);
    expect(integrationEvents(captured.published)[0]?.provider).toBe("expo-router");
    expect(captured.published.find((event) => event.type === "navigation.state")).toBeDefined();
    expect(JSON.stringify(captured.published)).not.toContain("synthetic@example.invalid");

    // Reconnect with a new server session: republish integration/snapshot and
    // initial history entry for the new session.
    captured.setSession("sess_nav_2");
    extension.onConnect?.(captured.context);
    expect(integrationEvents(captured.published)).toHaveLength(2);
    expect(stateEvents(captured.published)).toHaveLength(2);
    expect(actionEvents(captured.published).map((action) => action.kind)).toEqual([
      "initial",
      "initial",
    ]);
    // onConnect without a session change must not duplicate history actions.
    extension.onConnect?.(captured.context);
    expect(actionEvents(captured.published).map((action) => action.kind)).toEqual([
      "initial",
      "initial",
    ]);

    extension.report({ pathname: "/details/43?token=ignored" });
    expect(stateEvents(captured.published)).toHaveLength(3);
    expect(
      stateEvents(captured.published)[2]?.nodes.find((node) => node.name === "Activity")?.path,
    ).toBe("/details/43");
    expect(actionEvents(captured.published).at(-1)?.kind).toBe("route_change");

    if (typeof teardown === "function") {
      teardown();
    }
    extension.report({ state });
    expect(stateEvents(captured.published)).toHaveLength(3);
  });

  it("validates configuration and isolates listener failures", () => {
    expect(() => createReactNavigationExtension({})).toThrow(/NavigationContainer ref/);
    expect(() => createExpoRouterNavigationExtension({ name: "bad\nname" })).toThrow(/printable/);
    const extension = createReactNavigationExtension({
      getState: () => nestedState(),
      subscribe: () => () => undefined,
    });
    const captured = createContext();
    const teardown = extension.start?.(captured.context);
    expect(stateEvents(captured.published)).toHaveLength(1);
    if (typeof teardown === "function") {
      teardown();
    }
    extension.stop?.();
  });
});
