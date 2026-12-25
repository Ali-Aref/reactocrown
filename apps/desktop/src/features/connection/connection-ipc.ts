import { Channel, invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/platform";
import type {
  ClearAllLocalDataResult,
  LiveUpdate,
  ServerStatus,
} from "@/features/connection/connection-types";

/**
 * Typed adapter over the desktop IPC bridge. Keeping every invoke in one
 * module makes the security boundary explicit and lets tests substitute the
 * bridge without touching the rest of the UI.
 */

export function isDesktopBackend(): boolean {
  return isTauriRuntime();
}

export async function fetchServerStatus(): Promise<ServerStatus> {
  return invoke<ServerStatus>("get_server_status");
}

export async function invokeStartServer(port: number): Promise<ServerStatus> {
  return invoke<ServerStatus>("start_server", { port });
}

export async function invokeStopServer(): Promise<ServerStatus> {
  return invoke<ServerStatus>("stop_server");
}

export async function invokeRotatePairingToken(): Promise<ServerStatus> {
  return invoke<ServerStatus>("rotate_pairing_token");
}

export async function invokeDisconnectDevice(sessionId: string): Promise<ServerStatus> {
  return invoke<ServerStatus>("disconnect_device", { sessionId });
}

export async function invokeRenameDevice(
  identityKey: string,
  alias: string | null,
): Promise<ServerStatus> {
  return invoke<ServerStatus>("rename_device", { identityKey, alias });
}

export async function invokeRevokeDeviceIdentity(identityKey: string): Promise<ServerStatus> {
  return invoke<ServerStatus>("revoke_device_identity", { identityKey });
}

export async function invokeRestoreDeviceIdentity(identityKey: string): Promise<ServerStatus> {
  return invoke<ServerStatus>("restore_device_identity", { identityKey });
}

export async function invokeClearAllLocalData(): Promise<ClearAllLocalDataResult> {
  return invoke<ClearAllLocalDataResult>("clear_all_local_data");
}

export async function subscribeLive(onUpdate: (update: LiveUpdate) => void): Promise<() => void> {
  const channel = new Channel<LiveUpdate>();
  channel.onmessage = onUpdate;
  await invoke("subscribe_live", { channel });
  return () => {
    channel.onmessage = () => undefined;
  };
}
