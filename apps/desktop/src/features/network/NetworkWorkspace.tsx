import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  LoaderCircle,
  Pause,
  Play,
  Search,
  SearchX,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { pushToast } from "@/app/toast-store";
import { EmptyState } from "@/components/EmptyState";
import { ResizableInspector } from "@/components/ResizableInspector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Select, type SelectOption } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { LiveDevice, StorageHealth } from "@/features/connection/connection-types";
import { effectiveDeviceName, sessionDeviceLabel } from "@/features/devices/device-context";
import { DEMO_REQUESTS } from "@/features/demo/demo-data";
import { getDemoNetworkSummary } from "@/features/demo/demo-filters";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { FOCUS_SEARCH_EVENT } from "@/lib/events";
import { modShortcut } from "@/lib/platform";
import { describeError } from "@/lib/preferences";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { HTTP_METHODS } from "@/lib/technical";
import { cn } from "@/lib/utils";
import { ColumnVisibilityMenu } from "@/features/network/ColumnVisibilityMenu";
import { NetworkSummary } from "@/features/network/NetworkSummary";
import { NetworkTable, type NetworkTableHandle } from "@/features/network/NetworkTable";
import { RequestDetail, RequestDetailFooter } from "@/features/network/RequestDetail";
import {
  fetchNetworkDetail,
  fetchNetworkPage,
  fetchNetworkRows,
} from "@/features/network/network-ipc";
import {
  demoRequestToDetail,
  demoRequestToRow,
  filterDemoNetworkRows,
  MAX_LOADED_REQUESTS,
  NETWORK_NEWER_PAGE_SIZE,
  NETWORK_PAGE_SIZE,
  rowMatchesNetworkFilters,
  sortNetworkRows,
  type NetworkFilterValues,
} from "@/features/network/network-format";
import { useNetworkTablePreferences } from "@/features/network/network-table-preferences";
import type {
  NetworkDetail,
  NetworkFacets,
  NetworkQuery,
  NetworkRow,
  NetworkSortField,
  RequestMethodFilter,
  RequestStatusFilter,
  RequestTypeFilter,
  SortDirection,
} from "@/features/network/network-types";

const METHOD_OPTIONS: SelectOption[] = [
  { value: "all", label: "All methods" },
  ...HTTP_METHODS.map((method) => ({ value: method, label: method })),
];

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All statuses" },
  { value: "2xx", label: "2xx success" },
  { value: "3xx", label: "3xx redirect" },
  { value: "4xx", label: "4xx client error" },
  { value: "5xx", label: "5xx server error" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
];

const TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All types" },
  { value: "fetch", label: "Fetch" },
  { value: "xhr", label: "XHR" },
  { value: "websocket", label: "WebSocket" },
];

function isMethodFilter(value: string): value is RequestMethodFilter {
  return value === "all" || (HTTP_METHODS as readonly string[]).includes(value);
}

function isStatusFilter(value: string): value is RequestStatusFilter {
  return (
    value === "all" ||
    value === "2xx" ||
    value === "3xx" ||
    value === "4xx" ||
    value === "5xx" ||
    value === "pending" ||
    value === "failed" ||
    value === "cancelled"
  );
}

function isTypeFilter(value: string): value is RequestTypeFilter {
  return value === "all" || value === "fetch" || value === "xhr" || value === "websocket";
}

function sortFieldToRowKey(sortBy: NetworkSortField): Parameters<typeof sortNetworkRows>[1] {
  switch (sortBy) {
    case "method":
      return "method";
    case "endpoint":
      return "url";
    case "status":
      return "statusCode";
    case "transport":
      return "transport";
    case "duration":
      return "durationMs";
    case "size":
      return "responseSizeBytes";
    case "time":
    default:
      return "startedAtMs";
  }
}

function StorageHealthNotice({ health }: { health: StorageHealth }) {
  if (health.ok && !health.error) {
    return null;
  }
  return (
    <div
      role="alert"
      className="flex shrink-0 items-center gap-1.5 border-b border-error/30 bg-surface px-4 py-1.5 text-[11px] leading-4 text-error"
    >
      <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">
        Local storage issue: {health.error ?? "Unknown storage error."}
        {health.droppedWrites > 0
          ? ` · ${health.droppedWrites} write${health.droppedWrites === 1 ? "" : "s"} dropped`
          : ""}
      </span>
    </div>
  );
}

