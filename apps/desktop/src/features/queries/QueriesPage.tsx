import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  History,
  LoaderCircle,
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
import {
  DEMO_QUERY_SNAPSHOT,
  demoMutationDetail,
  demoQueryDetail,
} from "@/features/demo/demo-queries";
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
import { QueryDetail } from "@/features/queries/QueryDetail";
import {
  mutationStatusBadge,
  queryFetchBadge,
  queryStateBadge,
  queryStatusBadge,
} from "@/features/queries/query-format";
import {
  fetchLiveMutationDetail,
  fetchLiveQueryDetail,
  fetchMutations,
  fetchQueries,
  fetchQueryIntegration,
  fetchStoredMutationDetail,
  fetchStoredQueryDetail,
  performQueryAction,
  requestQueryResync,
} from "@/features/queries/query-ipc";
import {
  formatQueryKey,
  queryStateKind,
  type MutationDetailRecord,
  type MutationSummary,
  type QueryCacheAction,
  type QueryDetailRecord,
  type QueryInspectorSnapshot,
  type QuerySummary,
} from "@/features/queries/query-types";
import { describeError } from "@/lib/preferences";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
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

function formatQueriesHeadline(
  session: LogSessionSummary | null,
  isDemo: boolean,
  isLive: boolean,
): string {
  if (isDemo) {
    return "Demo fixture · fictional TanStack Query cache · read-only inspection";
  }
  if (!session) {
    return "No application session selected";
  }
  const app = session.appName ?? "Application not reported";
  return `${app} · ${sessionDeviceLabel(session)} · ${
    isLive
      ? "live TanStack Query inspection"
      : "historical captured TanStack Query metadata (read-only)"
  }`;
}

function updatedLabel(value: number): string {
  return value > 0 ? formatTimestampMs(value, "clock") : "Never";
}

function MutationTableRow({
  mutation,
  selected,
  onSelect,
}: {
  mutation: MutationSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  const status = mutationStatusBadge(mutation.status);
  const keyText = mutation.mutationKey ? formatQueryKey(mutation.mutationKey) : "(no mutation key)";
  return (
    <tr
      data-mutation-id={mutation.mutationId}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "border-b border-border/70 last:border-b-0",
        selected ? "bg-surface-selected" : "hover:bg-surface-hover",
      )}
    >
      <th scope="row" className="max-w-0 px-2 py-1.5 text-left align-middle font-normal">
        <button
          type="button"
          aria-label={`Inspect mutation ${keyText}`}
          aria-pressed={selected}
          onClick={onSelect}
          className="block w-full truncate font-mono text-[11px] leading-4 text-foreground outline-none focus-visible:underline"
          title={`${keyText} · ${mutation.mutationId}`}
        >
          {keyText}
        </button>
        <div className="mt-0.5 truncate font-mono text-[9px] leading-3 text-muted">
          {mutation.mutationId}
        </div>
      </th>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle">
        <Badge tone={status.tone} className="font-mono uppercase tracking-[0.04em]">
          {status.label}
        </Badge>
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle font-mono text-[10px] text-secondary">
        {mutation.paused ? "Paused" : "—"}
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle font-mono text-[10px] text-muted">
        {updatedLabel(mutation.submittedAt)}
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 text-right align-middle font-mono text-[10px] text-muted">
        {mutation.failureCount.toLocaleString()}
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle">
        <div className="flex flex-wrap items-center gap-1">
          {mutation.hasVariables ? <Badge tone="neutral">vars</Badge> : null}
          {mutation.hasData ? <Badge tone="success">data</Badge> : null}
          {mutation.hasError ? <Badge tone="error">error</Badge> : null}
        </div>
      </td>
    </tr>
  );
}

