import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { StatusDot } from "@/components/StatusDot";
import { DEMO_LOGS, DEMO_REQUESTS } from "@/features/demo/demo-data";
import { cn } from "@/lib/utils";

function StatusSeparator({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("h-[11px] w-px shrink-0 bg-border", className)} />;
}

export function StatusBar() {
  const port = usePreferencesStore((state) => state.preferences.port);
  const route = useRouteStore((state) => state.route);
  const fixtureEvents = DEMO_LOGS.length + DEMO_REQUESTS.length;

  return (
    <footer
      aria-label="Status bar"
      className="flex h-[26px] shrink-0 select-none items-center gap-3 overflow-hidden border-t border-border bg-sidebar px-3 font-mono text-[11px] leading-4 text-muted"
    >
      <div className="flex shrink-0 items-center gap-1.5">
        <StatusDot tone="warning" />
        <span className="text-secondary">Server not started</span>
      </div>
      <StatusSeparator />
      <div className="shrink-0">Port {port}</div>
      <StatusSeparator />
      <div className="hidden shrink-0 sm:block">0 live devices</div>
      <StatusSeparator className="hidden sm:block" />
      <div className="hidden min-w-0 truncate md:block">
        Session: {route === "welcome" ? "None" : "Demo fixture"}
      </div>
      <div className="min-w-0 flex-1" />
      <div className="hidden shrink-0 lg:block">Capture: unavailable</div>
      <StatusSeparator className="hidden lg:block" />
      <div className="hidden shrink-0 xl:block">{fixtureEvents} fixture events</div>
      <StatusSeparator className="hidden xl:block" />
      <div className="shrink-0">v{__APP_VERSION__}</div>
    </footer>
  );
}