function LossNotice({
  droppedReported,
  serverDropped,
}: {
  droppedReported: number;
  serverDropped: number;
}) {
  const parts: string[] = [];
  if (droppedReported > 0) {
    parts.push(
      `${droppedReported} event${droppedReported === 1 ? "" : "s"} reported dropped by the SDK queue before capture`,
    );
  } else if (serverDropped > 0) {
    parts.push(
      `${serverDropped} event${serverDropped === 1 ? "" : "s"} reported dropped by SDK queues on the server`,
    );
  }
  if (parts.length === 0) {
    return null;
  }
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-1.5 border-b border-border bg-surface px-4 py-1.5 font-mono text-[10px] leading-4 text-warning"
    >
      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{parts.join(" · ")}</span>
    </div>
  );
}

interface NetworkViewState {
  key: string;
  rows: NetworkRow[];
  facets: NetworkFacets;
  matchedCount: number;
  hasMore: boolean;
  unseenCount: number;
}

export interface NetworkWorkspaceProps {
  initialSelectedRequestId?: string | null;
  session: LogSessionSummary | null;
  isDemo: boolean;
  isStorage: boolean;
  live: boolean;
  liveDevice: LiveDevice | null;
  storageHealth: StorageHealth | null;
  statusDropped: number;
  liveRevision: number;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
  preserveRequests: boolean;
  onPreserveChange: (enabled: boolean) => void;
  preserveDisabled: boolean;
  canClear: boolean;
  onClearRequest: () => void;
  onExportRequest: (detail: NetworkDetail) => void;
  exportingRequestId: string | null;
}

