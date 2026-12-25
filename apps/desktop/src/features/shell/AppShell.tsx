import { useCallback, useEffect, useState } from "react";
import { useRouteStore } from "@/app/router";
import { Toaster } from "@/app/Toaster";
import { CommandsPage } from "@/features/commands/CommandsPage";
import { useConnectionStore } from "@/features/connection/connection-store";
import { DeviceDialog } from "@/features/devices/DeviceDialog";
import { LogsPage } from "@/features/logs/LogsPage";
import { NetworkPage } from "@/features/network/NetworkPage";
import { NavigationPage } from "@/features/navigation/NavigationPage";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { CommandPalette } from "@/features/palette/CommandPalette";
import { QueriesPage } from "@/features/queries/QueriesPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { SessionsPage } from "@/features/sessions/SessionsPage";
import { StatePage } from "@/features/state/StatePage";
import { StoragePage } from "@/features/storage/StoragePage";
import { Sidebar } from "@/features/shell/Sidebar";
import { StatusBar } from "@/features/shell/StatusBar";
import { TitleBar } from "@/features/shell/TitleBar";
import { useKeyboardShortcuts } from "@/features/shell/use-keyboard-shortcuts";
import { UpcomingPage } from "@/features/upcoming/UpcomingPage";
import { WelcomePage } from "@/features/welcome/WelcomePage";

const UPCOMING_ROUTE_IDS = new Set<string>();

function RouteContent() {
  const route = useRouteStore((state) => state.route);

  if (route === "welcome") {
    return <WelcomePage />;
  }
  if (route === "overview") {
    return <OverviewPage />;
  }
  if (route === "logs") {
    return <LogsPage />;
  }
  if (route === "network-requests") {
    return <NetworkPage />;
  }
  if (route === "state") {
    return <StatePage />;
  }
  if (route === "storage") {
    return <StoragePage />;
  }
  if (route === "queries") {
    return <QueriesPage />;
  }
  if (route === "navigation") {
    return <NavigationPage />;
  }
  if (route === "commands") {
    return <CommandsPage />;
  }
  if (route === "sessions") {
    return <SessionsPage />;
  }
  if (route === "settings") {
    return <SettingsPage />;
  }
  if (UPCOMING_ROUTE_IDS.has(route)) {
    return <UpcomingPage routeId={route} />;
  }
  return null;
}

export function AppShell() {
  const route = useRouteStore((state) => state.route);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);

  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), []);

  useKeyboardShortcuts({ openPalette, togglePalette });

  useEffect(() => {
    void useConnectionStore.getState().initialize();
  }, []);

  const openDevicesFromPalette = useCallback(() => {
    setPaletteOpen(false);
    window.setTimeout(() => setDevicesOpen(true), 0);
  }, []);

  const isWelcome = route === "welcome";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <TitleBar onOpenPalette={openPalette} />
      <div className="flex min-h-0 flex-1">
        {!isWelcome ? <Sidebar onOpenDevices={() => setDevicesOpen(true)} /> : null}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <RouteContent />
        </main>
      </div>
      {!isWelcome ? <StatusBar /> : null}

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenDevices={openDevicesFromPalette}
      />
      <DeviceDialog open={devicesOpen} onOpenChange={setDevicesOpen} />
      <Toaster />
    </div>
  );
}
