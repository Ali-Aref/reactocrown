import type {
  NavigationHistoryEntry,
  NavigationInspectorSnapshot,
  NavigationNodeRecord,
} from "@/features/navigation/navigation-types";

const DEMO_TIME = Date.parse("2026-12-24T12:20:00.000Z");

function node(
  overrides: Partial<NavigationNodeRecord> & Pick<NavigationNodeRecord, "nodeId" | "name">,
): NavigationNodeRecord {
  return {
    sessionId: "demo-fixture",
    kind: "screen",
    depth: 0,
    active: false,
    params: null,
    paramsTruncated: false,
    ...overrides,
  };
}

const DEMO_NODES: NavigationNodeRecord[] = [
  node({
    nodeId: "demo_root",
    kind: "navigator",
    navigatorType: "stack",
    name: "Root",
    depth: 0,
    active: true,
  }),
  node({
    nodeId: "demo_tabs_layout",
    parentId: "demo_root",
    name: "(tabs)",
    path: "/",
    depth: 1,
    active: true,
    stackIndex: 0,
  }),
  node({
    nodeId: "demo_tabs",
    parentId: "demo_tabs_layout",
    kind: "navigator",
    navigatorType: "tabs",
    name: "Tabs",
    depth: 2,
    active: true,
  }),
  node({
    nodeId: "demo_home_tab",
    parentId: "demo_tabs",
    name: "index",
    path: "/",
    depth: 3,
    active: false,
    tabIndex: 0,
  }),
  node({
    nodeId: "demo_tasks_tab",
    parentId: "demo_tabs",
    name: "tasks",
    path: "/tasks",
    depth: 3,
    active: true,
    tabIndex: 1,
  }),
  node({
    nodeId: "demo_tasks_stack",
    parentId: "demo_tasks_tab",
    kind: "navigator",
    navigatorType: "stack",
    name: "Stack",
    depth: 4,
    active: true,
  }),
  node({
    nodeId: "demo_task_list",
    parentId: "demo_tasks_stack",
    name: "index",
    path: "/tasks",
    depth: 5,
    active: false,
    stackIndex: 0,
  }),
  node({
    nodeId: "demo_task_detail",
    parentId: "demo_tasks_stack",
    name: "task/[id]",
    path: "/tasks/demo-42",
    depth: 5,
    active: true,
    stackIndex: 1,
    params: {
      id: "demo-42",
      filter: "open",
      token: "demo-route-token-1a2b",
      customerEmail: "demo.customer@example.test",
      note: "Fictional demo task detail",
    },
  }),
];

const DEMO_HISTORY: NavigationHistoryEntry[] = [
  {
    sessionId: "demo-fixture",
    eventId: "demo_nav_action_3",
    kind: "route_change",
    fromLabel: "index",
    fromPath: "/tasks",
    toLabel: "task/[id]",
    toPath: "/tasks/demo-42",
    toRouteId: "demo_task_detail",
    stackDepth: 2,
    timestampMs: DEMO_TIME,
    receivedAtMs: DEMO_TIME + 2,
  },
  {
    sessionId: "demo-fixture",
    eventId: "demo_nav_action_2",
    kind: "route_change",
    fromLabel: "index",
    fromPath: "/",
    toLabel: "tasks",
    toPath: "/tasks",
    toRouteId: "demo_tasks_tab",
    stackDepth: 1,
    timestampMs: DEMO_TIME - 4_000,
    receivedAtMs: DEMO_TIME - 3_998,
  },
  {
    sessionId: "demo-fixture",
    eventId: "demo_nav_action_1",
    kind: "initial",
    toLabel: "index",
    toPath: "/",
    toRouteId: "demo_home_tab",
    stackDepth: 1,
    timestampMs: DEMO_TIME - 8_000,
    receivedAtMs: DEMO_TIME - 7_998,
  },
];

/** Fictional, clearly isolated demo data for the Navigation inspector. */
export const DEMO_NAVIGATION_SNAPSHOT: NavigationInspectorSnapshot = {
  integration: {
    sessionId: "demo-fixture",
    provider: "expo-router",
    hierarchy: true,
    stack: true,
    tabs: true,
    params: true,
    capturedNodes: DEMO_NODES.length,
    capturedHistory: DEMO_HISTORY.length,
    updatedAtMs: DEMO_TIME + 100,
  },
  state: {
    sessionId: "demo-fixture",
    stateRevision: 4,
    currentRouteId: "demo_task_detail",
    previousRouteId: "demo_task_list",
    routesTruncated: false,
    capturedAtMs: DEMO_TIME,
    updatedAtMs: DEMO_TIME + 100,
    nodes: DEMO_NODES,
  },
  history: DEMO_HISTORY,
};
