import { create } from "zustand";
import { pushToast } from "@/app/toast-store";
import {
  fetchServerStatus,
  invokeClearAllLocalData,
  invokeDisconnectDevice,
  invokeRenameDevice,
  invokeRestoreDeviceIdentity,
  invokeRevokeDeviceIdentity,
  invokeRotatePairingToken,
  invokeStartServer,
  invokeStopServer,
  isDesktopBackend,
  subscribeLive,
} from "@/features/connection/connection-ipc";
import {
  MAX_LIVE_PREVIEW_LOGS,
  type LiveLogPreview,
  type LiveUpdate,
  type ServerStatus,
} from "@/features/connection/connection-types";
import { describeError } from "@/lib/preferences";

export type ConnectionMode = "idle" | "initializing" | "desktop" | "preview" | "error";

interface ConnectionState {
  mode: ConnectionMode;
  status: ServerStatus | null;
  liveLogs: LiveLogPreview[];
  receivedLiveLogs: number;
  lostLiveLogs: number;
  liveLogRevision: number;
  receivedNetworkEvents: number;
  liveNetworkRevision: number;
  receivedStateEvents: number;
  liveStateRevision: number;
  receivedStorageEvents: number;
  liveStorageRevision: number;
  receivedQueryEvents: number;
  liveQueryRevision: number;
  receivedNavigationEvents: number;
  liveNavigationRevision: number;
  receivedCommandEvents: number;
  liveCommandRevision: number;
  bridgeError: string | null;
  initialize: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  restartServer: (port: number) => Promise<void>;
  stopServer: () => Promise<void>;
  rotatePairingToken: () => Promise<void>;
  disconnectDevice: (sessionId: string) => Promise<void>;
  renameDevice: (identityKey: string, alias: string | null) => Promise<boolean>;
  revokeDeviceIdentity: (identityKey: string) => Promise<boolean>;
  restoreDeviceIdentity: (identityKey: string) => Promise<boolean>;
  clearAllLocalData: () => Promise<boolean>;
}

let bridgeInitialized = false;
let unsubscribeBridge: (() => void) | null = null;

function appendLiveLogs(existing: LiveLogPreview[], incoming: LiveLogPreview[]): LiveLogPreview[] {
  if (incoming.length === 0) {
    return existing;
  }
  const next = [...existing, ...incoming];
  return next.length > MAX_LIVE_PREVIEW_LOGS
    ? next.slice(next.length - MAX_LIVE_PREVIEW_LOGS)
    : next;
}

