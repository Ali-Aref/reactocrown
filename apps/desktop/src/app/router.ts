import { create } from "zustand";
import { ROUTE_BY_ID, parseHash, type RouteId } from "@/app/navigation";
import { usePreferencesStore } from "@/app/preferences-store";

export interface NavigateOptions {
  replace?: boolean;
}

interface RouteState {
  route: RouteId;
  navigate: (route: RouteId, options?: NavigateOptions) => void;
  syncFromLocation: () => void;
}

function routeFromLocation(): RouteId {
  if (typeof window === "undefined") {
    return "welcome";
  }
  return parseHash(window.location.hash) ?? "welcome";
}

function syncWorkspacePreference(route: RouteId): void {
  const preferences = usePreferencesStore.getState();
  if (!preferences.hydrated) {
    return;
  }
  const workspace = route === "welcome" ? "welcome" : "demo";
  if (preferences.preferences.workspace !== workspace) {
    preferences.update({ workspace });
  }
}

export const useRouteStore = create<RouteState>((set, get) => ({
  route: routeFromLocation(),

  navigate: (route, options) => {
    const hash = `#/${ROUTE_BY_ID[route].path}`;
    if (typeof window !== "undefined" && window.location.hash !== hash) {
      if (options?.replace) {
        window.history.replaceState(null, "", hash);
      } else {
        window.location.hash = hash;
      }
    }
    if (get().route !== route) {
      set({ route });
    }
    syncWorkspacePreference(route);
  },

  syncFromLocation: () => {
    const next = routeFromLocation();
    if (next !== get().route) {
      set({ route: next });
    }
    syncWorkspacePreference(next);
  },
}));
