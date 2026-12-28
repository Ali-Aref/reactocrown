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
import { QueriesPage } from "@/features/queries/QueriesPage";
import type {
  MutationDetailRecord,
  MutationSummary,
  QueryDetailRecord,
  QueryIntegrationSummary,
  QuerySummary,
} from "@/features/queries/query-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchLogSessions: vi.fn(),
  fetchQueryIntegration: vi.fn(),
  fetchQueries: vi.fn(),
  fetchMutations: vi.fn(),
  fetchStoredQueryDetail: vi.fn(),
  fetchStoredMutationDetail: vi.fn(),
  fetchLiveQueryDetail: vi.fn(),
  fetchLiveMutationDetail: vi.fn(),
  requestQueryResync: vi.fn(),
  performQueryAction: vi.fn(),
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

vi.mock("@/features/queries/query-ipc", () => ({
  fetchQueryIntegration: mocks.fetchQueryIntegration,
  fetchQueries: mocks.fetchQueries,
  fetchMutations: mocks.fetchMutations,
  fetchStoredQueryDetail: mocks.fetchStoredQueryDetail,
  fetchStoredMutationDetail: mocks.fetchStoredMutationDetail,
  fetchLiveQueryDetail: mocks.fetchLiveQueryDetail,
  fetchLiveMutationDetail: mocks.fetchLiveMutationDetail,
  requestQueryResync: mocks.requestQueryResync,
  performQueryAction: mocks.performQueryAction,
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
    capabilities: ["logs", "network", "state", "storage", "queries"],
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
    capabilities: ["logs", "network", "state", "storage", "queries"],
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
  overrides: Partial<QueryIntegrationSummary> = {},
): QueryIntegrationSummary {
  return {
    sessionId: "sess_live",
    actions: ["refetch", "invalidate", "reset", "remove"],
    queriesTruncated: false,
    mutationsTruncated: false,
    capturedQueries: 3,
    capturedMutations: 2,
    updatedAtMs: 1_766_500_050_000,
    ...overrides,
  };
}

function makeQuery(overrides: Partial<QuerySummary> = {}): QuerySummary {
  return {
    sessionId: "sess_live",
    queryId: "q_tasks",
    queryKey: ["tasks", { status: "open" }],
    status: "success",
    fetchStatus: "idle",
    stale: false,
    invalidated: false,
    active: true,
    observerCount: 2,
    dataUpdatedAt: 1_766_500_050_000,
    errorUpdatedAt: 0,
    fetchFailureCount: 0,
    hasData: true,
    hasError: false,
    updatedAtMs: 1_766_500_050_000,
    hasDetail: true,
    detailCapturedAtMs: 1_766_500_050_100,
    ...overrides,
  };
}

function makeQueries(): QuerySummary[] {
  return [
    makeQuery(),
    makeQuery({
      queryId: "q_profile",
      queryKey: ["profile", { token: "demo-query-token-4c1d" }],
      stale: true,
      invalidated: true,
      active: true,
      observerCount: 1,
      dataUpdatedAt: 1_766_500_000_000,
    }),
    makeQuery({
      queryId: "q_slow",
      queryKey: ["tasks", "slow"],
      status: "pending",
      fetchStatus: "fetching",
      stale: true,
      active: true,
      observerCount: 1,
      dataUpdatedAt: 0,
      hasData: false,
    }),
    makeQuery({
      queryId: "q_error",
      queryKey: ["tasks", "failed"],
      status: "error",
      fetchStatus: "idle",
      active: false,
      observerCount: 0,
      stale: true,
      dataUpdatedAt: 0,
      errorUpdatedAt: 1_766_500_010_000,
      fetchFailureCount: 2,
      hasData: false,
      hasError: true,
    }),
  ];
}

function makeMutation(overrides: Partial<MutationSummary> = {}): MutationSummary {
  return {
    sessionId: "sess_live",
    mutationId: "m_create",
    mutationKey: ["createTask"],
    status: "success",
    paused: false,
    submittedAt: 1_766_500_050_000,
    failureCount: 0,
    hasVariables: true,
    hasData: true,
    hasError: false,
    updatedAtMs: 1_766_500_050_000,
    hasDetail: true,
    detailCapturedAtMs: 1_766_500_050_200,
    ...overrides,
  };
}

function makeMutations(): MutationSummary[] {
  return [
    makeMutation(),
    makeMutation({
      mutationId: "m_pending",
      mutationKey: ["updateTask"],
      status: "pending",
      paused: true,
      submittedAt: 1_766_500_045_000,
      hasData: false,
      hasVariables: true,
    }),
  ];
}

function makeQueryDetail(overrides: Partial<QueryDetailRecord> = {}): QueryDetailRecord {
  return {
    sessionId: "sess_live",
    queryId: "q_tasks",
    queryKey: ["tasks", { status: "open" }],
    status: "success",
    fetchStatus: "idle",
    stale: false,
    invalidated: false,
    active: true,
    observerCount: 2,
    dataUpdatedAt: 1_766_500_050_000,
    errorUpdatedAt: 0,
    fetchFailureCount: 0,
    hasData: true,
    hasError: false,
    data: {
      tasks: [{ id: "demo-1", title: "Synthetic task" }],
      password: "demo-password-2026",
      total: 1,
    },
    dataTruncated: false,
    dataBytes: 128,
    error: null,
    errorTruncated: false,
    config: {
      staleTimeMs: 60_000,
      gcTimeMs: 300_000,
      retry: 3,
      refetchOnWindowFocus: true,
      networkMode: "online",
    },
    capturedAtMs: 1_766_500_050_150,
    updatedAtMs: 1_766_500_050_150,
    ...overrides,
  };
}

function makeMutationDetail(overrides: Partial<MutationDetailRecord> = {}): MutationDetailRecord {
  return {
    sessionId: "sess_live",
    mutationId: "m_create",
    mutationKey: ["createTask"],
    status: "success",
    paused: false,
    submittedAt: 1_766_500_050_000,
    failureCount: 0,
    hasVariables: true,
    hasData: true,
    hasError: false,
    variables: { title: "Synthetic created task", password: "demo-password-2026" },
    variablesTruncated: false,
    variablesBytes: 52,
    data: { id: "demo-2", title: "Synthetic created task" },
    dataTruncated: false,
    dataBytes: 58,
    error: null,
    errorTruncated: false,
    capturedAtMs: 1_766_500_050_200,
    updatedAtMs: 1_766_500_050_200,
    ...overrides,
  };
}

function renderQueriesPage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <QueriesPage />
    </QueryClientProvider>,
  );
}

