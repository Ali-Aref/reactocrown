import { Clock, Pause, Search, SearchX, WrapText } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { EmptyState } from "@/components/EmptyState";
import { Kbd } from "@/components/ui/kbd";
import { PageHeader } from "@/components/PageHeader";
import { ResizableInspector } from "@/components/ResizableInspector";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { LivePreviewPanel } from "@/features/connection/LivePreviewPanel";
import { useConnectionStore } from "@/features/connection/connection-store";
import { DemoHeaderActions } from "@/features/demo/DemoHeaderActions";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { DEMO_LOGS, DEMO_SESSION } from "@/features/demo/demo-data";
import {
  countDemoLogsByLevel,
  filterDemoLogs,
  getDemoLogSources,
  type LogLevelFilter,
} from "@/features/demo/demo-filters";
import { LogDetail, LogDetailFooter } from "@/features/logs/LogDetail";
import { LogsTable } from "@/features/logs/LogsTable";
import { FOCUS_SEARCH_EVENT } from "@/lib/events";
import { formatClockTime } from "@/lib/format";
import { modShortcut } from "@/lib/platform";
import { LOG_LEVELS, LOG_LEVEL_LABELS, type LogLevel } from "@/lib/technical";
import { cn } from "@/lib/utils";

const LEVEL_COUNTS = countDemoLogsByLevel(DEMO_LOGS);
const SOURCE_OPTIONS: SelectOption[] = [
  { value: "all", label: "All sources" },
  ...getDemoLogSources(DEMO_LOGS).map((source) => ({ value: source, label: source })),
];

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

const DEFAULT_SELECTED_LOG_ID = "demo-log-008";

export function LogsPage() {
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const [source, setSource] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(DEFAULT_SELECTED_LOG_ID);

  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const liveDevice =
    useConnectionStore((state) =>
      state.status?.devices.find((device) => device.status === "connected"),
    ) ?? null;

  const filtered = useMemo(
    () => filterDemoLogs(DEMO_LOGS, { search, level, source }),
    [search, level, source],
  );
  const selected = useMemo(
    () => DEMO_LOGS.find((entry) => entry.id === selectedId) ?? null,
    [selectedId],
  );

  const latestTimestamp = DEMO_LOGS[DEMO_LOGS.length - 1]?.timestamp ?? "";
  const timestampLabel = formatClockTime(selected?.timestamp ?? latestTimestamp);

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
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  const updateFilters = (
    patch: Partial<{ search: string; level: LogLevelFilter; source: string }>,
  ) => {
    const next = { search, level, source, ...patch };
    setSearch(next.search);
    setLevel(next.level);
    setSource(next.source);
    if (selectedId && !filterDemoLogs(DEMO_LOGS, next).some((entry) => entry.id === selectedId)) {
      setSelectedId(null);
    }
  };

  const clearFilters = () => {
    updateFilters({ search: "", level: "all", source: "all" });
    searchRef.current?.focus();
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Logs"
        badge={<DemoFixtureBadge />}
        subtitleMono
        description={`Runtime console · ${DEMO_SESSION.application} · ${DEMO_SESSION.device}`}
        actions={<DemoHeaderActions exportReason="Log export arrives in Sprint 03." />}
      />

      <div className="flex h-[42px] shrink-0 items-center gap-2 border-b border-border bg-surface px-4">
        <div className="relative min-w-0 flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
          />
          <Input
            ref={searchRef}
            value={search}
            onChange={(event) => updateFilters({ search: event.target.value })}
            placeholder="Search logs…"
            aria-label="Search demo logs"
            className="h-[30px] pl-7 pr-12 text-[13px]"
          />
          <Kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 sm:inline-flex">
            {modShortcut("F")}
          </Kbd>
        </div>

        <Select
          ariaLabel="Filter by source"
          value={source}
          onValueChange={(value) => updateFilters({ source: value })}
          options={SOURCE_OPTIONS}
          className="h-[30px] w-[148px] border-border bg-surface-elevated px-2 text-[12px]"
        />

        <span
          title="Live pause arrives with capture in Sprint 03."
          className="inline-flex shrink-0"
        >
          <Button
            variant="secondary"
            size="sm"
            disabled
            aria-label="Pause live view (arrives in Sprint 03)"
            className="h-[30px] gap-1.5 px-2.5"
          >
            <Pause aria-hidden="true" className="size-3.5" />
            Pause
          </Button>
        </span>

        <span
          title="Auto-scroll arrives in Sprint 03."
          className="hidden shrink-0 items-center gap-1.5 opacity-55 md:flex"
        >
          <span className="text-[12px] leading-4 text-muted">Auto-scroll</span>
          <Switch
            checked
            onCheckedChange={() => undefined}
            disabled
            aria-label="Auto-scroll (arrives in Sprint 03)"
          />
        </span>

        <span title="Word wrap arrives in Sprint 03." className="inline-flex shrink-0">
          <button
            type="button"
            disabled
            aria-label="Word wrap (arrives in Sprint 03)"
            title="Word wrap (arrives in Sprint 03)"
            className="inline-flex size-[30px] items-center justify-center rounded-[4px] border border-border bg-surface text-muted opacity-50 disabled:cursor-not-allowed"
          >
            <WrapText aria-hidden="true" className="size-[15px]" />
          </button>
        </span>

        <span
          title="Timestamp display options arrive in Sprint 03."
          className="hidden h-[30px] w-[158px] shrink-0 items-center gap-1.5 rounded-[4px] border border-border bg-surface-elevated px-2 opacity-70 xl:flex"
        >
          <Clock aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate font-mono text-[12px] leading-4 text-foreground">
            {timestampLabel}
          </span>
        </span>
      </div>

      <div
        role="group"
        aria-label="Filter by log level"
        className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-background px-4"
      >
        {LEVEL_FILTERS.map((filter) => {
          const active = level === filter.value;
          const count = filter.value === "all" ? DEMO_LOGS.length : LEVEL_COUNTS[filter.value];
          return (
            <button
              key={filter.value}
              type="button"
              aria-pressed={active}
              onClick={() => updateFilters({ level: filter.value })}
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
                  className={cn("size-[5px] rounded-full", LEVEL_DOT_CLASS[filter.value])}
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
            className={cn("size-[5px] rounded-full", liveDevice ? "bg-primary" : "bg-warning")}
          />
          <span>
            {liveDevice
              ? `Live preview active · ${liveDevice.name} · demo fixture separate`
              : "Fixture preview · no live capture"}
          </span>
        </div>
      </div>

      <LivePreviewPanel />

      <div
        className={cn(
          "flex min-h-0 flex-1",
          inspectorPosition === "right" ? "flex-row" : "flex-col",
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          {filtered.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No demo logs match these filters"
              description="Adjust the search text, level or source filter. Only the bundled fictional fixture rows are searched."
              action={
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <LogsTable entries={filtered} selectedId={selectedId} onSelect={setSelectedId} />
          )}
          <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-t border-border bg-background px-3 font-mono text-[10px] leading-[14px] text-muted">
            <span className="truncate">
              {DEMO_LOGS.length} fixture logs · {LEVEL_COUNTS.error} errors · {LEVEL_COUNTS.warning}{" "}
              warnings
              {filtered.length !== DEMO_LOGS.length ? ` · ${filtered.length} shown` : ""}
            </span>
            <span className="shrink-0">In-memory fixture</span>
          </div>
        </div>

        {selected ? (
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
            onClose={() => setSelectedId(null)}
            footer={<LogDetailFooter entry={selected} />}
          >
            <LogDetail entry={selected} />
          </ResizableInspector>
        ) : null}
      </div>
    </div>
  );
}
