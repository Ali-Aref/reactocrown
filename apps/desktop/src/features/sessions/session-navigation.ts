import type { RouteId } from "@/app/navigation";
import { usePreferencesStore } from "@/app/preferences-store";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import type { LogSessionSummary } from "@/features/logs/log-types";

/**
 * Opens a stored session in the shared workspace inspectors. The historical
 * selection flag prevents an unrelated live reconnect under the same device
 * identity from replacing the explicit historical session.
 */
export function openSessionInWorkspace(
  session: Pick<
    LogSessionSummary,
    "sessionId" | "identityKey" | "appName" | "logCount" | "networkCount" | "websocketCount"
  >,
  navigate: (route: RouteId) => void,
): void {
  useActiveDeviceStore.getState().selectDevice({
    identityKey: session.identityKey?.trim() || session.sessionId,
    sessionId: session.sessionId,
    historical: true,
  });
  const preferences = usePreferencesStore.getState();
  if (
    preferences.hydrated &&
    !session.sessionId.startsWith("demo-") &&
    preferences.preferences.rememberedSessionId !== session.sessionId
  ) {
    preferences.update({ rememberedSessionId: session.sessionId });
  }
  if (session.logCount > 0) {
    navigate("logs");
  } else if (session.networkCount > 0 || (session.websocketCount ?? 0) > 0) {
    navigate("network-requests");
  } else {
    navigate("overview");
  }
}
