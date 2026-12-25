import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  History,
  Layers,
  LoaderCircle,
  MapPin,
  PanelRight,
  RefreshCw,
  Search,
  SearchX,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useConnectionStore } from "@/features/connection/connection-store";
import type { LiveDevice } from "@/features/connection/connection-types";
import { DEMO_NAVIGATION_SNAPSHOT } from "@/features/demo/demo-navigation";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  resolveActiveLiveDevice,
  resolveActiveStoredSession,
  resolveDeviceIdentityKey,
  sessionDeviceLabel,
} from "@/features/devices/device-context";
import { formatTimestampMs } from "@/features/logs/log-format";
import { fetchLogSessions } from "@/features/logs/logs-ipc";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { NavigationDetail } from "@/features/navigation/NavigationDetail";
import {
  actionKindBadge,
  formatHistoryTransition,
  providerLabel,
} from "@/features/navigation/navigation-format";
import {
  fetchNavigationHistory,
  fetchNavigationIntegration,
  fetchNavigationState,
} from "@/features/navigation/navigation-ipc";
import type {
  NavigationHistoryEntry,
  NavigationNodeRecord,
} from "@/features/navigation/navigation-types";
import { describeError } from "@/lib/preferences";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { cn } from "@/lib/utils";

const SESSION_LIST_LIMIT = 20;
const HISTORY_PAGE_LIMIT = 100;
const HISTORY_MAX_LIMIT = 200;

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

function formatHeadline(
  session: LogSessionSummary | null,
  isDemo: boolean,
  isLive: boolean,
): string {
  if (isDemo) {
    return "Demo fixture · fictional Expo Router hierarchy · read-only inspection";
  }
  if (!session) {
    return "No application session selected";
  }
  const app = session.appName ?? "Application not reported";
  return `${app} · ${sessionDeviceLabel(session)} · ${
    isLive
      ? "live route hierarchy and navigation history"
      : "historical captured navigation metadata (read-only)"
  }`;
}

function collectVisibleNodeIds(
  nodes: readonly NavigationNodeRecord[],
  needle: string,
): Set<string> | null {
  if (needle.length === 0) {
    return null;
  }
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const visible = new Set<string>();
  for (const node of nodes) {
    let haystack =
      `${node.name} ${node.path ?? ""} ${node.kind} ${node.navigatorType ?? ""}`.toLowerCase();
    if (node.params !== null && node.params !== undefined) {
      try {
        haystack += ` ${JSON.stringify(node.params).toLowerCase()}`;
      } catch {
        // Ignore unserializable values; captured params are bounded JSON.
      }
    }
    if (!haystack.includes(needle)) {
      continue;
    }
    let cursor: NavigationNodeRecord | undefined = node;
    let guard = 0;
    while (cursor && guard < 64) {
      visible.add(cursor.nodeId);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
      guard += 1;
    }
  }
  return visible;
}

interface TreeRow {
  node: NavigationNodeRecord;
  hasChildren: boolean;
  expanded: boolean;
}

function buildTreeRows(
  nodes: readonly NavigationNodeRecord[],
  collapsed: ReadonlySet<string>,
  searchActive: boolean,
  visibleIds: Set<string> | null,
): TreeRow[] {
  const childrenByParent = new Map<string, NavigationNodeRecord[]>();
  const roots: NavigationNodeRecord[] = [];
  const ids = new Set(nodes.map((node) => node.nodeId));
  for (const node of nodes) {
    if (node.parentId && ids.has(node.parentId)) {
      const list = childrenByParent.get(node.parentId) ?? [];
      list.push(node);
      childrenByParent.set(node.parentId, list);
    } else {
      roots.push(node);
    }
  }
  const rows: TreeRow[] = [];
  const visited = new Set<string>();
  const visit = (node: NavigationNodeRecord) => {
    if (visited.has(node.nodeId)) {
      return;
    }
    if (visibleIds && !visibleIds.has(node.nodeId)) {
      return;
    }
    visited.add(node.nodeId);
    const children = childrenByParent.get(node.nodeId) ?? [];
    const expanded = searchActive || !collapsed.has(node.nodeId);
    rows.push({ node, hasChildren: children.length > 0, expanded });
    if (expanded) {
      for (const child of children) {
        visit(child);
      }
    }
  };
  for (const root of roots) {
    visit(root);
  }
  return rows;
}

