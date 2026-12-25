import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePreferencesStore } from "@/app/preferences-store";
import { createDesktopQueryClient } from "@/app/query-client";
import type * as ConnectionIpcModule from "@/features/connection/connection-ipc";
import {
  resetConnectionStoreForTests,
  seedConnectionForTests,
} from "@/features/connection/connection-store";
import type { LiveDevice, ServerStatus } from "@/features/connection/connection-types";
import {
  resetActiveDeviceStoreForTests,
  useActiveDeviceStore,
} from "@/features/devices/active-device-store";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { NavigationPage } from "@/features/navigation/NavigationPage";
import type {
  NavigationHistoryEntry,
  NavigationIntegrationSummary,
  NavigationNodeRecord,
  NavigationStateRecord,
} from "@/features/navigation/navigation-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchLogSessions: vi.fn(),
  fetchNavigationIntegration: vi.fn(),
  fetchNavigationState: vi.fn(),
  fetchNavigationHistory: vi.fn(),
}));

vi.mock("@/features/connection/connection-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionIpcModule>();
  return {
    ...actual,
    isDesktopBackend: () => mocks.desktop,
  };
});

vi.mock("@/features/logs/logs-ipc", () => ({
  fetchLogSessions: mocks.fetchLogSessions,
}));

vi.mock("@/features/navigation/navigation-ipc", () => ({
  fetchNavigationIntegration: mocks.fetchNavigationIntegration,
  fetchNavigationState: mocks.fetchNavigationState,
  fetchNavigationHistory: mocks.fetchNavigationHistory,
}));

function makeStatus(overrides: Partial<ServerStatus> = {}): ServerStatus {
  return {
    state: "running",
    port: 9090,
    address: "ws://127.0.0.1:9090",
    protocolVersion: 1,
    serverVersion: "0.1.0",
    startedAtMs: Date.now() - 10_000,
    error: null,
    suggestedPort: null,
    pairing: { token: "rc_test_token", expiresAtMs: Date.now() + 1_800_000 },
    devices: [],
    connectedDevices: 0,
    totalEvents: 0,
    totalDropped: 0,
    handshakeAttempts: 0,
    handshakeFailures: 0,
    lastFailure: null,
    connecting: null,
    lastEventAtMs: null,
    storage: {
      ok: true,
      error: null,
      droppedWrites: 0,
      writeBatches: 1,
      logEventsWritten: 3,
      networkRequestsWritten: 0,
    },
    ...overrides,
  };
}

function makeDevice(overrides: Partial<LiveDevice> = {}): LiveDevice {
  return {
    sessionId: "sess_live",
    identityKey: "device-1",
    localAlias: null,
    name: "Pixel 8",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    platform: "android",
    deviceName: "Pixel 8",
    deviceId: "device-1",
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    osVersion: "15",
    runtimeVersion: "0.81.0",
    capabilities: ["logs", "network", "state", "storage", "queries", "navigation"],
    status: "connected",
    connectedAtMs: Date.now() - 5000,
    disconnectedAtMs: null,
    lastActivityAtMs: Date.now() - 1000,
    eventsReceived: 4,
    droppedReported: 0,
    ...overrides,
  };
}

function makeSession(overrides: Partial<LogSessionSummary> = {}): LogSessionSummary {
  return {
    sessionId: "sess_live",
    identityKey: "device-1",
    deviceAlias: null,
    appName: "ReactoCrown Playground",
    appVersion: "0.1.0",
    deviceName: "Pixel 8",
    platform: "android",
    osVersion: "15",
    clientName: "@reactocrown/react-native",
    clientVersion: "0.1.0",
    capabilities: ["logs", "network", "state", "storage", "queries", "navigation"],
    startedAtMs: 1_766_500_000_000,
    endedAtMs: null,
    logCount: 2,
    networkCount: 0,
    droppedReported: 0,
    lastLogAtMs: 1_766_500_050_000,
    lastNetworkAtMs: null,
    ...overrides,
  };
}

function makeIntegration(
  overrides: Partial<NavigationIntegrationSummary> = {},
): NavigationIntegrationSummary {
  return {
    sessionId: "sess_live",
    provider: "expo-router",
    hierarchy: true,
    stack: true,
    tabs: true,
    params: true,
    capturedNodes: 8,
    capturedHistory: 3,
    updatedAtMs: 1_766_500_050_000,
    ...overrides,
  };
}

