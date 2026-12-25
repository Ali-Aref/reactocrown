import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Braces,
  History,
  LoaderCircle,
  PanelRight,
  RefreshCw,
  Search,
  SearchX,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { releaseSessionQueries } from "@/app/query-client";
import { pushToast } from "@/app/toast-store";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { ResizableInspector } from "@/components/ResizableInspector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useConnectionStore } from "@/features/connection/connection-store";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  resolveActiveLiveDevice,
  resolveActiveStoredSession,
  resolveDeviceIdentityKey,
  sessionDeviceLabel,
} from "@/features/devices/device-context";
import { DEMO_STATE_STORES, DEMO_STATE_STORE_SUMMARIES } from "@/features/demo/demo-state";
import { fetchLogSessions } from "@/features/logs/logs-ipc";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { StateDetail } from "@/features/state/StateDetail";
import { StateTree } from "@/features/state/StateTree";
import {
  editStateValue,
  fetchStateStoreDetail,
  fetchStateStores,
  requestStateResync,
} from "@/features/state/state-ipc";
import { recentChangedPaths } from "@/features/state/state-path";
import type { StateStoreSummary } from "@/features/state/state-types";
import { copyText } from "@/lib/clipboard";
import { formatBytes } from "@/lib/format";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { describeError } from "@/lib/preferences";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import type { LiveDevice } from "@/features/connection/connection-types";
import { cn } from "@/lib/utils";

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
    droppedReported: liveDevice.droppedReported,
    lastLogAtMs: storedEntry?.lastLogAtMs ?? null,
    lastNetworkAtMs: storedEntry?.lastNetworkAtMs ?? null,
  };
}

function formatStateHeadline(
  session: LogSessionSummary | null,
  isDemo: boolean,
  isLive: boolean,
): string {
  if (isDemo) {
    return "Demo fixture · fictional Zustand stores · read-only inspection";
  }
  if (!session) {
    return "No application session selected";
  }
  const app = session.appName ?? "Application not reported";
  return `${app} · ${sessionDeviceLabel(session)} · ${isLive ? "live Zustand state inspection" : "historical captured state (read-only)"}`;
}

function StoreListItem({
  store,
  selected,
  onSelect,
}: {
  store: StateStoreSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          "w-full border-l-2 px-2.5 py-2 text-left transition-colors duration-100",
          selected
            ? "border-l-primary bg-surface-selected"
            : "border-l-transparent hover:bg-surface-hover",
        )}
      >
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold leading-4 text-foreground">
            {store.name}
          </span>
          {store.resyncRequired ? (
            <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.04em] text-warning">
              resync
            </span>
          ) : null}
          <Badge
            tone={store.editable ? "info" : "neutral"}
            className="shrink-0 px-1 py-0 font-mono text-[9px] uppercase tracking-[0.03em]"
          >
            {store.editable ? "edit" : "ro"}
          </Badge>
        </div>
        <div className="mt-0.5 truncate font-mono text-[10px] leading-4 text-muted">
          {store.storeId}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[9px] leading-3 text-muted">
          <span>{formatBytes(store.snapshotBytes)}</span>
          <span>{store.updateCount.toLocaleString()} updates</span>
          <span>r{store.revision}</span>
        </div>
        <div className="mt-1 truncate font-mono text-[9px] leading-3 text-muted">
          {formatFullTimestampMs(store.updatedAtMs)}
        </div>
      </button>
    </li>
  );
}

