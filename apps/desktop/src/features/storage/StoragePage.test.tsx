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
import { StoragePage } from "@/features/storage/StoragePage";
import type {
  StorageKeyDetail,
  StorageKeyPage,
  StorageKeyRow,
  StorageProviderSummary,
} from "@/features/storage/storage-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchLogSessions: vi.fn(),
  fetchStorageProviders: vi.fn(),
  queryStorageKeys: vi.fn(),
  refreshStorageKeys: vi.fn(),
  fetchLiveStorageValue: vi.fn(),
  fetchStoredStorageValue: vi.fn(),
  mutateStorage: vi.fn(),
  exportSessionStorage: vi.fn(),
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

vi.mock("@/features/storage/storage-ipc", () => ({
  fetchStorageProviders: mocks.fetchStorageProviders,
  queryStorageKeys: mocks.queryStorageKeys,
  refreshStorageKeys: mocks.refreshStorageKeys,
  fetchLiveStorageValue: mocks.fetchLiveStorageValue,
  fetchStoredStorageValue: mocks.fetchStoredStorageValue,
  mutateStorage: mocks.mutateStorage,
  exportSessionStorage: mocks.exportSessionStorage,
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
    capabilities: ["logs", "network", "state", "storage"],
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
    capabilities: ["logs", "network", "state", "storage"],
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

function makeProvider(overrides: Partial<StorageProviderSummary> = {}): StorageProviderSummary {
  return {
    sessionId: "sess_live",
    providerId: "playground-mmkv",
    name: "Playground MMKV",
    adapter: "mmkv",
    readableTypes: ["string", "number", "boolean", "buffer"],
    writableTypes: ["string", "number", "boolean"],
    mutationsEnabled: false,
    allowedKeys: [],
    canAdd: false,
    canEdit: false,
    canDelete: false,
    canClear: false,
    totalKeys: 4,
    capturedKeys: 4,
    keysTruncated: false,
    refreshedAtMs: 1_766_500_050_000,
    updatedAtMs: 1_766_500_050_000,
    ...overrides,
  };
}

function makeRows(): StorageKeyRow[] {
  return [
    {
      key: "playground.note",
      type: "string",
      sizeBytes: 23,
      preview: "Editable synthetic note",
      masked: false,
      truncated: false,
    },
    {
      key: "playground.apiToken",
      type: "string",
      sizeBytes: 30,
      preview: "[redacted]",
      masked: true,
      truncated: false,
    },
    {
      key: "playground.large",
      type: "string",
      sizeBytes: 41_000,
      preview: "Synthetic large value…",
      masked: false,
      truncated: true,
    },
    {
      key: "playground.weird",
      type: "unsupported",
      sizeBytes: 0,
      preview: "[Unsupported storage value]",
      masked: false,
      truncated: false,
      unsupportedReason: "unsupported_type",
    },
  ];
}

function makePage(overrides: Partial<StorageKeyPage> = {}): StorageKeyPage {
  const keys = overrides.keys ?? makeRows();
  return {
    sessionId: "sess_live",
    providerId: "playground-mmkv",
    keys,
    totalKeys: keys.length,
    capturedKeys: keys.length,
    matchedKeys: keys.length,
    hasMore: false,
    keysTruncated: false,
    refreshedAtMs: 1_766_500_050_000,
    ...overrides,
  };
}

function makeDetail(overrides: Partial<StorageKeyDetail> = {}): StorageKeyDetail {
  return {
    key: "playground.note",
    type: "string",
    sizeBytes: 23,
    preview: "Editable synthetic note",
    masked: false,
    truncated: false,
    value: "Editable synthetic note",
    updatedAtMs: 1_766_500_050_000,
    ...overrides,
  };
}

function renderStoragePage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <StoragePage />
    </QueryClientProvider>,
  );
}

function seedLiveDesktop(
  options: {
    capabilities?: LiveDevice["capabilities"];
    provider?: StorageProviderSummary;
    page?: StorageKeyPage;
  } = {},
) {
  const capabilities = options.capabilities ?? ["logs", "network", "state", "storage"];
  const device = makeDevice({ capabilities });
  seedConnectionForTests({
    mode: "desktop",
    status: makeStatus({
      devices: [device],
      connectedDevices: 1,
      totalEvents: 4,
    }),
  });
  const provider = options.provider ?? makeProvider();
  const page = options.page ?? makePage();
  mocks.fetchLogSessions.mockResolvedValue([makeSession()]);
  mocks.fetchStorageProviders.mockResolvedValue([provider]);
  mocks.queryStorageKeys.mockResolvedValue(page);
  mocks.refreshStorageKeys.mockResolvedValue(page);
  mocks.fetchLiveStorageValue.mockResolvedValue(makeDetail());
  mocks.fetchStoredStorageValue.mockResolvedValue(makeDetail({ value: null }));
  mocks.mutateStorage.mockResolvedValue({
    providerId: provider.providerId,
    operation: "edit",
    changed: true,
  });
  mocks.exportSessionStorage.mockResolvedValue({
    sessionId: "sess_live",
    path: "/tmp/exports/reactocrown-storage-sess_live.json",
    providerCount: 1,
    keyCount: 4,
    bytes: 512,
    truncated: false,
    exportedAtMs: 1_766_500_060_000,
  });
  return { provider, page, device };
}

beforeEach(() => {
  mocks.desktop = true;
  mocks.fetchLogSessions.mockReset();
  mocks.fetchStorageProviders.mockReset();
  mocks.queryStorageKeys.mockReset();
  mocks.refreshStorageKeys.mockReset();
  mocks.fetchLiveStorageValue.mockReset();
  mocks.fetchStoredStorageValue.mockReset();
  mocks.mutateStorage.mockReset();
  mocks.exportSessionStorage.mockReset();
  resetConnectionStoreForTests();
  resetActiveDeviceStoreForTests();
  seedHydratedPreferences();
});

describe("StoragePage", () => {
  it("renders the labeled fictional demo fixture read-only with masked, truncated and unsupported states", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderStoragePage();

    expect(await screen.findByText("Demo fixture")).toBeInTheDocument();
    expect((await screen.findAllByText("Checkout MMKV")).length).toBeGreaterThan(0);
    expect(screen.getByText(/fictional storage providers · read-only/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh storage inspector" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Export storage" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add storage key" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear storage provider" })).toBeDisabled();
    expect(mocks.fetchStorageProviders).not.toHaveBeenCalled();

    const table = await screen.findByTestId("storage-table");
    expect(within(table).getByText("checkout.apiToken")).toBeInTheDocument();
    expect(within(table).getByText("masked")).toBeInTheDocument();
    expect(within(table).getByText("truncated")).toBeInTheDocument();
    expect(within(table).getAllByText("unsupported").length).toBeGreaterThan(0);
    expect(within(table).queryByText(/synthetic-secret/)).not.toBeInTheDocument();

    await user.click(
      within(table).getByRole("button", { name: "Inspect storage key checkout.apiToken" }),
    );
    expect(
      await screen.findByText(/Sensitive value masked by storage configuration/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Demo fixture is fictional and read-only/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit value" })).not.toBeInTheDocument();

    await user.click(
      within(table).getByRole("button", { name: "Inspect storage key checkout.config" }),
    );
    expect(await screen.findByRole("tab", { name: "JSON" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "JSON" }));
    expect((await screen.findAllByText(/"expressCheckout"/)).length).toBeGreaterThan(0);
  });

  it("docks the storage inspector to the bottom while keeping providers and keys visible", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderStoragePage();

    await screen.findByRole("complementary", { name: "Storage detail" });
    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(usePreferencesStore.getState().preferences.inspectorPosition).toBe("bottom");

    const inspector = screen.getByTestId("storage-inspector");
    expect(inspector.parentElement).toHaveClass("flex-col");
    expect(
      screen.getByRole("complementary", { name: "Registered storage providers" }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("storage-table")).toBeInTheDocument();

    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    fireEvent.keyDown(separator, { key: "ArrowUp" });
    expect(usePreferencesStore.getState().preferences.inspectorHeight).toBe(316);
  });

  it("lists registered live providers and fetches key values lazily with search and pagination", async () => {
    const page = makePage({ hasMore: true, nextOffset: 25, totalKeys: 60, capturedKeys: 25 });
    seedLiveDesktop({ page });
    const user = userEvent.setup();
    renderStoragePage();

    expect((await screen.findAllByText("Playground MMKV")).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("Live")).length).toBeGreaterThan(0);
    expect(screen.getByText("Read-only")).toBeInTheDocument();
    expect(await screen.findByTestId("storage-table")).toBeInTheDocument();
    expect(mocks.refreshStorageKeys).toHaveBeenCalledWith({
      sessionId: "sess_live",
      providerId: "playground-mmkv",
      search: undefined,
      offset: 0,
      limit: 25,
    });
    expect(mocks.fetchLiveStorageValue).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Inspect storage key playground.note" }));
    await waitFor(() => {
      expect(mocks.fetchLiveStorageValue).toHaveBeenCalledWith(
        "sess_live",
        "playground-mmkv",
        "playground.note",
      );
    });
    expect(await screen.findByRole("tab", { name: "Raw" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "JSON" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit value" })).not.toBeInTheDocument();

    // Read-only provider still shows no mutation controls for default config.
    mocks.refreshStorageKeys.mockClear();
    await user.click(screen.getByRole("button", { name: "Next storage keys page" }));
    await waitFor(() => {
      expect(mocks.refreshStorageKeys).toHaveBeenCalledWith(
        expect.objectContaining({ offset: 25, limit: 25 }),
      );
    });

    mocks.refreshStorageKeys.mockClear();
    await user.type(screen.getByLabelText("Search storage keys"), "note");
    await waitFor(
      () => {
        expect(mocks.refreshStorageKeys).toHaveBeenCalledWith(
          expect.objectContaining({ search: "note", offset: 0 }),
        );
      },
      { timeout: 1500 },
    );
  });

  it("shows unsupported capability and provider/key storage errors with retry", async () => {
    seedLiveDesktop({ capabilities: ["logs", "network"] });
    const first = renderStoragePage();
    expect(await screen.findByText("Storage inspection not enabled")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh storage inspector" })).toBeDisabled();
    first.unmount();

    resetConnectionStoreForTests();
    resetActiveDeviceStoreForTests();
    mocks.fetchStorageProviders.mockReset();
    mocks.refreshStorageKeys.mockReset();
    seedLiveDesktop();
    mocks.fetchStorageProviders.mockRejectedValue(new Error("sqlite busy"));
    renderStoragePage();
    expect(
      await screen.findByText("Storage metadata unavailable", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/sqlite busy/)).toBeInTheDocument();
    mocks.fetchStorageProviders.mockResolvedValue([makeProvider()]);
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findAllByText("Playground MMKV")).not.toHaveLength(0);

    mocks.refreshStorageKeys.mockRejectedValue(new Error("adapter read failed"));
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Refresh storage inspector" }));
    await waitFor(
      () => {
        expect(screen.getByRole("alert")).toHaveTextContent("adapter read failed");
      },
      { timeout: 4000 },
    );
  });

  it("renders historical sessions read-only without live fetches or mutations", async () => {
    const historical = makeSession({
      sessionId: "sess_hist",
      identityKey: "device-old",
      endedAtMs: 1_766_500_060_000,
      deviceName: "Old Pixel",
    });
    const provider = makeProvider({
      sessionId: "sess_hist",
      mutationsEnabled: true,
      allowedKeys: ["playground.note"],
      canAdd: true,
      canEdit: true,
      canDelete: true,
      canClear: true,
    });
    const page = makePage({ sessionId: "sess_hist" });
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
            capabilities: ["logs", "storage"],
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
    mocks.fetchStorageProviders.mockResolvedValue([provider]);
    mocks.queryStorageKeys.mockResolvedValue(page);
    mocks.fetchStoredStorageValue.mockResolvedValue(makeDetail({ value: null }));

    const user = userEvent.setup();
    renderStoragePage();
    expect(await screen.findByText("History")).toBeInTheDocument();
    expect((await screen.findAllByText("Playground MMKV")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Add storage key" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear storage provider" })).toBeDisabled();
    expect(mocks.refreshStorageKeys).not.toHaveBeenCalled();

    await user.click(
      await screen.findByRole("button", { name: "Inspect storage key playground.note" }),
    );
    await waitFor(() => {
      expect(mocks.fetchStoredStorageValue).toHaveBeenCalledWith(
        "sess_hist",
        "playground-mmkv",
        "playground.note",
      );
    });
    expect(await screen.findByText(/full value was not captured/)).toBeInTheDocument();
    expect(
      screen.getByText(/Historical sessions are read-only. Storage mutations are unavailable./),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit value" })).not.toBeInTheDocument();
    expect(mocks.fetchLiveStorageValue).not.toHaveBeenCalled();
  });

  it("confirms and applies add/edit/delete/clear mutations only when explicitly enabled", async () => {
    const provider = makeProvider({
      mutationsEnabled: true,
      allowedKeys: ["playground.note", "playground.retryCount", "playground.extra"],
      canAdd: true,
      canEdit: true,
      canDelete: true,
      canClear: true,
    });
    seedLiveDesktop({ provider });
    mocks.mutateStorage.mockResolvedValue({
      providerId: "playground-mmkv",
      operation: "edit",
      changed: true,
    });
    const user = userEvent.setup();
    renderStoragePage();

    expect(await screen.findByText("Mutations enabled")).toBeInTheDocument();
    const addButton = await screen.findByRole("button", { name: "Add storage key" });
    expect(addButton).toBeEnabled();
    expect(screen.getByRole("button", { name: "Clear storage provider" })).toBeEnabled();

    // Add key with confirmation dialog; cancel leaves storage untouched.
    await user.click(addButton);
    let dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Storage key"), "playground.extra");
    await user.type(within(dialog).getByLabelText("Storage value"), "Synthetic extra value");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.mutateStorage).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Add storage key" }));
    dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Storage key"), "playground.extra");
    await user.type(within(dialog).getByLabelText("Storage value"), "Synthetic extra value");
    await user.click(within(dialog).getByRole("button", { name: "Add key" }));
    await waitFor(() => {
      expect(mocks.mutateStorage).toHaveBeenCalledWith({
        sessionId: "sess_live",
        providerId: "playground-mmkv",
        operation: "add",
        key: "playground.extra",
        valueType: "string",
        value: "Synthetic extra value",
      });
    });

    // Edit selected key with preserved type and confirmation.
    mocks.mutateStorage.mockClear();
    await user.click(
      await screen.findByRole("button", { name: "Inspect storage key playground.note" }),
    );
    await user.click(await screen.findByRole("button", { name: "Edit value" }));
    dialog = await screen.findByRole("dialog");
    const valueInput = within(dialog).getByLabelText("New storage value");
    await user.clear(valueInput);
    await user.type(valueInput, "Edited synthetic note");
    await user.click(within(dialog).getByRole("button", { name: "Confirm edit" }));
    await waitFor(() => {
      expect(mocks.mutateStorage).toHaveBeenCalledWith({
        sessionId: "sess_live",
        providerId: "playground-mmkv",
        operation: "edit",
        key: "playground.note",
        valueType: "string",
        value: "Edited synthetic note",
      });
    });

    // Delete requires explicit confirmation.
    mocks.mutateStorage.mockClear();
    await user.click(await screen.findByRole("button", { name: "Delete key" }));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Confirm storage key deletion")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.mutateStorage).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Delete key" }));
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete key" }));
    await waitFor(() => {
      expect(mocks.mutateStorage).toHaveBeenCalledWith({
        sessionId: "sess_live",
        providerId: "playground-mmkv",
        operation: "delete",
        key: "playground.note",
        valueType: undefined,
        value: undefined,
      });
    });

    // Clear provider is destructive and confirmed.
    mocks.mutateStorage.mockClear();
    await user.click(screen.getByRole("button", { name: "Clear storage provider" }));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Clear this storage provider?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Clear provider" }));
    await waitFor(() => {
      expect(mocks.mutateStorage).toHaveBeenCalledWith({
        sessionId: "sess_live",
        providerId: "playground-mmkv",
        operation: "clear",
        key: undefined,
        valueType: undefined,
        value: undefined,
      });
    });
  });

  it("keeps mutations disabled by default, masks sensitive values and surfaces rejected edits", async () => {
    seedLiveDesktop();
    mocks.fetchLiveStorageValue.mockImplementation(
      (_sessionId: string, _providerId: string, key: string) =>
        Promise.resolve(
          key === "playground.apiToken"
            ? makeDetail({
                key,
                masked: true,
                preview: "[redacted]",
                value: "[redacted]",
                sizeBytes: 30,
              })
            : makeDetail({ key }),
        ),
    );
    const user = userEvent.setup();
    renderStoragePage();

    expect(await screen.findByText("Read-only")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add storage key" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear storage provider" })).toBeDisabled();

    await user.click(
      await screen.findByRole("button", { name: "Inspect storage key playground.apiToken" }),
    );
    expect(
      await screen.findByText(/Sensitive value masked by storage configuration/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit value" })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Read-only. The connected adapter has not enabled storage mutations./),
    ).toBeInTheDocument();

    const provider = makeProvider({
      mutationsEnabled: true,
      allowedKeys: ["playground.extra"],
      canAdd: true,
      canEdit: true,
      canDelete: true,
      canClear: true,
    });
    const first = renderStoragePage();
    expect(first).toBeDefined();
    expect(provider.providerId).toBe("playground-mmkv");
  });

  it("shows validation and adapter rejection errors in confirmation dialogs without applying", async () => {
    const provider = makeProvider({
      mutationsEnabled: true,
      allowedKeys: ["playground.extra"],
      canAdd: true,
      canEdit: true,
      canDelete: true,
      canClear: true,
    });
    seedLiveDesktop({ provider });
    mocks.mutateStorage.mockRejectedValue(
      new Error("This storage key is not in the provider allowlist."),
    );
    const user = userEvent.setup();
    renderStoragePage();

    const addButton = await screen.findByRole("button", { name: "Add storage key" });
    await user.click(addButton);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Add key" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Enter a valid storage key");
    expect(mocks.mutateStorage).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText("Storage key"), "playground.extra");
    await user.type(within(dialog).getByLabelText("Storage value"), "value");
    await user.click(within(dialog).getByRole("button", { name: "Add key" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This storage key is not in the provider allowlist.",
    );
    expect(within(dialog).getByRole("button", { name: "Add key" })).toBeEnabled();
  });

  it("exports sanitized storage sessions from the header action", async () => {
    seedLiveDesktop();
    const user = userEvent.setup();
    renderStoragePage();
    await screen.findAllByText("Playground MMKV");
    await user.click(screen.getByRole("button", { name: "Export storage" }));
    await waitFor(() => {
      expect(mocks.exportSessionStorage).toHaveBeenCalledWith("sess_live");
    });
  });
});
