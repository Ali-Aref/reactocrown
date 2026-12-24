import { invoke } from "@tauri-apps/api/core";
import type { SessionOverview } from "@/features/overview/overview-types";

/** Typed command adapter for local SQLite-backed Overview aggregates. */
export async function fetchSessionOverview(sessionId: string): Promise<SessionOverview> {
  return invoke<SessionOverview>("get_session_overview", { sessionId });
}
