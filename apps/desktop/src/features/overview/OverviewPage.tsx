import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  LayoutGrid,
  LoaderCircle,
  Monitor,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { useEffect, useMemo } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { releaseSessionQueries } from "@/app/query-client";
import { useRouteStore } from "@/app/router";
import { useWorkspaceTargetStore } from "@/app/workspace-target-store";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
import { FieldList } from "@/components/FieldList";
import { PageHeader } from "@/components/PageHeader";
import { LevelBadge, MethodBadge, RequestStatusBadge } from "@/components/TechnicalBadges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useConnectionStore } from "@/features/connection/connection-store";
import { useNow } from "@/features/connection/use-now";
import { CAPABILITY_LABELS, formatClockFromMs } from "@/features/connection/connection-view";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  ALL_CAPABILITIES,
  resolveActiveLiveDevice,
  resolveActiveStoredSession,
  resolveDeviceIdentityKey,
  sessionDeviceLabel,
} from "@/features/devices/device-context";
import { buildDemoOverview } from "@/features/demo/demo-overview";
import { fetchLogSessions } from "@/features/logs/logs-ipc";
import type { LogRow, LogSessionSummary } from "@/features/logs/log-types";
import { formatEndpoint, formatNetworkDuration } from "@/features/network/network-format";
import type { NetworkRow } from "@/features/network/network-types";
import {
  ChartCard,
  HttpStatusChart,
  MetricPanel,
  RequestActivityChart,
  SeverityDistributionChart,
} from "@/features/overview/OverviewCharts";
import {
  formatAverageDuration,
  formatCompactCount,
  formatOverviewDuration,
  formatOverviewHeadline,
  formatOverviewStart,
  notReported,
} from "@/features/overview/overview-format";
import { fetchSessionOverview } from "@/features/overview/overview-ipc";
import type { SessionOverview } from "@/features/overview/overview-types";
import { formatBytes } from "@/lib/format";
import { describeError } from "@/lib/preferences";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import { cn } from "@/lib/utils";

const SESSION_LIST_LIMIT = 20;

function liveOverviewSummary(
  liveDevice: NonNullable<ReturnType<typeof resolveActiveLiveDevice>>,
  storedEntry: LogSessionSummary | undefined,
): LogSessionSummary {
  return {
    sessionId: liveDevice.sessionId,
    identityKey: resolveDeviceIdentityKey(liveDevice),
    deviceAlias: liveDevice.localAlias ?? null,
    appName: liveDevice.appName,
    appVersion: liveDevice.appVersion,
    deviceName: liveDevice.deviceName ?? liveDevice.name,
    platform: liveDevice.platform,
    osVersion: liveDevice.osVersion,
    clientName: liveDevice.clientName,
    clientVersion: liveDevice.clientVersion,
    startedAtMs: liveDevice.connectedAtMs,
    endedAtMs: liveDevice.disconnectedAtMs,
    logCount: Math.max(storedEntry?.logCount ?? 0, liveDevice.eventsReceived),
    networkCount: storedEntry?.networkCount ?? 0,
    droppedReported: liveDevice.droppedReported,
    lastLogAtMs: storedEntry?.lastLogAtMs ?? liveDevice.lastActivityAtMs,
    lastNetworkAtMs: storedEntry?.lastNetworkAtMs ?? null,
    capabilities: liveDevice.capabilities,
  };
}