function seedLiveDesktop(
  options: {
    capabilities?: LiveDevice["capabilities"];
    integration?: QueryIntegrationSummary | null;
    queries?: QuerySummary[];
    mutations?: MutationSummary[];
  } = {},
) {
  const capabilities = options.capabilities ?? ["logs", "network", "state", "storage", "queries"];
  const device = makeDevice({ capabilities });
  seedConnectionForTests({
    mode: "desktop",
    status: makeStatus({ devices: [device], connectedDevices: 1, totalEvents: 4 }),
  });
  const integration = options.integration === undefined ? makeIntegration() : options.integration;
  const queries = options.queries ?? makeQueries();
  const mutations = options.mutations ?? makeMutations();
  mocks.fetchLogSessions.mockResolvedValue([makeSession({ capabilities })]);
  mocks.fetchQueryIntegration.mockResolvedValue(integration);
  mocks.fetchQueries.mockResolvedValue(queries);
  mocks.fetchMutations.mockResolvedValue(mutations);
  mocks.fetchStoredQueryDetail.mockResolvedValue(null);
  mocks.fetchStoredMutationDetail.mockResolvedValue(null);
  mocks.fetchLiveQueryDetail.mockResolvedValue(makeQueryDetail());
  mocks.fetchLiveMutationDetail.mockResolvedValue(makeMutationDetail());
  mocks.requestQueryResync.mockResolvedValue(undefined);
  mocks.performQueryAction.mockResolvedValue({
    queryId: "q_tasks",
    action: "invalidate",
    changed: true,
  });
  return { device, integration, queries, mutations };
}

beforeEach(() => {
  mocks.desktop = true;
  mocks.fetchLogSessions.mockReset();
  mocks.fetchQueryIntegration.mockReset();
  mocks.fetchQueries.mockReset();
  mocks.fetchMutations.mockReset();
  mocks.fetchStoredQueryDetail.mockReset();
  mocks.fetchStoredMutationDetail.mockReset();
  mocks.fetchLiveQueryDetail.mockReset();
  mocks.fetchLiveMutationDetail.mockReset();
  mocks.requestQueryResync.mockReset();
  mocks.performQueryAction.mockReset();
  resetConnectionStoreForTests();
  resetActiveDeviceStoreForTests();
  seedHydratedPreferences();
});