function makeNode(
  overrides: Partial<NavigationNodeRecord> & Pick<NavigationNodeRecord, "nodeId" | "name">,
): NavigationNodeRecord {
  return {
    sessionId: "sess_live",
    kind: "screen",
    depth: 0,
    active: false,
    params: null,
    paramsTruncated: false,
    ...overrides,
  };
}

function makeNodes(): NavigationNodeRecord[] {
  return [
    makeNode({
      nodeId: "n_root",
      kind: "navigator",
      navigatorType: "stack",
      name: "Root",
      depth: 0,
      active: true,
    }),
    makeNode({
      nodeId: "n_tabs_layout",
      parentId: "n_root",
      name: "(tabs)",
      path: "/",
      depth: 1,
      active: true,
      stackIndex: 0,
    }),
    makeNode({
      nodeId: "n_tabs",
      parentId: "n_tabs_layout",
      kind: "navigator",
      navigatorType: "tabs",
      name: "Tabs",
      depth: 2,
      active: true,
    }),
    makeNode({
      nodeId: "n_home",
      parentId: "n_tabs",
      name: "index",
      path: "/",
      depth: 3,
      active: false,
      tabIndex: 0,
    }),
    makeNode({
      nodeId: "n_tasks",
      parentId: "n_tabs",
      name: "tasks",
      path: "/tasks",
      depth: 3,
      active: true,
      tabIndex: 1,
    }),
    makeNode({
      nodeId: "n_stack",
      parentId: "n_tasks",
      kind: "navigator",
      navigatorType: "stack",
      name: "Stack",
      depth: 4,
      active: true,
    }),
    makeNode({
      nodeId: "n_task_list",
      parentId: "n_stack",
      name: "index",
      path: "/tasks",
      depth: 5,
      active: false,
      stackIndex: 0,
    }),
    makeNode({
      nodeId: "n_task_detail",
      parentId: "n_stack",
      name: "task/[id]",
      path: "/tasks/42",
      depth: 5,
      active: true,
      stackIndex: 1,
      params: {
        id: "42",
        token: "[redacted]",
        filter: "open",
      },
    }),
  ];
}

function makeState(overrides: Partial<NavigationStateRecord> = {}): NavigationStateRecord {
  return {
    sessionId: "sess_live",
    stateRevision: 3,
    currentRouteId: "n_task_detail",
    previousRouteId: "n_task_list",
    routesTruncated: false,
    capturedAtMs: 1_766_500_050_000,
    updatedAtMs: 1_766_500_050_100,
    nodes: makeNodes(),
    ...overrides,
  };
}

function makeHistoryEntry(overrides: Partial<NavigationHistoryEntry> = {}): NavigationHistoryEntry {
  return {
    sessionId: "sess_live",
    eventId: "nav_action_1",
    kind: "route_change",
    fromLabel: "index",
    fromPath: "/tasks",
    toLabel: "task/[id]",
    toPath: "/tasks/42",
    toRouteId: "n_task_detail",
    stackDepth: 2,
    timestampMs: 1_766_500_050_000,
    receivedAtMs: 1_766_500_050_010,
    ...overrides,
  };
}

function makeHistory(count = 2): NavigationHistoryEntry[] {
  const entries: NavigationHistoryEntry[] = [
    makeHistoryEntry(),
    makeHistoryEntry({
      eventId: "nav_action_2",
      kind: "route_change",
      fromLabel: "index",
      fromPath: "/",
      toLabel: "tasks",
      toPath: "/tasks",
      toRouteId: "n_tasks",
      stackDepth: 1,
      timestampMs: 1_766_500_040_000,
      receivedAtMs: 1_766_500_040_010,
    }),
    makeHistoryEntry({
      eventId: "nav_action_3",
      kind: "initial",
      fromLabel: undefined,
      fromPath: undefined,
      toLabel: "index",
      toPath: "/",
      toRouteId: "n_home",
      stackDepth: 1,
      timestampMs: 1_766_500_030_000,
      receivedAtMs: 1_766_500_030_010,
    }),
  ];
  return entries.slice(0, count);
}

function renderNavigationPage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationPage />
    </QueryClientProvider>,
  );
}