export function StatePage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const status = useConnectionStore((state) => state.status);
  const liveStateRevision = useConnectionStore((state) => state.liveStateRevision);
  const activeDeviceSelection = useActiveDeviceStore((state) => state.selection);
  const activeSelectionKey = activeDeviceSelection
    ? `${activeDeviceSelection.identityKey}|${activeDeviceSelection.sessionId ?? ""}`
    : "auto";
  const liveDevice = resolveActiveLiveDevice(status, activeDeviceSelection);
  const activeLiveSessionId = liveDevice?.sessionId ?? null;

  const [selection, setSelection] = useState("auto");
  const [storeSearch, setStoreSearch] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [resyncError, setResyncError] = useState<string | null>(null);
  const resyncRequestedRef = useRef<Set<string>>(new Set());

  const [handledActiveSelectionKey, setHandledActiveSelectionKey] = useState(activeSelectionKey);
  if (handledActiveSelectionKey !== activeSelectionKey) {
    setHandledActiveSelectionKey(activeSelectionKey);
    setSelection("auto");
  }

  const sessionsQuery = useQuery({
    queryKey: ["log-sessions"],
    queryFn: () => fetchLogSessions(SESSION_LIST_LIMIT),
    enabled: isDesktop,
    staleTime: 2_000,
    gcTime: 30_000,
    retry: 1,
  });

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
  } else {
    const stateCapable = mergedSessions.find(
      (session) => session.capabilities?.includes("state") ?? false,
    );
    if (stateCapable) {
      resolvedValue = stateCapable.sessionId;
    } else if (mergedSessions[0]) {
      resolvedValue = mergedSessions[0].sessionId;
    } else if (!isDesktop || workspace === "demo") {
      resolvedValue = "demo";
    }
  }

  const isDemo = resolvedValue === "demo";
  const selectedSession =
    resolvedValue && !isDemo
      ? (mergedSessions.find((session) => session.sessionId === resolvedValue) ?? null)
      : null;
  const isStorage = isDesktop && !isDemo && selectedSession !== null;
  const isLive = isStorage && selectedSession?.sessionId === activeLiveSessionId;
  const sessionSupportsState =
    isDemo || Boolean(selectedSession?.capabilities?.includes("state") ?? false);
  const resolvedSessionId = isDemo ? null : (selectedSession?.sessionId ?? null);

  const sessionOptions: SelectOption[] = [
    ...mergedSessions.map((session) => ({
      value: session.sessionId,
      label: `${session.sessionId === activeLiveSessionId ? "Live · " : ""}${session.appName ?? "Application not reported"} · ${sessionDeviceLabel(session)}${(session.capabilities?.includes("state") ?? false) ? "" : " (state unavailable)"}`,
    })),
    { value: "demo", label: "Demo fixture (fictional)" },
  ];

  const storesQuery = useQuery({
    queryKey: ["state-stores", resolvedSessionId],
    queryFn: () => fetchStateStores(resolvedSessionId!),
    enabled: isDesktop && !isDemo && resolvedSessionId !== null && sessionSupportsState,
    staleTime: 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const stores = useMemo<readonly StateStoreSummary[]>(
    () => (isDemo ? DEMO_STATE_STORE_SUMMARIES : (storesQuery.data ?? [])),
    [isDemo, storesQuery.data],
  );

  const effectiveStoreId =
    selectedStoreId && stores.some((store) => store.storeId === selectedStoreId)
      ? selectedStoreId
      : (stores[0]?.storeId ?? null);

  const detailQuery = useQuery({
    queryKey: ["state-detail", resolvedSessionId, effectiveStoreId],
    queryFn: () => fetchStateStoreDetail(resolvedSessionId!, effectiveStoreId!),
    enabled:
      isDesktop &&
      !isDemo &&
      resolvedSessionId !== null &&
      effectiveStoreId !== null &&
      sessionSupportsState,
    staleTime: 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const detail = isDemo
    ? (DEMO_STATE_STORES.find((store) => store.storeId === effectiveStoreId) ?? null)
    : (detailQuery.data ?? null);

  const refetchStores = storesQuery.refetch;
  const refetchDetail = detailQuery.refetch;

  const [handledResolvedValue, setHandledResolvedValue] = useState(resolvedValue);
  if (handledResolvedValue !== resolvedValue) {
    setHandledResolvedValue(resolvedValue);
    setSelectedStoreId(null);
    setSelectedPath(null);
    setStoreSearch("");
    setInspectorOpen(true);
    setResyncError(null);
  }
  const [handledEffectiveStoreId, setHandledEffectiveStoreId] = useState(effectiveStoreId);
  if (handledEffectiveStoreId !== effectiveStoreId) {
    setHandledEffectiveStoreId(effectiveStoreId);
    setSelectedPath(null);
  }

  useEffect(() => {
    if (!isDesktop || !resolvedSessionId || resolvedSessionId === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, resolvedSessionId, ["state-stores", "state-detail"]);
    };
  }, [isDesktop, resolvedSessionId, queryClient]);

  useEffect(() => {
    if (!isDesktop || isDemo || !resolvedSessionId || !sessionSupportsState) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchStores();
      if (effectiveStoreId) {
        void refetchDetail();
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    isDesktop,
    isDemo,
    resolvedSessionId,
    sessionSupportsState,
    effectiveStoreId,
    liveStateRevision,
    refetchStores,
    refetchDetail,
  ]);

  const requestResyncForStore = async (storeId: string): Promise<boolean> => {
    if (!isDesktop || !resolvedSessionId) {
      return false;
    }
    try {
      await requestStateResync(resolvedSessionId, storeId);
      setResyncError(null);
      return true;
    } catch (error) {
      const message = describeError(
        error,
        "A fresh state snapshot could not be requested from the connected application.",
      );
      setResyncError(message);
      return false;
    }
  };

  useEffect(() => {
    if (
      !isDesktop ||
      isDemo ||
      !isLive ||
      !resolvedSessionId ||
      !sessionSupportsState ||
      !effectiveStoreId ||
      !detail?.resyncRequired
    ) {
      return;
    }
    if (detailQuery.error) {
      return;
    }
    const key = `${resolvedSessionId}:${effectiveStoreId}:${detail.revision}`;
    if (resyncRequestedRef.current.has(key)) {
      return;
    }
    if (resyncRequestedRef.current.size > 64) {
      resyncRequestedRef.current.clear();
    }
    resyncRequestedRef.current.add(key);
    void requestResyncForStore(effectiveStoreId).then((requested) => {
      if (requested) {
        pushToast({
          title: "State resync requested",
          description: `A revision gap was detected in ${detail.name}; requested a fresh bounded snapshot.`,
          variant: "info",
        });
      }
    });
    // requestResyncForStore is intentionally omitted; its inputs are captured below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isDesktop,
    isDemo,
    isLive,
    resolvedSessionId,
    sessionSupportsState,
    effectiveStoreId,
    detail?.resyncRequired,
    detail?.revision,
    detail?.name,
    detailQuery.error,
  ]);

  const handleRefresh = async () => {
    if (!isDesktop || isDemo || !resolvedSessionId || refreshing) {
      return;
    }
    setRefreshing(true);
    setResyncError(null);
    try {
      if (isLive && sessionSupportsState) {
        await requestStateResync(resolvedSessionId, effectiveStoreId ?? undefined);
        pushToast({
          title: "State resync requested",
          description: effectiveStoreId
            ? `Requested a fresh snapshot for ${effectiveStoreId}.`
            : "Requested fresh snapshots for all registered stores.",
          variant: "info",
        });
      }
      await refetchStores();
      if (effectiveStoreId) {
        await refetchDetail();
      }
    } catch (error) {
      const message = describeError(
        error,
        "The state view could not be refreshed from local storage or the connected application.",
      );
      setResyncError(message);
      pushToast({ title: "State refresh failed", description: message, variant: "error" });
    } finally {
      setRefreshing(false);
    }
  };

  const handleEditValue = async (
    path: string,
    value: string | number | boolean,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!isDesktop || isDemo || !isLive || !resolvedSessionId || !effectiveStoreId || !detail) {
      return { ok: false, error: "State editing requires a live connected session." };
    }
    if (!sessionSupportsState) {
      return { ok: false, error: "The connected application did not report state capability." };
    }
    try {
      const result = await editStateValue(
        resolvedSessionId,
        effectiveStoreId,
        path,
        value,
        detail.revision,
      );
      if (!result.ok) {
        return { ok: false, error: result.error ?? "The state edit was rejected." };
      }
      pushToast({
        title: "State edit applied",
        description: `${detail.name} · ${path} updated to r${result.revision ?? detail.revision}.`,
        variant: "info",
      });
      queryClient.invalidateQueries({ queryKey: ["state-stores", resolvedSessionId] });
      queryClient.invalidateQueries({
        queryKey: ["state-detail", resolvedSessionId, effectiveStoreId],
      });
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: describeError(error, "The state edit request could not be completed."),
      };
    }
  };

  const filteredStores = useMemo(() => {
    const query = storeSearch.trim().toLowerCase();
    if (query.length === 0) {
      return stores;
    }
    return stores.filter(
      (store) =>
        store.name.toLowerCase().includes(query) || store.storeId.toLowerCase().includes(query),
    );
  }, [stores, storeSearch]);

  const changedPaths = useMemo(() => recentChangedPaths(detail?.changes ?? []), [detail?.changes]);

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

  const storageIssue =
    status?.storage && (!status.storage.ok || status.storage.error) ? status.storage : null;

  let content: React.ReactNode;
  if (isDesktop && sessionsQuery.isPending && resolvedValue === null) {
    content = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading local sessions…
      </div>
    );
  } else if (isDesktop && sessionsQuery.isError && resolvedValue === null) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title="Local session storage unavailable"
        description={describeError(
          sessionsQuery.error,
          "Persisted state snapshots could not be read from local storage.",
        )}
        action={
          <Button variant="secondary" size="sm" onClick={() => void sessionsQuery.refetch()}>
            Retry
          </Button>
        }
      />
    );
  } else if (resolvedValue === null) {
    content = (
      <EmptyState
        icon={Braces}
        title="No connected application"
        description="Connect a development build that registers @reactocrown/zustand with the state capability. Captured state stores appear here with bounded snapshots, diffs and read-only history."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (isDesktop && !isDemo && !sessionSupportsState) {
    content = (
      <EmptyState
        icon={Braces}
        title="State inspection not enabled"
        description="This session did not report the state capability. Register createZustandStateExtension() with client.use(...) before connecting to inspect Zustand stores."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (!isDemo && storesQuery.isPending) {
    content = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading captured state stores…
      </div>
    );
  } else if (!isDemo && storesQuery.isError) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title="State storage unavailable"
        description={describeError(
          storesQuery.error,
          "Captured state stores could not be read from local storage.",
        )}
        action={
          <Button variant="secondary" size="sm" onClick={() => void refetchStores()}>
            Retry
          </Button>
        }
      />
    );
  } else if (stores.length === 0) {
    content = (
      <EmptyState
        icon={Braces}
        title="No state stores registered"
        description={
          isDemo
            ? "The demo fixture has no stores."
            : "The connected application reported state capability but has not registered any Zustand stores yet. Register a store and refresh to request snapshots."
        }
        action={
          !isDemo && isLive ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
            >
              <RefreshCw aria-hidden="true" className="size-3.5" />
              Refresh
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    content = (
      <div
        className={cn(
          "flex min-h-0 flex-1 overflow-hidden",
          inspectorPosition === "right" ? "flex-row" : "flex-col",
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <aside
            aria-label="Registered state stores"
            className="flex w-[234px] shrink-0 flex-col border-r border-border bg-surface"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border px-2.5 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-secondary">
                Stores
              </span>
              <span className="font-mono text-[10px] text-muted">{stores.length}</span>
            </div>
            <div className="relative shrink-0 p-2">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-muted"
              />
              <Input
                aria-label="Search state stores"
                placeholder="Search stores…"
                value={storeSearch}
                onChange={(event) => setStoreSearch(event.target.value)}
                className="h-7 pl-7 text-[12px]"
              />
            </div>
            <ul className="min-h-0 flex-1 overflow-auto">
              {filteredStores.map((store) => (
                <StoreListItem
                  key={store.storeId}
                  store={store}
                  selected={store.storeId === effectiveStoreId}
                  onSelect={() => {
                    setSelectedStoreId(store.storeId);
                    setSelectedPath(null);
                    setInspectorOpen(true);
                  }}
                />
              ))}
              {filteredStores.length === 0 ? (
                <li className="px-3 py-4 text-[11px] leading-4 text-muted">
                  No stores match “{storeSearch.trim()}”.
                </li>
              ) : null}
            </ul>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            {detail ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="truncate font-display text-[14px] font-semibold leading-5 text-foreground">
                      {detail.name}
                    </h2>
                    <Badge
                      tone="neutral"
                      className="font-mono text-[10px] uppercase tracking-[0.04em]"
                    >
                      r{detail.revision}
                    </Badge>
                    <Badge
                      tone={detail.editable ? "info" : "neutral"}
                      className="font-mono text-[10px] uppercase tracking-[0.04em]"
                    >
                      {detail.editable ? "Edits enabled" : "Read-only"}
                    </Badge>
                    {detail.snapshotTruncated ? (
                      <Badge
                        tone="warning"
                        className="font-mono text-[10px] uppercase tracking-[0.04em]"
                      >
                        Truncated
                      </Badge>
                    ) : null}
                    {detail.resyncRequired ? (
                      <Badge
                        tone="warning"
                        className="font-mono text-[10px] uppercase tracking-[0.04em]"
                      >
                        Resync needed
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] leading-4 text-muted">
                    {detail.storeId} · {formatBytes(detail.snapshotBytes)} ·{" "}
                    {detail.updateCount.toLocaleString()} updates ·{" "}
                    {detail.changeCount.toLocaleString()} changes
                  </div>
                </div>
                {!inspectorOpen ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => setInspectorOpen(true)}
                    aria-label="Open state detail inspector"
                  >
                    <PanelRight aria-hidden="true" className="size-3.5" />
                    Detail
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    void copyText(JSON.stringify(detail.snapshot, null, 2) ?? "null", "State");
                  }}
                >
                  Copy state
                </Button>
              </div>
            ) : null}

            {detail?.resyncRequired ? (
              <div
                role="status"
                className="flex shrink-0 items-center gap-1.5 border-b border-warning/30 bg-surface px-3 py-1.5 text-[11px] leading-4 text-warning"
              >
                <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />A revision gap was
                detected. A fresh snapshot will replace this view when the application answers.
              </div>
            ) : null}
            {detail?.snapshotTruncated ? (
              <div
                role="status"
                className="flex shrink-0 items-center gap-1.5 border-b border-border bg-surface px-3 py-1.5 text-[11px] leading-4 text-muted"
              >
                <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                The snapshot is bounded/truncated to keep transport and storage within limits.
              </div>
            ) : null}

            {!isDemo && detailQuery.isPending ? (
              <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                Loading state snapshot…
              </div>
            ) : !isDemo && detailQuery.isError ? (
              <EmptyState
                icon={AlertTriangle}
                title="State store detail unavailable"
                description={describeError(
                  detailQuery.error,
                  "The selected state store could not be read from local storage.",
                )}
                action={
                  <Button variant="secondary" size="sm" onClick={() => void refetchDetail()}>
                    Retry
                  </Button>
                }
              />
            ) : !detail ? (
              <EmptyState
                icon={SearchX}
                title="State store not found"
                description="The selected store may have been replaced or removed. Refresh to load the latest registered stores."
              />
            ) : (
              <StateTree
                value={detail.snapshot}
                selectedPath={selectedPath}
                onSelectPath={(path) => {
                  setSelectedPath(path);
                  setInspectorOpen(true);
                }}
                changedPaths={changedPaths}
                editable={isLive && sessionSupportsState && detail.editable}
                allowedPaths={detail.allowedPaths}
              />
            )}
          </section>
        </div>

        {detail && inspectorOpen ? (
          <ResizableInspector
            testId="state-inspector"
            title="State detail"
            position={inspectorPosition}
            size={inspectorPosition === "right" ? inspectorWidth : inspectorHeight}
            minSize={inspectorPosition === "right" ? MIN_INSPECTOR_WIDTH : MIN_INSPECTOR_HEIGHT}
            maxSize={inspectorPosition === "right" ? MAX_INSPECTOR_WIDTH : MAX_INSPECTOR_HEIGHT}
            onSizeCommit={(size) =>
              updatePreferences(
                inspectorPosition === "right"
                  ? { inspectorWidth: size }
                  : { inspectorHeight: size },
              )
            }
            onPositionChange={(position) => updatePreferences({ inspectorPosition: position })}
            onClose={() => setInspectorOpen(false)}
          >
            <StateDetail
              detail={detail}
              isLive={isLive}
              isDemo={isDemo}
              capabilityAvailable={sessionSupportsState}
              selectedPath={selectedPath}
              onEditValue={handleEditValue}
            />
          </ResizableInspector>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="State"
        badge={badge}
        subtitleMono
        description={formatStateHeadline(selectedSession, isDemo, isLive)}
        actions={
          <>
            {resolvedValue ? (
              <Select
                ariaLabel="Select state session"
                value={resolvedValue}
                onValueChange={(value) => {
                  setSelection(value);
                  setResyncError(null);
                }}
                options={sessionOptions}
                leadingIcon={<History aria-hidden="true" className="size-3.5" />}
                className="h-[30px] w-[260px] border-border bg-surface-elevated px-2 text-[12px]"
              />
            ) : (
              <span
                aria-label="Select state session"
                className="inline-flex h-[30px] w-[260px] items-center gap-1.5 rounded-[4px] border border-border bg-surface-elevated px-2 text-[12px] text-muted opacity-70"
              >
                <History aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">No session selected</span>
              </span>
            )}
            <span
              title={
                isDemo
                  ? "Demo fixture is fictional and read-only."
                  : !isDesktop
                    ? "State persistence requires the native desktop app."
                    : isLive && !sessionSupportsState
                      ? "The connected application did not report state capability."
                      : isLive
                        ? "Refetch local metadata and request fresh snapshots from the connected app"
                        : "Refetch captured state metadata from local storage"
              }
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={
                  !resolvedValue ||
                  isDemo ||
                  !isDesktop ||
                  refreshing ||
                  (isLive && !sessionSupportsState)
                }
                aria-label="Refresh state inspector"
                onClick={() => void handleRefresh()}
                className="h-[30px] gap-1.5 px-2.5"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("size-3.5", refreshing && "motion-safe:animate-spin")}
                />
                {isLive ? "Resync" : "Refresh"}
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

      {resyncError ? (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-1.5 border-b border-error/30 bg-surface px-4 py-1.5 text-[11px] leading-4 text-error"
        >
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{resyncError}</span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">{content}</div>
    </div>
  );
}
