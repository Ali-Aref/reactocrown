import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { desktopQueryClient } from "@/app/query-client";
import { parseHash } from "@/app/navigation";
import { useRouteStore } from "@/app/router";
import { Logo } from "@/components/Logo";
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
      .then(() => {
        const preferences = usePreferencesStore.getState().preferences;
        const explicitRoute = parseHash(window.location.hash);

        if (explicitRoute) {
          const desiredWorkspace = explicitRoute === "welcome" ? "welcome" : "demo";
          if (preferences.workspace !== desiredWorkspace) {
            usePreferencesStore.getState().update({ workspace: desiredWorkspace });
          }
        } else {
          useRouteStore
            .getState()
            .navigate(preferences.workspace === "demo" ? "logs" : "welcome", { replace: true });
        }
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
