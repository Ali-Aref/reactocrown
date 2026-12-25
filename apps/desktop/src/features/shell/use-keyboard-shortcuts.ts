import { useEffect } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { FOCUS_SEARCH_EVENT } from "@/lib/events";
import { isMacPlatform } from "@/lib/platform";

export const COMMAND_PALETTE_DIALOG_ID = "command-palette";

export function useKeyboardShortcuts({
  openPalette,
  togglePalette,
}: {
  openPalette: () => void;
  togglePalette: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) {
        return;
      }
      const modifier = isMacPlatform() ? event.metaKey : event.ctrlKey;
      if (!modifier) {
        return;
      }

      const key = event.key.toLowerCase();
      const openDialog = document.querySelector<HTMLElement>('[role="dialog"][data-state="open"]');
      const preferences = usePreferencesStore.getState();
      if (!preferences.preferences.shortcutsEnabled) {
        return;
      }
      const { shortcutPalette, shortcutSidebar, shortcutSearch } = preferences.preferences;

      if (key === shortcutPalette) {
        if (openDialog && openDialog.id !== COMMAND_PALETTE_DIALOG_ID) {
          return;
        }
        event.preventDefault();
        if (!event.repeat) {
          togglePalette();
        }
        return;
      }

      if (openDialog) {
        return;
      }

      if (key === shortcutSidebar) {
        const route = useRouteStore.getState().route;
        if (route === "welcome") {
          return;
        }
        event.preventDefault();
        if (event.repeat) {
          return;
        }
        preferences.update({
          sidebarCollapsed: !preferences.preferences.sidebarCollapsed,
        });
        return;
      }

      if (key === "1" || key === "2" || key === "3") {
        event.preventDefault();
        const target = key === "1" ? "overview" : key === "2" ? "logs" : "network-requests";
        useRouteStore.getState().navigate(target);
        return;
      }

      if (key === shortcutSearch) {
        event.preventDefault();
        const route = useRouteStore.getState().route;
        if (route === "logs" || route === "network-requests") {
          window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT));
        } else {
          openPalette();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openPalette, togglePalette]);
}
