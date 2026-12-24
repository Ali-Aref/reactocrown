import { Pause, Search, SearchX, Table2, Trash2 } from "lucide-react";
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
import { DemoHeaderActions } from "@/features/demo/DemoHeaderActions";
import { DEMO_REQUESTS, DEMO_SESSION, type DemoRequest } from "@/features/demo/demo-data";
import {
  filterDemoRequests,
  getDemoNetworkSummary,
  type RequestMethodFilter,
  type RequestStatusFilter,
  type RequestTypeFilter,
} from "@/features/demo/demo-filters";
import { NetworkSummary } from "@/features/network/NetworkSummary";
import { NetworkTable } from "@/features/network/NetworkTable";
import { RequestDetail, RequestDetailFooter } from "@/features/network/RequestDetail";
import { FOCUS_SEARCH_EVENT } from "@/lib/events";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { modShortcut } from "@/lib/platform";
import { HTTP_METHODS } from "@/lib/technical";
import { cn } from "@/lib/utils";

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
];

const DEFAULT_SELECTED_REQUEST_ID = "demo-req-006";
const SUMMARY = getDemoNetworkSummary(DEMO_REQUESTS);

function isRequestMethodFilter(value: string): value is RequestMethodFilter {
  return value === "all" || (HTTP_METHODS as readonly string[]).includes(value);
}

function isRequestStatusFilter(value: string): value is RequestStatusFilter {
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

function isRequestTypeFilter(value: string): value is RequestTypeFilter {
  return value === "all" || value === "fetch" || value === "xhr";
}

export function NetworkPage() {
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState<RequestMethodFilter>("all");
  const [statusGroup, setStatusGroup] = useState<RequestStatusFilter>("all");
  const [type, setType] = useState<RequestTypeFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(DEFAULT_SELECTED_REQUEST_ID);

  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);

  const filtered = useMemo(
    () => filterDemoRequests(DEMO_REQUESTS, { search, method, statusGroup, type }),
    [search, method, statusGroup, type],
  );
  const selected = useMemo<DemoRequest | null>(
    () => DEMO_REQUESTS.find((request) => request.id === selectedId) ?? null,
    [selectedId],
  );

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
    patch: Partial<{
      search: string;
      method: RequestMethodFilter;
      statusGroup: RequestStatusFilter;
      type: RequestTypeFilter;
    }>,
  ) => {
    const next = { search, method, statusGroup, type, ...patch };
    setSearch(next.search);
    setMethod(next.method);
    setStatusGroup(next.statusGroup);
    setType(next.type);
    if (
      selectedId &&
      !filterDemoRequests(DEMO_REQUESTS, next).some((request) => request.id === selectedId)
    ) {
      setSelectedId(null);
    }
  };

  const clearFilters = () => {
    updateFilters({ search: "", method: "all", statusGroup: "all", type: "all" });
    searchRef.current?.focus();
  };

  const hasActiveFilters =
    search.trim() !== "" || method !== "all" || statusGroup !== "all" || type !== "all";

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Network Requests"
        badge={<DemoFixtureBadge />}
        subtitleMono
        description={`HTTP inspector · ${DEMO_SESSION.application} · ${DEMO_SESSION.device}`}
        actions={<DemoHeaderActions exportReason="Request export arrives in Sprint 04." />}
      />

      <NetworkSummary summary={SUMMARY} />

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
            placeholder="Filter by URL or endpoint…"
            aria-label="Filter demo requests"
            className="h-[30px] pl-7 pr-12 text-[13px]"
          />
          <Kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 sm:inline-flex">
            {modShortcut("F")}
          </Kbd>
        </div>

        <Select
          ariaLabel="Filter by method"
          value={method}
          onValueChange={(value) => {
            if (isRequestMethodFilter(value)) {
              updateFilters({ method: value });
            }
          }}
          options={METHOD_OPTIONS}
          className="h-[30px] w-[116px] border-border bg-surface-elevated px-2 text-[12px]"
        />
        <Select
          ariaLabel="Filter by status"
          value={statusGroup}
          onValueChange={(value) => {
            if (isRequestStatusFilter(value)) {
              updateFilters({ statusGroup: value });
            }
          }}
          options={STATUS_OPTIONS}
          className="h-[30px] w-[136px] border-border bg-surface-elevated px-2 text-[12px]"
        />
        <Select
          ariaLabel="Filter by request type"
          value={type}
          onValueChange={(value) => {
            if (isRequestTypeFilter(value)) {
              updateFilters({ type: value });
            }
          }}
          options={TYPE_OPTIONS}
          className="hidden h-[30px] w-[104px] border-border bg-surface-elevated px-2 text-[12px] xl:inline-flex"
        />

        <span
          title="Live pause arrives with capture in Sprint 04."
          className="inline-flex shrink-0"
        >
          <Button
            variant="secondary"
            size="sm"
            disabled
            aria-label="Pause live view (arrives in Sprint 04)"
            className="h-[30px] gap-1.5 px-2.5"
          >
            <Pause aria-hidden="true" className="size-3.5" />
            Pause
          </Button>
        </span>

        <span
          title="Clear requests arrives with stored sessions in Sprint 04."
          className="inline-flex shrink-0"
        >
          <button
            type="button"
            disabled
            aria-label="Clear requests (arrives in Sprint 04)"
            title="Clear requests (arrives in Sprint 04)"
            className="inline-flex size-[30px] items-center justify-center rounded-[4px] text-muted opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 aria-hidden="true" className="size-[15px]" />
          </button>
        </span>

        <span
          title="Preserving captured requests arrives with persistence in Sprint 04."
          className="hidden shrink-0 items-center gap-1.5 opacity-55 lg:flex"
        >
          <span className="text-[12px] leading-4 text-muted">Preserve</span>
          <Switch
            checked
            onCheckedChange={() => undefined}
            disabled
            aria-label="Preserve captured requests (arrives in Sprint 04)"
          />
        </span>

        <span title="Column visibility arrives in Sprint 04." className="inline-flex shrink-0">
          <button
            type="button"
            disabled
            aria-label="Column visibility (arrives in Sprint 04)"
            title="Column visibility (arrives in Sprint 04)"
            className="inline-flex size-[30px] items-center justify-center rounded-[4px] text-muted opacity-50 disabled:cursor-not-allowed"
          >
            <Table2 aria-hidden="true" className="size-[15px]" />
          </button>
        </span>
      </div>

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
              title="No demo requests match these filters"
              description="Adjust the URL search, method, status or type filter. Only the bundled fictional fixture rows are searched."
              action={
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <NetworkTable requests={filtered} selectedId={selectedId} onSelect={setSelectedId} />
          )}
          <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-t border-border bg-background px-3 font-mono text-[10px] leading-[14px] text-muted">
            <span className="truncate">
              Showing {filtered.length} of {DEMO_REQUESTS.length} fixture requests ·{" "}
              {SUMMARY.failed} failed · {SUMMARY.pending} pending
              {hasActiveFilters ? " · filtered" : ""}
            </span>
            <span className="shrink-0">In-memory fixture</span>
          </div>
        </div>

        {selected ? (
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
            onClose={() => setSelectedId(null)}
            footer={<RequestDetailFooter request={selected} />}
            contentScrollable={false}
          >
            <RequestDetail request={selected} />
          </ResizableInspector>
        ) : null}
      </div>
    </div>
  );
}