export const useConnectionStore = create<ConnectionState>((set) => ({
  mode: isDesktopBackend() ? "idle" : "preview",
  status: null,
  liveLogs: [],
  receivedLiveLogs: 0,
  lostLiveLogs: 0,
  liveLogRevision: 0,
  receivedNetworkEvents: 0,
  liveNetworkRevision: 0,
  receivedStateEvents: 0,
  liveStateRevision: 0,
  receivedStorageEvents: 0,
  liveStorageRevision: 0,
  receivedQueryEvents: 0,
  liveQueryRevision: 0,
  receivedNavigationEvents: 0,
  liveNavigationRevision: 0,
  receivedCommandEvents: 0,
  liveCommandRevision: 0,
  bridgeError: null,

  initialize: async () => {
    if (bridgeInitialized) {
      return;
    }
    if (!isDesktopBackend()) {
      set({ mode: "preview", bridgeError: null });
      return;
    }
    bridgeInitialized = true;
    set({ mode: "initializing", bridgeError: null });

    const handleUpdate = (update: LiveUpdate) => {
      if (update.kind === "snapshot") {
        set((state) => ({
          mode: "desktop",
          status: update.status,
          liveLogs: update.events.slice(-MAX_LIVE_PREVIEW_LOGS),
          receivedLiveLogs: update.status.totalEvents,
          lostLiveLogs: 0,
          liveLogRevision: state.liveLogRevision + 1,
          bridgeError: null,
        }));
        return;
      }
      if (update.kind === "status") {
        set({ mode: "desktop", status: update.status, bridgeError: null });
        return;
      }
      if (update.kind === "network") {
        set((state) => ({
          receivedNetworkEvents: state.receivedNetworkEvents + update.events,
          liveNetworkRevision: state.liveNetworkRevision + 1,
        }));
        return;
      }
      if (update.kind === "state") {
        set((state) => ({
          receivedStateEvents: state.receivedStateEvents + update.events,
          liveStateRevision: state.liveStateRevision + 1,
        }));
        return;
      }
      if (update.kind === "storage") {
        set((state) => ({
          receivedStorageEvents: state.receivedStorageEvents + update.events,
          liveStorageRevision: state.liveStorageRevision + 1,
        }));
        return;
      }
      if (update.kind === "queries") {
        set((state) => ({
          receivedQueryEvents: state.receivedQueryEvents + update.events,
          liveQueryRevision: state.liveQueryRevision + 1,
        }));
        return;
      }
      if (update.kind === "navigation") {
        set((state) => ({
          receivedNavigationEvents: state.receivedNavigationEvents + update.events,
          liveNavigationRevision: state.liveNavigationRevision + 1,
        }));
        return;
      }
      if (update.kind === "commands") {
        set((state) => ({
          receivedCommandEvents: state.receivedCommandEvents + update.events,
          liveCommandRevision: state.liveCommandRevision + 1,
        }));
        return;
      }
      set((state) => ({
        liveLogs: appendLiveLogs(state.liveLogs, update.events),
        receivedLiveLogs: state.receivedLiveLogs + update.events.length + update.dropped,
        lostLiveLogs: state.lostLiveLogs + update.dropped,
        liveLogRevision: state.liveLogRevision + 1,
      }));
    };

    try {
      unsubscribeBridge = await subscribeLive(handleUpdate);
      const status = await fetchServerStatus();
      set({ mode: "desktop", status, bridgeError: null });
    } catch (error) {
      bridgeInitialized = false;
      unsubscribeBridge?.();
      unsubscribeBridge = null;
      set({
        mode: "error",
        bridgeError: describeError(error, "The desktop connection bridge is unavailable."),
      });
    }
  },

  refreshStatus: async () => {
    if (!isDesktopBackend()) {
      return;
    }
    try {
      const status = await fetchServerStatus();
      set({ status, mode: "desktop", bridgeError: null });
    } catch (error) {
      const message = describeError(error, "Server status could not be refreshed.");
      set({ bridgeError: message });
      pushToast({ title: "Connection status unavailable", description: message, variant: "error" });
    }
  },

  restartServer: async (port) => {
    if (!isDesktopBackend()) {
      return;
    }
    try {
      const status = await invokeStartServer(port);
      set({ status, mode: "desktop", bridgeError: null });
    } catch (error) {
      const message = describeError(error, "The local server could not be restarted.");
      set({ bridgeError: message });
      pushToast({ title: "Server restart failed", description: message, variant: "error" });
    }
  },

  stopServer: async () => {
    if (!isDesktopBackend()) {
      return;
    }
    try {
      const status = await invokeStopServer();
      set({ status, mode: "desktop", bridgeError: null });
    } catch (error) {
      const message = describeError(error, "The local server could not be stopped.");
      set({ bridgeError: message });
      pushToast({ title: "Server stop failed", description: message, variant: "error" });
    }
  },

  rotatePairingToken: async () => {
    if (!isDesktopBackend()) {
      return;
    }
    try {
      const status = await invokeRotatePairingToken();
      set({ status, mode: "desktop", bridgeError: null });
      pushToast({
        title: "Pairing credential regenerated",
        description:
          "The previous credential no longer works. Existing connections stay connected.",
        variant: "info",
      });
    } catch (error) {
      const message = describeError(error, "The pairing credential could not be regenerated.");
      set({ bridgeError: message });
      pushToast({
        title: "Could not regenerate credential",
        description: message,
        variant: "error",
      });
    }
  },

  disconnectDevice: async (sessionId) => {
    if (!isDesktopBackend()) {
      return;
    }
    try {
      const status = await invokeDisconnectDevice(sessionId);
      set({ status, mode: "desktop", bridgeError: null });
    } catch (error) {
      const message = describeError(error, "The device could not be disconnected.");
      set({ bridgeError: message });
      pushToast({ title: "Disconnect failed", description: message, variant: "error" });
    }
  },

  renameDevice: async (identityKey, alias) => {
    if (!isDesktopBackend()) {
      return false;
    }
    try {
      const status = await invokeRenameDevice(identityKey, alias);
      set({ status, mode: "desktop", bridgeError: null });
      return true;
    } catch (error) {
      const message = describeError(error, "The local device alias could not be saved.");
      set({ bridgeError: message });
      pushToast({ title: "Rename failed", description: message, variant: "error" });
      return false;
    }
  },

  revokeDeviceIdentity: async (identityKey) => {
    if (!isDesktopBackend()) {
      return false;
    }
    try {
      const status = await invokeRevokeDeviceIdentity(identityKey);
      set({ status, mode: "desktop", bridgeError: null });
      pushToast({
        title: "Device authorization revoked",
        description:
          "The device was disconnected and future connections are rejected until you restore authorization.",
        variant: "info",
      });
      return true;
    } catch (error) {
      const message = describeError(error, "The device authorization could not be revoked.");
      set({ bridgeError: message });
      pushToast({ title: "Revoke failed", description: message, variant: "error" });
      return false;
    }
  },

  restoreDeviceIdentity: async (identityKey) => {
    if (!isDesktopBackend()) {
      return false;
    }
    try {
      const status = await invokeRestoreDeviceIdentity(identityKey);
      set({ status, mode: "desktop", bridgeError: null });
      pushToast({
        title: "Device authorization restored",
        description: "The app can reconnect using the current pairing credential.",
        variant: "success",
      });
      return true;
    } catch (error) {
      const message = describeError(error, "The device authorization could not be restored.");
      set({ bridgeError: message });
      pushToast({ title: "Restore failed", description: message, variant: "error" });
      return false;
    }
  },

  clearAllLocalData: async () => {
    if (!isDesktopBackend()) {
      return false;
    }
    try {
      const result = await invokeClearAllLocalData();
      pushToast({
        title: "Local captured data deleted",
        description: `Removed ${result.deletedSessions} session(s), ${result.deletedLogs} log(s), ${result.deletedNetworkRequests} request(s), ${result.deletedApplications} application record(s), ${result.deletedDevices} device record(s) and ${result.deletedDeviceAliases} alias(es). Local SQLite deletion is not a forensic erasure guarantee.`,
        variant: "success",
      });
      return true;
    } catch (error) {
      const message = describeError(error, "Local captured data could not be deleted.");
      set({ bridgeError: message });
      pushToast({ title: "Delete failed", description: message, variant: "error" });
      return false;
    }
  },
}));

