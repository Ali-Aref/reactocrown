import { create } from "zustand";

export interface DeviceSelection {
  identityKey: string;
  sessionId: string | null;
}

interface ActiveDeviceState {
  /** Explicit active-device selection; `null` means follow the newest device. */
  selection: DeviceSelection | null;
  selectDevice: (selection: DeviceSelection) => void;
  clearActiveDevice: () => void;
}

/**
 * Shared device selection for the workspace shell. Only identity metadata is
 * kept in memory; captured events and payloads remain in bounded route caches.
 */
export const useActiveDeviceStore = create<ActiveDeviceState>((set) => ({
  selection: null,
  selectDevice: (selection) => set({ selection: { ...selection } }),
  clearActiveDevice: () => set({ selection: null }),
}));

export function resetActiveDeviceStoreForTests(): void {
  useActiveDeviceStore.setState({ selection: null });
}