function seedLiveDesktop(
  options: {
    capabilities?: LiveDevice["capabilities"];
    integration?: NavigationIntegrationSummary | null;
    state?: NavigationStateRecord | null;
    history?: NavigationHistoryEntry[];
  } = {},
) {
  const capabilities = options.capabilities ?? [
    "logs",
    "network",
    "state",
    "storage",
    "queries",
    "navigation",
  ];
  const device = makeDevice({ capabilities });
  seedConnectionForTests({
    mode: "desktop",
    status: makeStatus({ devices: [device], connectedDevices: 1, totalEvents: 4 }),
  });
  mocks.fetchLogSessions.mockResolvedValue([makeSession({ capabilities })]);
  mocks.fetchNavigationIntegration.mockResolvedValue(
    options.integration === undefined ? makeIntegration() : options.integration,
  );
  mocks.fetchNavigationState.mockResolvedValue(
    options.state === undefined ? makeState() : options.state,
  );
  mocks.fetchNavigationHistory.mockResolvedValue(options.history ?? makeHistory());
  return { device };
}

beforeEach(() => {
  mocks.desktop = true;
  mocks.fetchLogSessions.mockReset();
  mocks.fetchNavigationIntegration.mockReset();
  mocks.fetchNavigationState.mockReset();
  mocks.fetchNavigationHistory.mockReset();
  resetConnectionStoreForTests();
  resetActiveDeviceStoreForTests();
  seedHydratedPreferences();
});

