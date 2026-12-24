import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Clock,
  LoaderCircle,
  Pause,
  Play,
  Search,
  SearchX,
  Terminal,
  TriangleAlert,
  WrapText,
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
import { DEMO_LOGS } from "@/features/demo/demo-data";
import { filterDemoLogs, type LogLevelFilter } from "@/features/demo/demo-filters";
import { LogDetail, LogDetailFooter } from "@/features/logs/LogDetail";
import { LogsTable, type LogsTableHandle } from "@/features/logs/LogsTable";
import { fetchLogDetail, fetchLogPage } from "@/features/logs/logs-ipc";
import {
  demoEntryToDetail,
  demoEntryToListItem,
  demoFacets,
  groupAdjacentLogs,
  LOG_NEWER_PAGE_SIZE,
  LOG_PAGE_SIZE,
  MAX_LOADED_LOGS,
  rowToListItem,
} from "@/features/logs/log-format";
import type {
  LogDetail as LogDetailRecord,
  LogFacets,
  LogListItem,
  LogPage,
  LogPageDirection,
  LogSessionSummary,
  TimestampDisplayMode,
} from "@/features/logs/log-types";
import { describeError } from "@/lib/preferences";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { FOCUS_SEARCH_EVENT } from "@/lib/events";
import { modShortcut } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { LOG_LEVELS, LOG_LEVEL_LABELS, type LogLevel } from "@/lib/technical";

const LEVEL_DOT_CLASS: Record<LogLevel, string> = {
  error: "bg-error",
  warning: "bg-warning",
  info: "bg-info",
  debug: "bg-debug",
  trace: "bg-trace",
};

const LEVEL_FILTERS: ReadonlyArray<{ value: LogLevelFilter; label: string }> = [
  { value: "all", label: "All" },
  ...LOG_LEVELS.map((level) => ({ value: level, label: LOG_LEVEL_LABELS[level] })),
];

const TIMESTAMP_OPTIONS: readonly SelectOption[] = [
  { value: "clock", label: "Clock time" },
  { value: "datetime", label: "Date + time" },
  { value: "elapsed", label: "Elapsed" },
];

const EMPTY_BY_LEVEL = { trace: 0, debug: 0, info: 0, warning: 0, error: 0 } as const;

interface FilterState {
  search: string;
  level: LogLevelFilter;
  source: string;
}

function rowMatchesFilters(row: LogListItem, filters: FilterState): boolean {
  if (filters.level !== "all" && row.level !== filters.level) {
    return false;
  }
  if (filters.source !== "all" && row.source !== filters.source) {
    return false;
  }
  const query = filters.search.trim().toLowerCase();
  if (query.length === 0) {
    return true;
  }
  const searchable = `${row.messagePreview} ${row.source ?? ""}`.toLowerCase();
  return searchable.includes(query);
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
        Local log storage issue: {health.error ?? "Unknown storage error."}
        {health.droppedWrites > 0
          ? ` · ${health.droppedWrites} log write${health.droppedWrites === 1 ? "" : "s"} dropped`
          : ""}
      </span>
    </div>
  );
}

