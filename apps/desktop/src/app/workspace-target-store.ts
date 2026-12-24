import { create } from "zustand";

export interface LogWorkspaceTarget {
  sessionId: string;
  eventId: string;
}

export interface NetworkWorkspaceTarget {
  sessionId: string;
  requestId: string;
}

interface WorkspaceTargetState {
  logTarget: LogWorkspaceTarget | null;
  networkTarget: NetworkWorkspaceTarget | null;
  openLog: (target: LogWorkspaceTarget) => void;
  openNetwork: (target: NetworkWorkspaceTarget) => void;
  clearLogTarget: () => void;
  clearNetworkTarget: () => void;
}

/** One-shot cross-inspector navigation intents from Overview recent rows. */
export const useWorkspaceTargetStore = create<WorkspaceTargetState>((set) => ({
  logTarget: null,
  networkTarget: null,
  openLog: (target) => set({ logTarget: { ...target } }),
  openNetwork: (target) => set({ networkTarget: { ...target } }),
  clearLogTarget: () => set({ logTarget: null }),
  clearNetworkTarget: () => set({ networkTarget: null }),
}));

export function resetWorkspaceTargetStoreForTests(): void {
  useWorkspaceTargetStore.setState({ logTarget: null, networkTarget: null });
}
