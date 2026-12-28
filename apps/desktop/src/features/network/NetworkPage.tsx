import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, History, LoaderCircle, SearchX } from "lucide-react";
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
import { DEMO_LOGS, DEMO_REQUESTS } from "@/features/demo/demo-data";
import { useLogsSelectionStore } from "@/features/logs/logs-selection-store";
import type { LogSessionSummary } from "@/features/logs/log-types";
import type { LiveDevice } from "@/features/connection/connection-types";
import { NetworkWorkspace } from "@/features/network/NetworkWorkspace";
import {
  formatNetworkHeadline,
  formatNetworkSessionOptionLabel,
} from "@/features/network/network-format";
import {
  clearSessionNetwork,
  exportNetworkRequest,
  exportSessionNetwork,
  setNetworkPreservation,
} from "@/features/network/network-ipc";
import type { NetworkDetail } from "@/features/network/network-types";
import { fetchLogSessions } from "@/features/logs/logs-ipc";
import { describeError } from "@/lib/preferences";

const SESSION_LIST_LIMIT = 20;

function liveSessionSummary(
  liveDevice: LiveDevice,
  storedEntry: LogSessionSummary | undefined,
): LogSessionSummary {
  return {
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
    logCount: storedEntry?.logCount ?? 0,
    networkCount: storedEntry?.networkCount ?? 0,
    websocketCount: storedEntry?.websocketCount ?? 0,
    droppedReported: liveDevice.droppedReported,
    lastLogAtMs: storedEntry?.lastLogAtMs ?? null,
    lastNetworkAtMs: storedEntry?.lastNetworkAtMs ?? liveDevice.lastActivityAtMs,
  };
}

