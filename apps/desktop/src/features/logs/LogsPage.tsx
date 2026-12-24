import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Download,
  History,
  LoaderCircle,
  Monitor,
  Terminal,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { releaseSessionQueries } from "@/app/query-client";
import { useWorkspaceTargetStore } from "@/app/workspace-target-store";
import { pushToast } from "@/app/toast-store";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Select, type SelectOption } from "@/components/ui/select";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useConnectionStore } from "@/features/connection/connection-store";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  resolveActiveLiveDevice,
  resolveActiveStoredSession,
  resolveDeviceIdentityKey,
} from "@/features/devices/device-context";
import { formatLogHeadline, formatSessionOptionLabel } from "@/features/logs/log-format";
import { clearSessionLogs, exportSessionLogs, fetchLogSessions } from "@/features/logs/logs-ipc";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { LogsWorkspace } from "@/features/logs/LogsWorkspace";
import { useLogsSelectionStore } from "@/features/logs/logs-selection-store";
import { DEMO_LOGS, DEMO_REQUESTS } from "@/features/demo/demo-data";
import { describeError } from "@/lib/preferences";

const SESSION_LIST_LIMIT = 20;

export function LogsPage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const status = useConnectionStore((state) => state.status);
  const liveLogRevision = useConnectionStore((state) => state.liveLogRevision);
  const lostLiveLogs = useConnectionStore((state) => state.lostLiveLogs);
  const activeDeviceSelection = useActiveDeviceStore((state) => state.selection);
  const activeSelectionKey = activeDeviceSelection
    ? `${activeDeviceSelection.identityKey}|${activeDeviceSelection.sessionId ?? ""}`
    : "auto";
  const liveDevice = resolveActiveLiveDevice(status, activeDeviceSelection);
  const activeLiveSessionId = liveDevice?.sessionId ?? null;
  const logTarget = useWorkspaceTargetStore((state) => state.logTarget);
  const clearLogTarget = useWorkspaceTargetStore((state) => state.clearLogTarget);

  const [selection, setSelection] = useState("auto");
  const [deepLinkEventId, setDeepLinkEventId] = useState<string | null>(null);
  const [pausedSessionId, setPausedSessionId] = useState<string | null>(null);
  const [clearRevision, setClearRevision] = useState(0);
  const [clearTargetSessionId, setClearTargetSessionId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [handledActiveSelectionKey, setHandledActiveSelectionKey] = useState(activeSelectionKey);
  const [handledLogTarget, setHandledLogTarget] = useState<typeof logTarget>(null);
  if (handledActiveSelectionKey !== activeSelectionKey) {
    setHandledActiveSelectionKey(activeSelectionKey);
    setSelection("auto");
    setDeepLinkEventId(null);
    setPausedSessionId(null);
    setClearTargetSessionId(null);
  }
  if (logTarget && handledLogTarget !== logTarget) {
    setHandledLogTarget(logTarget);
    setSelection(logTarget.sessionId === "demo-fixture" ? "demo" : logTarget.sessionId);
    setDeepLinkEventId(logTarget.eventId);
    setPausedSessionId(null);
    setClearTargetSessionId(null);
  }
  useEffect(() => {
    if (logTarget && handledLogTarget === logTarget) {
      clearLogTarget();
    }
  }, [logTarget, handledLogTarget, clearLogTarget]);

  const sessionsQuery = useQuery({
    queryKey: ["log-sessions"],
    queryFn: () => fetchLogSessions(SESSION_LIST_LIMIT),
    enabled: isDesktop,
    staleTime: 2_000,
    gcTime: 30_000,
    retry: 1,
  });
  const refetchSessions = sessionsQuery.refetch;

  // Refresh session counts when a live session starts or logs flow in.
  useEffect(() => {
    if (!isDesktop || !activeLiveSessionId) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchSessions();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isDesktop, activeLiveSessionId, refetchSessions]);

  useEffect(() => {
    if (!isDesktop) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchSessions();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isDesktop, liveLogRevision, clearRevision, refetchSessions]);

  const storedSessions = sessionsQuery.data ?? [];
  const liveSessionEntry = activeLiveSessionId
    ? storedSessions.find((session) => session.sessionId === activeLiveSessionId)
    : undefined;
  const liveSummary: LogSessionSummary | null = liveDevice
    ? {
        sessionId: liveDevice.sessionId,
        identityKey: liveDevice.identityKey ?? resolveDeviceIdentityKey(liveDevice),
        deviceAlias: liveDevice.localAlias ?? null,
        capabilities: liveDevice.capabilities,
        deviceId: liveDevice.deviceId,
        runtimeVersion: liveDevice.runtimeVersion,
        appName: liveDevice.appName,
        appVersion: liveDevice.appVersion,
        deviceName: liveDevice.deviceName ?? liveDevice.name,
        platform: liveDevice.platform,
        osVersion: liveDevice.osVersion,
        clientName: liveDevice.clientName,
        clientVersion: liveDevice.clientVersion,
        startedAtMs: liveDevice.connectedAtMs,
        endedAtMs: liveDevice.disconnectedAtMs,
        logCount: Math.max(liveSessionEntry?.logCount ?? 0, liveDevice.eventsReceived),
        networkCount: liveSessionEntry?.networkCount ?? 0,
        droppedReported: liveDevice.droppedReported,
        lastLogAtMs: liveDevice.lastActivityAtMs,
        lastNetworkAtMs: liveSessionEntry?.lastNetworkAtMs ?? null,
      }
    : null;
  const mergedSessions: LogSessionSummary[] = [
    ...(liveSummary ? [liveSummary] : []),
    ...storedSessions.filter((session) => session.sessionId !== liveSummary?.sessionId),
  ];

  const activeStoredForSelection = resolveActiveStoredSession(
    mergedSessions,
    liveDevice,
    activeDeviceSelection,
  );
  let resolvedValue: string | null = null;
  if (selection === "demo") {
    resolvedValue = "demo";
  } else if (selection !== "auto") {
    if (mergedSessions.some((session) => session.sessionId === selection)) {
      resolvedValue = selection;
    } else if (!sessionsQuery.isPending) {
      if (activeLiveSessionId) {
        resolvedValue = activeLiveSessionId;
      } else if (mergedSessions[0]) {
        resolvedValue = mergedSessions[0].sessionId;
      } else if (!isDesktop) {
        resolvedValue = "demo";
      }
    }
  } else if (activeLiveSessionId) {
    resolvedValue = activeLiveSessionId;
  } else if (activeStoredForSelection) {
    resolvedValue = activeStoredForSelection.sessionId;
  } else if (activeDeviceSelection) {
    resolvedValue = null;
  } else if (mergedSessions[0]) {
    resolvedValue = mergedSessions[0].sessionId;
  } else if (!isDesktop || workspace === "demo") {
    resolvedValue = "demo";
  }

  const isDemo = resolvedValue === "demo";
  const selectedSession =
    resolvedValue && !isDemo
      ? (mergedSessions.find((session) => session.sessionId === resolvedValue) ?? null)
      : null;
  const isStorage = isDesktop && !isDemo && selectedSession !== null;
  const isLive = isStorage && selectedSession?.sessionId === activeLiveSessionId;
  const paused = pausedSessionId !== null && pausedSessionId === resolvedValue && isLive;
  const clearOpen = clearTargetSessionId !== null && clearTargetSessionId === resolvedValue;
  const setPaused = (value: boolean) => {
    setPausedSessionId(value ? resolvedValue : null);
  };
  const setClearOpen = (open: boolean) => {
    setClearTargetSessionId(open ? resolvedValue : null);
  };

  const sessionOptions: SelectOption[] = [
    ...mergedSessions.map((session) => ({
      value: session.sessionId,
      label: `${session.sessionId === activeLiveSessionId ? "Live · " : ""}${formatSessionOptionLabel(session)}`,
    })),
    { value: "demo", label: "Demo fixture (fictional)" },
  ];

  const canManageSession = isDesktop && isStorage && selectedSession !== null;
  const hasSessionRows = selectedSession !== null && (selectedSession.logCount > 0 || isLive);
  const canExport = canManageSession && hasSessionRows;
  const canClear = canManageSession && hasSessionRows;

  const handleSelectSession = (value: string) => {
    setSelection(value);
    setClearTargetSessionId(null);
    setPausedSessionId(null);
  };

  const handleExport = async () => {
    if (!selectedSession || exporting) {
      return;
    }
    setExporting(true);
    try {
      const result = await exportSessionLogs(selectedSession.sessionId);
      pushToast({
        title: "Logs exported",
        description: `${result.logCount} sanitized log${result.logCount === 1 ? "" : "s"} written to ${result.path}${
          result.truncated ? " · export limit reached" : ""
        }`,
        variant: "info",
      });
    } catch (error) {
      pushToast({
        title: "Export failed",
        description: describeError(error, "The sanitized log export could not be written."),
        variant: "error",
      });
    } finally {
      setExporting(false);
    }
  };

  const handleClear = async () => {
    if (!selectedSession || clearing) {
      return;
    }
    setClearing(true);
    try {
      const result = await clearSessionLogs(selectedSession.sessionId);
      setClearTargetSessionId(null);
      queryClient.removeQueries({ queryKey: ["logs"] });
      queryClient.removeQueries({ queryKey: ["log-detail"] });
      setClearRevision((revision) => revision + 1);
      pushToast({
        title: "Logs cleared",
        description: `Removed ${result.cleared} log${result.cleared === 1 ? "" : "s"} from this session. Other sessions are unchanged.`,
        variant: "info",
      });
      await refetchSessions();
    } catch (error) {
      pushToast({
        title: "Clear failed",
        description: describeError(error, "The selected session's logs could not be cleared."),
        variant: "error",
      });
    } finally {
      setClearing(false);
    }
  };

  const badge = isDemo ? (
    <DemoFixtureBadge />
  ) : isLive ? (
    <>
      <Badge tone="success" className="font-mono uppercase tracking-[0.04em]">
        Live
      </Badge>
      {paused ? (
        <Badge tone="warning" className="font-mono uppercase tracking-[0.04em]">
          Paused
        </Badge>
      ) : null}
    </>
  ) : selectedSession ? (
    <Badge tone="neutral" className="font-mono uppercase tracking-[0.04em]">
      History
    </Badge>
  ) : null;

  const setLogsContext = useLogsSelectionStore((state) => state.setContext);
  const contextSessionId = selectedSession?.sessionId ?? null;
  const contextAppName = selectedSession?.appName ?? null;
  const contextAppVersion = selectedSession?.appVersion ?? null;
  const contextDeviceName = selectedSession?.deviceAlias ?? selectedSession?.deviceName ?? null;
  const contextPlatform = selectedSession?.platform ?? null;
  const contextStartedAt = selectedSession?.startedAtMs ?? 0;
  const contextLogCount = selectedSession?.logCount ?? 0;
  const contextNetworkCount = selectedSession?.networkCount ?? 0;

  useEffect(() => {
    if (resolvedValue && isDemo) {
      setLogsContext({
        sessionId: "demo-fixture",
        appName: "Ledger Lantern (Demo)",
        appVersion: null,
        deviceName: "Pixel 8 Emulator (fictional)",
        platform: "Android",
        startedAtMs: DEMO_LOGS[0] ? Date.parse(DEMO_LOGS[0].timestamp) : 0,
        logCount: DEMO_LOGS.length,
        networkCount: DEMO_REQUESTS.length,
        isDemo: true,
        isLive: false,
      });
    } else if (contextSessionId) {
      setLogsContext({
        sessionId: contextSessionId,
        appName: contextAppName,
        appVersion: contextAppVersion,
        deviceName: contextDeviceName,
        platform: contextPlatform,
        startedAtMs: contextStartedAt,
        logCount: contextLogCount,
        networkCount: contextNetworkCount,
        isDemo: false,
        isLive,
      });
    } else {
      setLogsContext(null);
    }
    return () => {
      setLogsContext(null);
    };
  }, [
    resolvedValue,
    isDemo,
    isLive,
    contextSessionId,
    contextAppName,
    contextAppVersion,
    contextDeviceName,
    contextPlatform,
    contextStartedAt,
    contextLogCount,
    contextNetworkCount,
    setLogsContext,
  ]);

  useEffect(() => {
    if (!resolvedValue || resolvedValue === "demo" || resolvedValue === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, resolvedValue, ["logs", "log-detail", "overview"]);
    };
  }, [resolvedValue, queryClient]);

  const storageIssue =
    status?.storage && (!status.storage.ok || status.storage.error) ? status.storage : null;

  const body = (() => {
    if (isDesktop && sessionsQuery.isPending && resolvedValue === null) {
      return (
        <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          Loading local sessions…
        </div>
      );
    }
    if (isDesktop && sessionsQuery.isError && resolvedValue === null) {
      return (
        <EmptyState
          icon={AlertTriangle}
          title="Local log storage unavailable"
          description={describeError(
            sessionsQuery.error,
            "Persisted logs could not be read from local storage.",
          )}
          action={
            <Button variant="secondary" size="sm" onClick={() => void refetchSessions()}>
              Retry
            </Button>
          }
        />
      );
    }
    if (!resolvedValue) {
      if (!isDesktop) {
        return (
          <EmptyState
            icon={Monitor}
            title="Desktop app required"
            description="Persistent Logs run in the native ReactoCrown desktop app. Browser preview does not read or create the local log database."
          />
        );
      }
      return (
        <EmptyState
          icon={Terminal}
          title="No logs captured yet"
          description="Connect a development build with the ReactoCrown SDK to capture persisted logs. You can also inspect the clearly labeled fictional demo fixture."
          action={
            <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
              Open demo fixture
            </Button>
          }
        />
      );
    }
    return (
      <LogsWorkspace
        key={`${resolvedValue}-${clearRevision}`}
        initialSelectedEventId={deepLinkEventId}
        session={selectedSession}
        isDemo={isDemo}
        isStorage={isStorage}
        live={isLive}
        liveDevice={liveDevice}
        storageHealth={isDesktop ? (status?.storage ?? null) : null}
        statusDropped={status?.totalDropped ?? 0}
        lostLiveLogs={lostLiveLogs}
        liveRevision={liveLogRevision}
        paused={paused}
        onPausedChange={setPaused}
      />
    );
  })();

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Logs"
        badge={badge}
        subtitleMono
        description={formatLogHeadline(selectedSession, isDemo)}
        actions={
          <>
            {resolvedValue ? (
              <Select
                ariaLabel="Select log session"
                value={resolvedValue}
                onValueChange={handleSelectSession}
                options={sessionOptions}
                leadingIcon={<History aria-hidden="true" className="size-3.5" />}
                className="h-[30px] w-[232px] border-border bg-surface-elevated px-2 text-[12px]"
              />
            ) : (
              <span
                aria-label="Select log session"
                className="inline-flex h-[30px] w-[232px] items-center gap-1.5 rounded-[4px] border border-border bg-surface-elevated px-2 text-[12px] text-muted opacity-70"
              >
                <History aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">No session selected</span>
              </span>
            )}
            <span
              title={
                canExport
                  ? "Write a sanitized log export to the app data exports folder"
                  : isDemo
                    ? "Demo fixture rows are fictional and cannot be exported."
                    : "Connect a live session or reopen a stored session with logs first."
              }
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={!canExport || exporting}
                aria-label="Export logs"
                onClick={() => void handleExport()}
                className="h-[30px] gap-1.5 px-2.5"
              >
                {exporting ? (
                  <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                ) : (
                  <Download aria-hidden="true" className="size-3.5" />
                )}
                Export
              </Button>
            </span>
            <span
              title={
                canClear
                  ? "Permanently clear logs for only the selected session"
                  : isDemo
                    ? "Demo fixture rows are fictional and cannot be cleared."
                    : "No stored logs to clear in this session."
              }
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={!canClear || clearing}
                aria-label="Clear logs"
                onClick={() => setClearOpen(true)}
                className="h-[30px] gap-1.5 px-2.5"
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
                Clear
              </Button>
            </span>
          </>
        }
      />

      {isDesktop && storageIssue && resolvedValue ? (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-1.5 border-b border-error/30 bg-surface px-4 py-1.5 text-[11px] leading-4 text-error"
        >
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">
            Local log storage issue: {storageIssue.error ?? "Unknown storage error."}
            {storageIssue.droppedWrites > 0
              ? ` · ${storageIssue.droppedWrites} log write${storageIssue.droppedWrites === 1 ? "" : "s"} dropped`
              : ""}
          </span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">{body}</div>

      <Dialog
        open={clearOpen}
        onOpenChange={(open) => {
          if (!clearing) {
            setClearTargetSessionId(open ? resolvedValue : null);
          }
        }}
      >
        <DialogContent className="w-[min(520px,calc(100vw-32px))]">
          <DialogHeader
            title="Clear logs for this session?"
            description={`This permanently deletes ${selectedSession?.logCount ?? 0} stored log${
              (selectedSession?.logCount ?? 0) === 1 ? "" : "s"
            } from ${
              selectedSession?.appName ?? selectedSession?.deviceName ?? "the selected session"
            } on this device. Capture continues for new logs and other sessions are not affected.`}
          />
          <DialogBody>
            <p className="text-[12px] leading-relaxed text-secondary">
              Clearing removes rows from the local SQLite log store only. It is not a guarantee of
              forensic erasure. Sanitized exports already written to disk are not modified.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              disabled={clearing}
              onClick={() => setClearTargetSessionId(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={clearing}
              onClick={() => void handleClear()}
              className="gap-1.5 border-error bg-error text-primary-foreground hover:border-error hover:bg-error hover:opacity-90"
            >
              {clearing ? (
                <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
              ) : (
                <Trash2 aria-hidden="true" className="size-3.5" />
              )}
              Clear logs
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