export function resetConnectionStoreForTests(): void {
  bridgeInitialized = false;
  unsubscribeBridge?.();
  unsubscribeBridge = null;
  useConnectionStore.setState({
    mode: "preview",
    status: null,
    liveLogs: [],
    receivedLiveLogs: 0,
    lostLiveLogs: 0,
    liveLogRevision: 0,
    receivedNetworkEvents: 0,
    liveNetworkRevision: 0,
    receivedStateEvents: 0,
    liveStateRevision: 0,
    receivedStorageEvents: 0,
    liveStorageRevision: 0,
    receivedQueryEvents: 0,
    liveQueryRevision: 0,
    receivedNavigationEvents: 0,
    liveNavigationRevision: 0,
    receivedCommandEvents: 0,
    liveCommandRevision: 0,
    bridgeError: null,
  });
}

/** Seeds desktop connection state for component tests without IPC. */
export function seedConnectionForTests(patch: Partial<ConnectionState>): void {
  useConnectionStore.setState(patch);
}

export function connectedDevicesFrom(status: ServerStatus | null) {
  return status ? status.devices.filter((device) => device.status === "connected") : [];
}

export function disconnectedDevicesFrom(status: ServerStatus | null) {
  return status ? status.devices.filter((device) => device.status === "disconnected") : [];
}