function LossNotice({
  droppedReported,
  serverDropped,
  lostLiveUpdates,
}: {
  droppedReported: number;
  serverDropped: number;
  lostLiveUpdates: number;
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
  if (lostLiveUpdates > 0) {
    parts.push(
      `${lostLiveUpdates} live preview update${lostLiveUpdates === 1 ? "" : "s"} coalesced — rows are synced from local storage`,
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

export interface LogsWorkspaceProps {
  initialSelectedEventId?: string | null;
  session: LogSessionSummary | null;
  isDemo: boolean;
  isStorage: boolean;
  live: boolean;
  liveDevice: LiveDevice | null;
  storageHealth: StorageHealth | null;
  statusDropped: number;
  lostLiveLogs: number;
  liveRevision: number;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
}

export function LogsWorkspace({
  initialSelectedEventId = null,
  session,
  isDemo,
  isStorage,
  live,
  liveDevice,
  storageHealth,
  statusDropped,
  lostLiveLogs,
  liveRevision,
  paused,
  onPausedChange,
}: LogsWorkspaceProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const [source, setSource] = useState("all");
  const [timestampMode, setTimestampMode] = useState<TimestampDisplayMode>("clock");
  const [wrap, setWrap] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const initialDemoSelection = () => {
    if (!isDemo) {
      return null;
    }
    const entry = DEMO_LOGS.find((item) => item.id === "demo-log-008");
    return entry ? demoEntryToListItem(entry, 7) : null;
  };
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialSelectedEventId ?? (isDemo ? "demo-log-008" : null),
  );
  const [selectedRow, setSelectedRow] = useState<LogListItem | null>(() => initialDemoSelection());

  const trimmedSearch = search.trim();
  const sessionId = session?.sessionId ?? "none";
  const filterKey = `${sessionId}|${level}|${source}|${trimmedSearch}`;

  const levelParam = level === "all" ? null : level;
  const sourceParam = source === "all" ? null : source;
  const searchParam = trimmedSearch.length > 0 ? trimmedSearch : null;

  const latestQuery = useQuery({
    queryKey: ["logs", "latest", sessionId, level, source, trimmedSearch],
    queryFn: () =>
      fetchLogPage({
        sessionId,
        direction: "latest",
        cursorId: null,
        limit: LOG_PAGE_SIZE,
        level: levelParam,
        source: sourceParam,
        search: searchParam,
      }),
    enabled: isStorage && Boolean(session),
    staleTime: 0,
    gcTime: 30_000,
    retry: 1,
  });

  const demoFiltered = useMemo(
    () => (isDemo ? filterDemoLogs(DEMO_LOGS, { search, level, source }) : []),
    [isDemo, search, level, source],
  );
  const demoRows = useMemo(
    () => demoFiltered.map((entry, index) => demoEntryToListItem(entry, index)),
    [demoFiltered],
  );
  const demoFacet = useMemo(() => demoFacets(DEMO_LOGS), []);
  const demoSourceOptions = useMemo<SelectOption[]>(
    () => [
      { value: "all", label: "All sources" },
      ...demoFacet.sources.map((value) => ({ value, label: value })),
    ],
    [demoFacet],
  );

  const storageSources = latestQuery.data?.facets.sources ?? [];
  const sourceOptions: SelectOption[] = isDemo
    ? demoSourceOptions
    : [
        { value: "all", label: "All sources" },
        ...storageSources
          .filter((value) => value !== source)
          .map((value) => ({ value, label: value })),
        ...(source !== "all" && !storageSources.includes(source)
          ? [{ value: source, label: source }]
          : []),
      ];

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
      setSelectedId(null);
      setSelectedRow(null);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  const applyFilters = (patch: Partial<FilterState>) => {
    const next: FilterState = { search, level, source, ...patch };
    if (selectedRow && !rowMatchesFilters(selectedRow, next)) {
      setSelectedId(null);
      setSelectedRow(null);
    }
    setSearch(next.search);
    setLevel(next.level);
    setSource(next.source);
  };

  const clearFilters = () => {
    applyFilters({ search: "", level: "all", source: "all" });
    searchRef.current?.focus();
  };

  const handleSelectRow = (row: LogListItem) => {
    setSelectedId(row.eventId);
    setSelectedRow(row);
  };

  const handleCloseInspector = () => {
    setSelectedId(null);
    setSelectedRow(null);
  };

  const canPause = isStorage && live;
  const canAutoScroll = isStorage && live;

  let body: React.ReactNode;
  if (isDemo) {
    body = (
      <LogsBody
        key={`demo|${level}|${source}|${trimmedSearch}`}
        session={session}
        isDemo
        isStorage={false}
        live={false}
        liveDevice={null}
        paused={false}
        onPausedChange={onPausedChange}
        storageHealth={null}
        statusDropped={0}
        lostLiveLogs={0}
        liveRevision={0}
        initialPage={null}
        demoRows={demoRows}
        demoFacets={demoFacet}
        demoFilteredCount={demoFiltered.length}
        level={level}
        source={source}
        trimmedSearch={trimmedSearch}
        onLevelChange={(value) => applyFilters({ level: value })}
        onClearFilters={clearFilters}
        wrap={wrap}
        timestampMode={timestampMode}
        autoScroll={autoScroll}
        selectedId={selectedId}
        onSelectRow={handleSelectRow}
        onCloseInspector={handleCloseInspector}
      />
    );
  } else if (latestQuery.isPending) {
    body = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading logs from local storage…
      </div>
    );
  } else if (latestQuery.isError) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title="Logs could not be loaded"
        description={describeError(latestQuery.error, "Local log storage could not be read.")}
        action={
          <Button variant="secondary" size="sm" onClick={() => void latestQuery.refetch()}>
            Retry
          </Button>
        }
      />
    );
  } else if (latestQuery.data) {
    body = (
      <LogsBody
        key={`storage|${filterKey}|${latestQuery.dataUpdatedAt}`}
        session={session}
        isDemo={false}
        isStorage
        live={live}
        liveDevice={liveDevice}
        paused={paused}
        onPausedChange={onPausedChange}
        storageHealth={storageHealth}
        statusDropped={statusDropped}
        lostLiveLogs={lostLiveLogs}
        liveRevision={liveRevision}
        initialPage={latestQuery.data}
        demoRows={[]}
        demoFacets={{
          total: 0,
          byLevel: { ...EMPTY_BY_LEVEL },
          sources: [],
          droppedReported: 0,
        }}
        demoFilteredCount={0}
        level={level}
        source={source}
        trimmedSearch={trimmedSearch}
        onLevelChange={(value) => applyFilters({ level: value })}
        onClearFilters={clearFilters}
        wrap={wrap}
        timestampMode={timestampMode}
        autoScroll={autoScroll}
        selectedId={selectedId}
        onSelectRow={handleSelectRow}
        onCloseInspector={handleCloseInspector}
      />
    );
  } else {
    body = null;
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-[42px] shrink-0 items-center gap-2 border-b border-border bg-surface px-4">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
          />
          <Input
            ref={searchRef}
            value={search}
            onChange={(event) => applyFilters({ search: event.target.value })}
            placeholder="Search logs…"
            aria-label={isDemo ? "Search demo logs" : "Search logs"}
            className="h-[30px] pl-7 pr-12 text-[13px]"
          />
          <Kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 sm:inline-flex">
            {modShortcut("F")}
          </Kbd>
        </div>

        <Select
          ariaLabel="Filter by source"
          value={source}
          onValueChange={(value) => applyFilters({ source: value })}
          options={sourceOptions}
          className="h-[30px] w-[148px] border-border bg-surface-elevated px-2 text-[12px]"
        />

        <Button
          variant="secondary"
          size="sm"
          disabled={!canPause}
          aria-label={paused ? "Resume live view" : "Pause live view"}
          title={
            canPause
              ? paused
                ? "Resume appending live logs to this view"
                : "Pause the live view; capture continues in local storage"
              : "Pause applies to a connected live session."
          }
          onClick={() => onPausedChange(!paused)}
          className="h-[30px] gap-1.5 px-2.5"
        >
          {paused ? (
            <Play aria-hidden="true" className="size-3.5" />
          ) : (
            <Pause aria-hidden="true" className="size-3.5" />
          )}
          {paused ? "Resume" : "Pause"}
        </Button>

        <span
          title={
            canAutoScroll
              ? "Follow new logs automatically"
              : "Auto-scroll follows a connected live session."
          }
          className={cn(
            "hidden shrink-0 items-center gap-1.5 md:flex",
            !canAutoScroll && "opacity-55",
          )}
        >
          <span className="text-[12px] leading-4 text-muted">Auto-scroll</span>
          <Switch
            checked={autoScroll}
            onCheckedChange={setAutoScroll}
            disabled={!canAutoScroll}
            aria-label="Auto-scroll"
          />
        </span>

        <button
          type="button"
          aria-label="Word wrap"
          aria-pressed={wrap}
          title={wrap ? "Disable word wrap" : "Enable word wrap"}
          onClick={() => setWrap((value) => !value)}
          className={cn(
            "inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-150",
            wrap
              ? "border-primary/40 bg-surface-selected text-primary"
              : "border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground",
          )}
        >
          <WrapText aria-hidden="true" className="size-[15px]" />
        </button>

        <Select
          ariaLabel="Timestamp display"
          value={timestampMode}
          onValueChange={(value) => setTimestampMode(value as TimestampDisplayMode)}
          options={TIMESTAMP_OPTIONS}
          leadingIcon={<Clock aria-hidden="true" className="size-3.5" />}
          className="hidden h-[30px] w-[158px] border-border bg-surface-elevated px-2 text-[12px] xl:flex"
        />
      </div>

      {body}
    </div>
  );
}