export function NetworkWorkspace({
  initialSelectedRequestId = null,
  session,
  isDemo,
  isStorage,
  live,
  liveDevice,
  storageHealth,
  statusDropped,
  liveRevision,
  paused,
  onPausedChange,
  preserveRequests,
  onPreserveChange,
  preserveDisabled,
  canClear,
  onClearRequest,
  onExportRequest,
  exportingRequestId,
}: NetworkWorkspaceProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<NetworkTableHandle>(null);
  const queryClient = useQueryClient();
  const columnsPrefs = useNetworkTablePreferences();

  const [search, setSearch] = useState("");
  const [methodFilter, setMethodFilter] = useState<RequestMethodFilter>("all");
  const [statusFilter, setStatusFilter] = useState<RequestStatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<RequestTypeFilter>("all");
  const [sortBy, setSortBy] = useState<NetworkSortField>("time");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");

  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    () => initialSelectedRequestId ?? (isDemo ? "demo-req-006" : null),
  );
  const [selectedRow, setSelectedRow] = useState<NetworkRow | null>(null);

  const [override, setOverride] = useState<NetworkViewState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadingMoreRef = useRef(false);
  const syncingRef = useRef(false);
  const pendingSyncRef = useRef(false);
  const aliveRef = useRef(true);
  const liveRef = useRef(live);
  const pausedRef = useRef(paused);
  const liveRevisionRef = useRef(liveRevision);
  const lastLiveRevisionRef = useRef(liveRevision);
  const previousPausedRef = useRef(paused);
  const syncTimerRef = useRef<number | null>(null);
  const liveSyncRef = useRef<() => Promise<void>>(async () => undefined);
  const queueLiveSyncRef = useRef<() => void>(() => undefined);

  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);

  const trimmedSearch = search.trim();
  const filterValues: NetworkFilterValues = useMemo(
    () => ({
      search: trimmedSearch,
      method: methodFilter,
      statusGroup: statusFilter,
      transport: typeFilter,
    }),
    [trimmedSearch, methodFilter, statusFilter, typeFilter],
  );

  const sessionId = session?.sessionId ?? "none";
  const methodParam = methodFilter === "all" ? null : methodFilter;
  const statusParam = statusFilter === "all" ? null : statusFilter;
  const typeParam = typeFilter === "all" ? null : typeFilter;
  const searchParam = trimmedSearch.length > 0 ? trimmedSearch : null;

  const queryKeyString = [
    sessionId,
    methodFilter,
    statusFilter,
    typeFilter,
    trimmedSearch,
    sortBy,
    sortDir,
  ].join("|");

  const buildQuery = (
    direction: "latest" | "older" | "newer",
    cursorId: number | null,
    limit: number,
  ): NetworkQuery => ({
    sessionId,
    direction,
    cursorId,
    limit,
    search: searchParam,
    method: methodParam,
    statusGroup: statusParam,
    transport: typeParam,
    sortBy,
    sortDir,
  });

  const latestQueryKey = [
    "network",
    "latest",
    sessionId,
    methodFilter,
    statusFilter,
    typeFilter,
    trimmedSearch,
    sortBy,
    sortDir,
  ] as const;

  const latestQuery = useQuery({
    queryKey: latestQueryKey,
    queryFn: () => fetchNetworkPage(buildQuery("latest", null, NETWORK_PAGE_SIZE)),
    enabled: isStorage,
    staleTime: 0,
    gcTime: 30_000,
    retry: 1,
  });

  const detailQuery = useQuery({
    queryKey: ["network-detail", sessionId, selectedRequestId],
    queryFn: () => fetchNetworkDetail(sessionId, selectedRequestId ?? ""),
    enabled: isStorage && Boolean(selectedRequestId),
    staleTime: 30_000,
    gcTime: 60_000,
    retry: 1,
  });

  const demoRowsAll = useMemo(
    () => DEMO_REQUESTS.map((request, index) => demoRequestToRow(request, index)),
    [],
  );
  const demoSummary = useMemo(() => getDemoNetworkSummary(DEMO_REQUESTS), []);
  const demoFilteredRows = useMemo(() => {
    if (!isDemo) {
      return [];
    }
    const filtered = filterDemoNetworkRows(demoRowsAll, filterValues);
    return sortNetworkRows(filtered, sortFieldToRowKey(sortBy), sortDir);
  }, [isDemo, demoRowsAll, filterValues, sortBy, sortDir]);

  const latestData = latestQuery.data;
  const serverView: NetworkViewState | null =
    override && override.key === queryKeyString && latestData !== undefined
      ? override
      : latestData !== undefined
        ? {
            key: queryKeyString,
            rows: latestData.rows,
            facets: latestData.facets,
            matchedCount: latestData.matchedCount,
            hasMore: latestData.hasMore,
            unseenCount: 0,
          }
        : null;

  const displayRows = isDemo ? demoFilteredRows : (serverView?.rows ?? []);
  const currentFacets = isDemo ? null : (serverView?.facets ?? null);
  const unseenCount = isDemo ? 0 : (serverView?.unseenCount ?? 0);
  const hasMore = isDemo ? false : (serverView?.hasMore ?? false);
  const filteredCount = isDemo ? displayRows.length : (serverView?.matchedCount ?? 0);
  const totalCount = isDemo ? demoSummary.total : (currentFacets?.total ?? 0);

  const summary = isDemo
    ? demoSummary
    : {
        total: currentFacets?.total ?? 0,
        failed: currentFacets?.failed ?? 0,
        pending: currentFacets?.pending ?? 0,
        averageDurationMs: currentFacets?.averageDurationMs ?? null,
        transferredBytes: currentFacets?.transferredBytes ?? 0,
      };

  const selectedDemoRequest = isDemo
    ? (DEMO_REQUESTS.find((request) => request.id === selectedRequestId) ?? null)
    : null;
  const selectedDemoDetail = selectedDemoRequest
    ? demoRequestToDetail(
        selectedDemoRequest,
        DEMO_REQUESTS.findIndex((request) => request.id === selectedDemoRequest.id),
      )
    : null;
  const selectedDetail: NetworkDetail | null = isDemo
    ? selectedDemoDetail
    : (detailQuery.data ?? null);
  const detailLoading = isStorage && Boolean(selectedRequestId) && detailQuery.isPending;
  const detailError =
    isStorage && selectedRequestId
      ? detailQuery.isError
        ? describeError(detailQuery.error, "The request detail could not be loaded.")
        : !detailQuery.isPending && detailQuery.data === null
          ? "This request is no longer stored in this session."
          : null
      : null;

  useEffect(() => {
    liveRef.current = live;
    pausedRef.current = paused;
    liveRevisionRef.current = liveRevision;
  }, [live, paused, liveRevision]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, []);

  const runLiveSync = async () => {
    if (!isStorage || !liveRef.current || pausedRef.current || !session) {
      return;
    }
    if (syncingRef.current) {
      pendingSyncRef.current = true;
      return;
    }
    syncingRef.current = true;
    try {
      let currentRows = serverView?.rows ?? [];
      let currentFacets = serverView?.facets ?? {
        total: 0,
        failed: 0,
        pending: 0,
        cancelled: 0,
        averageDurationMs: null,
        transferredBytes: 0,
        droppedReported: 0,
      };
      let currentMatched = serverView?.matchedCount ?? 0;
      const currentHasMore = serverView?.hasMore ?? false;
      let currentUnseen = serverView?.unseenCount ?? 0;
      const chronological = sortBy === "time" && sortDir === "asc";

      const refreshPendingRows = async (rows: NetworkRow[]): Promise<NetworkRow[]> => {
        const pendingRequestIds = rows
          .filter((row) => row.state === "pending" || row.state === "open")
          .map((row) => row.requestId);
        if (pendingRequestIds.length === 0) {
          return rows;
        }
        let refreshedRows: NetworkRow[];
        try {
          refreshedRows = await fetchNetworkRows(sessionId, pendingRequestIds);
        } catch {
          return rows;
        }
        if (refreshedRows.length === 0) {
          return rows;
        }
        const refreshedById = new Map(refreshedRows.map((row) => [row.requestId, row]));
        const merged: NetworkRow[] = [];
        const changedRequestIds: string[] = [];
        for (const row of rows) {
          const refreshed = refreshedById.get(row.requestId);
          if (!refreshed) {
            merged.push(row);
            continue;
          }
          if (
            row.state !== refreshed.state ||
            row.statusCode !== refreshed.statusCode ||
            row.completedAtMs !== refreshed.completedAtMs ||
            row.durationMs !== refreshed.durationMs ||
            row.errorMessage !== refreshed.errorMessage
          ) {
            changedRequestIds.push(row.requestId);
          }
          if (rowMatchesNetworkFilters(refreshed, filterValues)) {
            merged.push(refreshed);
          }
        }
        for (const requestId of changedRequestIds) {
          void queryClient.invalidateQueries({
            queryKey: ["network-detail", sessionId, requestId],
          });
        }
        return sortNetworkRows(merged, sortFieldToRowKey(sortBy), sortDir);
      };

      if (chronological) {
        let cursor = currentRows[currentRows.length - 1]?.id ?? null;
        if (cursor === null) {
          const response = await fetchNetworkPage(buildQuery("latest", null, NETWORK_PAGE_SIZE));
          if (!aliveRef.current) {
            return;
          }
          setOverride({
            key: queryKeyString,
            rows: response.rows,
            facets: response.facets,
            matchedCount: response.matchedCount,
            hasMore: response.hasMore,
            unseenCount: 0,
          });
          return;
        }
        for (let page = 0; page < 8; page += 1) {
          if (!aliveRef.current || !liveRef.current || pausedRef.current) {
            break;
          }
          const response = await fetchNetworkPage(
            buildQuery("newer", cursor, NETWORK_NEWER_PAGE_SIZE),
          );
          if (!aliveRef.current) {
            return;
          }
          currentFacets = response.facets;
          currentMatched = response.matchedCount;
          if (response.rows.length === 0) {
            break;
          }
          const rowsById = new Map(currentRows.map((row) => [row.requestId, row]));
          for (const row of response.rows) {
            if (!rowsById.has(row.requestId)) {
              currentUnseen += 1;
            }
            rowsById.set(row.requestId, row);
          }
          currentRows = Array.from(rowsById.values());
          if (currentRows.length > MAX_LOADED_REQUESTS) {
            currentRows = currentRows.slice(currentRows.length - MAX_LOADED_REQUESTS);
          }
          cursor = response.rows[response.rows.length - 1]?.id ?? cursor;
          if (response.rows.length < NETWORK_NEWER_PAGE_SIZE) {
            break;
          }
        }
        if (!aliveRef.current || !liveRef.current || pausedRef.current) {
          return;
        }
        currentRows = await refreshPendingRows(currentRows);
        if (!aliveRef.current) {
          return;
        }
        setOverride({
          key: queryKeyString,
          rows: currentRows,
          facets: currentFacets,
          matchedCount: currentMatched,
          hasMore: currentHasMore,
          unseenCount: currentUnseen,
        });
      } else {
        const response = await fetchNetworkPage(buildQuery("latest", null, NETWORK_PAGE_SIZE));
        if (!aliveRef.current) {
          return;
        }
        currentFacets = response.facets;
        currentMatched = response.matchedCount;
        const existingRequestIds = new Set(currentRows.map((row) => row.requestId));
        const fresh = response.rows.filter((row) => !existingRequestIds.has(row.requestId));
        let mergedRows: NetworkRow[];
        if (currentRows.length === 0) {
          mergedRows = response.rows;
        } else {
          const rowsById = new Map(currentRows.map((row) => [row.requestId, row]));
          for (const row of response.rows) {
            rowsById.set(row.requestId, row);
          }
          mergedRows = sortNetworkRows(
            Array.from(rowsById.values()),
            sortFieldToRowKey(sortBy),
            sortDir,
          );
          if (mergedRows.length > MAX_LOADED_REQUESTS) {
            mergedRows = mergedRows.slice(mergedRows.length - MAX_LOADED_REQUESTS);
          }
        }
        currentUnseen += fresh.length;
        currentRows = await refreshPendingRows(mergedRows);
        if (!aliveRef.current) {
          return;
        }
        setOverride({
          key: queryKeyString,
          rows: currentRows,
          facets: currentFacets,
          matchedCount: currentMatched,
          hasMore: currentHasMore || response.hasMore,
          unseenCount: currentUnseen,
        });
      }
    } catch (error) {
      if (aliveRef.current) {
        pushToast({
          title: "Live requests could not be refreshed",
          description: describeError(error, "New requests could not be loaded from local storage."),
          variant: "error",
        });
      }
    } finally {
      syncingRef.current = false;
      if (pendingSyncRef.current && aliveRef.current && liveRef.current && !pausedRef.current) {
        pendingSyncRef.current = false;
        queueLiveSyncRef.current();
      }
    }
  };

  const queueLiveSync = () => {
    if (!isStorage || !liveRef.current || pausedRef.current) {
      return;
    }
    if (syncTimerRef.current !== null) {
      return;
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void liveSyncRef.current();
    }, 120);
  };

  useEffect(() => {
    liveSyncRef.current = runLiveSync;
    queueLiveSyncRef.current = queueLiveSync;
  });

  useEffect(() => {
    if (!isStorage || !live || liveRevision === lastLiveRevisionRef.current) {
      return;
    }
    lastLiveRevisionRef.current = liveRevision;
    if (paused) {
      return;
    }
    queueLiveSyncRef.current();
  }, [liveRevision, isStorage, live, paused]);

  useEffect(() => {
    const wasPaused = previousPausedRef.current;
    previousPausedRef.current = paused;
    if (!wasPaused || paused || !isStorage || !live) {
      return;
    }
    queueLiveSyncRef.current();
  }, [paused, isStorage, live]);

  useEffect(() => {
    const focusSearch = () => searchRef.current?.focus();
    window.addEventListener(FOCUS_SEARCH_EVENT, focusSearch);
    return () => window.removeEventListener(FOCUS_SEARCH_EVENT, focusSearch);
  }, []);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (document.querySelector('[role="dialog"][data-state="open"], [role="listbox"]')) {
        return;
      }
      setSelectedRequestId(null);
      setSelectedRow(null);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  const clearFilters = () => {
    setSearch("");
    setMethodFilter("all");
    setStatusFilter("all");
    setTypeFilter("all");
    setSelectedRequestId(null);
    setSelectedRow(null);
    setOverride(null);
    searchRef.current?.focus();
  };

  const updateFilters = (
    patch: Partial<NetworkFilterValues> & {
      method?: RequestMethodFilter;
      statusGroup?: RequestStatusFilter;
      transport?: RequestTypeFilter;
    },
  ) => {
    const next: NetworkFilterValues = {
      search: patch.search ?? search,
      method: patch.method ?? methodFilter,
      statusGroup: patch.statusGroup ?? statusFilter,
      transport: patch.transport ?? typeFilter,
    };
    setSearch(next.search);
    setMethodFilter(next.method as RequestMethodFilter);
    setStatusFilter(next.statusGroup as RequestStatusFilter);
    setTypeFilter(next.transport as RequestTypeFilter);
    setOverride(null);
    const activeSelectedRow =
      selectedRow ??
      displayRows.find((row) => row.requestId === selectedRequestId) ??
      (isDemo && selectedRequestId
        ? (demoRowsAll.find((row) => row.requestId === selectedRequestId) ?? null)
        : null);
    if (activeSelectedRow && !rowMatchesNetworkFilters(activeSelectedRow, next)) {
      setSelectedRequestId(null);
      setSelectedRow(null);
    }
  };

  const handleSort = (field: NetworkSortField) => {
    if (field === sortBy) {
      setSortDir((previous) => (previous === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir(field === "time" ? "asc" : "desc");
    }
    setOverride(null);
  };

  const handleSelectRow = (row: NetworkRow) => {
    setSelectedRequestId(row.requestId);
    setSelectedRow(row);
  };

  const handleJumpToNew = () => {
    tableRef.current?.scrollToBottom();
    if (serverView) {
      setOverride({ ...serverView, key: queryKeyString, unseenCount: 0 });
    }
  };

  const loadMore = async () => {
    if (!isStorage || !session || loadingMoreRef.current || !hasMore) {
      return;
    }
    if (displayRows.length >= MAX_LOADED_REQUESTS) {
      return;
    }
    const lastRow = displayRows[displayRows.length - 1];
    if (!lastRow) {
      return;
    }
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const response = await fetchNetworkPage(buildQuery("older", lastRow.id, NETWORK_PAGE_SIZE));
      if (!aliveRef.current) {
        return;
      }
      const existing = new Set(displayRows.map((row) => row.requestId));
      const fresh = response.rows.filter((row) => !existing.has(row.requestId));
      let next = displayRows;
      if (fresh.length > 0) {
        const chronological = sortBy === "time" && sortDir === "asc";
        next = chronological ? [...fresh, ...displayRows] : [...displayRows, ...fresh];
        if (next.length > MAX_LOADED_REQUESTS) {
          next = chronological
            ? next.slice(0, MAX_LOADED_REQUESTS)
            : next.slice(next.length - MAX_LOADED_REQUESTS);
        }
      }
      setOverride({
        key: queryKeyString,
        rows: next,
        facets: response.facets,
        matchedCount: response.matchedCount,
        hasMore: response.hasMore,
        unseenCount,
      });
    } catch (error) {
      if (aliveRef.current) {
        pushToast({
          title: "More requests could not be loaded",
          description: describeError(error, "Older requests could not be read from local storage."),
          variant: "error",
        });
      }
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  const filtersActive =
    trimmedSearch.length > 0 ||
    methodFilter !== "all" ||
    statusFilter !== "all" ||
    typeFilter !== "all";
  const cacheLimitReached = isStorage && displayRows.length >= MAX_LOADED_REQUESTS && hasMore;
  const canPause = isStorage && live;

  const storagePending = isStorage && latestQuery.isPending;
  const storageError = isStorage && latestQuery.isError;

  const statusText = isDemo
    ? "Fixture preview · no live capture"
    : live
      ? paused
        ? "Paused · capture continues locally"
        : `Live · ${liveDevice ? effectiveDeviceName(liveDevice) : sessionDeviceLabel(session)} · persisted locally`
      : "Historical session · read-only";
  const sourceLabel = isDemo
    ? "Fixture totals"
    : preserveRequests
      ? "Local SQLite"
      : "Preservation off";

  const emptyState = (() => {
    if (filtersActive) {
      return (
        <EmptyState
          icon={SearchX}
          title={
            trimmedSearch.length > 0
              ? `No requests match “${trimmedSearch}”`
              : "No requests match these filters"
          }
          description={
            isDemo
              ? "Adjust the search text, method, status or type filter. Only the bundled fictional fixture rows are searched."
              : "Search covers captured URLs in this session. Adjust or clear the active filters."
          }
          action={
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      );
    }
    if (isDemo) {
      return (
        <EmptyState
          icon={SearchX}
          title="No demo requests available"
          description="The fictional fixture has no rows for this view."
        />
      );
    }
    if (totalCount === 0 && live) {
      return (
        <EmptyState
          icon={SearchX}
          title="No requests captured yet"
          description={`${liveDevice ? effectiveDeviceName(liveDevice) : sessionDeviceLabel(session) === "Device not reported" ? "The device" : sessionDeviceLabel(session)} is connected. Requests and WebSocket connections appear here after the SDK instruments them.${
            preserveRequests ? "" : " Request preservation is currently turned off."
          }`}
        />
      );
    }
    return (
      <EmptyState
        icon={SearchX}
        title="No requests stored for this session"
        description="This session has no captured network requests. They may have been cleared, preservation may have been off, or the app did not emit network traffic before disconnecting."
      />
    );
  })();

  let body: React.ReactNode;
  if (storagePending) {
    body = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading requests from local storage…
      </div>
    );
  } else if (storageError) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title="Requests could not be loaded"
        description={describeError(latestQuery.error, "Local network storage could not be read.")}
        action={
          <Button variant="secondary" size="sm" onClick={() => void latestQuery.refetch()}>
            Retry
          </Button>
        }
      />
    );
  } else if (displayRows.length > 0) {
    body = (
      <>
        <NetworkTable
          ref={tableRef}
          rows={displayRows}
          selectedRequestId={selectedRequestId}
          onSelect={handleSelectRow}
          visibleColumns={columnsPrefs.visibleColumns}
          widths={columnsPrefs.widths}
          onResizeColumn={columnsPrefs.setColumnWidth}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={handleSort}
          hasMore={isStorage && hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
          cacheLimitReached={cacheLimitReached}
        />
        <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-t border-border bg-background px-3 font-mono text-[10px] leading-[14px] text-muted">
          <span className="truncate">
            Showing {displayRows.length} of {filteredCount} request
            {filteredCount === 1 ? "" : "s"} · {totalCount} total · {summary.failed} failed ·{" "}
            {summary.pending} pending
            {isStorage && displayRows.length >= MAX_LOADED_REQUESTS
              ? ` · window capped at ${MAX_LOADED_REQUESTS.toLocaleString("en-US")} rows`
              : ""}
          </span>
          <span className="shrink-0">
            {isDemo
              ? "In-memory fixture"
              : live && !paused
                ? "Local SQLite · live view"
                : "Local SQLite · read-only view"}
          </span>
        </div>
      </>
    );
  } else {
    body = <div className="flex min-h-0 flex-1 flex-col">{emptyState}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <NetworkSummary
        summary={summary}
        sourceLabel={sourceLabel}
        unseenCount={isStorage && live && unseenCount > 0 ? unseenCount : 0}
        onShowUnseen={handleJumpToNew}
      />

      <div className="flex h-[42px] shrink-0 items-center gap-2 overflow-x-auto border-b border-border bg-surface px-4">
        <div className="relative min-w-[180px] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
          />
          <Input
            ref={searchRef}
            value={search}
            onChange={(event) => updateFilters({ search: event.target.value })}
            placeholder="Filter by URL or endpoint…"
            aria-label={isDemo ? "Filter demo requests" : "Filter network requests"}
            className="h-[30px] pl-7 pr-12 text-[13px]"
          />
          <Kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 sm:inline-flex">
            {modShortcut("F")}
          </Kbd>
        </div>

        <Select
          ariaLabel="Filter by method"
          value={methodFilter}
          onValueChange={(value) => {
            if (isMethodFilter(value)) {
              updateFilters({ method: value });
            }
          }}
          options={METHOD_OPTIONS}
          className="h-[30px] w-[116px] border-border bg-surface-elevated px-2 text-[12px]"
        />
        <Select
          ariaLabel="Filter by status"
          value={statusFilter}
          onValueChange={(value) => {
            if (isStatusFilter(value)) {
              updateFilters({ statusGroup: value });
            }
          }}
          options={STATUS_OPTIONS}
          className="h-[30px] w-[136px] border-border bg-surface-elevated px-2 text-[12px]"
        />
        <Select
          ariaLabel="Filter by request type"
          value={typeFilter}
          onValueChange={(value) => {
            if (isTypeFilter(value)) {
              updateFilters({ transport: value });
            }
          }}
          options={TYPE_OPTIONS}
          className="hidden h-[30px] w-[104px] border-border bg-surface-elevated px-2 text-[12px] xl:inline-flex"
        />

        <Button
          variant="secondary"
          size="sm"
          disabled={!canPause}
          aria-label={paused ? "Resume live view" : "Pause live view"}
          title={
            canPause
              ? paused
                ? "Resume appending live requests to this view"
                : "Pause the live view; capture continues in local storage"
              : "Pause applies to a connected live session."
          }
          onClick={() => onPausedChange(!paused)}
          className="h-[30px] shrink-0 gap-1.5 px-2.5"
        >
          {paused ? (
            <Play aria-hidden="true" className="size-3.5" />
          ) : (
            <Pause aria-hidden="true" className="size-3.5" />
          )}
          {paused ? "Resume" : "Pause"}
        </Button>

        <button
          type="button"
          disabled={!canClear}
          aria-label="Clear network requests"
          title={
            canClear
              ? "Permanently clear captured requests for only the selected session"
              : isDemo
                ? "Demo fixture rows are fictional and cannot be cleared."
                : "No stored requests to clear in this session."
          }
          onClick={onClearRequest}
          className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-[4px] border border-border bg-surface-elevated text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Trash2 aria-hidden="true" className="size-[15px]" />
        </button>

        <span
          title={
            preserveDisabled
              ? "The demo fixture is fictional and is never persisted."
              : preserveRequests
                ? "Preserve newly captured requests in local SQLite. Turning off stops saving new captures; existing rows stay."
                : "New requests are not persisted while preservation is off. Existing rows stay."
          }
          className={cn(
            "hidden shrink-0 items-center gap-1.5 lg:flex",
            preserveDisabled && "opacity-55",
          )}
        >
          <span className="text-[12px] leading-4 text-muted">Preserve</span>
          <Switch
            checked={preserveRequests}
            onCheckedChange={onPreserveChange}
            disabled={preserveDisabled}
            aria-label="Preserve captured requests"
          />
        </span>

        <ColumnVisibilityMenu
          columns={columnsPrefs.columns}
          hidden={columnsPrefs.hidden}
          onToggle={columnsPrefs.toggleColumn}
          onReset={columnsPrefs.reset}
        />
      </div>

      <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-background px-4">
        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] leading-4 text-muted">
          <span
            aria-hidden="true"
            className={cn(
              "size-[5px] rounded-full",
              paused ? "bg-warning" : live || isDemo ? "bg-primary" : "bg-muted",
            )}
          />
          <span>{statusText}</span>
        </div>
        <div className="min-w-2 flex-1" />
        {isStorage && live ? (
          <span className="shrink-0 font-mono text-[10px] leading-4 text-muted">
            {paused ? "Live rows frozen while capture continues" : "Metadata + captured headers"}
          </span>
        ) : null}
      </div>

      {paused && live ? (
        <div
          role="status"
          className="flex h-8 shrink-0 items-center gap-2 border-b border-border bg-surface px-4 text-[11px] leading-4 text-warning"
        >
          <Pause aria-hidden="true" className="size-3.5 shrink-0" />
          <Badge tone="warning" className="font-mono uppercase">
            Paused
          </Badge>
          <span className="min-w-0 truncate text-secondary">
            Live view paused. Capture continues in local storage; resume to append new requests.
          </span>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => onPausedChange(false)}
            className="ml-auto gap-1"
          >
            <Play aria-hidden="true" className="size-3" />
            Resume
          </Button>
        </div>
      ) : null}

      {isStorage && storageHealth ? <StorageHealthNotice health={storageHealth} /> : null}
      {isStorage && live ? (
        <LossNotice
          droppedReported={currentFacets?.droppedReported ?? 0}
          serverDropped={statusDropped}
        />
      ) : null}

      <div
        className={cn(
          "flex min-h-0 flex-1",
          inspectorPosition === "right" ? "flex-row" : "flex-col",
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">{body}</div>

        {selectedRequestId ? (
          <ResizableInspector
            testId="network-inspector"
            title="Request detail"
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
            onClose={() => {
              setSelectedRequestId(null);
              setSelectedRow(null);
            }}
            footer={
              <RequestDetailFooter
                detail={selectedDetail}
                onExport={
                  isDemo
                    ? undefined
                    : () => {
                        if (selectedDetail) {
                          onExportRequest(selectedDetail);
                        }
                      }
                }
                exporting={exportingRequestId === selectedRequestId}
                exportDisabledReason={
                  isDemo
                    ? "Demo fixture rows are fictional and cannot be exported."
                    : "Export this request to the app data exports folder"
                }
              />
            }
            contentScrollable={false}
          >
            <RequestDetail
              detail={selectedDetail}
              loading={detailLoading}
              error={detailError}
              onRetry={() => void detailQuery.refetch()}
            />
          </ResizableInspector>
        ) : null}
      </div>
    </div>
  );
}