describe("NavigationPage", () => {
  it("renders the fictional demo fixture read-only with hierarchy, params and navigation-only history", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderNavigationPage();

    expect(await screen.findByText("Demo fixture")).toBeInTheDocument();
    expect(screen.getByText(/fictional Expo Router hierarchy · read-only/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh navigation inspector" })).toBeDisabled();
    expect(mocks.fetchNavigationIntegration).not.toHaveBeenCalled();
    expect(mocks.fetchNavigationState).not.toHaveBeenCalled();
    expect(mocks.fetchNavigationHistory).not.toHaveBeenCalled();

    const tree = await screen.findByTestId("navigation-tree");
    expect(within(tree).getByText("Current")).toBeInTheDocument();
    expect(within(tree).getByText("Previous")).toBeInTheDocument();
    expect(
      within(tree).getByRole("button", { name: /Inspect route task\/\[id\]/ }),
    ).toHaveAttribute("aria-pressed", "false");

    // Selecting the dynamic route exposes its redacted params and read-only state.
    await user.click(within(tree).getByRole("button", { name: /Inspect route task\/\[id\]/ }));
    expect(await screen.findByText("Demo · read-only")).toBeInTheDocument();
    expect((await screen.findAllByText("demo_task_detail")).length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/Fictional demo task detail/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/demo-secret|raw-token|synthetic@example/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /Sensitive parameter keys and configured secrets are shown because Show sensitive values is on/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Navigation history for this route")).toBeInTheDocument();
    // No remote navigation controls are offered.
    expect(
      screen.queryByRole("button", { name: /Navigate|Go back|Reset route/i }),
    ).not.toBeInTheDocument();

    // Navigator node explains that it carries no params.
    await user.click(within(tree).getByRole("button", { name: /Inspect route Tabs/ }));
    expect(await screen.findByText("Navigator node")).toBeInTheDocument();
    expect(
      screen.getByText(/Navigator containers describe nesting \(stack, tabs or root\)/),
    ).toBeInTheDocument();

    // Collapsing the root hides descendants.
    await user.click(within(tree).getByRole("button", { name: "Collapse Root" }));
    expect(
      within(tree).queryByRole("button", { name: /Inspect route task\/\[id\]/ }),
    ).not.toBeInTheDocument();
    await user.click(within(tree).getByRole("button", { name: "Expand Root" }));
    expect(
      within(tree).getByRole("button", { name: /Inspect route task\/\[id\]/ }),
    ).toBeInTheDocument();

    // Navigation-only history view; no timeline terminology or other features.
    await user.click(screen.getByRole("tab", { name: /Action history/ }));
    const historyList = await screen.findByTestId("navigation-history-list");
    expect(within(historyList).getAllByText("Route change")).toHaveLength(2);
    expect(within(historyList).getByText("Initial")).toBeInTheDocument();
    expect(
      screen.getByText(/Navigation-specific history only — not a cross-feature view/),
    ).toBeInTheDocument();
    await user.click(
      within(historyList).getAllByRole("button", { name: /Inspect route task\/\[id\]/ })[0]!,
    );
    expect(await screen.findByTestId("navigation-tree")).toBeInTheDocument();
    expect((await screen.findAllByText("Current")).length).toBeGreaterThan(0);
  });

  it("docks the navigation inspector to the bottom on both tabs without collapsing the tree", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderNavigationPage();

    await screen.findByTestId("navigation-tree");
    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(usePreferencesStore.getState().preferences.inspectorPosition).toBe("bottom");

    expect(screen.getByTestId("navigation-inspector").parentElement).toHaveClass("flex-col");
    expect(screen.getByTestId("navigation-tree")).toBeInTheDocument();
    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    fireEvent.keyDown(separator, { key: "ArrowUp" });
    expect(usePreferencesStore.getState().preferences.inspectorHeight).toBe(316);

    await user.click(screen.getByRole("tab", { name: /Action history/ }));
    expect(await screen.findByTestId("navigation-history-list")).toBeInTheDocument();
    expect(screen.getByTestId("navigation-inspector").parentElement).toHaveClass("flex-col");
  });

  it("shows live hierarchy, expand/collapse, search, lazy history and truncation states", async () => {
    seedLiveDesktop({
      state: makeState({ routesTruncated: true }),
    });
    // Provide >100 history rows to verify the lazy load-older control.
    const loaded = Array.from({ length: 100 }, (_, index) =>
      makeHistoryEntry({
        eventId: `nav_action_evt_${index}`,
        timestampMs: 1_766_500_050_000 - index * 1000,
        toRouteId: index === 0 ? "n_task_detail" : "n_tasks",
        toLabel: index === 0 ? "task/[id]" : "tasks",
      }),
    );
    mocks.fetchNavigationHistory.mockImplementation((_sessionId: string, limit = 100) =>
      Promise.resolve(
        limit >= 200
          ? [
              ...loaded,
              makeHistoryEntry({
                eventId: "nav_older_200",
                kind: "initial",
                fromLabel: undefined,
                fromPath: undefined,
                toLabel: "index",
                toPath: "/",
                toRouteId: "n_home",
                timestampMs: 1_766_000_000_000,
                receivedAtMs: 1_766_000_000_010,
              }),
            ]
          : loaded,
      ),
    );
    const user = userEvent.setup();
    renderNavigationPage();

    expect((await screen.findAllByText("Live")).length).toBeGreaterThan(0);
    expect(await screen.findByText(/provider:/)).toBeInTheDocument();
    expect(await screen.findByText(/Route hierarchy metadata is truncated/)).toBeInTheDocument();
    const tree = await screen.findByTestId("navigation-tree");
    expect(within(tree).getByText("Current")).toBeInTheDocument();
    expect(within(tree).getByText("Previous")).toBeInTheDocument();
    expect(within(tree).getAllByText("Params").length).toBeGreaterThan(0);

    // Collapse / expand using tree disclosure controls.
    await user.click(within(tree).getByRole("button", { name: "Collapse Tabs" }));
    expect(
      within(tree).queryByRole("button", { name: /Inspect route task\/\[id\]/ }),
    ).not.toBeInTheDocument();
    expect(within(tree).getByRole("button", { name: /Inspect route Tabs/ })).toBeInTheDocument();
    await user.click(within(tree).getByRole("button", { name: "Expand Tabs" }));
    expect(
      within(tree).getByRole("button", { name: /Inspect route task\/\[id\]/ }),
    ).toBeInTheDocument();

    // Search matches nodes and keeps ancestor path visible.
    await user.type(screen.getByLabelText("Search routes"), "task/[id]");
    await waitFor(
      () => {
        expect(
          within(tree).queryByRole("button", { name: /Inspect route index/ }),
        ).not.toBeInTheDocument();
        expect(
          within(tree).getByRole("button", { name: /Inspect route task\/\[id\]/ }),
        ).toBeInTheDocument();
        expect(
          within(tree).getByRole("button", { name: /Inspect route Tabs/ }),
        ).toBeInTheDocument();
      },
      { timeout: 1500 },
    );
    await user.clear(screen.getByLabelText("Search routes"));
    await waitFor(() => expect(screen.getByText(/8 \/ 8 nodes/)).toBeInTheDocument(), {
      timeout: 1500,
    });

    // Selecting a route shows metadata and params from the bounded snapshot.
    await user.click(within(tree).getByRole("button", { name: /Inspect route task\/\[id\]/ }));
    expect((await screen.findAllByText("task/[id]")).length).toBeGreaterThan(0);
    expect(screen.getByText("Stack index")).toBeInTheDocument();
    expect(screen.getAllByText(/\[redacted\]/).length).toBeGreaterThan(0);
    expect(screen.getByText("Snapshot captured")).toBeInTheDocument();

    // History lazy loading uses bounded pages; loading older increases the limit.
    await user.click(screen.getByRole("tab", { name: /Action history/ }));
    const historyList = await screen.findByTestId("navigation-history-list");
    expect(within(historyList).getAllByRole("listitem")).toHaveLength(100);
    await user.click(screen.getByRole("button", { name: "Load older history" }));
    await waitFor(() => {
      expect(mocks.fetchNavigationHistory).toHaveBeenCalledWith("sess_live", 200, 0);
    });
    await waitFor(() => {
      expect(
        within(screen.getByTestId("navigation-history-list")).getAllByRole("listitem"),
      ).toHaveLength(101);
    });
  });

  it("shows missing capability, waiting integration and error/retry states", async () => {
    seedLiveDesktop({ capabilities: ["logs", "network"] });
    const first = renderNavigationPage();
    expect(await screen.findByText("Navigation integration not enabled")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh navigation inspector" })).toBeDisabled();
    expect(mocks.fetchNavigationState).not.toHaveBeenCalled();
    first.unmount();

    resetConnectionStoreForTests();
    resetActiveDeviceStoreForTests();
    mocks.fetchLogSessions.mockReset();
    mocks.fetchNavigationIntegration.mockReset();
    mocks.fetchNavigationState.mockReset();
    mocks.fetchNavigationHistory.mockReset();

    seedLiveDesktop({ integration: null, state: null, history: [] });
    const second = renderNavigationPage();
    expect(await screen.findByText("Waiting for navigation integration")).toBeInTheDocument();
    second.unmount();

    resetConnectionStoreForTests();
    resetActiveDeviceStoreForTests();
    mocks.fetchLogSessions.mockReset();
    mocks.fetchNavigationIntegration.mockReset();
    mocks.fetchNavigationState.mockReset();
    mocks.fetchNavigationHistory.mockReset();

    seedLiveDesktop();
    mocks.fetchNavigationState.mockRejectedValue(new Error("sqlite navigation busy"));
    renderNavigationPage();
    expect(
      await screen.findByText("Navigation inspector metadata unavailable", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/sqlite navigation busy/)).toBeInTheDocument();
    mocks.fetchNavigationState.mockResolvedValue(makeState());
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("navigation-tree")).toBeInTheDocument();
  });

  it("renders historical sessions read-only with captured hierarchy and no live controls", async () => {
    const historical = makeSession({
      sessionId: "sess_hist",
      identityKey: "device-old",
      endedAtMs: 1_766_500_060_000,
      deviceName: "Old Pixel",
      capabilities: ["logs", "navigation"],
    });
    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({
        devices: [
          makeDevice({
            sessionId: "sess_hist",
            identityKey: "device-old",
            deviceId: "device-old",
            deviceName: "Old Pixel",
            name: "Old Pixel",
            capabilities: ["logs", "navigation"],
            status: "disconnected",
            disconnectedAtMs: 1_766_500_060_000,
          }),
        ],
        connectedDevices: 0,
      }),
    });
    useActiveDeviceStore.setState({
      selection: { identityKey: "device-old", sessionId: "sess_hist" },
    });
    mocks.fetchLogSessions.mockResolvedValue([historical]);
    mocks.fetchNavigationIntegration.mockResolvedValue(makeIntegration({ sessionId: "sess_hist" }));
    mocks.fetchNavigationState.mockResolvedValue(
      makeState({
        sessionId: "sess_hist",
        nodes: makeNodes().map((node) => ({ ...node, sessionId: "sess_hist" })),
      }),
    );
    mocks.fetchNavigationHistory.mockResolvedValue(
      makeHistory().map((entry) => ({ ...entry, sessionId: "sess_hist" })),
    );

    const user = userEvent.setup();
    renderNavigationPage();
    expect(await screen.findByText("History")).toBeInTheDocument();
    expect(await screen.findByText(/historical captured navigation metadata/)).toBeInTheDocument();
    expect(await screen.findByText("Historical session (read-only)")).toBeInTheDocument();
    expect(screen.getByText(/Navigation inspection is read-only/)).toBeInTheDocument();
    const tree = await screen.findByTestId("navigation-tree");
    await user.click(within(tree).getByRole("button", { name: /Inspect route tasks/ }));
    expect(await screen.findByText("History · read-only")).toBeInTheDocument();
    expect(screen.getByText("Stack index")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Navigate|Go back/i })).not.toBeInTheDocument();
  });
});
