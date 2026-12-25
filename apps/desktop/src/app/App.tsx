import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { desktopQueryClient } from "@/app/query-client";
import { parseHash } from "@/app/navigation";
import { useRouteStore } from "@/app/router";
import { Logo } from "@/components/Logo";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { openSessionInWorkspace } from "@/features/sessions/session-navigation";
import { fetchSessionLibrary } from "@/features/sessions/session-ipc";
import { AppShell } from "@/features/shell/AppShell";
import { applyResolvedTheme } from "@/lib/theme";
import { useResolvedTheme } from "@/lib/use-resolved-theme";

function AppSplash() {
  return (
    <div className="grid h-full place-items-center bg-background">
      <Logo size="md" />
    </div>
  );
}

export function App() {
  const hydrated = usePreferencesStore((state) => state.hydrated);
  const resolvedTheme = useResolvedTheme();
  const [ready, setReady] = useState(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    applyResolvedTheme(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    const syncLocation = () => useRouteStore.getState().syncFromLocation();
    window.addEventListener("hashchange", syncLocation);
    window.addEventListener("popstate", syncLocation);
    return () => {
      window.removeEventListener("hashchange", syncLocation);
      window.removeEventListener("popstate", syncLocation);
    };
  }, []);

  useEffect(() => {
    if (initializedRef.current) {
      return;
    }
    initializedRef.current = true;

    void usePreferencesStore
      .getState()
      .hydrate()
      .then(async () => {
        const preferences = usePreferencesStore.getState().preferences;
        const explicitRoute = parseHash(window.location.hash);
        const navigate = useRouteStore.getState().navigate;

        if (explicitRoute) {
          const desiredWorkspace = explicitRoute === "welcome" ? "welcome" : "demo";
          if (preferences.workspace !== desiredWorkspace) {
            usePreferencesStore.getState().update({ workspace: desiredWorkspace });
          }
          setReady(true);
          return;
        }

        const desiredWorkspace =
          preferences.startupWorkspace === "previous"
            ? preferences.workspace
            : preferences.startupWorkspace;

        if (
          isDesktopBackend() &&
          preferences.reopenPreviousSession &&
          preferences.rememberedSessionId &&
          desiredWorkspace !== "welcome"
        ) {
          try {
            const page = await fetchSessionLibrary({
              search: preferences.rememberedSessionId,
              status: "all",
              offset: 0,
              limit: 5,
            });
            const entry = page.entries.find(
              (item) => item.sessionId === preferences.rememberedSessionId,
            );
            if (entry) {
              openSessionInWorkspace(entry, navigate);
              setReady(true);
              return;
            }
          } catch {
            // Fall back to the normal startup workspace if the library is unavailable.
          }
        }

        navigate(desiredWorkspace === "demo" ? "logs" : "welcome", { replace: true });
        setReady(true);
      });
  }, []);

  if (!hydrated || !ready) {
    return <AppSplash />;
  }

  return (
    <QueryClientProvider client={desktopQueryClient}>
      <AppShell />
    </QueryClientProvider>
  );
}