function QueryTableRow({
  query,
  selected,
  onSelect,
}: {
  query: QuerySummary;
  selected: boolean;
  onSelect: () => void;
}) {
  const state = queryStateBadge(query);
  const status = queryStatusBadge(query.status);
  const fetch = queryFetchBadge(query.fetchStatus);
  const keyText = formatQueryKey(query.queryKey);
  return (
    <tr
      data-query-id={query.queryId}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "border-b border-border/70 last:border-b-0",
        selected ? "bg-surface-selected" : "hover:bg-surface-hover",
      )}
    >
      <th scope="row" className="max-w-0 px-2 py-1.5 text-left align-middle font-normal">
        <button
          type="button"
          aria-label={`Inspect query ${keyText}`}
          aria-pressed={selected}
          onClick={onSelect}
          className="block w-full truncate font-mono text-[11px] leading-4 text-foreground outline-none focus-visible:underline"
          title={`${keyText} · ${query.queryId}`}
        >
          {keyText}
        </button>
        <div className="mt-0.5 truncate font-mono text-[9px] leading-3 text-muted">
          {query.queryId}
        </div>
      </th>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle">
        <Badge tone={state.tone} className="font-mono uppercase tracking-[0.04em]">
          {state.label}
        </Badge>
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle">
        <Badge tone={status.tone} className="font-mono">
          {status.label}
        </Badge>
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle">
        <Badge tone={fetch.tone} className="font-mono">
          {fetch.label}
        </Badge>
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle font-mono text-[10px] text-muted">
        {updatedLabel(query.dataUpdatedAt || query.errorUpdatedAt)}
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 text-right align-middle font-mono text-[10px] text-muted">
        {query.observerCount.toLocaleString()}
        {query.active ? "" : " · idle"}
      </td>
    </tr>
  );
}