function RecentErrorsList({
  errors,
  onOpen,
}: {
  errors: readonly LogRow[];
  onOpen: (row: LogRow) => void;
}) {
  if (errors.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-[3px] border border-dashed border-border bg-background px-3 py-4 text-[11px] leading-4 text-muted">
        <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0 text-success" />
        No error logs captured in this session.
      </div>
    );
  }
  return (
    <ul className="overflow-hidden rounded-[3px] border border-border bg-background">
      {errors.map((row) => (
        <li
          key={`${row.sessionId}-${row.eventId}`}
          className="border-t border-border first:border-t-0"
        >
          <button
            type="button"
            onClick={() => onOpen(row)}
            aria-label={`Open error log: ${row.messagePreview}`}
            className="grid w-full grid-cols-[76px_58px_minmax(0,1fr)] items-center gap-2 px-2.5 py-2 text-left transition-colors duration-100 hover:bg-surface-hover focus-visible:bg-surface-hover"
          >
            <span className="font-mono text-[10px] leading-4 text-muted">
              {formatClockFromMs(row.timestampMs)}
            </span>
            <LevelBadge level={row.level} className="truncate" />
            <span className="min-w-0">
              <span className="block truncate text-[11px] leading-4 text-foreground">
                {row.messagePreview}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 font-mono text-[9px] leading-3 text-muted">
                <span className="truncate">{row.source ?? "source not reported"}</span>
                {row.previewTruncated || row.messageTruncated ? (
                  <span className="shrink-0 text-warning">truncated</span>
                ) : null}
                {row.stackPresent ? <span className="shrink-0">stack</span> : null}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function RecentFailedRequestsList({
  requests,
  onOpen,
}: {
  requests: readonly NetworkRow[];
  onOpen: (row: NetworkRow) => void;
}) {
  if (requests.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-[3px] border border-dashed border-border bg-background px-3 py-4 text-[11px] leading-4 text-muted">
        <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0 text-success" />
        No failed network requests captured in this session.
      </div>
    );
  }
  return (
    <ul className="overflow-hidden rounded-[3px] border border-border bg-background">
      {requests.map((row) => (
        <li
          key={`${row.sessionId}-${row.requestId}`}
          className="border-t border-border first:border-t-0"
        >
          <button
            type="button"
            onClick={() => onOpen(row)}
            aria-label={`Open failed request: ${row.method ?? "Request"} ${formatEndpoint(row.url)}`}
            className="grid w-full grid-cols-[42px_minmax(0,1fr)_84px_58px] items-center gap-2 px-2.5 py-2 text-left transition-colors duration-100 hover:bg-surface-hover focus-visible:bg-surface-hover"
          >
            <MethodBadge method={row.method ?? "—"} />
            <span className="min-w-0">
              <span className="block truncate font-mono text-[11px] leading-4 text-foreground">
                {formatEndpoint(row.url)}
              </span>
              <span className="block truncate font-mono text-[9px] leading-3 text-muted">
                {formatClockFromMs(row.startedAtMs)}
                {row.errorMessage ? ` · ${row.errorMessage}` : ""}
              </span>
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
              <RequestStatusBadge status={row.statusCode} state={row.state} />
            </span>
            <span className="text-right font-mono text-[10px] leading-4 text-muted">
              {formatNetworkDuration(row.durationMs)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function CapabilityIndicatorsCard({ capabilities }: { capabilities: readonly string[] }) {
  const reported = new Set(capabilities);
  const availableCount = ALL_CAPABILITIES.filter((capability) => reported.has(capability)).length;
  return (
    <section className="rounded-[4px] border border-border bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[13px] font-semibold leading-5 text-foreground">
            Reported capabilities
          </h2>
          <p className="mt-0.5 text-[11px] leading-4 text-muted">
            {availableCount} of {ALL_CAPABILITIES.length} first-party integrations reported by this
            client.
          </p>
        </div>
      </div>
      <ul className="mt-2.5 grid grid-cols-2 gap-1.5">
        {ALL_CAPABILITIES.map((capability) => {
          const available = reported.has(capability);
          return (
            <li
              key={capability}
              className={cn(
                "flex items-center gap-1.5 rounded-[3px] border px-2 py-1.5 font-mono text-[10px] leading-4",
                available
                  ? "border-border bg-background text-secondary"
                  : "border-dashed border-border bg-background text-muted opacity-60",
              )}
              title={
                available
                  ? "Reported by the connected client"
                  : "Not reported by this client — inspector unavailable"
              }
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-[5px] shrink-0 rounded-full",
                  available ? "bg-success" : "bg-muted",
                )}
              />
              <span className="min-w-0 flex-1 truncate">{CAPABILITY_LABELS[capability]}</span>
              <span className="shrink-0">{available ? "available" : "not reported"}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OverviewContent({
  overview,
  isDemo,
  isLive,
  liveDevice,
  status,
  nowMs,
  onOpenLogRow,
  onOpenNetworkRow,
}: {
  overview: SessionOverview;
  isDemo: boolean;
  isLive: boolean;
  liveDevice: ReturnType<typeof resolveActiveLiveDevice>;
  status: ReturnType<typeof useConnectionStore.getState>["status"];
  nowMs: number;
  onOpenLogRow: (row: LogRow) => void;
  onOpenNetworkRow: (row: NetworkRow) => void;
}) {
  const session = overview.session;
  const errorCount = overview.logLevels.error;
  const warningCount = overview.logLevels.warning;
  const navigation = useRouteStore((state) => state.navigate);
  const capabilities = isDemo
    ? ["logs", "network"]
    : (liveDevice?.capabilities ?? session.capabilities ?? []);
  const connectedValue = isDemo ? "Not connected" : String(status?.connectedDevices ?? 0);
  const lastActivityMs = Math.max(
    overview.session.lastLogAtMs ?? 0,
    overview.session.lastNetworkAtMs ?? 0,
    liveDevice?.lastActivityAtMs ?? 0,
  );
  const connectionDuration = formatOverviewDuration(
    session,
    isLive && liveDevice ? liveDevice.connectedAtMs : null,
    nowMs,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <section aria-label="Session metrics" className="px-4 pb-1 pt-3">
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <MetricPanel
            label="Total logs"
            value={formatCompactCount(overview.logTotal)}
            hint={`${overview.logLevels.info} info · ${overview.logLevels.debug} debug`}
          />
          <MetricPanel
            label="Errors & warnings"
            value={formatCompactCount(errorCount + warningCount)}
            hint={`${errorCount} error${errorCount === 1 ? "" : "s"} · ${warningCount} warning${
              warningCount === 1 ? "" : "s"
            }`}
          />
          <MetricPanel
            label="Network requests"
            value={formatCompactCount(overview.networkTotal)}
            hint={`${overview.networkPending} pending · ${overview.networkCancelled} cancelled`}
          />
          <MetricPanel
            label="Failed requests"
            value={formatCompactCount(overview.networkFailed)}
            hint={`${overview.statusCounts.clientError} 4xx · ${overview.statusCounts.serverError} 5xx`}
          />
          <MetricPanel
            label="Avg request duration"
            value={formatAverageDuration(overview.networkAverageDurationMs)}
            hint={
              overview.networkAverageDurationMs === null
                ? "No duration reported"
                : `Across ${formatCompactCount(overview.networkTotal)} request${
                    overview.networkTotal === 1 ? "" : "s"
                  }`
            }
          />
          <MetricPanel
            label="Connected devices"
            value={connectedValue}
            hint={isDemo ? "Demo fixture · no server" : "Loopback server now"}
          />
        </dl>
      </section>

      <div className="grid min-h-0 gap-3 p-4 pt-3 lg:grid-cols-[minmax(0,1.55fr)_minmax(280px,0.9fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <ChartCard
            title="Request activity"
            description="Network requests per minute across the latest captured activity window."
          >
            <RequestActivityChart activity={overview.activity} />
          </ChartCard>

          <div className="grid gap-3 md:grid-cols-2">
            <ChartCard
              title="Error & warning distribution"
              description="Captured log severity counts for this session."
            >
              <SeverityDistributionChart levels={overview.logLevels} total={overview.logTotal} />
            </ChartCard>
            <ChartCard
              title="HTTP status distribution"
              description="Mutually exclusive request outcomes from captured metadata."
            >
              <HttpStatusChart counts={overview.statusCounts} total={overview.networkTotal} />
            </ChartCard>
          </div>

          <ChartCard
            title="Recent errors"
            description="Latest error-level logs. Open a row in the Logs inspector."
            action={
              <Button
                variant="ghost"
                size="xs"
                className="h-6 gap-1 px-1.5 text-[11px]"
                onClick={() => navigation("logs")}
              >
                <Terminal aria-hidden="true" className="size-3" />
                Open Logs
              </Button>
            }
          >
            <RecentErrorsList errors={overview.recentErrors} onOpen={onOpenLogRow} />
          </ChartCard>

          <ChartCard
            title="Recent failed requests"
            description="Latest failed, interrupted and 4xx/5xx requests. Opens in the Network Requests inspector."
            action={
              <Button
                variant="ghost"
                size="xs"
                className="h-6 gap-1 px-1.5 text-[11px]"
                onClick={() => navigation("network-requests")}
              >
                <Globe aria-hidden="true" className="size-3" />
                Open Network
              </Button>
            }
          >
            <RecentFailedRequestsList
              requests={overview.recentFailedRequests}
              onOpen={onOpenNetworkRow}
            />
          </ChartCard>
        </div>

        <aside className="flex min-w-0 flex-col gap-3">
          <section className="rounded-[4px] border border-border bg-surface p-3">
            <div className="mb-2.5 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[13px] font-semibold leading-5 text-foreground">
                  Application information
                </h2>
                <p className="mt-0.5 text-[11px] leading-4 text-muted">
                  Captured session and client metadata. Unavailable fields show as Not reported.
                </p>
              </div>
              {isLive ? (
                <Badge tone="success" className="font-mono uppercase">
                  Live
                </Badge>
              ) : null}
            </div>
            <FieldList
              fields={[
                { label: "Application", value: notReported(session.appName) },
                { label: "App version", value: notReported(session.appVersion) },
                {
                  label: "Device model",
                  value: isDemo
                    ? notReported(session.deviceName)
                    : notReported(session.deviceAlias ?? session.deviceName),
                },
                {
                  label: "Device ID",
                  value: notReported(session.deviceId ?? liveDevice?.deviceId ?? null),
                },
                { label: "Platform", value: notReported(session.platform) },
                { label: "OS version", value: notReported(session.osVersion) },
                {
                  label: "React Native version",
                  value: notReported(session.runtimeVersion ?? liveDevice?.runtimeVersion ?? null),
                },
                { label: "Expo SDK version", value: "Not reported" },
                {
                  label: "Client SDK",
                  value: `${session.clientName} ${session.clientVersion}`,
                },
                { label: "Connection duration", value: connectionDuration },
                { label: "Session start", value: formatOverviewStart(session.startedAtMs) },
                {
                  label: "Last activity",
                  value:
                    lastActivityMs > 0 ? formatFullTimestampMs(lastActivityMs) : "Not reported",
                },
                { label: "Session ID", value: session.sessionId, mono: true },
              ]}
            />
          </section>

          <CapabilityIndicatorsCard capabilities={capabilities} />

          <section className="rounded-[4px] border border-border bg-surface p-3">
            <h2 className="text-[13px] font-semibold leading-5 text-foreground">
              Transferred data
            </h2>
            <p className="mt-1 text-[11px] leading-4 text-muted">
              Response body bytes reported by the SDK. Missing sizes are not estimated.
            </p>
            <div className="mt-2 font-display text-[20px] font-semibold leading-[26px] text-foreground">
              {formatBytes(overview.networkTransferredBytes)}
            </div>
            <p className="mt-0.5 font-mono text-[10px] leading-4 text-muted">
              {overview.networkTotal} request{overview.networkTotal === 1 ? "" : "s"} ·{" "}
              {sessionDeviceLabel(session)}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

export function OverviewPage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const status = useConnectionStore((state) => state.status);
  const liveLogRevision = useConnectionStore((state) => state.liveLogRevision);
  const liveNetworkRevision = useConnectionStore((state) => state.liveNetworkRevision);
  const activeSelection = useActiveDeviceStore((state) => state.selection);
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const navigate = useRouteStore((state) => state.navigate);
  const openLogTarget = useWorkspaceTargetStore((state) => state.openLog);
  const openNetworkTarget = useWorkspaceTargetStore((state) => state.openNetwork);
  const nowMs = useNow(1000);
  const demoOverview = useMemo(() => buildDemoOverview(), []);

  const liveDevice = resolveActiveLiveDevice(status, activeSelection);

  const sessionsQuery = useQuery({
    queryKey: ["log-sessions"],
    queryFn: () => fetchLogSessions(SESSION_LIST_LIMIT),
    enabled: isDesktop,
    staleTime: 2_000,
    gcTime: 30_000,
    retry: 1,
  });
  const refetchSessions = sessionsQuery.refetch;
  const storedSessions = sessionsQuery.data ?? [];
  const liveStoredEntry = liveDevice
    ? storedSessions.find((session) => session.sessionId === liveDevice.sessionId)
    : undefined;
  const liveSummary = liveDevice ? liveOverviewSummary(liveDevice, liveStoredEntry) : null;
  const activeStored = resolveActiveStoredSession(storedSessions, liveDevice, activeSelection);

  let selectedSession: LogSessionSummary | null = null;
  let isLive = false;
  let isDemo = false;
  if (liveDevice && liveSummary) {
    selectedSession = liveSummary;
    isLive = true;
  } else if (activeStored) {
    selectedSession = activeStored;
  } else if (activeSelection) {
    selectedSession = null;
  } else if (storedSessions[0]) {
    selectedSession = storedSessions[0];
  } else if (!isDesktop || workspace === "demo") {
    isDemo = true;
    selectedSession = demoOverview.session;
  }

  const sessionId = selectedSession?.sessionId ?? null;
  const overviewQuery = useQuery({
    queryKey: ["overview", sessionId ?? "none"],
    queryFn: () => fetchSessionOverview(sessionId ?? ""),
    enabled: isDesktop && !isDemo && sessionId !== null,
    staleTime: 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  useEffect(() => {
    if (!isDesktop || isDemo) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchSessions();
      if (sessionId) {
        void queryClient.invalidateQueries({ queryKey: ["overview", sessionId] });
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [
    isDesktop,
    isDemo,
    liveLogRevision,
    liveNetworkRevision,
    sessionId,
    queryClient,
    refetchSessions,
  ]);

  useEffect(() => {
    if (!sessionId || sessionId === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, sessionId, ["overview"]);
    };
  }, [sessionId, queryClient]);

  const overview = isDemo ? demoOverview : (overviewQuery.data ?? null);

  const handleOpenLogRow = (row: LogRow) => {
    const targetSessionId = row.sessionId || sessionId || "";
    if (!targetSessionId) {
      return;
    }
    openLogTarget({
      sessionId: row.sessionId === "demo-fixture" ? "demo-fixture" : targetSessionId,
      eventId: row.eventId,
    });
    navigate("logs");
  };

  const handleOpenNetworkRow = (row: NetworkRow) => {
    const targetSessionId = row.sessionId || sessionId || "";
    if (!targetSessionId) {
      return;
    }
    openNetworkTarget({
      sessionId: row.sessionId === "demo-fixture" ? "demo-fixture" : targetSessionId,
      requestId: row.requestId,
    });
    navigate("network-requests");
  };

  const badge = isDemo ? (
    <DemoFixtureBadge />
  ) : isLive ? (
    <Badge tone="success" className="font-mono uppercase tracking-[0.04em]">
      Live
    </Badge>
  ) : selectedSession ? (
    <Badge tone="neutral" className="font-mono uppercase tracking-[0.04em]">
      History
    </Badge>
  ) : null;

  const body = (() => {
    if (isDesktop && !isDemo && selectedSession === null) {
      if (sessionsQuery.isPending && !liveDevice) {
        return (
          <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            Loading local sessions…
          </div>
        );
      }
      if (sessionsQuery.isError) {
        return (
          <EmptyState
            icon={AlertTriangle}
            title="Local session storage unavailable"
            description={describeError(
              sessionsQuery.error,
              "Session metadata could not be read from local storage.",
            )}
            action={
              <Button variant="secondary" size="sm" onClick={() => void refetchSessions()}>
                Retry
              </Button>
            }
          />
        );
      }
      return (
        <EmptyState
          icon={LayoutGrid}
          title="No debugging session selected"
          description="Connect a development build with the ReactoCrown SDK using the pairing credential in Connection setup. Live metrics, recent errors and failed requests appear here for the active device."
          action={
            <>
              <Button variant="primary" size="sm" onClick={() => navigate("welcome")}>
                <Monitor aria-hidden="true" className="size-3.5" />
                Connection setup
              </Button>
              <Button variant="secondary" size="sm" onClick={() => navigate("logs")}>
                <Terminal aria-hidden="true" className="size-3.5" />
                Open Logs
              </Button>
            </>
          }
        />
      );
    }

    if (!isDemo && overviewQuery.isPending) {
      return (
        <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          Loading session overview from local storage…
        </div>
      );
    }

    if (!isDemo && overviewQuery.isError) {
      return (
        <EmptyState
          icon={AlertTriangle}
          title="Overview could not be loaded"
          description={describeError(
            overviewQuery.error,
            "The local session aggregates could not be read.",
          )}
          action={
            <Button variant="secondary" size="sm" onClick={() => void overviewQuery.refetch()}>
              Retry
            </Button>
          }
        />
      );
    }

    if (!overview) {
      return null;
    }

    return (
      <OverviewContent
        overview={overview}
        isDemo={isDemo}
        isLive={isLive}
        liveDevice={liveDevice}
        status={status}
        nowMs={nowMs}
        onOpenLogRow={handleOpenLogRow}
        onOpenNetworkRow={handleOpenNetworkRow}
      />
    );
  })();

  const canRefresh = isDesktop && !isDemo && selectedSession !== null;
  const refreshing = overviewQuery.isFetching || sessionsQuery.isFetching;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Overview"
        badge={badge}
        subtitleMono
        description={formatOverviewHeadline(selectedSession, isDemo)}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Refresh overview"
              disabled={!canRefresh || refreshing}
              onClick={() => {
                void sessionsQuery.refetch();
                void overviewQuery.refetch();
              }}
              className="h-[30px] gap-1.5 px-2.5"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("size-3.5", refreshing && "motion-safe:animate-spin")}
              />
              Refresh
            </Button>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Open Logs inspector"
              onClick={() => navigate("logs")}
              className="h-[30px] gap-1.5 px-2.5"
            >
              <Terminal aria-hidden="true" className="size-3.5" />
              Logs
            </Button>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Open Network Requests inspector"
              onClick={() => navigate("network-requests")}
              className="h-[30px] gap-1.5 px-2.5"
            >
              <Globe aria-hidden="true" className="size-3.5" />
              Network
            </Button>
          </>
        }
      />

      {isDesktop && status?.storage && (!status.storage.ok || status.storage.error) ? (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-1.5 border-b border-error/30 bg-surface px-4 py-1.5 text-[11px] leading-4 text-error"
        >
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">
            Local storage issue: {status.storage.error ?? "Unknown storage error."}
            {status.storage.droppedWrites > 0
              ? ` · ${status.storage.droppedWrites} write${
                  status.storage.droppedWrites === 1 ? "" : "s"
                } dropped`
              : ""}
          </span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">{body}</div>
    </div>
  );
}