export function NetworkPage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const preserveNetworkRequests = usePreferencesStore(
    (state) => state.preferences.preserveNetworkRequests,
  );
  const updatePreferences = usePreferencesStore((state) => state.update);
  const status = useConnectionStore((state) => state.status);
  const liveNetworkRevision = useConnectionStore((state) => state.liveNetworkRevision);
  const activeDeviceSelection = useActiveDeviceStore((state) => state.selection);
  const activeSelectionKey = activeDeviceSelection
    ? `${activeDeviceSelection.identityKey}|${activeDeviceSelection.sessionId ?? ""}`
    : "auto";
  const liveDevice = resolveActiveLiveDevice(status, activeDeviceSelection);
  const activeLiveSessionId = liveDevice?.sessionId ?? null;
  const networkTarget = useWorkspaceTargetStore((state) => state.networkTarget);
  const clearNetworkTarget = useWorkspaceTargetStore((state) => state.clearNetworkTarget);

  const [selection, setSelection] = useState("auto");
  const [deepLinkRequestId, setDeepLinkRequestId] = useState<string | null>(null);
  const [pausedSessionId, setPausedSessionId] = useState<string | null>(null);
  const [clearRevision, setClearRevision] = useState(0);
  const [clearTargetSessionId, setClearTargetSessionId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingRequestId, setExportingRequestId] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ["network-sessions"],
    queryFn: () => fetchLogSessions(SESSION_LIST_LIMIT),
    enabled: isDesktop,
    staleTime: 2_000,
    gcTime: 30_000,
    retry: 1,
  });
  const refetchSessions = sessionsQuery.refetch;

  const [handledActiveSelectionKey, setHandledActiveSelectionKey] = useState(activeSelectionKey);
  const [handledNetworkTarget, setHandledNetworkTarget] = useState<typeof networkTarget>(null);
  if (handledActiveSelectionKey !== activeSelectionKey) {
    setHandledActiveSelectionKey(activeSelectionKey);
    setSelection("auto");
    setDeepLinkRequestId(null);
    setClearTargetSessionId(null);
    setPausedSessionId(null);
  }
  if (networkTarget && handledNetworkTarget !== networkTarget) {
    setHandledNetworkTarget(networkTarget);
    setSelection(networkTarget.sessionId === "demo-fixture" ? "demo" : networkTarget.sessionId);
    setDeepLinkRequestId(networkTarget.requestId);
    setClearTargetSessionId(null);
    setPausedSessionId(null);
  }
  useEffect(() => {
    if (networkTarget && handledNetworkTarget === networkTarget) {
      clearNetworkTarget();
    }
  }, [networkTarget, handledNetworkTarget, clearNetworkTarget]);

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
  }, [isDesktop, liveNetworkRevision, clearRevision, refetchSessions]);

  const storedSessions = sessionsQuery.data ?? [];
  const liveSessionEntry = activeLiveSessionId
    ? storedSessions.find((session) => session.sessionId === activeLiveSessionId)
    : undefined;
  const liveSummary = liveDevice ? liveSessionSummary(liveDevice, liveSessionEntry) : null;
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
      label: `${session.sessionId === activeLiveSessionId ? "Live · " : ""}${formatNetworkSessionOptionLabel(session)}`,
    })),
    { value: "demo", label: "Demo fixture (fictional)" },
  ];

  const canExportSession =
    isStorage &&
    selectedSession !== null &&
    (selectedSession.networkCount > 0 || (selectedSession.websocketCount ?? 0) > 0);
  const canClear = canExportSession;

  const handleSelectSession = (value: string) => {
    setSelection(value);
    setClearTargetSessionId(null);
    setPausedSessionId(null);
  };

  const handlePreserveChange = (enabled: boolean) => {
    updatePreferences({ preserveNetworkRequests: enabled });
    if (!isDesktop) {
      return;
    }
    void setNetworkPreservation(enabled).catch((error: unknown) => {
      updatePreferences({ preserveNetworkRequests: !enabled });
      pushToast({
        title: "Preservation preference was not applied",
        description: describeError(
          error,
          "The local server could not update request preservation.",
        ),
        variant: "error",
      });
    });
  };

  const handleExportSession = async () => {
    if (!selectedSession || exporting) {
      return;
    }
    setExporting(true);
    try {
      const result = await exportSessionNetwork(selectedSession.sessionId);
      pushToast({
        title: "Requests exported",
        description: `${result.requestCount} request${result.requestCount === 1 ? "" : "s"} written to ${result.path}${
          result.truncated ? " · export limit reached" : ""
        }`,
        variant: "info",
      });
    } catch (error) {
      pushToast({
        title: "Export failed",
        description: describeError(error, "The request export could not be written."),
        variant: "error",
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExportRequest = async (detail: NetworkDetail) => {
    if (!selectedSession || exportingRequestId) {
      return;
    }
    setExportingRequestId(detail.requestId);
    try {
      const result = await exportNetworkRequest(selectedSession.sessionId, detail.requestId);
      pushToast({
        title: "Request exported",
        description: `Request written to ${result.path}`,
        variant: "info",
      });
    } catch (error) {
      pushToast({
        title: "Request export failed",
        description: describeError(error, "The request could not be exported."),
        variant: "error",
      });
    } finally {
      setExportingRequestId(null);
    }
  };

  const handleClear = async () => {
    if (!selectedSession || clearing) {
      return;
    }
    setClearing(true);
    try {
      const result = await clearSessionNetwork(selectedSession.sessionId);
      setClearTargetSessionId(null);
      queryClient.removeQueries({ queryKey: ["network"] });
      queryClient.removeQueries({ queryKey: ["network-detail"] });
      setClearRevision((revision) => revision + 1);
      pushToast({
        title: "Requests cleared",
        description: `Removed ${result.cleared} request${result.cleared === 1 ? "" : "s"} from this session. Logs and other sessions are unchanged.`,
        variant: "info",
      });
      await refetchSessions();
    } catch (error) {
      pushToast({
        title: "Clear failed",
        description: describeError(error, "The selected session's requests could not be cleared."),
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

  const setSelectionContext = useLogsSelectionStore((state) => state.setContext);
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
      setSelectionContext({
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
      setSelectionContext({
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
      setSelectionContext(null);
    }
    return () => {
      setSelectionContext(null);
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
    setSelectionContext,
  ]);

  useEffect(() => {
    if (!resolvedValue || resolvedValue === "demo" || resolvedValue === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, resolvedValue, ["network", "network-detail", "overview"]);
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
          title="Local request storage unavailable"
          description={describeError(
            sessionsQuery.error,
            "Persisted network requests could not be read from local storage.",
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
            icon={SearchX}
            title="Desktop app required"
            description="Persistent Network Requests run in the native ReactoCrown desktop app. Browser preview does not read or create the local database."
          />
        );
      }
      return (
        <EmptyState
          icon={SearchX}
          title="No requests captured yet"
          description="Connect a development build with network capture enabled and make a request. You can also inspect the clearly labeled fictional demo fixture."
          action={
            <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
              Open demo fixture
            </Button>
          }
        />
      );
    }
    return (
      <NetworkWorkspace
        key={`${resolvedValue}-${clearRevision}`}
        initialSelectedRequestId={deepLinkRequestId}
        session={selectedSession}
        isDemo={isDemo}
        isStorage={isStorage}
        live={isLive}
        liveDevice={liveDevice}
        storageHealth={isDesktop ? (status?.storage ?? null) : null}
        statusDropped={status?.totalDropped ?? 0}
        liveRevision={liveNetworkRevision}
        paused={paused}
        onPausedChange={setPaused}
        preserveRequests={preserveNetworkRequests}
        onPreserveChange={handlePreserveChange}
        preserveDisabled={isDemo || !isDesktop}
        canClear={canClear}
        onClearRequest={() => setClearOpen(true)}
        onExportRequest={(detail) => void handleExportRequest(detail)}
        exportingRequestId={exportingRequestId}
      />
    );
  })();

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Network Requests"
        badge={badge}
        subtitleMono
        description={formatNetworkHeadline(selectedSession, isDemo)}
        actions={
          <>
            {resolvedValue ? (
              <Select
                ariaLabel="Select network session"
                value={resolvedValue}
                onValueChange={handleSelectSession}
                options={sessionOptions}
                leadingIcon={<History aria-hidden="true" className="size-3.5" />}
                className="h-[30px] w-[246px] border-border bg-surface-elevated px-2 text-[12px]"
              />
            ) : (
              <span
                aria-label="Select network session"
                className="inline-flex h-[30px] w-[246px] items-center gap-1.5 rounded-[4px] border border-border bg-surface-elevated px-2 text-[12px] text-muted opacity-70"
              >
                <History aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">No session selected</span>
              </span>
            )}
            <span
              title={
                canExportSession
                  ? "Write network requests to the app data exports folder"
                  : isDemo
                    ? "Demo fixture rows are fictional and cannot be exported."
                    : "Open a stored or live session with captured requests first."
              }
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={!canExportSession || exporting}
                aria-label="Export network requests"
                onClick={() => void handleExportSession()}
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
            Local storage issue: {storageIssue.error ?? "Unknown storage error."}
            {storageIssue.droppedWrites > 0
              ? ` · ${storageIssue.droppedWrites} write${storageIssue.droppedWrites === 1 ? "" : "s"} dropped`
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
            title="Clear requests for this session?"
            description={`This permanently deletes ${selectedSession?.networkCount ?? 0} stored request${
              (selectedSession?.networkCount ?? 0) === 1 ? "" : "s"
            }${
              selectedSession?.websocketCount
                ? ` and ${selectedSession.websocketCount} WebSocket connection${
                    selectedSession.websocketCount === 1 ? "" : "s"
                  }`
                : ""
            } from ${
              selectedSession?.appName ?? selectedSession?.deviceName ?? "the selected session"
            } on this device. Logs, other sessions and any exported files are not affected.`}
          />
          <DialogBody>
            <p className="text-[12px] leading-relaxed text-secondary">
              Clearing removes captured network metadata and detail rows from local SQLite only. It
              is not a guarantee of forensic erasure. Exports already written to disk are not
              modified. Capture continues for new requests.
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
              ) : null}
              Clear requests
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
