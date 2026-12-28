import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  Download,
  ExternalLink,
  History,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { usePreferencesStore } from "@/app/preferences-store";
import { useRouteStore } from "@/app/router";
import { pushToast } from "@/app/toast-store";
import { purgeSessionQueries } from "@/app/query-client";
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
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useConnectionStore } from "@/features/connection/connection-store";
import { useNow } from "@/features/connection/use-now";
import { DEMO_SESSIONS } from "@/features/demo/demo-sessions";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import { sessionDeviceLabel } from "@/features/devices/device-context";
import { useLogsSelectionStore } from "@/features/logs/logs-selection-store";
import { openSessionInWorkspace } from "@/features/sessions/session-navigation";
import {
  deleteSession,
  exportSessionArchive,
  fetchSessionLibrary,
  fetchSessionStorageUsage,
  importSessionArchive,
  renameSession,
} from "@/features/sessions/session-ipc";
import {
  formatSessionDuration,
  formatSessionNumber,
  formatSessionTimestamp,
  sessionDisplayName,
  sessionLifecycleStatus,
  sessionSecondaryName,
  sessionStatusMeta,
} from "@/features/sessions/session-format";
import type {
  SessionLibraryEntry,
  SessionLibraryPage,
  SessionLifecycleStatus,
} from "@/features/sessions/session-types";
import { formatBytes } from "@/lib/format";
import { describeError } from "@/lib/preferences";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const STATUS_OPTIONS: readonly SelectOption[] = [
  { value: "all", label: "All statuses" },
  { value: "live", label: "Live" },
  { value: "completed", label: "Historical" },
  { value: "interrupted", label: "Interrupted" },
  { value: "imported", label: "Imported" },
];

function SummaryCell({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="flex min-w-0 flex-col bg-surface px-4 py-2">
      <span className="font-mono text-[10px] uppercase leading-4 tracking-[0.06em] text-muted">
        {label}
      </span>
      <span className="mt-0.5 font-mono text-[14px] font-medium leading-5 text-foreground">
        {value}
      </span>
      <span className="truncate font-mono text-[10px] leading-4 text-muted">{hint}</span>
    </div>
  );
}