describe("QueriesPage", () => {
  it("renders the fictional demo fixture read-only with distinct query states and lazy details", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderQueriesPage();

    expect(await screen.findByText("Demo fixture")).toBeInTheDocument();
    expect(screen.getByText(/fictional TanStack Query cache · read-only/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh query inspector" })).toBeDisabled();
    expect(mocks.fetchQueries).not.toHaveBeenCalled();
    expect(mocks.fetchQueryIntegration).not.toHaveBeenCalled();

    const table = await screen.findByTestId("queries-table");
    expect(within(table).getByText("Fresh")).toBeInTheDocument();
    expect(within(table).getByText("Stale")).toBeInTheDocument();
    expect(within(table).getByText("Fetching")).toBeInTheDocument();
    expect(within(table).getByText("Error")).toBeInTheDocument();
    expect(within(table).getByText("Inactive")).toBeInTheDocument();
    expect(within(table).queryByText(/demo-secret|raw-token/)).not.toBeInTheDocument();

    await user.click(
      within(table).getByRole("button", {
        name: /Inspect query \["demo","tasks",\{"status":"open"\}\]/,
      }),
    );
    expect(await screen.findByRole("tab", { name: "Cached data" })).toBeInTheDocument();
    expect(screen.getByText(/Demo fixture is fictional and read-only/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refetch" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove from cache" })).toBeDisabled();
    expect(screen.getByRole("tab", { name: "Cached data" })).toBeInTheDocument();
    expect(await screen.findByText(/Synthetic onboarding checklist/)).toBeInTheDocument();
    expect(screen.queryByText(/synthetic-secret-value/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Configuration" }));
    expect(screen.getByText("staleTime")).toBeInTheDocument();
    expect(screen.getByText("60,000 ms")).toBeInTheDocument();

    // Mutations are separate and read-only.
    await user.click(screen.getByRole("tab", { name: /Mutations/ }));
    const mutationsTable = await screen.findByTestId("mutations-table");
    expect(within(mutationsTable).getByText(/createTask/)).toBeInTheDocument();
    await user.click(
      within(mutationsTable).getByRole("button", {
        name: /Inspect mutation \["demo","createTask"\]/,
      }),
    );
    expect(await screen.findByText(/Mutations are read-only/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Variables" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Data" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Error" })).toBeInTheDocument();
    expect(await screen.findByText(/Synthetic created task/)).toBeInTheDocument();
  });

  it("docks the query inspector to the bottom on both tabs without collapsing the table", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderQueriesPage();

    await screen.findByTestId("queries-table");
    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(usePreferencesStore.getState().preferences.inspectorPosition).toBe("bottom");

    expect(screen.getByTestId("query-inspector").parentElement).toHaveClass("flex-col");
    expect(screen.getByTestId("queries-table")).toBeInTheDocument();
    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    fireEvent.keyDown(separator, { key: "ArrowUp" });
    expect(usePreferencesStore.getState().preferences.inspectorHeight).toBe(316);

    await user.click(screen.getByRole("tab", { name: /Mutations/ }));
    expect(await screen.findByTestId("mutations-table")).toBeInTheDocument();
    expect(screen.getByTestId("query-inspector").parentElement).toHaveClass("flex-col");
  });

  it("lists live queries with filters, fetches detail lazily and shows disabled actions honestly", async () => {
    seedLiveDesktop({ integration: makeIntegration({ actions: [] }) });
    const user = userEvent.setup();
    renderQueriesPage();

    expect((await screen.findAllByText("Live")).length).toBeGreaterThan(0);
    const table = await screen.findByTestId("queries-table");
    expect(
      within(table).getByRole("button", { name: /Inspect query \["tasks",\{"status":"open"\}\]/ }),
    ).toBeInTheDocument();
    expect(within(table).getAllByText("fetching").length).toBeGreaterThan(0);
    expect(mocks.fetchLiveQueryDetail).not.toHaveBeenCalled();

    // Search and state filters narrow the bounded metadata list.
    await user.type(screen.getByLabelText("Search queries"), "profile");
    await waitFor(
      () => {
        expect(
          within(table).queryByRole("button", {
            name: /Inspect query \["tasks",\{"status":"open"\}\]/,
          }),
        ).not.toBeInTheDocument();
      },
      { timeout: 1500 },
    );
    expect(
      within(table).getByRole("button", { name: /Inspect query \["profile"/ }),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search queries"));
    await waitFor(
      () => {
        expect(
          within(table).getByRole("button", {
            name: /Inspect query \["tasks",\{"status":"open"\}\]/,
          }),
        ).toBeInTheDocument();
      },
      { timeout: 1500 },
    );
    await user.click(screen.getByRole("combobox", { name: "Filter query state" }));
    await user.click(await screen.findByRole("option", { name: "Error" }));
    await waitFor(() => {
      expect(
        within(table).getByRole("button", { name: /Inspect query \["tasks","failed"\]/ }),
      ).toBeInTheDocument();
      expect(
        within(table).queryByRole("button", { name: /Inspect query \["profile"/ }),
      ).not.toBeInTheDocument();
    });
    // Detail fetch is lazy and read-only action reason is visible.
    await user.click(screen.getByRole("combobox", { name: "Filter query state" }));
    await user.click(await screen.findByRole("option", { name: "All states" }));
    await waitFor(() =>
      expect(
        within(table).getByRole("button", { name: /Inspect query \["profile"/ }),
      ).toBeInTheDocument(),
    );
    await user.click(
      within(table).getByRole("button", { name: /Inspect query \["tasks",\{"status":"open"\}\]/ }),
    );
    await waitFor(() => {
      expect(mocks.fetchLiveQueryDetail).toHaveBeenCalledWith("sess_live", "q_tasks");
    });
    expect(await screen.findByRole("tab", { name: "Cached data" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refetch" })).toBeDisabled();
    expect(
      screen.getByText("No cache actions are enabled by the connected application."),
    ).toBeInTheDocument();
    expect(
      screen.getAllByTitle("This cache action is not enabled by the connected application.").length,
    ).toBeGreaterThan(0);
  });

  it("confirms destructive actions and applies allowed cache actions with visible results", async () => {
    seedLiveDesktop();
    mocks.performQueryAction.mockImplementation(({ action }: { action: string }) =>
      Promise.resolve({ queryId: "q_tasks", action, changed: true }),
    );
    const user = userEvent.setup();
    renderQueriesPage();

    const table = await screen.findByTestId("queries-table");
    await user.click(
      within(table).getByRole("button", { name: /Inspect query \["tasks",\{"status":"open"\}\]/ }),
    );
    await waitFor(() => {
      expect(mocks.fetchLiveQueryDetail).toHaveBeenCalledWith("sess_live", "q_tasks");
    });
    expect(await screen.findByRole("button", { name: "Refetch" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Invalidate" }));
    await waitFor(() => {
      expect(mocks.performQueryAction).toHaveBeenCalledWith({
        sessionId: "sess_live",
        queryId: "q_tasks",
        action: "invalidate",
      });
    });

    // Reset requires confirmation; cancel leaves cache untouched.
    mocks.performQueryAction.mockClear();
    await user.click(screen.getByRole("button", { name: "Reset" }));
    let dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
    expect(within(dialog).getByText("Reset selected query?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.performQueryAction).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Reset" }));
    dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
    await user.click(within(dialog).getByRole("button", { name: "Reset query" }));
    await waitFor(() => {
      expect(mocks.performQueryAction).toHaveBeenCalledWith({
        sessionId: "sess_live",
        queryId: "q_tasks",
        action: "reset",
      });
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Remove from cache" })).toBeEnabled(),
    );

    // Remove requires confirmation and clears selection when the query disappears.
    mocks.performQueryAction.mockClear();
    mocks.fetchQueries.mockResolvedValue(
      makeQueries().filter((query) => query.queryId !== "q_tasks"),
    );
    await user.click(screen.getByRole("button", { name: "Remove from cache" }));
    dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
    expect(within(dialog).getByText("Remove query from cache?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Remove query" }));
    await waitFor(() => {
      expect(mocks.performQueryAction).toHaveBeenCalledWith({
        sessionId: "sess_live",
        queryId: "q_tasks",
        action: "remove",
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole("tab", { name: "Cached data" })).not.toBeInTheDocument();
    });

    // Rejected actions stay visible and never retry automatically.
    mocks.fetchQueries.mockResolvedValue(makeQueries());
    mocks.performQueryAction.mockRejectedValue(new Error("refetch timed out"));
    await user.click(screen.getByRole("button", { name: "Refresh query inspector" }));
    await waitFor(() => expect(mocks.requestQueryResync).toHaveBeenCalledWith("sess_live"));
    const refreshedTable = await screen.findByTestId("queries-table");
    await user.click(
      within(refreshedTable).getByRole("button", {
        name: /Inspect query \["tasks",\{"status":"open"\}\]/,
      }),
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Refetch" })).toBeEnabled());
    const actionCallsBefore = mocks.performQueryAction.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Refetch" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("refetch timed out");
    });
    expect(mocks.performQueryAction).toHaveBeenCalledTimes(actionCallsBefore + 1);
  });

  it("shows missing capability, integration, storage error and retry states", async () => {
    // Missing capability.
    seedLiveDesktop({ capabilities: ["logs", "network"] });
    const first = renderQueriesPage();
    expect(await screen.findByText("TanStack Query integration not enabled")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh query inspector" })).toBeDisabled();
    first.unmount();

    resetConnectionStoreForTests();
    resetActiveDeviceStoreForTests();
    mocks.fetchLogSessions.mockReset();
    mocks.fetchQueryIntegration.mockReset();
    mocks.fetchQueries.mockReset();
    mocks.fetchMutations.mockReset();

    // Integration metadata failure with retry.
    seedLiveDesktop();
    mocks.fetchQueries.mockRejectedValue(new Error("sqlite busy"));
    renderQueriesPage();
    expect(
      await screen.findByText("Query inspector metadata unavailable", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/sqlite busy/)).toBeInTheDocument();
    mocks.fetchQueries.mockResolvedValue(makeQueries());
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("queries-table")).toBeInTheDocument();
  });

  it("shows waiting integration state when queries capability has no metadata yet", async () => {
    seedLiveDesktop({
      integration: null,
      queries: [],
      mutations: [],
    });
    renderQueriesPage();
    expect(await screen.findByText("Waiting for QueryClient integration")).toBeInTheDocument();
    expect(mocks.fetchLiveQueryDetail).not.toHaveBeenCalled();
  });

  it("renders historical sessions read-only with explicit not-captured detail states", async () => {
    const historical = makeSession({
      sessionId: "sess_hist",
      identityKey: "device-old",
      endedAtMs: 1_766_500_060_000,
      deviceName: "Old Pixel",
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
            capabilities: ["logs", "queries"],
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
    mocks.fetchQueryIntegration.mockResolvedValue(
      makeIntegration({ sessionId: "sess_hist", actions: [] }),
    );
    mocks.fetchQueries.mockResolvedValue(
      makeQueries().map((query) => ({ ...query, sessionId: "sess_hist" })),
    );
    mocks.fetchMutations.mockResolvedValue(
      makeMutations().map((mutation) => ({ ...mutation, sessionId: "sess_hist" })),
    );
    mocks.fetchStoredQueryDetail.mockResolvedValue(null);
    mocks.fetchStoredMutationDetail.mockResolvedValue(null);

    const user = userEvent.setup();
    renderQueriesPage();
    expect(await screen.findByText("History")).toBeInTheDocument();
    const table = await screen.findByTestId("queries-table");
    await user.click(
      within(table).getByRole("button", { name: /Inspect query \["tasks",\{"status":"open"\}\]/ }),
    );
    await waitFor(() => {
      expect(mocks.fetchStoredQueryDetail).toHaveBeenCalledWith("sess_hist", "q_tasks");
    });
    expect(await screen.findByText("Query detail not captured")).toBeInTheDocument();
    expect(screen.getByText(/Historical sessions are read-only/)).toBeInTheDocument();
    expect(mocks.fetchLiveQueryDetail).not.toHaveBeenCalled();

    await user.click(screen.getByRole("tab", { name: /Mutations/ }));
    const mutationsTable = await screen.findByTestId("mutations-table");
    await user.click(
      within(mutationsTable).getByRole("button", { name: /Inspect mutation \["createTask"\]/ }),
    );
    await waitFor(() => {
      expect(mocks.fetchStoredMutationDetail).toHaveBeenCalledWith("sess_hist", "m_create");
    });
    expect(await screen.findByText("Mutation detail not captured")).toBeInTheDocument();
    expect(mocks.fetchLiveMutationDetail).not.toHaveBeenCalled();
  });

  it("surfaces tracking truncation and empty search results with clear filters", async () => {
    seedLiveDesktop({
      integration: makeIntegration({ queriesTruncated: true }),
    });
    const user = userEvent.setup();
    renderQueriesPage();
    expect(await screen.findByText(/Query metadata tracking is truncated/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Search queries"), "zzz-no-such-query");
    expect(
      await screen.findByText("No matching queries", {}, { timeout: 1500 }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(
      await screen.findByRole("button", {
        name: /Inspect query \["tasks",\{"status":"open"\}\]/,
      }),
    ).toBeInTheDocument();
  });
});
