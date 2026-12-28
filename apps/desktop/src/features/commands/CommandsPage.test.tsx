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
import { resetActiveDeviceStoreForTests } from "@/features/devices/active-device-store";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { CommandsPage } from "@/features/commands/CommandsPage";
import type {
  CommandExecutionRecord,
  CommandExecutionResult,
  CommandRegistryRecord,
} from "@/features/commands/command-types";
import { seedHydratedPreferences } from "@/test/helpers";

const mocks = vi.hoisted(() => ({
  desktop: true,
  fetchLogSessions: vi.fn(),
  fetchCommandRegistry: vi.fn(),
  fetchCommandHistory: vi.fn(),
  executeCommand: vi.fn(),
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

vi.mock("@/features/commands/command-ipc", () => ({
  fetchCommandRegistry: mocks.fetchCommandRegistry,
  fetchCommandHistory: mocks.fetchCommandHistory,
  executeCommand: mocks.executeCommand,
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
      logEventsWritten: 0,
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
    runtimeVersion: "0.88.2",
    capabilities: ["logs", "commands"],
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
    capabilities: ["logs", "commands"],
    startedAtMs: 1_766_500_000_000,
    endedAtMs: null,
    logCount: 0,
    networkCount: 0,
    droppedReported: 0,
    lastLogAtMs: null,
    lastNetworkAtMs: null,
    ...overrides,
  };
}

function makeRegistry(overrides: Partial<CommandRegistryRecord> = {}): CommandRegistryRecord {
  return {
    sessionId: "sess_live",
    registryRevision: 2,
    truncated: false,
    capturedAtMs: 1_766_500_050_000,
    updatedAtMs: 1_766_500_050_100,
    commands: [
      {
        id: "playground.refreshConfig",
        name: "Refresh demo config",
        description: "Reloads fictional playground configuration.",
        destructive: false,
        mutating: true,
        shortcut: "Ctrl+Shift+R",
        parameters: [
          {
            name: "scope",
            label: "Configuration scope",
            type: "select",
            required: true,
            options: ["demo", "fixtures"],
          },
          {
            name: "reason",
            label: "Reason",
            type: "string",
            required: true,
          },
        ],
      },
      {
        id: "playground.toggleFlag",
        name: "Toggle fake development flag",
        description: "Sets a synthetic development flag.",
        destructive: false,
        mutating: true,
        parameters: [{ name: "enabled", label: "Enabled", type: "boolean", required: true }],
      },
      {
        id: "playground.resetState",
        name: "Reset fictional state",
        description: "Resets synthetic state with confirmation.",
        destructive: true,
        mutating: true,
        parameters: [
          {
            name: "scope",
            label: "Reset scope",
            type: "select",
            required: true,
            options: ["cart", "profile", "all"],
          },
        ],
      },
    ],
    ...overrides,
  };
}

function makeHistoryEntry(overrides: Partial<CommandExecutionRecord> = {}): CommandExecutionRecord {
  return {
    sessionId: "sess_live",
    requestId: "cmd_req_1",
    commandId: "playground.toggleFlag",
    commandName: "Toggle fake development flag",
    params: { enabled: true },
    status: "success",
    result: { experimentalSync: true },
    resultTruncated: false,
    durationMs: 12,
    startedAtMs: 1_766_500_050_000,
    executedAtMs: 1_766_500_050_012,
    ...overrides,
  };
}

function makeExecutionResult(
  overrides: Partial<CommandExecutionResult> = {},
): CommandExecutionResult {
  return {
    requestId: "cmd_req_live",
    commandId: "playground.refreshConfig",
    commandName: "Refresh demo config",
    status: "success",
    ok: true,
    result: { scope: "demo", apiToken: "demo-api-token-8b2e" },
    resultTruncated: false,
    durationMs: 9,
    executedAtMs: 1_766_500_055_000,
    ...overrides,
  };
}

function renderPage() {
  const queryClient = createDesktopQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <CommandsPage />
    </QueryClientProvider>,
  );
}

function seedLiveDesktop(
  options: {
    capabilities?: LiveDevice["capabilities"];
    registry?: CommandRegistryRecord | null;
    history?: CommandExecutionRecord[];
  } = {},
) {
  const capabilities = options.capabilities ?? ["logs", "commands"];
  const device = makeDevice({ capabilities });
  seedConnectionForTests({
    mode: "desktop",
    status: makeStatus({ devices: [device], connectedDevices: 1 }),
  });
  mocks.fetchLogSessions.mockResolvedValue([makeSession({ capabilities })]);
  mocks.fetchCommandRegistry.mockResolvedValue(
    options.registry === undefined ? makeRegistry() : options.registry,
  );
  mocks.fetchCommandHistory.mockResolvedValue(options.history ?? [makeHistoryEntry()]);
  return { device };
}

beforeEach(() => {
  mocks.desktop = true;
  mocks.fetchLogSessions.mockReset();
  mocks.fetchCommandRegistry.mockReset();
  mocks.fetchCommandHistory.mockReset();
  mocks.executeCommand.mockReset();
  resetConnectionStoreForTests();
  resetActiveDeviceStoreForTests();
  seedHydratedPreferences();
});

describe("CommandsPage", () => {
  it("renders the fictional demo commands read-only without executing them", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Demo fixture")).toBeInTheDocument();
    expect(
      screen.getByText(/fictional registered commands · read-only, never executed/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh commands" })).toBeDisabled();
    expect(mocks.fetchCommandRegistry).not.toHaveBeenCalled();
    expect(mocks.fetchCommandHistory).not.toHaveBeenCalled();

    const list = await screen.findByTestId("commands-list");
    expect(within(list).getByText("Refresh demo config")).toBeInTheDocument();
    expect(within(list).getByText("Toggle feature flag")).toBeInTheDocument();
    expect(within(list).getByText("Reset fictional state")).toBeInTheDocument();
    expect(
      within(list).getByRole("button", { name: "Execute Reset fictional state from list" }),
    ).toBeDisabled();

    await user.click(
      within(list).getByRole("button", { name: "Inspect command Refresh demo config" }),
    );
    expect(await screen.findAllByText(/Demo fixture commands are fictional/)).toHaveLength(1);
    expect(screen.getByText("Configuration scope")).toBeInTheDocument();
    expect(screen.getByLabelText("Reason")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Execute command Refresh demo config" }),
    ).toBeDisabled();
    expect(mocks.executeCommand).not.toHaveBeenCalled();

    await user.click(screen.getByRole("tab", { name: /Execution history/ }));
    const history = await screen.findByTestId("command-history-list");
    expect(within(history).getByText("Success")).toBeInTheDocument();
    expect(within(history).getByText("Error")).toBeInTheDocument();
    expect(
      within(history).getAllByRole("button", { name: /Copy result for/ }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/Command execution history only/)).toBeInTheDocument();
  });

  it("docks the command inspector to the bottom without collapsing the commands list", async () => {
    mocks.desktop = false;
    const user = userEvent.setup();
    renderPage();

    await screen.findByTestId("commands-list");
    await user.click(screen.getByRole("button", { name: "Dock inspector to bottom" }));
    expect(usePreferencesStore.getState().preferences.inspectorPosition).toBe("bottom");

    expect(screen.getByTestId("command-inspector").parentElement).toHaveClass("flex-col");
    expect(screen.getByTestId("commands-list")).toBeInTheDocument();
    const separator = screen.getByRole("separator", { name: "Resize inspector" });
    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    fireEvent.keyDown(separator, { key: "ArrowUp" });
    expect(usePreferencesStore.getState().preferences.inspectorHeight).toBe(316);
  });

  it("validates typed parameters and executes a live non-destructive command with a result", async () => {
    seedLiveDesktop();
    mocks.executeCommand.mockResolvedValue(makeExecutionResult());
    const user = userEvent.setup();
    renderPage();

    expect((await screen.findAllByText("Live")).length).toBeGreaterThan(0);
    const list = await screen.findByTestId("commands-list");
    await user.click(
      within(list).getByRole("button", { name: "Inspect command Refresh demo config" }),
    );

    // Required string input blank is rejected before any IPC call.
    await user.click(screen.getByRole("button", { name: "Execute command Refresh demo config" }));
    expect(await screen.findByText('Parameter "Reason" is required.')).toBeInTheDocument();
    expect(mocks.executeCommand).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Reason"), "synthetic refresh");
    await user.click(screen.getByRole("button", { name: "Execute command Refresh demo config" }));
    await waitFor(() => {
      expect(mocks.executeCommand).toHaveBeenCalledWith({
        sessionId: "sess_live",
        commandId: "playground.refreshConfig",
        params: { scope: "demo", reason: "synthetic refresh" },
      });
    });
    expect(await screen.findByText("Returned result")).toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.fetchCommandHistory).toHaveBeenCalled();
    });
    expect(screen.queryByRole("button", { name: "Run command" })).not.toBeInTheDocument();
  });

  it("requires confirmation for destructive commands and never retries unknown outcomes", async () => {
    seedLiveDesktop();
    mocks.executeCommand.mockResolvedValueOnce(
      makeExecutionResult({
        commandId: "playground.resetState",
        commandName: "Reset fictional state",
        status: "timeout",
        ok: false,
        result: undefined,
        error:
          "Command timed out. Outcome unknown: the application may or may not have executed it.",
      }),
    );
    const user = userEvent.setup();
    renderPage();

    const list = await screen.findByTestId("commands-list");
    await user.click(
      within(list).getByRole("button", { name: "Execute Reset fictional state from list" }),
    );
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Run destructive command?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.executeCommand).not.toHaveBeenCalled();

    await user.click(
      within(list).getByRole("button", { name: "Execute Reset fictional state from list" }),
    );
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Run command" }));
    await waitFor(() => {
      expect(mocks.executeCommand).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByText(
        "Command timed out. Outcome unknown: the application may or may not have executed it.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Outcome unknown. ReactoCrown never retries/)).toBeInTheDocument();
    expect(mocks.executeCommand).toHaveBeenCalledTimes(1);
  });

  it("disables execution for missing capability or historical sessions and lists read-only history", async () => {
    seedLiveDesktop({ capabilities: ["logs"] });
    const user = userEvent.setup();
    const { unmount } = renderPage();
    expect(await screen.findByText("Custom commands not enabled")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh commands" })).toBeDisabled();
    unmount();

    seedConnectionForTests({
      mode: "desktop",
      status: makeStatus({ devices: [], connectedDevices: 0 }),
    });
    mocks.fetchLogSessions.mockResolvedValue([
      makeSession({ sessionId: "sess_history", capabilities: ["logs", "commands"] }),
    ]);
    mocks.fetchCommandRegistry.mockResolvedValue(makeRegistry({ sessionId: "sess_history" }));
    mocks.fetchCommandHistory.mockResolvedValue([
      makeHistoryEntry({
        sessionId: "sess_history",
        result: undefined,
        status: "error",
        error: "Fictional failure.",
      }),
    ]);
    renderPage();

    expect((await screen.findAllByText("History")).length).toBeGreaterThan(0);
    const list = await screen.findByTestId("commands-list");
    expect(
      within(list).getByRole("button", { name: "Execute Refresh demo config from list" }),
    ).toBeDisabled();
    await user.click(
      within(list).getByRole("button", { name: "Inspect command Reset fictional state" }),
    );
    expect(await screen.findByText(/Historical sessions are read-only/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Execute command Reset fictional state" }),
    ).toBeDisabled();

    await user.click(screen.getByRole("tab", { name: /Execution history/ }));
    const history = await screen.findByTestId("command-history-list");
    expect(within(history).getByText("Fictional failure.")).toBeInTheDocument();
    expect(
      within(history).getByRole("button", {
        name: /copy result for toggle fake development flag/i,
      }),
    ).toBeInTheDocument();
  });
});