function sessionMatchesFilters(
  entry: SessionLibraryEntry,
  search: string,
  status: SessionLifecycleStatus | "all",
): boolean {
  if (status !== "all" && sessionLifecycleStatus(entry) !== status) {
    return false;
  }
  const term = search.trim().toLowerCase();
  if (!term) {
    return true;
  }
  const haystack = [
    entry.name ?? "",
    entry.appName ?? "",
    entry.deviceName ?? "",
    entry.deviceAlias ?? "",
    entry.platform ?? "",
    entry.sessionId,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(term);
}

export function SessionsPage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const navigate = useRouteStore((state) => state.navigate);
  const status = useConnectionStore((state) => state.status);
  const liveLogRevision = useConnectionStore((state) => state.liveLogRevision);
  const liveNetworkRevision = useConnectionStore((state) => state.liveNetworkRevision);
  const liveStateRevision = useConnectionStore((state) => state.liveStateRevision);
  const liveStorageRevision = useConnectionStore((state) => state.liveStorageRevision);
  const liveQueryRevision = useConnectionStore((state) => state.liveQueryRevision);
  const liveNavigationRevision = useConnectionStore((state) => state.liveNavigationRevision);
  const liveCommandRevision = useConnectionStore((state) => state.liveCommandRevision);
  const connectedDevices = status?.connectedDevices ?? 0;
  const liveSessionsKey = status?.devices
    .map((device) => `${device.sessionId}:${device.status}`)
    .join(",");
  const nowMs = useNow(1000);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<SessionLifecycleStatus | "all">("all");
  const [pageIndex, setPageIndex] = useState(0);

  const [renameTarget, setRenameTarget] = useState<SessionLibraryEntry | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<SessionLibraryEntry | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [exportingId, setExportingId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPageIndex(0);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const offset = pageIndex * PAGE_SIZE;

  const libraryQuery = useQuery({
    queryKey: ["session-library", debouncedSearch, statusFilter, offset],
    queryFn: () =>
      fetchSessionLibrary({
        search: debouncedSearch || null,
        status: statusFilter,
        offset,
        limit: PAGE_SIZE,
      }),
    enabled: isDesktop,
    placeholderData: keepPreviousData,
    staleTime: 2_000,
    gcTime: 30_000,
    retry: 1,
  });

  const usageQuery = useQuery({
    queryKey: ["session-storage-usage"],
    queryFn: fetchSessionStorageUsage,
    enabled: isDesktop,
    staleTime: 2_000,
    gcTime: 30_000,
    retry: 1,
  });

  const refetchLibrary = libraryQuery.refetch;
  const refetchUsage = usageQuery.refetch;
  const liveRevisionKey = [
    liveLogRevision,
    liveNetworkRevision,
    liveStateRevision,
    liveStorageRevision,
    liveQueryRevision,
    liveNavigationRevision,
    liveCommandRevision,
    connectedDevices,
    liveSessionsKey,
  ].join("|");

  useEffect(() => {
    if (!isDesktop) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchLibrary();
      void refetchUsage();
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isDesktop, liveRevisionKey, refetchLibrary, refetchUsage]);

  const demoPage = useMemo<SessionLibraryPage>(() => {
    const filtered = DEMO_SESSIONS.filter((entry) =>
      sessionMatchesFilters(entry, debouncedSearch, statusFilter),
    );
    return {
      entries: filtered.slice(offset, offset + PAGE_SIZE),
      total: filtered.length,
      offset,
      limit: PAGE_SIZE,
      hasMore: offset + PAGE_SIZE < filtered.length,
    };
  }, [debouncedSearch, offset, statusFilter]);

  const page: SessionLibraryPage | undefined = isDesktop ? libraryQuery.data : demoPage;
  const total = page?.total ?? 0;
  const entries = page?.entries ?? [];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : Math.min(offset + 1, total);
  const rangeEnd = Math.min(offset + entries.length, total);

  const demoUsage = useMemo(() => {
    const logs = DEMO_SESSIONS.reduce((sum, item) => sum + item.logCount, 0);
    const requests = DEMO_SESSIONS.reduce((sum, item) => sum + item.networkCount, 0);
    const bytes = DEMO_SESSIONS.reduce((sum, item) => sum + item.diskBytes, 0);
    return { logs, requests, bytes };
  }, []);
  const usage = usageQuery.data;
  const isPreviewDemo = !isDesktop;

  const refreshAll = () => {
    void refetchLibrary();
    void refetchUsage();
  };

  const invalidateSessionMetadata = () => {
    void queryClient.invalidateQueries({ queryKey: ["session-library"] });
    void queryClient.invalidateQueries({ queryKey: ["session-storage-usage"] });
    void queryClient.invalidateQueries({
      predicate: (query) =>
        query.queryKey.some((part) => typeof part === "string" && part.endsWith("-sessions")),
    });
  };

  const handleOpen = (entry: SessionLibraryEntry) => {
    if (!isDesktop) {
      navigate("logs");
      return;
    }
    openSessionInWorkspace(entry, navigate);
  };

  const openRenameDialog = (entry: SessionLibraryEntry) => {
    setRenameTarget(entry);
    setRenameDraft(entry.name ?? "");
    setRenameError(null);
  };

  const handleRename = async () => {
    if (!renameTarget || renaming || !isDesktop) {
      return;
    }
    setRenaming(true);
    setRenameError(null);
    try {
      const trimmed = renameDraft.trim();
      await renameSession(renameTarget.sessionId, trimmed.length > 0 ? trimmed : null);
      setRenameTarget(null);
      invalidateSessionMetadata();
      pushToast({
        title: trimmed.length > 0 ? "Session renamed" : "Session name cleared",
        description:
          trimmed.length > 0
            ? `Renamed locally to “${trimmed}”. Captured data is unchanged.`
            : "Restored the generated session label.",
        variant: "info",
      });
    } catch (error) {
      setRenameError(describeError(error, "The session could not be renamed."));
    } finally {
      setRenaming(false);
    }
  };

  const openDeleteDialog = (entry: SessionLibraryEntry) => {
    setDeleteTarget(entry);
    setDeleteError(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting || !isDesktop) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    const targetId = deleteTarget.sessionId;
    try {
      const deleted = await deleteSession(targetId);
      setDeleteTarget(null);
      purgeSessionQueries(queryClient, targetId);
      if (useActiveDeviceStore.getState().selection?.sessionId === targetId) {
        useActiveDeviceStore.getState().clearActiveDevice();
      }
      if (useLogsSelectionStore.getState().context?.sessionId === targetId) {
        useLogsSelectionStore.getState().setContext(null);
      }
      const preferences = usePreferencesStore.getState();
      if (preferences.hydrated && preferences.preferences.rememberedSessionId === targetId) {
        preferences.update({ rememberedSessionId: null });
      }
      invalidateSessionMetadata();
      const remainingTotal = Math.max(0, total - 1);
      const lastPageIndex = Math.max(0, Math.ceil(remainingTotal / PAGE_SIZE) - 1);
      if (pageIndex > lastPageIndex) {
        setPageIndex(lastPageIndex);
      }
      pushToast({
        title: "Session deleted",
        description: `Removed ${deleted.deletedLogs} log${deleted.deletedLogs === 1 ? "" : "s"} and ${deleted.deletedRequests} request${deleted.deletedRequests === 1 ? "" : "s"} from local SQLite. Other sessions are unchanged. This is not a guarantee of forensic erasure.`,
        variant: "info",
      });
    } catch (error) {
      setDeleteError(describeError(error, "The session could not be deleted."));
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = async (entry: SessionLibraryEntry) => {
    if (!isDesktop || exportingId) {
      return;
    }
    setExportingId(entry.sessionId);
    try {
      const result = await exportSessionArchive(entry.sessionId);
      if (!result) {
        return;
      }
      pushToast({
        title: "Session archive exported",
        description: `${result.logCount} log${result.logCount === 1 ? "" : "s"} · ${result.networkCount} request${result.networkCount === 1 ? "" : "s"} · ${formatBytes(result.bytes)} written to ${result.path}${result.truncated ? " · export caps reached" : ""}`,
        variant: "info",
      });
    } catch (error) {
      pushToast({
        title: "Export failed",
        description: describeError(error, "The session archive could not be written."),
        variant: "error",
      });
    } finally {
      setExportingId(null);
    }
  };

  const handleImport = async () => {
    if (!isDesktop || importing) {
      return;
    }
    setImporting(true);
    try {
      const result = await importSessionArchive();
      if (!result) {
        return;
      }
      invalidateSessionMetadata();
      pushToast({
        title: "Session archive imported",
        description: `${result.logCount} log${result.logCount === 1 ? "" : "s"} and ${result.networkCount} request${result.networkCount === 1 ? "" : "s"} imported as a read-only historical session${
          result.duplicate
            ? ` (duplicate id kept as ${result.sessionId})`
            : ` (${result.sessionId})`
        }.${result.truncated ? " Some section limits were reached." : ""}`,
        variant: "info",
      });
    } catch (error) {
      pushToast({
        title: "Import failed",
        description: describeError(
          error,
          "The selected file is not a valid ReactoCrown session archive.",
        ),
        variant: "error",
      });
    } finally {
      setImporting(false);
    }
  };

  const badge = isPreviewDemo ? <DemoFixtureBadge /> : undefined;
  const description = isPreviewDemo
    ? "Fictional session library · browser preview does not read or modify local storage"
    : `Local session library · ${formatSessionNumber(total)} matching session${
        total === 1 ? "" : "s"
      } · historical sessions are read-only`;

  const body = (() => {
    if (isDesktop && libraryQuery.isPending) {
      return (
        <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          Loading local session library…
        </div>
      );
    }
    if (isDesktop && libraryQuery.isError && !libraryQuery.data) {
      return (
        <EmptyState
          icon={AlertTriangle}
          title="Session library unavailable"
          description={describeError(
            libraryQuery.error,
            "Local session metadata could not be read from storage.",
          )}
          action={
            <Button variant="secondary" size="sm" onClick={refreshAll}>
              Retry
            </Button>
          }
        />
      );
    }
    if (entries.length === 0) {
      const filtersActive = debouncedSearch.length > 0 || statusFilter !== "all";
      if (filtersActive) {
        return (
          <EmptyState
            icon={SearchX}
            title="No sessions match these filters"
            description="Adjust the search text or status filter. Search covers session names, application, device, platform and session id."
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                  setPageIndex(0);
                }}
              >
                Clear filters
              </Button>
            }
          />
        );
      }
      return (
        <EmptyState
          icon={History}
          title="No local sessions yet"
          description="Connect a development build with the ReactoCrown SDK to create a live session, or import a bounded ReactoCrown session archive. The clearly labeled demo fixture is available in browser preview."
          action={
            isDesktop ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleImport()}
                disabled={importing}
              >
                <Upload aria-hidden="true" className="size-3.5" />
                Import session
              </Button>
            ) : undefined
          }
        />
      );
    }
    return (
      <div className="min-h-0 flex-1 overflow-auto">
        <table
          data-testid="sessions-table"
          aria-label="Local sessions"
          className="w-full min-w-[1080px] border-collapse text-left text-[12px]"
        >
          <thead className="sticky top-0 z-10 bg-background">
            <tr className="h-8 border-b border-border font-mono text-[10px] uppercase tracking-[0.06em] text-muted">
              <th className="px-4 font-medium">Session</th>
              <th className="px-3 font-medium">Application</th>
              <th className="px-3 font-medium">Device</th>
              <th className="px-3 font-medium">Platform</th>
              <th className="px-3 font-medium">Started</th>
              <th className="px-3 font-medium">Duration</th>
              <th className="px-3 text-right font-medium">Logs</th>
              <th className="px-3 text-right font-medium">Requests</th>
              <th
                className="px-3 text-right font-medium"
                title="Estimated stored payload bytes for this session; excludes SQLite indexes and FTS data"
              >
                Size (est.)
              </th>
              <th className="px-3 font-medium">Status</th>
              <th className="px-4 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const lifecycle = sessionLifecycleStatus(entry);
              const statusMeta = sessionStatusMeta(lifecycle);
              const displayName = sessionDisplayName(entry);
              const secondaryName = sessionSecondaryName(entry);
              const secondaryDevice =
                entry.deviceName && entry.deviceAlias ? entry.deviceName : null;
              return (
                <tr
                  key={entry.sessionId}
                  data-session-id={entry.sessionId}
                  className="h-[46px] border-b border-border bg-surface/35 align-middle transition-colors duration-100 hover:bg-surface-hover/50"
                >
                  <td className="max-w-[260px] px-4 py-1.5">
                    <div className="truncate text-[12px] font-semibold leading-4 text-foreground">
                      {displayName}
                    </div>
                    <div className="truncate font-mono text-[10px] leading-4 text-muted">
                      {secondaryName ? `${secondaryName} · ` : ""}
                      {entry.sessionId}
                    </div>
                  </td>
                  <td className="max-w-[180px] px-3 py-1.5">
                    <div className="truncate leading-4 text-foreground">
                      {entry.appName ?? "Not reported"}
                    </div>
                    <div className="truncate font-mono text-[10px] leading-4 text-muted">
                      {entry.appVersion ?? "version not reported"}
                    </div>
                  </td>
                  <td className="max-w-[180px] px-3 py-1.5">
                    <div className="truncate leading-4 text-foreground">
                      {sessionDeviceLabel(entry)}
                    </div>
                    {secondaryDevice || entry.deviceAlias ? (
                      <div className="truncate font-mono text-[10px] leading-4 text-muted">
                        {secondaryDevice ?? entry.deviceName}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[11px] text-secondary">
                    {entry.platform ?? "not reported"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[11px] text-secondary">
                    {formatSessionTimestamp(entry.startedAtMs)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[11px] text-secondary">
                    {formatSessionDuration(entry, nowMs)}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-[11px] text-foreground">
                    {formatSessionNumber(entry.logCount)}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-[11px] text-foreground">
                    {formatSessionNumber(entry.networkCount)}
                    {entry.websocketCount && entry.websocketCount > 0 ? (
                      <div className="font-mono text-[10px] leading-3 text-muted">
                        {formatSessionNumber(entry.websocketCount)} WebSocket
                      </div>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono text-[11px] text-secondary">
                    {formatBytes(entry.diskBytes)}
                  </td>
                  <td className="px-3 py-1.5">
                    <span title={statusMeta.description}>
                      <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                    </span>
                  </td>
                  <td className="px-4 py-1.5">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="secondary"
                        size="xs"
                        aria-label={`Open ${displayName}`}
                        onClick={() => handleOpen(entry)}
                        className="gap-1"
                      >
                        <ExternalLink aria-hidden="true" className="size-3" />
                        Open
                      </Button>
                      <IconButton
                        label={`Rename ${displayName}`}
                        icon={Pencil}
                        size="icon-sm"
                        disabled={!isDesktop}
                        onClick={() => openRenameDialog(entry)}
                      />
                      <IconButton
                        label={`Export ${displayName}`}
                        icon={Download}
                        size="icon-sm"
                        disabled={!isDesktop || exportingId !== null}
                        onClick={() => void handleExport(entry)}
                      />
                      <IconButton
                        label={`Delete ${displayName}`}
                        icon={Trash2}
                        size="icon-sm"
                        className="hover:border-error/40 hover:text-error"
                        disabled={!isDesktop || deleting}
                        onClick={() => openDeleteDialog(entry)}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  })();

  const storageIssue =
    isDesktop && status?.storage && (!status.storage.ok || status.storage.error)
      ? status.storage
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Sessions"
        badge={badge}
        subtitleMono
        description={description}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Refresh sessions"
              disabled={!isDesktop}
              onClick={refreshAll}
              className="h-[30px] gap-1.5 px-2.5"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn(
                  "size-3.5",
                  isDesktop &&
                    (libraryQuery.isFetching || usageQuery.isFetching) &&
                    "motion-safe:animate-spin",
                )}
              />
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              aria-label="Import session archive"
              disabled={!isDesktop || importing}
              onClick={() => void handleImport()}
              className="h-[30px] gap-1.5 px-2.5"
            >
              {importing ? (
                <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
              ) : (
                <Upload aria-hidden="true" className="size-3.5" />
              )}
              Import
            </Button>
          </>
        }
      />

      {isPreviewDemo ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-4 py-1.5 text-[11px] leading-4 text-muted">
          <Archive aria-hidden="true" className="size-3.5 shrink-0 text-warning" />
          <span>
            Demo fixture · fictional sessions for visual reference only. Open actions show the demo
            workspace; rename, export, import and delete are disabled.
          </span>
        </div>
      ) : null}

      {storageIssue ? (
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

      <section
        aria-label="Session storage summary"
        className="grid shrink-0 grid-cols-2 gap-px border-b border-border bg-border md:grid-cols-5"
      >
        <SummaryCell
          label="Sessions"
          value={
            isPreviewDemo ? formatSessionNumber(DEMO_SESSIONS.length) : formatSessionNumber(total)
          }
          hint={
            isPreviewDemo
              ? "Fictional demo entries"
              : `Max ${formatSessionNumber(usage?.maxSessions ?? 0)} retained`
          }
        />
        <SummaryCell
          label="Stored logs"
          value={formatSessionNumber(isPreviewDemo ? demoUsage.logs : (usage?.logCount ?? 0))}
          hint={isPreviewDemo ? "Fixture rows" : "Across all local sessions"}
        />
        <SummaryCell
          label="Stored requests"
          value={formatSessionNumber(
            isPreviewDemo ? demoUsage.requests : (usage?.networkCount ?? 0),
          )}
          hint={isPreviewDemo ? "Fixture rows" : "Metadata rows in SQLite"}
        />
        <SummaryCell
          label="Local database"
          value={
            isPreviewDemo
              ? formatBytes(demoUsage.bytes)
              : usage
                ? formatBytes(usage.databaseBytes)
                : "—"
          }
          hint={isPreviewDemo ? "Fixture estimate" : "SQLite file + WAL/SHM on disk"}
        />
        <SummaryCell
          label="Retention"
          value={isPreviewDemo ? "Demo only" : `${usage?.retentionDays ?? 0} days`}
          hint={isPreviewDemo ? "No cleanup in preview" : "Oldest ended sessions prune first"}
        />
      </section>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-[42px] shrink-0 items-center gap-2 border-b border-border bg-surface px-4">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search sessions by name, app, device or id…"
              aria-label="Search sessions"
              className="h-[30px] pl-7 pr-2 text-[13px]"
            />
          </div>
          <Select
            ariaLabel="Filter sessions by status"
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value as SessionLifecycleStatus | "all");
              setPageIndex(0);
            }}
            options={STATUS_OPTIONS}
            className="h-[30px] w-[158px] border-border bg-surface-elevated px-2 text-[12px]"
          />
          <span className="hidden shrink-0 font-mono text-[10px] leading-4 text-muted sm:block">
            {total === 0
              ? "No matches"
              : `Showing ${rangeStart}–${rangeEnd} of ${formatSessionNumber(total)}`}
          </span>
        </div>

        {body}

        <div className="flex h-8 shrink-0 items-center gap-2 border-t border-border bg-background px-4 font-mono text-[10px] leading-4 text-muted">
          <span className="min-w-0 truncate">
            Deletion removes selected rows from local SQLite only — it is not a guarantee of
            forensic erasure. Imported sessions are read-only history; live sessions capture until
            disconnected.
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              aria-label="Previous session page"
              disabled={!isDesktop || pageIndex === 0 || libraryQuery.isFetching}
              onClick={() => setPageIndex((index) => Math.max(0, index - 1))}
            >
              Prev
            </Button>
            <span className="min-w-[52px] text-center">
              {isDesktop ? `${pageIndex + 1} / ${totalPages}` : "1 / 1"}
            </span>
            <Button
              variant="secondary"
              size="xs"
              aria-label="Next session page"
              disabled={
                !isDesktop ||
                !page?.hasMore ||
                libraryQuery.isFetching ||
                pageIndex + 1 >= totalPages
              }
              onClick={() => setPageIndex((index) => index + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </div>

      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!renaming && !open) {
            setRenameTarget(null);
            setRenameError(null);
          }
        }}
      >
        <DialogContent className="w-[min(460px,calc(100vw-32px))]">
          <DialogHeader
            title="Rename session"
            description="Local display name only. Captured data, counts and exports are unchanged."
          />
          <DialogBody>
            <Input
              autoFocus
              value={renameDraft}
              maxLength={80}
              onChange={(event) => setRenameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleRename();
                }
              }}
              aria-label="Session name"
              placeholder={renameTarget ? sessionDisplayName(renameTarget) : "Session display name"}
              className="h-[34px] text-[13px]"
            />
            <p className="mt-2 text-[11px] leading-4 text-muted">
              Leave empty and save to restore the generated label.
            </p>
            {renameError ? (
              <p role="alert" className="mt-2 text-[12px] leading-4 text-error">
                {renameError}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              disabled={renaming}
              onClick={() => setRenameTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={renaming}
              onClick={() => void handleRename()}
              className="gap-1.5"
            >
              {renaming ? (
                <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
              ) : null}
              Save name
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!deleting && !open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="w-[min(520px,calc(100vw-32px))]">
          <DialogHeader
            title="Delete this session?"
            description={
              deleteTarget
                ? `This permanently deletes the local session “${sessionDisplayName(deleteTarget)}” and all captured logs, requests, state, storage, query, navigation and command rows for it.`
                : ""
            }
          />
          <DialogBody>
            <p className="text-[12px] leading-relaxed text-secondary">
              {deleteTarget
                ? `It currently stores ${formatSessionNumber(deleteTarget.logCount)} logs and ${formatSessionNumber(deleteTarget.networkCount)} requests (${formatBytes(deleteTarget.diskBytes)} estimated payload size). Other sessions and exported files are not affected.`
                : ""}
            </p>
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              A connected app will be disconnected. Its next successful connection starts a new
              session. Deleting is not a guarantee of forensic erasure of freed disk blocks or
              backups.
            </p>
            {deleteError ? (
              <p role="alert" className="mt-2 text-[12px] leading-4 text-error">
                {deleteError}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="gap-1.5 border-error bg-error text-primary-foreground hover:border-error hover:bg-error hover:opacity-90"
            >
              {deleting ? (
                <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
              ) : (
                <Trash2 aria-hidden="true" className="size-3.5" />
              )}
              Delete session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
