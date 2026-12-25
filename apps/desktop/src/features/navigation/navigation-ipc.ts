import { invoke } from "@tauri-apps/api/core";
import type {
  NavigationHistoryEntry,
  NavigationIntegrationSummary,
  NavigationStateRecord,
} from "@/features/navigation/navigation-types";

/**
 * Typed adapter over local navigation inspector commands. Only bounded
 * read-only metadata is exposed; no navigation actions or raw storage access
 * cross the webview boundary.
 */
export async function fetchNavigationIntegration(
  sessionId: string,
): Promise<NavigationIntegrationSummary | null> {
  return invoke<NavigationIntegrationSummary | null>("get_navigation_integration", { sessionId });
}

export async function fetchNavigationState(
  sessionId: string,
): Promise<NavigationStateRecord | null> {
  return invoke<NavigationStateRecord | null>("get_navigation_state", { sessionId });
}

export async function fetchNavigationHistory(
  sessionId: string,
  limit = 100,
  offset = 0,
): Promise<NavigationHistoryEntry[]> {
  return invoke<NavigationHistoryEntry[]>("list_navigation_history", {
    sessionId,
    limit,
    offset,
  });
}