export function QueriesPage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const status = useConnectionStore((state) => state.status);
  const liveQueryRevision = useConnectionStore((state) => state.liveQueryRevision);
  const activeDeviceSelection = useActiveDeviceStore((state) => state.selection);
  const activeSelectionKey = activeDeviceSelection
    ? `${activeDeviceSelection.identityKey}|${activeDeviceSelection.sessionId ?? ""}`
    : "auto";
  const liveDevice = resolveActiveLiveDevice(status, activeDeviceSelection);
  const activeLiveSessionId = liveDevice?.sessionId ?? null;

  const [selection, setSelection] = useState("auto");
  const [activeTab, setActiveTab] = useState<"queries" | "mutations">("queries");
  const [selectedQueryId, setSelectedQueryId] = useState<string | null>(null);
  const [selectedMutationId, setSelectedMutationId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [queryStatusFilter, setQueryStatusFilter] = useState("all");
  const [queryStateFilter, setQueryStateFilter] = useState("all");
  const [mutationStatusFilter, setMutationStatusFilter] = useState("all");
  const [refreshing, setRefreshing] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [handledActiveSelectionKey, setHandledActiveSelectionKey] = useState(activeSelectionKey);
  if (handledActiveSelectionKey !== activeSelectionKey) {
    setHandledActiveSelectionKey(activeSelectionKey);
    setSelection("auto");
    setSelectedQueryId(null);
    setSelectedMutationId(null);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchInput.trim());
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
    const queriesCapable = mergedSessions.find(
      (session) => session.capabilities?.includes("queries") ?? false,
    );
    if (queriesCapable) {
      resolvedValue = queriesCapable.sessionId;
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
  const isQuerySession = isDesktop && !isDemo && selectedSession !== null;
  const isLive = isQuerySession && selectedSession?.sessionId === activeLiveSessionId;
  const sessionSupportsQueries =
    isDemo || Boolean(selectedSession?.capabilities?.includes("queries") ?? false);
  const resolvedSessionId = isDemo ? null : (selectedSession?.sessionId ?? null);

  const sessionOptions: SelectOption[] = [
    ...mergedSessions.map((session) => ({
      value: session.sessionId,
      label: `${session.sessionId === activeLiveSessionId ? "Live · " : ""}${session.appName ?? "Application not reported"} · ${sessionDeviceLabel(session)}${(session.capabilities?.includes("queries") ?? false) ? "" : " (queries unavailable)"}`,
    })),
    { value: "demo", label: "Demo fixture (fictional)" },
  ];

  const [handledResolvedValue, setHandledResolvedValue] = useState(resolvedValue);
  if (handledResolvedValue !== resolvedValue) {
    setHandledResolvedValue(resolvedValue);
    setSelectedQueryId(null);
    setSelectedMutationId(null);
    setSearchInput("");
    setAppliedSearch("");
    setQueryStatusFilter("all");
    setQueryStateFilter("all");
    setMutationStatusFilter("all");
    setInspectorOpen(true);
    setPageError(null);
  }

  const inspectorQuery = useQuery({
    queryKey: ["query-inspector", resolvedSessionId, isLive ? "live" : "stored"],
    queryFn: async (): Promise<QueryInspectorSnapshot> => {
      const [integration, queries, mutations] = await Promise.all([
        fetchQueryIntegration(resolvedSessionId!),
        fetchQueries(resolvedSessionId!),
        fetchMutations(resolvedSessionId!),
      ]);
      return { integration, queries, mutations };
    },
    enabled: !isDemo && isDesktop && resolvedSessionId !== null && sessionSupportsQueries,
    staleTime: isLive ? 0 : 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const snapshot = isDemo ? DEMO_QUERY_SNAPSHOT : (inspectorQuery.data ?? null);
  const integration = snapshot?.integration ?? null;
  const queries = useMemo<readonly QuerySummary[]>(() => snapshot?.queries ?? [], [snapshot]);
  const mutations = useMemo<readonly MutationSummary[]>(
    () => snapshot?.mutations ?? [],
    [snapshot],
  );

  const selectedQuery =
    selectedQueryId !== null
      ? (queries.find((query) => query.queryId === selectedQueryId) ?? null)
      : null;
  const selectedMutation =
    selectedMutationId !== null
      ? (mutations.find((mutation) => mutation.mutationId === selectedMutationId) ?? null)
      : null;
  const detailTargetId = activeTab === "queries" ? selectedQueryId : selectedMutationId;

  const detailQuery = useQuery({
    queryKey: [
      "query-detail",
      resolvedSessionId,
      activeTab,
      detailTargetId,
      isLive ? "live" : "stored",
    ],
    queryFn: async (): Promise<QueryDetailRecord | MutationDetailRecord | null> => {
      if (isDemo) {
        return activeTab === "queries"
          ? demoQueryDetail(detailTargetId!)
          : demoMutationDetail(detailTargetId!);
      }
      if (!resolvedSessionId || !detailTargetId) {
        return null;
      }
      if (isLive) {
        return activeTab === "queries"
          ? fetchLiveQueryDetail(resolvedSessionId, detailTargetId)
          : fetchLiveMutationDetail(resolvedSessionId, detailTargetId);
      }
      return activeTab === "queries"
        ? fetchStoredQueryDetail(resolvedSessionId, detailTargetId)
        : fetchStoredMutationDetail(resolvedSessionId, detailTargetId);
    },
    enabled:
      !isDemo &&
      detailTargetId !== null &&
      isDesktop &&
      resolvedSessionId !== null &&
      sessionSupportsQueries,
    staleTime: isLive ? 0 : 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const refetchInspector = inspectorQuery.refetch;
  const refetchDetail = detailQuery.refetch;

  useEffect(() => {
    if (!isDesktop || !resolvedSessionId || resolvedSessionId === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, resolvedSessionId, ["query-inspector", "query-detail"]);
    };
  }, [isDesktop, resolvedSessionId, queryClient]);

  const pruneMissingSelections = (next: QueryInspectorSnapshot | undefined) => {
    if (!next) {
      return;
    }
    setSelectedQueryId((current) =>
      current !== null && !next.queries.some((query) => query.queryId === current) ? null : current,
    );
    setSelectedMutationId((current) =>
      current !== null && !next.mutations.some((mutation) => mutation.mutationId === current)
        ? null
        : current,
    );
  };

  useEffect(() => {
    if (!isDesktop || isDemo || !resolvedSessionId || !sessionSupportsQueries) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchInspector().then((result) => {
        pruneMissingSelections(result.data);
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    isDesktop,
    isDemo,
    resolvedSessionId,
    sessionSupportsQueries,
    liveQueryRevision,
    refetchInspector,
  ]);

  const handleRefresh = async () => {
    if (!isDesktop || isDemo || !resolvedSessionId || refreshing) {
      return;
    }
    setRefreshing(true);
    setPageError(null);
    try {
      if (isLive) {
        await requestQueryResync(resolvedSessionId);
      }
      const result = await refetchInspector();
      if (result.error) {
        throw result.error;
      }
      pruneMissingSelections(result.data);
    } catch (error) {
      const message = describeError(
        error,
        "Query cache metadata could not be refreshed from local storage or the connected application.",
      );
      setPageError(message);
      pushToast({
        title: "Query refresh failed",
        description: message,
        variant: "error",
      });
    } finally {
      setRefreshing(false);
    }
  };

  const runAction = async (action: QueryCacheAction): Promise<{ ok: boolean; error?: string }> => {
    if (
      !isDesktop ||
      isDemo ||
      !isLive ||
      !resolvedSessionId ||
      !selectedQueryId ||
      !sessionSupportsQueries
    ) {
      return {
        ok: false,
        error: "Query cache actions require a live, queries-capable connected session.",
      };
    }
    try {
      const result = await performQueryAction({
        sessionId: resolvedSessionId,
        queryId: selectedQueryId,
        action,
      });
      const keyLabel = selectedQuery ? formatQueryKey(selectedQuery.queryKey) : selectedQueryId;
      pushToast({
        title: `Query ${action} completed`,
        description: result.changed
          ? `${action} applied to ${keyLabel}.`
          : `${keyLabel} reported no change.`,
        variant: "info",
      });
      const next = await refetchInspector();
      pruneMissingSelections(next.data);
      if (action === "remove") {
        setSelectedQueryId(null);
        queryClient.removeQueries({
          queryKey: ["query-detail", resolvedSessionId, "queries", selectedQueryId],
        });
      } else {
        await refetchDetail();
      }
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: describeError(error, `The query ${action} action could not be completed.`),
      };
    }
  };

  const filteredQueries = useMemo(() => {
    const needle = appliedSearch.toLowerCase();
    return queries.filter((query) => {
      if (needle.length > 0) {
        const haystack = `${formatQueryKey(query.queryKey)} ${query.queryId}`.toLowerCase();
        if (!haystack.includes(needle)) {
          return false;
        }
      }
      if (queryStatusFilter !== "all" && query.status !== queryStatusFilter) {
        return false;
      }
      if (queryStateFilter !== "all" && queryStateKind(query) !== queryStateFilter) {
        return false;
      }
      return true;
    });
  }, [queries, appliedSearch, queryStatusFilter, queryStateFilter]);

  const filteredMutations = useMemo(() => {
    const needle = appliedSearch.toLowerCase();
    return mutations.filter((mutation) => {
      if (needle.length > 0) {
        const keyText = mutation.mutationKey ? formatQueryKey(mutation.mutationKey) : "";
        const haystack = `${keyText} ${mutation.mutationId}`.toLowerCase();
        if (!haystack.includes(needle)) {
          return false;
        }
      }
      if (mutationStatusFilter !== "all" && mutation.status !== mutationStatusFilter) {
        return false;
      }
      return true;
    });
  }, [mutations, appliedSearch, mutationStatusFilter]);

  const queryStatusOptions: SelectOption[] = [
    { value: "all", label: "All statuses" },
    { value: "success", label: "success" },
    { value: "error", label: "error" },
    { value: "pending", label: "pending" },
  ];
  const queryStateOptions: SelectOption[] = [
    { value: "all", label: "All states" },
    { value: "fresh", label: "Fresh" },
    { value: "stale", label: "Stale" },
    { value: "fetching", label: "Fetching" },
    { value: "paused", label: "Paused" },
    { value: "inactive", label: "Inactive" },
    { value: "error", label: "Error" },
    { value: "pending", label: "Pending" },
  ];
  const mutationStatusOptions: SelectOption[] = [
    { value: "all", label: "All statuses" },
    { value: "idle", label: "idle" },
    { value: "pending", label: "pending" },
    { value: "success", label: "success" },
    { value: "error", label: "error" },
  ];

  const queryDetailRecord =
    activeTab === "queries"
      ? isDemo
        ? selectedQueryId
          ? demoQueryDetail(selectedQueryId)
          : null
        : ((detailQuery.data as QueryDetailRecord | null | undefined) ?? null)
      : null;
  const mutationDetailRecord =
    activeTab === "mutations"
      ? isDemo
        ? selectedMutationId
          ? demoMutationDetail(selectedMutationId)
          : null
        : ((detailQuery.data as MutationDetailRecord | null | undefined) ?? null)
      : null;
  const detailLoading = detailTargetId !== null && !isDemo && detailQuery.isPending;
  const detailError =
    detailTargetId !== null && !isDemo && detailQuery.isError
      ? describeError(
          detailQuery.error,
          activeTab === "queries"
            ? "The query detail could not be read from local storage or the connected application."
            : "The mutation detail could not be read from local storage or the connected application.",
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

  const filtersActive =
    appliedSearch.length > 0 ||
    (activeTab === "queries"
      ? queryStatusFilter !== "all" || queryStateFilter !== "all"
      : mutationStatusFilter !== "all");

  const clearFilters = () => {
    setSearchInput("");
    setAppliedSearch("");
    setQueryStatusFilter("all");
    setQueryStateFilter("all");
    setMutationStatusFilter("all");
  };

  const renderInspector = () =>
    inspectorOpen ? (
      <ResizableInspector
        testId="query-inspector"
        title={activeTab === "queries" ? "Query detail" : "Mutation detail"}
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
        <QueryDetail
          integration={integration}
          tab={activeTab}
          selectedQuery={selectedQuery}
          selectedMutation={selectedMutation}
          queryDetail={queryDetailRecord}
          mutationDetail={mutationDetailRecord}
          isLoading={detailLoading}
          error={detailError}
          isLive={isLive}
          isDemo={isDemo}
          capabilityAvailable={sessionSupportsQueries}
          onRetry={() => void refetchDetail()}
          onAction={runAction}
        />
      </ResizableInspector>
    ) : null;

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
        description="Connect a development build that registers @reactocrown/react-query with its TanStack QueryClient. Captured query and mutation metadata appears here with read-only history."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (isDesktop && !isDemo && !sessionSupportsQueries) {
    content = (
      <EmptyState
        icon={RefreshCw}
        title="TanStack Query integration not enabled"
        description="This session did not report the queries capability. Register @reactocrown/react-query with client.use(createReactQueryExtension({ client: queryClient })) before connecting to inspect real queries and mutations."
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
        Loading TanStack Query metadata…
      </div>
    );
  } else if (!isDemo && inspectorQuery.isError) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title="Query inspector metadata unavailable"
        description={describeError(
          inspectorQuery.error,
          "Captured TanStack Query metadata could not be read from local storage.",
        )}
        action={
          <Button variant="secondary" size="sm" onClick={() => void refetchInspector()}>
            Retry
          </Button>
        }
      />
    );
  } else if (integration === null && queries.length === 0 && mutations.length === 0) {
    content = (
      <EmptyState
        icon={RefreshCw}
        title={
          isDemo
            ? "No demo queries"
            : isLive
              ? "Waiting for QueryClient integration"
              : "No TanStack Query integration captured"
        }
        description={
          isDemo
            ? "The demo fixture has no cached queries or mutations."
            : isLive
              ? "The connected application reported the queries capability but has not published TanStack Query integration metadata yet. Register @reactocrown/react-query with the QueryClient and refresh."
              : "This historical session did not capture TanStack Query integration metadata. Open a live session with @reactocrown/react-query registered, or open the demo fixture."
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
        onValueChange={(value) => setActiveTab(value as "queries" | "mutations")}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList
          aria-label="TanStack Query inspector tabs"
          className="h-9 shrink-0 border-b border-border bg-surface px-3"
        >
          <TabsTrigger value="queries" className="gap-1.5">
            Queries
            <span className="font-mono text-[10px] text-muted">{queries.length}</span>
          </TabsTrigger>
          <TabsTrigger value="mutations" className="gap-1.5">
            Mutations
            <span className="font-mono text-[10px] text-muted">{mutations.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="queries" className="flex min-h-0 flex-1 overflow-hidden">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
              <div className="relative min-w-[180px] flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                />
                <Input
                  aria-label="Search queries"
                  placeholder="Search query keys…"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="h-7 pl-7 text-[12px]"
                />
              </div>
              <Select
                ariaLabel="Filter query status"
                value={queryStatusFilter}
                onValueChange={setQueryStatusFilter}
                options={queryStatusOptions}
                className="h-7 w-[124px] text-[11px]"
              />
              <Select
                ariaLabel="Filter query state"
                value={queryStateFilter}
                onValueChange={setQueryStateFilter}
                options={queryStateOptions}
                className="h-7 w-[120px] text-[11px]"
              />
              {!inspectorOpen ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setInspectorOpen(true)}
                  aria-label="Open query detail inspector"
                >
                  <PanelRight aria-hidden="true" className="size-3.5" />
                  Detail
                </Button>
              ) : null}
              <span
                className="whitespace-nowrap font-mono text-[10px] text-muted"
                aria-live="polite"
              >
                {filteredQueries.length.toLocaleString()} / {queries.length.toLocaleString()}{" "}
                queries
              </span>
            </div>

            {integration?.queriesTruncated ? (
              <div
                role="status"
                className="flex shrink-0 items-start gap-1.5 border-b border-warning/30 bg-surface px-3 py-1.5 text-[11px] leading-4 text-warning"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Query metadata tracking is truncated at the configured cap. Only active and recent
                entries are tracked; stale entries are pruned automatically.
              </div>
            ) : null}

            <div
              className={cn(
                "flex min-h-0 flex-1 overflow-hidden",
                inspectorPosition === "right" ? "flex-row" : "flex-col",
              )}
            >
              <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                {filteredQueries.length === 0 ? (
                  <EmptyState
                    icon={queries.length === 0 ? RefreshCw : SearchX}
                    title={queries.length === 0 ? "No queries captured yet" : "No matching queries"}
                    description={
                      queries.length === 0
                        ? "The QueryClient integration is active but its cache is empty. Run a query in the connected application and refresh."
                        : "No captured query matches the current search and filters. Clear filters to see all tracked queries."
                    }
                    action={
                      queries.length === 0 ? (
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
                      ) : filtersActive ? (
                        <Button variant="secondary" size="sm" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <div className="min-h-0" data-testid="queries-table">
                    <table className="w-full table-fixed border-collapse text-[11px]">
                      <thead className="sticky top-0 z-10 bg-surface">
                        <tr className="border-b border-border text-left font-mono text-[9px] uppercase tracking-[0.04em] text-muted">
                          <th scope="col" className="px-2 py-1.5 font-semibold">
                            Query key
                          </th>
                          <th scope="col" className="w-[92px] px-2 py-1.5 font-semibold">
                            State
                          </th>
                          <th scope="col" className="w-[78px] px-2 py-1.5 font-semibold">
                            Status
                          </th>
                          <th scope="col" className="w-[78px] px-2 py-1.5 font-semibold">
                            Fetch
                          </th>
                          <th scope="col" className="w-[92px] px-2 py-1.5 font-semibold">
                            Updated
                          </th>
                          <th scope="col" className="w-[64px] px-2 py-1.5 text-right font-semibold">
                            Obs
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredQueries.map((query) => (
                          <QueryTableRow
                            key={query.queryId}
                            query={query}
                            selected={query.queryId === selectedQueryId}
                            onSelect={() => {
                              setSelectedQueryId(query.queryId);
                              setInspectorOpen(true);
                            }}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {renderInspector()}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="mutations" className="flex min-h-0 flex-1 overflow-hidden">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
              <div className="relative min-w-[180px] flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                />
                <Input
                  aria-label="Search mutations"
                  placeholder="Search mutation keys…"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="h-7 pl-7 text-[12px]"
                />
              </div>
              <Select
                ariaLabel="Filter mutation status"
                value={mutationStatusFilter}
                onValueChange={setMutationStatusFilter}
                options={mutationStatusOptions}
                className="h-7 w-[124px] text-[11px]"
              />
              {!inspectorOpen ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setInspectorOpen(true)}
                  aria-label="Open mutation detail inspector"
                >
                  <PanelRight aria-hidden="true" className="size-3.5" />
                  Detail
                </Button>
              ) : null}
              <span
                className="whitespace-nowrap font-mono text-[10px] text-muted"
                aria-live="polite"
              >
                {filteredMutations.length.toLocaleString()} / {mutations.length.toLocaleString()}{" "}
                mutations
              </span>
            </div>

            {integration?.mutationsTruncated ? (
              <div
                role="status"
                className="flex shrink-0 items-start gap-1.5 border-b border-warning/30 bg-surface px-3 py-1.5 text-[11px] leading-4 text-warning"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Mutation metadata tracking is truncated at the configured cap. Only recent mutations
                are tracked.
              </div>
            ) : null}

            <div
              className={cn(
                "flex min-h-0 flex-1 overflow-hidden",
                inspectorPosition === "right" ? "flex-row" : "flex-col",
              )}
            >
              <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                {filteredMutations.length === 0 ? (
                  <EmptyState
                    icon={mutations.length === 0 ? History : SearchX}
                    title={
                      mutations.length === 0 ? "No mutations captured yet" : "No matching mutations"
                    }
                    description={
                      mutations.length === 0
                        ? "Trigger a mutation in the connected application to inspect its metadata. Mutations are read-only and never replayed."
                        : "No captured mutation matches the current search and filters. Clear filters to see all tracked mutations."
                    }
                    action={
                      filtersActive && mutations.length > 0 ? (
                        <Button variant="secondary" size="sm" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <div className="min-h-0" data-testid="mutations-table">
                    <table className="w-full table-fixed border-collapse text-[11px]">
                      <thead className="sticky top-0 z-10 bg-surface">
                        <tr className="border-b border-border text-left font-mono text-[9px] uppercase tracking-[0.04em] text-muted">
                          <th scope="col" className="px-2 py-1.5 font-semibold">
                            Mutation key
                          </th>
                          <th scope="col" className="w-[88px] px-2 py-1.5 font-semibold">
                            Status
                          </th>
                          <th scope="col" className="w-[76px] px-2 py-1.5 font-semibold">
                            Paused
                          </th>
                          <th scope="col" className="w-[92px] px-2 py-1.5 font-semibold">
                            Submitted
                          </th>
                          <th scope="col" className="w-[60px] px-2 py-1.5 text-right font-semibold">
                            Fails
                          </th>
                          <th scope="col" className="w-[124px] px-2 py-1.5 font-semibold">
                            Captured
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredMutations.map((mutation) => (
                          <MutationTableRow
                            key={mutation.mutationId}
                            mutation={mutation}
                            selected={mutation.mutationId === selectedMutationId}
                            onSelect={() => {
                              setSelectedMutationId(mutation.mutationId);
                              setInspectorOpen(true);
                            }}
                          />
                        ))}
                      </tbody>
                    </table>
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
    resolvedValue !== null &&
    !isDemo &&
    isDesktop &&
    !refreshing &&
    (!isLive || sessionSupportsQueries);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Queries"
        badge={badge}
        subtitleMono
        description={formatQueriesHeadline(selectedSession, isDemo, isLive)}
        actions={
          <>
            {resolvedValue ? (
              <Select
                ariaLabel="Select query session"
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
                aria-label="Select query session"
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
                    ? "Query persistence requires the native desktop app."
                    : isLive && !sessionSupportsQueries
                      ? "The connected application did not report TanStack Query capability."
                      : isLive
                        ? "Request a fresh bounded snapshot and refresh metadata from the connected app"
                        : "Refresh captured TanStack Query metadata from local storage"
              }
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={!canRefresh}
                aria-label="Refresh query inspector"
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

      <div className="flex min-h-0 flex-1 flex-col">{content}</div>
    </div>
  );
}
