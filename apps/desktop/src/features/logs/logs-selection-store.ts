import { create } from "zustand";

export interface LogsSessionContext {
  sessionId: string;
  appName: string | null;
  appVersion: string | null;
  deviceName: string | null;
  platform: string | null;
  startedAtMs: number;
  logCount: number;
  networkCount: number;
  isDemo: boolean;
  isLive: boolean;
}

interface LogsSelectionState {
  context: LogsSessionContext | null;
  setContext: (context: LogsSessionContext | null) => void;
}

/**
 * Read-only display context for the Logs screen selection so shell chrome
 * (title bar, sidebar, status bar) names the session actually being viewed
 * without exposing session data through global component props.
 */
export const useLogsSelectionStore = create<LogsSelectionState>((set) => ({
  context: null,
  setContext: (context) => set({ context }),
}));

export function resetLogsSelectionForTests(): void {
  useLogsSelectionStore.setState({ context: null });
}
