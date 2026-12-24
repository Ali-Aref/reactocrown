import { Network, ScrollText } from "lucide-react";
import { ROUTE_BY_ID, type RouteId } from "@/app/navigation";
import { useRouteStore } from "@/app/router";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function UpcomingPage({ routeId }: { routeId: RouteId }) {
  const meta = ROUTE_BY_ID[routeId];
  const navigate = useRouteStore((state) => state.navigate);
  const Icon = meta.icon;
  const sprint = meta.upcomingSprint ?? 0;
  const sprintLabel = `Sprint ${String(sprint).padStart(2, "0")}`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={meta.label}
        badge={
          <Badge
            tone="neutral"
            className="h-[18px] rounded-[3px] px-1.5 font-mono text-[10px] uppercase tracking-[0.04em]"
          >
            Planned · {sprintLabel}
          </Badge>
        }
        description={meta.summary}
      />
      <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto px-5 pb-8 pt-4">
        <div className="w-full max-w-[580px] rounded-[6px] border border-border bg-surface">
          <EmptyState
            icon={Icon}
            title={`${meta.label} arrives in ${sprintLabel}`}
            description={
              <>
                {meta.summary} This sprint intentionally stops at a clear not-yet-implemented state
                rather than showing placeholder metrics or controls that do nothing.
              </>
            }
            action={
              <>
                <Button variant="primary" onClick={() => navigate("logs")}>
                  <ScrollText aria-hidden="true" className="size-3.5" />
                  Open Logs demo
                </Button>
                <Button variant="secondary" onClick={() => navigate("network-requests")}>
                  <Network aria-hidden="true" className="size-3.5" />
                  Open Network demo
                </Button>
              </>
            }
          />
        </div>
      </div>
    </div>
  );
}