export function NavigationPage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const status = useConnectionStore((state) => state.status);
  const liveNavigationRevision = useConnectionStore((state) => state.liveNavigationRevision);
  const activeDeviceSelection = useActiveDeviceStore((state) => state.selection);
  const activeSelectionKey = activeDeviceSelection
    ? `${activeDeviceSelection.identityKey}|${activeDeviceSelection.sessionId ?? ""}`
    : "auto";
  const liveDevice = resolveActiveLiveDevice(status, activeDeviceSelection);
  const activeLiveSessionId = liveDevice?.sessionId ?? null;

  const [selection, setSelection] = useState("auto");
  const [activeTab, setActiveTab] = useState<"tree" | "history">("tree");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_LIMIT);
  const [refreshing, setRefreshing] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [handledActiveSelectionKey, setHandledActiveSelectionKey] = useState(activeSelectionKey);
  if (handledActiveSelectionKey !== activeSelectionKey) {
    setHandledActiveSelectionKey(activeSelectionKey);
    setSelection("auto");
    setSelectedNodeId(null);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchInput.trim().toLowerCase());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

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
    const navigationCapable = mergedSessions.find(
      (session) => session.capabilities?.includes("navigation") ?? false,
    );
    if (navigationCapable) {
      resolvedValue = navigationCapable.sessionId;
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
  const isNavigationSession = isDesktop && !isDemo && selectedSession !== null;
  const isLive = isNavigationSession && selectedSession?.sessionId === activeLiveSessionId;
  const sessionSupportsNavigation =
    isDemo || Boolean(selectedSession?.capabilities?.includes("navigation") ?? false);
  const resolvedSessionId = isDemo ? null : (selectedSession?.sessionId ?? null);

  const sessionOptions: SelectOption[] = [
    ...mergedSessions.map((session) => ({
      value: session.sessionId,
      label: `${session.sessionId === activeLiveSessionId ? "Live · " : ""}${session.appName ?? "Application not reported"} · ${sessionDeviceLabel(session)}${(session.capabilities?.includes("navigation") ?? false) ? "" : " (navigation unavailable)"}`,
    })),
    { value: "demo", label: "Demo fixture (fictional)" },
  ];

  const [handledResolvedValue, setHandledResolvedValue] = useState(resolvedValue);
  if (handledResolvedValue !== resolvedValue) {
    setHandledResolvedValue(resolvedValue);
    setSelectedNodeId(null);
    setSearchInput("");
    setAppliedSearch("");
    setActiveTab("tree");
    setCollapsed(new Set());
    setHistoryLimit(HISTORY_PAGE_LIMIT);
    setInspectorOpen(true);
    setPageError(null);
  }

  const inspectorQuery = useQuery({
    queryKey: ["navigation-inspector", resolvedSessionId, isLive ? "live" : "stored"],
    queryFn: async () => {
      const [integration, state] = await Promise.all([
        fetchNavigationIntegration(resolvedSessionId!),
        fetchNavigationState(resolvedSessionId!),
      ]);
      return { integration, state };
    },
    enabled: !isDemo && isDesktop && resolvedSessionId !== null && sessionSupportsNavigation,
    staleTime: isLive ? 0 : 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const historyQuery = useQuery({
    queryKey: ["navigation-history", resolvedSessionId, isLive ? "live" : "stored", historyLimit],
    queryFn: () => fetchNavigationHistory(resolvedSessionId!, historyLimit, 0),
    enabled: !isDemo && isDesktop && resolvedSessionId !== null && sessionSupportsNavigation,
    placeholderData: keepPreviousData,
    staleTime: isLive ? 0 : 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const integration = isDemo
    ? DEMO_NAVIGATION_SNAPSHOT.integration
    : (inspectorQuery.data?.integration ?? null);
  const state = isDemo ? DEMO_NAVIGATION_SNAPSHOT.state : (inspectorQuery.data?.state ?? null);
  const history: readonly NavigationHistoryEntry[] = isDemo
    ? DEMO_NAVIGATION_SNAPSHOT.history
    : (historyQuery.data ?? []);
  const nodes = useMemo<readonly NavigationNodeRecord[]>(() => state?.nodes ?? [], [state]);
  const selectedNode =
    selectedNodeId !== null ? (nodes.find((node) => node.nodeId === selectedNodeId) ?? null) : null;

  const refetchInspector = inspectorQuery.refetch;
  const refetchHistory = historyQuery.refetch;

  useEffect(() => {
    if (!isDesktop || !resolvedSessionId || resolvedSessionId === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, resolvedSessionId, [
        "navigation-inspector",
        "navigation-history",
      ]);
    };
  }, [isDesktop, resolvedSessionId, queryClient]);

  useEffect(() => {
    if (!isDesktop || isDemo || !resolvedSessionId || !sessionSupportsNavigation) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchInspector().then((result) => {
        const nextState = result.data?.state;
        if (!nextState) {
          return;
        }
        setSelectedNodeId((current) =>
          current !== null && !nextState.nodes.some((node) => node.nodeId === current)
            ? null
            : current,
        );
      });
      void refetchHistory();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    isDesktop,
    isDemo,
    resolvedSessionId,
    sessionSupportsNavigation,
    liveNavigationRevision,
    refetchInspector,
    refetchHistory,
  ]);

  const handleRefresh = async () => {
    if (!isDesktop || isDemo || !resolvedSessionId || refreshing) {
      return;
    }
    setRefreshing(true);
    setPageError(null);
    try {
      const [inspectorResult, historyResult] = await Promise.all([
        refetchInspector(),
        refetchHistory(),
      ]);
      if (inspectorResult.error) {
        throw inspectorResult.error;
      }
      if (historyResult.error) {
        throw historyResult.error;
      }
      const nextState = inspectorResult.data?.state;
      if (nextState) {
        setSelectedNodeId((current) =>
          current !== null && !nextState.nodes.some((node) => node.nodeId === current)
            ? null
            : current,
        );
      }
    } catch (error) {
      const message = describeError(
        error,
        "Captured navigation metadata could not be refreshed from local storage.",
      );
      setPageError(message);
      pushToast({
        title: "Navigation refresh failed",
        description: message,
        variant: "error",
      });
    } finally {
      setRefreshing(false);
    }
  };

  const visibleIds = useMemo(
    () => collectVisibleNodeIds(nodes, appliedSearch),
    [nodes, appliedSearch],
  );
  const rows = useMemo(
    () => buildTreeRows(nodes, collapsed, appliedSearch.length > 0, visibleIds),
    [nodes, collapsed, appliedSearch, visibleIds],
  );

  const toggleCollapsed = (nodeId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const selectNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setInspectorOpen(true);
  };

  const detailError =
    !isDemo && inspectorQuery.isError
      ? describeError(
          inspectorQuery.error,
          "Captured navigation metadata could not be read from local storage.",
        )
      : null;
  const historyError =
    !isDemo && historyQuery.isError
      ? describeError(
          historyQuery.error,
          "Captured navigation history could not be read from local storage.",
        )
      : null;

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

  const renderInspector = () =>
    inspectorOpen ? (
      <ResizableInspector
        testId="navigation-inspector"
        title="Route detail"
        position={inspectorPosition}
        size={inspectorPosition === "right" ? inspectorWidth : inspectorHeight}
        minSize={inspectorPosition === "right" ? MIN_INSPECTOR_WIDTH : MIN_INSPECTOR_HEIGHT}
        maxSize={inspectorPosition === "right" ? MAX_INSPECTOR_WIDTH : MAX_INSPECTOR_HEIGHT}
        onSizeCommit={(size) =>
          updatePreferences(
            inspectorPosition === "right" ? { inspectorWidth: size } : { inspectorHeight: size },
          )
        }
        onPositionChange={(position) => updatePreferences({ inspectorPosition: position })}
        onClose={() => setInspectorOpen(false)}
      >
        <NavigationDetail
          integration={integration}
          state={state}
          selectedNode={selectedNode}
          history={history}
          isLive={isLive}
          isDemo={isDemo}
        />
      </ResizableInspector>
    ) : null;

  const hasCapturedData = integration !== null || state !== null || history.length > 0;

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
          "Persisted session metadata could not be read from local storage.",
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
        icon={RefreshCw}
        title="No connected application"
        description="Connect a development build that registers @reactocrown/navigation with Expo Router or React Navigation. Captured route hierarchy and navigation history appear here, read-only."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (isDesktop && !isDemo && !sessionSupportsNavigation) {
    content = (
      <EmptyState
        icon={RefreshCw}
        title="Navigation integration not enabled"
        description="This session did not report the navigation capability. Register @reactocrown/navigation using the Expo Router bridge or an explicitly attached React Navigation ref before connecting."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (!isDemo && inspectorQuery.isPending) {
    content = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading navigation metadata…
      </div>
    );
  } else if (!isDemo && inspectorQuery.isError) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title="Navigation inspector metadata unavailable"
        description={detailError ?? "Captured navigation metadata could not be read."}
        action={
          <Button variant="secondary" size="sm" onClick={() => void refetchInspector()}>
            Retry
          </Button>
        }
      />
    );
  } else if (!hasCapturedData) {
    content = (
      <EmptyState
        icon={RefreshCw}
        title={
          isDemo
            ? "No demo routes"
            : isLive
              ? "Waiting for navigation integration"
              : "No navigation metadata captured"
        }
        description={
          isDemo
            ? "The demo fixture has no captured routes."
            : isLive
              ? "The connected application reported the navigation capability but has not published initial route metadata yet. Render the Expo Router bridge or attach the React Navigation ref, navigate once, then refresh."
              : "This historical session did not capture navigation metadata. Open a live session with @reactocrown/navigation registered, or open the demo fixture."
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
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
              Open demo fixture
            </Button>
          )
        }
      />
    );
  } else {
    content = (
      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as "tree" | "history")}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList
          aria-label="Navigation inspector views"
          className="h-9 shrink-0 border-b border-border bg-surface px-3"
        >
          <TabsTrigger value="tree" className="gap-1.5">
            <Layers aria-hidden="true" className="size-3.5" />
            Route tree
            <span className="font-mono text-[10px] text-muted">{nodes.length}</span>
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5">
            <History aria-hidden="true" className="size-3.5" />
            Action history
            <span className="font-mono text-[10px] text-muted">{history.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="tree" className="flex min-h-0 flex-1 overflow-hidden">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
              <div className="relative min-w-[180px] flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                />
                <Input
                  aria-label="Search routes"
                  placeholder="Search route names, paths or params…"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="h-7 pl-7 text-[12px]"
                />
              </div>
              {!inspectorOpen ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setInspectorOpen(true)}
                  aria-label="Open route detail inspector"
                >
                  <PanelRight aria-hidden="true" className="size-3.5" />
                  Detail
                </Button>
              ) : null}
              <span
                className="whitespace-nowrap font-mono text-[10px] text-muted"
                aria-live="polite"
              >
                {rows.length.toLocaleString()} / {nodes.length.toLocaleString()} nodes
              </span>
            </div>

            {state?.routesTruncated ? (
              <div
                role="status"
                className="flex shrink-0 items-start gap-1.5 border-b border-warning/30 bg-surface px-3 py-1.5 text-[11px] leading-4 text-warning"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Route hierarchy metadata is truncated at the configured bounds. Only the active path
                and bounded nodes are available.
              </div>
            ) : null}

            <div
              className={cn(
                "flex min-h-0 flex-1 overflow-hidden",
                inspectorPosition === "right" ? "flex-row" : "flex-col",
              )}
            >
              <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                {rows.length === 0 ? (
                  <EmptyState
                    icon={SearchX}
                    title="No matching routes"
                    description="No captured route or navigator matches the current search. Clear the search to see the full hierarchy."
                    action={
                      <Button variant="secondary" size="sm" onClick={() => setSearchInput("")}>
                        Clear search
                      </Button>
                    }
                  />
                ) : (
                  <div role="tree" aria-label="Route hierarchy" data-testid="navigation-tree">
                    {rows.map(({ node, hasChildren, expanded }) => {
                      const selected = node.nodeId === selectedNodeId;
                      const isCurrent = state?.currentRouteId === node.nodeId;
                      const isPrevious = state?.previousRouteId === node.nodeId;
                      const hasNodeParams = node.params !== null && node.params !== undefined;
                      const routeLabel = node.path ? `${node.name} · ${node.path}` : node.name;
                      return (
                        <div
                          key={node.nodeId}
                          role="treeitem"
                          aria-level={node.depth + 1}
                          aria-selected={selected}
                          aria-expanded={hasChildren ? expanded : undefined}
                          data-node-id={node.nodeId}
                          className={cn(
                            "flex items-center gap-1 border-b border-border/50 pr-2 font-mono text-[11px] leading-5",
                            selected ? "bg-surface-selected" : "hover:bg-surface-hover",
                            isCurrent ? "font-medium" : "",
                          )}
                          style={{ paddingLeft: 6 + node.depth * 14 }}
                        >
                          {hasChildren ? (
                            <button
                              type="button"
                              aria-label={`${expanded ? "Collapse" : "Expand"} ${node.name}`}
                              aria-expanded={expanded}
                              onClick={() => toggleCollapsed(node.nodeId)}
                              className="grid size-5 shrink-0 place-items-center rounded-[3px] text-muted outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              {expanded ? (
                                <ChevronDown aria-hidden="true" className="size-3.5" />
                              ) : (
                                <ChevronRight aria-hidden="true" className="size-3.5" />
                              )}
                            </button>
                          ) : (
                            <span aria-hidden="true" className="size-5 shrink-0" />
                          )}
                          <button
                            type="button"
                            aria-label={`Inspect route ${routeLabel}`}
                            aria-pressed={selected}
                            onClick={() => selectNode(node.nodeId)}
                            className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left outline-none focus-visible:underline"
                            title={`${routeLabel} · ${node.nodeId}`}
                          >
                            <span className="flex shrink-0 items-center text-muted">
                              {node.kind === "navigator" ? (
                                <Layers aria-hidden="true" className="size-3.5" />
                              ) : (
                                <MapPin aria-hidden="true" className="size-3.5" />
                              )}
                            </span>
                            <span
                              className={cn(
                                "truncate",
                                node.active ? "text-foreground" : "text-secondary",
                              )}
                            >
                              {node.name}
                            </span>
                            {node.path ? (
                              <span className="hidden truncate text-[10px] text-muted sm:inline">
                                {node.path}
                              </span>
                            ) : null}
                            <span className="ml-auto flex shrink-0 items-center gap-1">
                              {isCurrent ? (
                                <Badge tone="success" className="px-1 py-0 text-[9px] uppercase">
                                  Current
                                </Badge>
                              ) : isPrevious ? (
                                <Badge tone="warning" className="px-1 py-0 text-[9px] uppercase">
                                  Previous
                                </Badge>
                              ) : node.active ? (
                                <Badge tone="info" className="px-1 py-0 text-[9px] uppercase">
                                  Active
                                </Badge>
                              ) : null}
                              {node.kind === "navigator" && node.navigatorType ? (
                                <Badge tone="neutral" className="px-1 py-0 text-[9px] uppercase">
                                  {node.navigatorType}
                                </Badge>
                              ) : null}
                              {node.stackIndex !== undefined ? (
                                <span className="text-[9px] text-muted">
                                  stack {node.stackIndex}
                                </span>
                              ) : null}
                              {node.tabIndex !== undefined ? (
                                <span className="text-[9px] text-muted">tab {node.tabIndex}</span>
                              ) : null}
                              {hasNodeParams ? (
                                <Badge tone="neutral" className="px-1 py-0 text-[9px] uppercase">
                                  Params
                                </Badge>
                              ) : null}
                              {node.paramsTruncated ? (
                                <Badge tone="warning" className="px-1 py-0 text-[9px] uppercase">
                                  Truncated
                                </Badge>
                              ) : null}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {renderInspector()}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="history" className="flex min-h-0 flex-1 overflow-hidden">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
              <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.04em] text-muted">
                <History aria-hidden="true" className="size-3.5" />
                Navigation-specific history only — not a cross-feature view
              </span>
              {!inspectorOpen ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setInspectorOpen(true)}
                  aria-label="Open route detail inspector"
                  className="ml-auto"
                >
                  <PanelRight aria-hidden="true" className="size-3.5" />
                  Detail
                </Button>
              ) : null}
            </div>

            {historyError ? (
              <div
                role="alert"
                className="flex shrink-0 items-center gap-1.5 border-b border-error/30 bg-surface px-3 py-1.5 text-[11px] leading-4 text-error"
              >
                <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{historyError}</span>
                <Button variant="ghost" size="xs" onClick={() => void refetchHistory()}>
                  Retry
                </Button>
              </div>
            ) : null}

            <div
              className={cn(
                "flex min-h-0 flex-1 overflow-hidden",
                inspectorPosition === "right" ? "flex-row" : "flex-col",
              )}
            >
              <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                {history.length === 0 ? (
                  <EmptyState
                    icon={History}
                    title="No navigation history captured"
                    description="Route changes and observed back transitions appear here after the connected application reports navigation state."
                  />
                ) : (
                  <div data-testid="navigation-history-list">
                    <ul className="divide-y divide-border">
                      {history.map((entry) => {
                        const kind = actionKindBadge(entry.kind);
                        const targetExists = nodes.some((node) => node.nodeId === entry.toRouteId);
                        return (
                          <li
                            key={entry.eventId}
                            data-history-kind={entry.kind}
                            className="flex flex-wrap items-start gap-2 px-3 py-2 text-[11px]"
                          >
                            <Badge
                              tone={kind.tone}
                              className="mt-0.5 shrink-0 font-mono uppercase tracking-[0.04em]"
                            >
                              {kind.label}
                            </Badge>
                            <div className="min-w-0 flex-1">
                              <div className="break-all font-mono text-[11px] leading-4 text-foreground">
                                {formatHistoryTransition(entry)}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-muted">
                                <span>{formatTimestampMs(entry.timestampMs, "clock")}</span>
                                <span className="break-all">{entry.toRouteId}</span>
                                {entry.stackDepth !== undefined ? (
                                  <span>stack depth {entry.stackDepth}</span>
                                ) : null}
                              </div>
                            </div>
                            {targetExists ? (
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => {
                                  selectNode(entry.toRouteId);
                                  setActiveTab("tree");
                                }}
                                aria-label={`Inspect route ${entry.toLabel}`}
                              >
                                Inspect route
                              </Button>
                            ) : (
                              <span className="font-mono text-[10px] text-muted">
                                route not in current tree
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {!isDemo &&
                    history.length >= historyLimit &&
                    historyLimit < HISTORY_MAX_LIMIT ? (
                      <div className="border-t border-border px-3 py-2">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => setHistoryLimit(HISTORY_MAX_LIMIT)}
                          disabled={historyQuery.isFetching}
                        >
                          {historyQuery.isFetching ? (
                            <LoaderCircle
                              aria-hidden="true"
                              className="size-3.5 motion-safe:animate-spin"
                            />
                          ) : (
                            <History aria-hidden="true" className="size-3.5" />
                          )}
                          Load older history
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
              {renderInspector()}
            </div>
          </section>
        </TabsContent>
      </Tabs>
    );
  }

  const canRefresh =
    resolvedValue !== null && !isDemo && isDesktop && !refreshing && sessionSupportsNavigation;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Navigation"
        badge={badge}
        subtitleMono
        description={formatHeadline(selectedSession, isDemo, isLive)}
        actions={
          <>
            {resolvedValue ? (
              <Select
                ariaLabel="Select navigation session"
                value={resolvedValue}
                onValueChange={(value) => {
                  setSelection(value);
                  setPageError(null);
                }}
                options={sessionOptions}
                leadingIcon={<History aria-hidden="true" className="size-3.5" />}
                className="h-[30px] w-[260px] border-border bg-surface-elevated px-2 text-[12px]"
              />
            ) : (
              <span
                aria-label="Select navigation session"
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
                    ? "Navigation metadata requires the native desktop app."
                    : !sessionSupportsNavigation
                      ? "The selected session did not report navigation capability."
                      : isLive
                        ? "Refresh the latest captured navigation metadata from local storage"
                        : "Refresh captured navigation metadata from local storage"
              }
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={!canRefresh}
                aria-label="Refresh navigation inspector"
                onClick={() => void handleRefresh()}
                className="h-[30px] gap-1.5 px-2.5"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("size-3.5", refreshing && "motion-safe:animate-spin")}
                />
                Refresh
              </Button>
            </span>
          </>
        }
      />

      {pageError ? (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-1.5 border-b border-error/30 bg-surface px-4 py-1.5 text-[11px] leading-4 text-error"
        >
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{pageError}</span>
          <Button variant="ghost" size="xs" onClick={() => setPageError(null)}>
            Dismiss
          </Button>
        </div>
      ) : null}

      {isDemo ? null : integration ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-4 py-1.5 font-mono text-[10px] text-muted">
          <span>
            provider: <span className="text-secondary">{providerLabel(integration.provider)}</span>
          </span>
          <span>
            current:{" "}
            <span className="text-secondary">
              {state?.nodes.find((node) => node.nodeId === state.currentRouteId)?.path ??
                state?.nodes.find((node) => node.nodeId === state.currentRouteId)?.name ??
                "waiting for state"}
            </span>
          </span>
          <span>stack: {integration.stack ? "reported" : "not reported"}</span>
          <span>tabs: {integration.tabs ? "reported" : "not reported"}</span>
          <span>params: {integration.params ? "available" : "not reported"}</span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">{content}</div>
    </div>
  );
}