interface LogsBodyProps {
  session: LogSessionSummary | null;
  isDemo: boolean;
  isStorage: boolean;
  live: boolean;
  liveDevice: LiveDevice | null;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
  storageHealth: StorageHealth | null;
  statusDropped: number;
  lostLiveLogs: number;
  liveRevision: number;
  initialPage: LogPage | null;
  demoRows: LogListItem[];
  demoFacets: LogFacets;
  demoFilteredCount: number;
  level: LogLevelFilter;
  source: string;
  trimmedSearch: string;
  onLevelChange: (level: LogLevelFilter) => void;
  onClearFilters: () => void;
  wrap: boolean;
  timestampMode: TimestampDisplayMode;
  autoScroll: boolean;
  selectedId: string | null;
  onSelectRow: (row: LogListItem) => void;
  onCloseInspector: () => void;
}

function LogsBody({
  session,
  isDemo,
  isStorage,
  live,
  liveDevice,
  paused,
  onPausedChange,
  storageHealth,
  statusDropped,
  lostLiveLogs,
  liveRevision,
  initialPage,
  demoRows,
  demoFacets: fixedDemoFacets,
  demoFilteredCount,
  level,
  source,
  trimmedSearch,
  onLevelChange,
  onClearFilters,
  wrap,
  timestampMode,
  autoScroll,
  selectedId,
  onSelectRow,
  onCloseInspector,
}: LogsBodyProps) {
  const tableRef = useRef<LogsTableHandle>(null);
  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);

  const initialRows = useMemo(
    () => (initialPage ? initialPage.rows.map(rowToListItem) : []),
    [initialPage],
  );
  const [rows, setRows] = useState<LogListItem[]>(initialRows);
  const [facets, setFacets] = useState<LogFacets | null>(initialPage?.facets ?? null);
  const [matchedCount, setMatchedCount] = useState(initialPage?.matchedCount ?? 0);
  const [hasOlder, setHasOlder] = useState(initialPage?.hasOlder ?? false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [unseenCount, setUnseenCount] = useState(0);

  const rowsRef = useRef<LogListItem[]>(initialRows);
  const aliveRef = useRef(true);
  const liveRef = useRef(live);
  const pausedRef = useRef(paused);
  const autoScrollRef = useRef(autoScroll);
  const lastLiveRevisionRef = useRef(liveRevision);
  const previousPausedRef = useRef(paused);
  const syncingRef = useRef(false);
  const pendingSyncRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  const loadingOlderRef = useRef(false);
  const queueSyncRef = useRef<() => void>(() => undefined);
  const runNewerSyncRef = useRef<() => Promise<void>>(async () => undefined);

  const sessionId = session?.sessionId ?? "none";
  const levelParam = level === "all" ? null : level;
  const sourceParam = source === "all" ? null : source;
  const searchParam = trimmedSearch.length > 0 ? trimmedSearch : null;

  const detailQuery = useQuery({
    queryKey: ["log-detail", sessionId, selectedId],
    queryFn: () => fetchLogDetail(sessionId, selectedId ?? ""),
    enabled: isStorage && Boolean(selectedId),
    staleTime: 30_000,
    gcTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    liveRef.current = live;
    pausedRef.current = paused;
    autoScrollRef.current = autoScroll;
  }, [live, paused, autoScroll]);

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

  const buildQuery = (direction: LogPageDirection, cursorId: number | null, limit: number) => ({
    sessionId,
    direction,
    cursorId,
    limit,
    level: levelParam,
    source: sourceParam,
    search: searchParam,
  });

  const queueSync = () => {
    if (!isStorage || !liveRef.current || pausedRef.current) {
      return;
    }
    if (syncTimerRef.current !== null) {
      return;
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void runNewerSyncRef.current();
    }, 120);
  };

  const runNewerSync = async () => {
    if (!isStorage || !liveRef.current || pausedRef.current || !session) {
      return;
    }
    if (syncingRef.current) {
      pendingSyncRef.current = true;
      return;
    }
    syncingRef.current = true;
    let added = 0;
    try {
      let cursor = rowsRef.current.length
        ? (rowsRef.current[rowsRef.current.length - 1]?.rowId ?? null)
        : null;
      for (let page = 0; page < 10; page += 1) {
        if (!aliveRef.current || !liveRef.current || pausedRef.current) {
          break;
        }
        const res =
          cursor === null
            ? await fetchLogPage(buildQuery("latest", null, LOG_PAGE_SIZE))
            : await fetchLogPage(buildQuery("newer", cursor, LOG_NEWER_PAGE_SIZE));
        if (!aliveRef.current) {
          return;
        }
        setFacets(res.facets);
        setMatchedCount(res.matchedCount);
        if (cursor === null) {
          const items = res.rows.map(rowToListItem);
          rowsRef.current = items;
          setRows(items);
          setHasOlder(res.hasOlder);
          added += items.length;
          break;
        }
        if (res.rows.length === 0) {
          break;
        }
        const items = res.rows.map(rowToListItem);
        const existing = new Set(rowsRef.current.map((row) => row.eventId));
        const fresh = items.filter((item) => !existing.has(item.eventId));
        if (fresh.length > 0) {
          const next = [...rowsRef.current, ...fresh];
          if (next.length > MAX_LOADED_LOGS) {
            next.splice(0, next.length - MAX_LOADED_LOGS);
          }
          rowsRef.current = next;
          setRows(next);
          added += fresh.length;
        }
        cursor = res.rows[res.rows.length - 1]?.id ?? null;
        if (res.rows.length < LOG_NEWER_PAGE_SIZE) {
          break;
        }
      }
      if (added > 0 && !autoScrollRef.current) {
        setUnseenCount((count) => count + added);
      }
    } catch (error) {
      if (aliveRef.current) {
        pushToast({
          title: "Live logs could not be refreshed",
          description: describeError(error, "New logs could not be loaded from local storage."),
          variant: "error",
        });
      }
    } finally {
      syncingRef.current = false;
      if (pendingSyncRef.current && aliveRef.current && liveRef.current && !pausedRef.current) {
        pendingSyncRef.current = false;
        queueSyncRef.current();
      }
    }
  };

  useEffect(() => {
    queueSyncRef.current = queueSync;
    runNewerSyncRef.current = runNewerSync;
  });

  // Coalesced live catch-up: the live channel is a trigger; rows come from SQLite.
  useEffect(() => {
    if (liveRevision === lastLiveRevisionRef.current) {
      return;
    }
    lastLiveRevisionRef.current = liveRevision;
    if (!isStorage || !live || paused) {
      return;
    }
    queueSyncRef.current();
  }, [liveRevision, isStorage, live, paused]);

  // Resuming after a pause catches up from local storage.
  useEffect(() => {
    const wasPaused = previousPausedRef.current;
    previousPausedRef.current = paused;
    if (!wasPaused || paused || !isStorage || !live) {
      return;
    }
    queueSyncRef.current();
  }, [paused, isStorage, live]);

  useEffect(() => {
    if (!isStorage || !live || paused) {
      return;
    }
    const interval = window.setInterval(() => {
      queueSyncRef.current();
    }, 2500);
    return () => window.clearInterval(interval);
  }, [isStorage, live, paused]);

  const loadOlder = async () => {
    if (!isStorage || !session || loadingOlderRef.current) {
      return;
    }
    if (rowsRef.current.length >= MAX_LOADED_LOGS) {
      return;
    }
    const oldestId = rowsRef.current[0]?.rowId ?? null;
    if (oldestId === null) {
      return;
    }
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const res = await fetchLogPage(buildQuery("older", oldestId, LOG_PAGE_SIZE));
      if (!aliveRef.current) {
        return;
      }
      setFacets(res.facets);
      setMatchedCount(res.matchedCount);
      const items = res.rows.map(rowToListItem);
      const existing = new Set(rowsRef.current.map((row) => row.eventId));
      let fresh = items.filter((item) => !existing.has(item.eventId));
      const room = MAX_LOADED_LOGS - rowsRef.current.length;
      if (fresh.length > room) {
        fresh = fresh.slice(fresh.length - Math.max(0, room));
      }
      if (fresh.length > 0) {
        tableRef.current?.beginPrepend();
        const next = [...fresh, ...rowsRef.current];
        rowsRef.current = next;
        setRows(next);
      }
      setHasOlder(res.hasOlder && items.length > 0 && rowsRef.current.length < MAX_LOADED_LOGS);
    } catch (error) {
      if (aliveRef.current) {
        pushToast({
          title: "Older logs could not be loaded",
          description: describeError(error, "Older logs could not be read from local storage."),
          variant: "error",
        });
      }
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  };

  const handleJumpToLatest = () => {
    tableRef.current?.scrollToBottom();
    setUnseenCount(0);
  };

  const listItems = isDemo ? demoRows : rows;
  const groups = useMemo(() => groupAdjacentLogs(listItems), [listItems]);
  const currentFacets = isDemo ? fixedDemoFacets : facets;
  const levelCounts = currentFacets?.byLevel ?? EMPTY_BY_LEVEL;
  const totalCount = currentFacets?.total ?? 0;
  const shownCount = isDemo ? demoFilteredCount : matchedCount;
  const filtersActive = level !== "all" || source !== "all" || trimmedSearch.length > 0;
  const cacheLimitReached = isStorage && rows.length >= MAX_LOADED_LOGS && hasOlder;

  const selectedDemoEntry = isDemo
    ? (DEMO_LOGS.find((entry) => entry.id === selectedId) ?? null)
    : null;
  const selectedDetail: LogDetailRecord | null = isDemo
    ? selectedDemoEntry
      ? demoEntryToDetail(selectedDemoEntry)
      : null
    : (detailQuery.data ?? null);
  const detailLoading = isStorage && Boolean(selectedId) && detailQuery.isPending;
  const detailError =
    isStorage && selectedId
      ? detailQuery.isError
        ? describeError(detailQuery.error, "The log detail could not be loaded.")
        : !detailQuery.isPending && detailQuery.data === null
          ? "This log entry is no longer stored in this session."
          : null
      : null;

  const statusText = isDemo
    ? "Fixture preview · no live capture"
    : live
      ? paused
        ? "Paused · capture continues locally"
        : `Live · ${liveDevice ? effectiveDeviceName(liveDevice) : sessionDeviceLabel(session)} · persisted locally`
      : "Historical session · read-only";

  const sessionStartMs =
    session?.startedAtMs ?? (DEMO_LOGS[0] ? Date.parse(DEMO_LOGS[0].timestamp) : 0);

  const emptyState = (() => {
    if (filtersActive) {
      return (
        <EmptyState
          icon={SearchX}
          title={
            trimmedSearch.length > 0
              ? `No logs match “${trimmedSearch}”`
              : "No logs match these filters"
          }
          description={
            isDemo
              ? "Adjust the search text, level or source filter. Only the bundled fictional fixture rows are searched."
              : "Search covers messages, sources and structured data in this session."
          }
          action={
            <Button variant="secondary" size="sm" onClick={onClearFilters}>
              Clear filters
            </Button>
          }
        />
      );
    }
    if (isDemo) {
      return (
        <EmptyState
          icon={Terminal}
          title="No demo logs available"
          description="The fictional fixture has no rows for this view."
        />
      );
    }
    if (totalCount === 0 && live) {
      return (
        <EmptyState
          icon={Terminal}
          title="No events captured yet"
          description={`${liveDevice ? effectiveDeviceName(liveDevice) : sessionDeviceLabel(session) === "Device not reported" ? "The device" : sessionDeviceLabel(session)} is connected. Logs from the ReactoCrown SDK appear here as soon as the app emits them.`}
        />
      );
    }
    return (
      <EmptyState
        icon={Terminal}
        title="No logs stored for this session"
        description="This session is empty. Logs may have been cleared or the app disconnected before emitting any logs. Other sessions are not affected."
      />
    );
  })();

  return (
    <>
      <div
        role="group"
        aria-label="Filter by log level"
        className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-background px-4"
      >
        {LEVEL_FILTERS.map((filter) => {
          const active = level === filter.value;
          const count = filter.value === "all" ? totalCount : levelCounts[filter.value as LogLevel];
          return (
            <button
              key={filter.value}
              type="button"
              aria-pressed={active}
              onClick={() => onLevelChange(filter.value)}
              className={cn(
                "inline-flex h-[26px] shrink-0 items-center gap-1.5 rounded-[3px] border px-2 text-[12px] font-medium leading-4 transition-colors duration-150",
                active
                  ? "filter-pill-active"
                  : "border-border bg-surface text-secondary hover:bg-surface-hover hover:text-foreground",
              )}
            >
              {filter.value !== "all" ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-[5px] rounded-full",
                    LEVEL_DOT_CLASS[filter.value as LogLevel],
                  )}
                />
              ) : null}
              <span>{filter.label}</span>
              <span className="font-mono text-[10px] font-normal leading-[14px] text-muted">
                {count}
              </span>
            </button>
          );
        })}
        <div className="min-w-2 flex-1" />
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
            Live view paused. Capture continues in local storage; resume to append new logs.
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
          lostLiveUpdates={lostLiveLogs}
        />
      ) : null}

      <div
        className={cn(
          "flex min-h-0 flex-1",
          inspectorPosition === "right" ? "flex-row" : "flex-col",
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          {groups.length > 0 ? (
            <LogsTable
              ref={tableRef}
              groups={groups}
              selectedEventId={selectedId}
              onSelect={onSelectRow}
              timestampMode={timestampMode}
              sessionStartMs={sessionStartMs}
              wrap={wrap}
              autoScroll={autoScroll}
              hasOlder={isStorage && hasOlder}
              loadingOlder={loadingOlder}
              onLoadOlder={() => void loadOlder()}
              unseenCount={unseenCount}
              onJumpToLatest={handleJumpToLatest}
              cacheLimitReached={cacheLimitReached}
            />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">{emptyState}</div>
          )}

          <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-t border-border bg-background px-3 font-mono text-[10px] leading-[14px] text-muted">
            <span className="truncate">
              {totalCount} {isDemo ? "fixture" : "stored"} log{totalCount === 1 ? "" : "s"} ·{" "}
              {levelCounts.error} error{levelCounts.error === 1 ? "" : "s"} · {levelCounts.warning}{" "}
              warning{levelCounts.warning === 1 ? "" : "s"}
              {shownCount !== totalCount ? ` · ${shownCount} shown` : ""}
              {isStorage && rows.length >= MAX_LOADED_LOGS
                ? ` · window capped at ${MAX_LOADED_LOGS} rows`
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
        </div>

        {selectedId ? (
          <ResizableInspector
            testId="logs-inspector"
            title="Log detail"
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
            onClose={onCloseInspector}
            footer={<LogDetailFooter detail={selectedDetail} loading={detailLoading} />}
          >
            <LogDetail
              detail={selectedDetail}
              loading={detailLoading}
              error={detailError}
              onRetry={() => void detailQuery.refetch()}
              session={session}
              isDemo={isDemo}
            />
          </ResizableInspector>
        ) : null}
      </div>
    </>
  );
}
