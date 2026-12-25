import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Database,
  Download,
  History,
  LoaderCircle,
  PanelRight,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { JsonValue } from "@reactocrown/protocol";
import { usePreferencesStore } from "@/app/preferences-store";
import { releaseSessionQueries } from "@/app/query-client";
import { pushToast } from "@/app/toast-store";
import { DemoFixtureBadge } from "@/components/DemoFixtureBadge";
import { EmptyState } from "@/components/EmptyState";
import { FieldList } from "@/components/FieldList";
import { PageHeader } from "@/components/PageHeader";
import { ResizableInspector } from "@/components/ResizableInspector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { isDesktopBackend } from "@/features/connection/connection-ipc";
import { useConnectionStore } from "@/features/connection/connection-store";
import type { LiveDevice } from "@/features/connection/connection-types";
import { useActiveDeviceStore } from "@/features/devices/active-device-store";
import {
  resolveActiveLiveDevice,
  resolveActiveStoredSession,
  resolveDeviceIdentityKey,
  sessionDeviceLabel,
} from "@/features/devices/device-context";
import {
  DEMO_STORAGE_PROVIDERS,
  demoStorageDetail,
  demoStoragePage,
} from "@/features/demo/demo-storage";
import { fetchLogSessions } from "@/features/logs/logs-ipc";
import type { LogSessionSummary } from "@/features/logs/log-types";
import { StorageDetail } from "@/features/storage/StorageDetail";
import {
  exportSessionStorage,
  fetchLiveStorageValue,
  fetchStorageProviders,
  fetchStoredStorageValue,
  mutateStorage,
  queryStorageKeys,
  refreshStorageKeys,
} from "@/features/storage/storage-ipc";
import type {
  StorageKeyPage,
  StorageKeyRow,
  StorageMutationOperation,
  StorageProviderSummary,
  StorageWriteType,
} from "@/features/storage/storage-types";
import { describeError } from "@/lib/preferences";
import {
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
} from "@/lib/preferences-schema";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

const SESSION_LIST_LIMIT = 20;
const STORAGE_PAGE_SIZE = 25;
const WRITABLE_TYPES: readonly StorageWriteType[] = ["string", "number", "boolean"];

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

function formatStorageHeadline(
  session: LogSessionSummary | null,
  isDemo: boolean,
  isLive: boolean,
): string {
  if (isDemo) {
    return "Demo fixture · fictional storage providers · read-only inspection";
  }
  if (!session) {
    return "No application session selected";
  }
  const app = session.appName ?? "Application not reported";
  return `${app} · ${sessionDeviceLabel(session)} · ${isLive ? "live storage inspection" : "historical captured storage (read-only)"}`;
}

function typeLabel(type: string): string {
  return type === "buffer" ? "binary buffer" : type;
}

function fallbackPage(provider: StorageProviderSummary): StorageKeyPage {
  return {
    sessionId: provider.sessionId,
    providerId: provider.providerId,
    keys: [],
    totalKeys: provider.totalKeys,
    capturedKeys: provider.capturedKeys,
    matchedKeys: 0,
    hasMore: false,
    keysTruncated: provider.keysTruncated,
    refreshedAtMs: provider.refreshedAtMs,
  };
}

function ProviderListItem({
  provider,
  selected,
  onSelect,
}: {
  provider: StorageProviderSummary;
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
            {provider.name}
          </span>
          <Badge
            tone={provider.mutationsEnabled ? "info" : "neutral"}
            className="shrink-0 px-1 py-0 font-mono text-[9px] uppercase tracking-[0.03em]"
          >
            {provider.mutationsEnabled ? "edit" : "ro"}
          </Badge>
        </div>
        <div className="mt-0.5 truncate font-mono text-[10px] leading-4 text-muted">
          {provider.adapter} · {provider.providerId}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[9px] leading-3 text-muted">
          <span>
            {provider.capturedKeys.toLocaleString()} / {provider.totalKeys.toLocaleString()} keys
          </span>
          <span>{provider.readableTypes.join(", ")}</span>
        </div>
      </button>
    </li>
  );
}

function KeyRow({
  row,
  selected,
  onSelect,
}: {
  row: StorageKeyRow;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <tr
      data-storage-key={row.key}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "border-b border-border/70 last:border-b-0",
        selected ? "bg-surface-selected" : "hover:bg-surface-hover",
      )}
    >
      <th scope="row" className="max-w-0 px-2 py-1.5 text-left align-middle font-normal">
        <button
          type="button"
          aria-label={`Inspect storage key ${row.key}`}
          aria-pressed={selected}
          onClick={onSelect}
          className="block w-full truncate font-mono text-[11px] leading-4 text-foreground outline-none focus-visible:underline"
        >
          {row.key}
        </button>
      </th>
      <td className="max-w-0 px-2 py-1.5 align-middle">
        <span className="block truncate font-mono text-[10px] text-secondary" title={row.preview}>
          {row.preview}
        </span>
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle">
        <Badge tone={row.type === "unsupported" ? "error" : "neutral"} className="font-mono">
          {typeLabel(row.type)}
        </Badge>
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 text-right align-middle font-mono text-[10px] text-muted">
        {formatBytes(row.sizeBytes)}
      </td>
      <td className="whitespace-nowrap px-2 py-1.5 align-middle">
        <div className="flex flex-wrap items-center gap-1">
          {row.masked ? <Badge tone="warning">masked</Badge> : null}
          {row.truncated ? <Badge tone="warning">truncated</Badge> : null}
          {row.type === "unsupported" ? <Badge tone="error">unsupported</Badge> : null}
          {!row.masked && !row.truncated && row.type !== "unsupported" ? (
            <span className="font-mono text-[9px] text-muted">—</span>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function parseDraftValue(
  type: StorageWriteType,
  draft: string,
): { ok: true; value: JsonValue } | { ok: false; error: string } {
  if (type === "string") {
    if (Array.from(draft).length > 4096) {
      return { ok: false, error: "String values must be at most 4096 characters." };
    }
    return { ok: true, value: draft };
  }
  if (type === "number") {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: "Enter a finite number." };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: "Enter a finite number." };
    }
    return { ok: true, value: parsed };
  }
  if (draft !== "true" && draft !== "false") {
    return { ok: false, error: "Choose true or false." };
  }
  return { ok: true, value: draft === "true" };
}

export function StoragePage() {
  const isDesktop = isDesktopBackend();
  const queryClient = useQueryClient();
  const workspace = usePreferencesStore((state) => state.preferences.workspace);
  const inspectorPosition = usePreferencesStore((state) => state.preferences.inspectorPosition);
  const inspectorWidth = usePreferencesStore((state) => state.preferences.inspectorWidth);
  const inspectorHeight = usePreferencesStore((state) => state.preferences.inspectorHeight);
  const updatePreferences = usePreferencesStore((state) => state.update);
  const status = useConnectionStore((state) => state.status);
  const liveStorageRevision = useConnectionStore((state) => state.liveStorageRevision);
  const activeDeviceSelection = useActiveDeviceStore((state) => state.selection);
  const activeSelectionKey = activeDeviceSelection
    ? `${activeDeviceSelection.identityKey}|${activeDeviceSelection.sessionId ?? ""}`
    : "auto";
  const liveDevice = resolveActiveLiveDevice(status, activeDeviceSelection);
  const activeLiveSessionId = liveDevice?.sessionId ?? null;

  const [selection, setSelection] = useState("auto");
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addKey, setAddKey] = useState("");
  const [addType, setAddType] = useState<StorageWriteType>("string");
  const [addDraft, setAddDraft] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [addApplying, setAddApplying] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [clearApplying, setClearApplying] = useState(false);

  const [handledActiveSelectionKey, setHandledActiveSelectionKey] = useState(activeSelectionKey);
  if (handledActiveSelectionKey !== activeSelectionKey) {
    setHandledActiveSelectionKey(activeSelectionKey);
    setSelection("auto");
    setSelectedProviderId(null);
    setSelectedKey(null);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      setAppliedSearch((current) => {
        if (current !== next) {
          setOffset(0);
          setSelectedKey(null);
        }
        return next;
      });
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
    const storageCapable = mergedSessions.find(
      (session) => session.capabilities?.includes("storage") ?? false,
    );
    if (storageCapable) {
      resolvedValue = storageCapable.sessionId;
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
  const isStorageSession = isDesktop && !isDemo && selectedSession !== null;
  const isLive = isStorageSession && selectedSession?.sessionId === activeLiveSessionId;
  const sessionSupportsStorage =
    isDemo || Boolean(selectedSession?.capabilities?.includes("storage") ?? false);
  const resolvedSessionId = isDemo ? null : (selectedSession?.sessionId ?? null);

  const sessionOptions: SelectOption[] = [
    ...mergedSessions.map((session) => ({
      value: session.sessionId,
      label: `${session.sessionId === activeLiveSessionId ? "Live · " : ""}${session.appName ?? "Application not reported"} · ${sessionDeviceLabel(session)}${(session.capabilities?.includes("storage") ?? false) ? "" : " (storage unavailable)"}`,
    })),
    { value: "demo", label: "Demo fixture (fictional)" },
  ];

  const providersQuery = useQuery({
    queryKey: ["storage-providers", resolvedSessionId],
    queryFn: () => fetchStorageProviders(resolvedSessionId!),
    enabled: isDesktop && !isDemo && resolvedSessionId !== null && sessionSupportsStorage,
    staleTime: 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const providers = useMemo<readonly StorageProviderSummary[]>(
    () => (isDemo ? DEMO_STORAGE_PROVIDERS : (providersQuery.data ?? [])),
    [isDemo, providersQuery.data],
  );

  const effectiveProvider =
    providers.find((provider) => provider.providerId === selectedProviderId) ??
    providers[0] ??
    null;
  const effectiveProviderId = effectiveProvider?.providerId ?? null;

  const [handledResolvedValue, setHandledResolvedValue] = useState(resolvedValue);
  if (handledResolvedValue !== resolvedValue) {
    setHandledResolvedValue(resolvedValue);
    setSelectedProviderId(null);
    setSelectedKey(null);
    setSearchInput("");
    setAppliedSearch("");
    setOffset(0);
    setInspectorOpen(true);
    setPageError(null);
    setAddOpen(false);
    setClearOpen(false);
  }
  const [handledProviderId, setHandledProviderId] = useState(effectiveProviderId);
  if (handledProviderId !== effectiveProviderId) {
    setHandledProviderId(effectiveProviderId);
    setSelectedKey(null);
    setOffset(0);
    setAddOpen(false);
    setClearOpen(false);
  }

  const keysQuery = useQuery({
    queryKey: [
      "storage-keys",
      resolvedSessionId,
      effectiveProviderId,
      appliedSearch,
      offset,
      isLive ? "live" : "stored",
    ],
    queryFn: async (): Promise<StorageKeyPage> => {
      if (isDemo) {
        return (
          demoStoragePage(effectiveProviderId ?? "", appliedSearch, offset, STORAGE_PAGE_SIZE) ??
          fallbackPage(effectiveProvider!)
        );
      }
      if (isLive && resolvedSessionId && effectiveProviderId) {
        return refreshStorageKeys({
          sessionId: resolvedSessionId,
          providerId: effectiveProviderId,
          search: appliedSearch.length > 0 ? appliedSearch : undefined,
          offset,
          limit: STORAGE_PAGE_SIZE,
        });
      }
      const page = await queryStorageKeys({
        sessionId: resolvedSessionId!,
        providerId: effectiveProviderId!,
        search: appliedSearch.length > 0 ? appliedSearch : undefined,
        offset,
        limit: STORAGE_PAGE_SIZE,
      });
      if (!page) {
        throw new Error("Storage provider metadata was not found for this session.");
      }
      return page;
    },
    enabled: isDemo
      ? effectiveProvider !== null
      : isDesktop &&
        !isDemo &&
        resolvedSessionId !== null &&
        effectiveProviderId !== null &&
        sessionSupportsStorage,
    staleTime: isLive ? 0 : 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const detailQuery = useQuery({
    queryKey: [
      "storage-detail",
      resolvedSessionId,
      effectiveProviderId,
      selectedKey,
      isLive ? "live" : "stored",
    ],
    queryFn: () => {
      if (isDemo) {
        return Promise.resolve(demoStorageDetail(effectiveProviderId ?? "", selectedKey ?? ""));
      }
      if (isLive) {
        return fetchLiveStorageValue(resolvedSessionId!, effectiveProviderId!, selectedKey!);
      }
      return fetchStoredStorageValue(resolvedSessionId!, effectiveProviderId!, selectedKey!);
    },
    enabled:
      selectedKey !== null &&
      (isDemo
        ? effectiveProviderId !== null
        : isDesktop && resolvedSessionId !== null && effectiveProviderId !== null),
    staleTime: 1_000,
    gcTime: 30_000,
    retry: 1,
  });

  const refetchProviders = providersQuery.refetch;
  const refetchKeys = keysQuery.refetch;
  const refetchDetail = detailQuery.refetch;

  useEffect(() => {
    if (!isDesktop || !resolvedSessionId || resolvedSessionId === "demo-fixture") {
      return;
    }
    return () => {
      releaseSessionQueries(queryClient, resolvedSessionId, [
        "storage-providers",
        "storage-keys",
        "storage-detail",
      ]);
    };
  }, [isDesktop, resolvedSessionId, queryClient]);

  useEffect(() => {
    if (!isDesktop || isDemo || !resolvedSessionId || !sessionSupportsStorage) {
      return;
    }
    const timer = window.setTimeout(() => {
      void refetchProviders();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    isDesktop,
    isDemo,
    resolvedSessionId,
    sessionSupportsStorage,
    liveStorageRevision,
    refetchProviders,
  ]);

  const handleRefresh = async () => {
    if (!isDesktop || isDemo || !resolvedSessionId || refreshing) {
      return;
    }
    setRefreshing(true);
    setPageError(null);
    try {
      const keysResult = await refetchKeys();
      if (keysResult.error) {
        throw keysResult.error;
      }
      const providersResult = await refetchProviders();
      if (providersResult.error) {
        throw providersResult.error;
      }
      if (selectedKey !== null) {
        const detailResult = await refetchDetail();
        if (detailResult.error) {
          throw detailResult.error;
        }
      }
    } catch (error) {
      const message = describeError(
        error,
        "The storage view could not be refreshed from local storage or the connected application.",
      );
      setPageError(message);
      pushToast({ title: "Storage refresh failed", description: message, variant: "error" });
    } finally {
      setRefreshing(false);
    }
  };

  const handleExport = async () => {
    if (!isDesktop || isDemo || !resolvedSessionId || exporting) {
      return;
    }
    setExporting(true);
    setPageError(null);
    try {
      const result = await exportSessionStorage(resolvedSessionId);
      pushToast({
        title: "Storage export written",
        description: `${result.keyCount.toLocaleString()} keys from ${result.providerCount} provider${result.providerCount === 1 ? "" : "s"} · ${formatBytes(result.bytes)}${result.truncated ? " · truncated" : ""} · ${result.path}`,
        variant: "info",
      });
    } catch (error) {
      const message = describeError(error, "The sanitized storage export could not be written.");
      setPageError(message);
      pushToast({ title: "Storage export failed", description: message, variant: "error" });
    } finally {
      setExporting(false);
    }
  };

  const runMutation = async (params: {
    operation: StorageMutationOperation;
    key?: string;
    valueType?: StorageWriteType;
    value?: JsonValue;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (
      !isDesktop ||
      isDemo ||
      !isLive ||
      !resolvedSessionId ||
      !effectiveProvider ||
      !sessionSupportsStorage
    ) {
      return {
        ok: false,
        error: "Storage mutations require a live, storage-capable connected session.",
      };
    }
    try {
      const result = await mutateStorage({
        sessionId: resolvedSessionId,
        providerId: effectiveProvider.providerId,
        operation: params.operation,
        key: params.key,
        valueType: params.valueType,
        value: params.value,
      });
      const labels: Record<StorageMutationOperation, string> = {
        add: "Storage key added",
        edit: "Storage value updated",
        delete: "Storage key deleted",
        clear: "Storage provider cleared",
      };
      pushToast({
        title: labels[params.operation],
        description: result.changed
          ? `${effectiveProvider.name}${params.key ? ` · ${params.key}` : " · all keys"}`
          : `${effectiveProvider.name} · No change was applied.`,
        variant: "info",
      });
      if (params.operation === "delete") {
        setSelectedKey(null);
      }
      await Promise.all([refetchKeys(), refetchProviders()]);
      if (params.operation !== "delete" && selectedKey !== null) {
        await refetchDetail();
      }
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: describeError(error, "The storage mutation could not be completed."),
      };
    }
  };

  const openAddDialog = () => {
    const firstType =
      effectiveProvider?.writableTypes.find((type): type is StorageWriteType =>
        (WRITABLE_TYPES as readonly string[]).includes(type),
      ) ?? "string";
    setAddKey("");
    setAddType(firstType);
    setAddDraft("");
    setAddError(null);
    setAddOpen(true);
  };

  const submitAdd = async () => {
    if (!effectiveProvider || addApplying) {
      return;
    }
    if (
      addKey.length === 0 ||
      Array.from(addKey).length > 256 ||
      Array.from(addKey).some((char) => char.charCodeAt(0) <= 0x1f || char.charCodeAt(0) === 0x7f)
    ) {
      setAddError("Enter a valid storage key (1–256 printable characters).");
      return;
    }
    const parsed = parseDraftValue(addType, addDraft);
    if (!parsed.ok) {
      setAddError(parsed.error);
      return;
    }
    setAddError(null);
    setAddApplying(true);
    try {
      const result = await runMutation({
        operation: "add",
        key: addKey,
        valueType: addType,
        value: parsed.value,
      });
      if (!result.ok) {
        setAddError(result.error ?? "The storage key could not be added.");
        return;
      }
      setAddOpen(false);
    } finally {
      setAddApplying(false);
    }
  };

  const submitClear = async () => {
    if (!effectiveProvider || clearApplying) {
      return;
    }
    setClearError(null);
    setClearApplying(true);
    try {
      const result = await runMutation({ operation: "clear" });
      if (!result.ok) {
        setClearError(result.error ?? "The storage provider could not be cleared.");
        return;
      }
      setSelectedKey(null);
      setClearOpen(false);
    } finally {
      setClearApplying(false);
    }
  };

  const page = isDemo
    ? effectiveProvider
      ? demoStoragePage(effectiveProvider.providerId, appliedSearch, offset, STORAGE_PAGE_SIZE)
      : null
    : (keysQuery.data ?? null);
  const detail = isDemo
    ? selectedKey !== null && effectiveProvider
      ? demoStorageDetail(effectiveProvider.providerId, selectedKey)
      : null
    : (detailQuery.data ?? null);

  const mutationUnavailableReason = (() => {
    if (!effectiveProvider) {
      return "No storage provider selected.";
    }
    if (isDemo) {
      return "Demo fixture is fictional and read-only.";
    }
    if (!isLive) {
      return "Historical sessions are read-only.";
    }
    if (!sessionSupportsStorage) {
      return "The connected application did not report storage capability.";
    }
    if (!effectiveProvider.mutationsEnabled) {
      return "Mutations are disabled for this provider.";
    }
    return null;
  })();

  const canAdd = mutationUnavailableReason === null && effectiveProvider?.canAdd === true;
  const canClear = mutationUnavailableReason === null && effectiveProvider?.canClear === true;
  const writableTypeOptions: StorageWriteType[] =
    effectiveProvider?.writableTypes.filter((type): type is StorageWriteType =>
      (WRITABLE_TYPES as readonly string[]).includes(type),
    ) ?? [];

  const storageIssue =
    status?.storage && (!status.storage.ok || status.storage.error) ? status.storage : null;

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
          "Persisted storage metadata could not be read from local storage.",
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
        icon={Database}
        title="No connected application"
        description="Connect a development build that registers @reactocrown/mmkv or @reactocrown/async-storage providers. Captured storage metadata and fetched values appear here with read-only history."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (isDesktop && !isDemo && !sessionSupportsStorage) {
    content = (
      <EmptyState
        icon={Database}
        title="Storage inspection not enabled"
        description="This session did not report the storage capability. Register an MMKV or AsyncStorage provider extension with client.use(...) before connecting to inspect registered storage."
        action={
          <Button variant="secondary" size="sm" onClick={() => setSelection("demo")}>
            Open demo fixture
          </Button>
        }
      />
    );
  } else if (!isDemo && providersQuery.isPending) {
    content = (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading registered storage providers…
      </div>
    );
  } else if (!isDemo && providersQuery.isError) {
    content = (
      <EmptyState
        icon={AlertTriangle}
        title="Storage metadata unavailable"
        description={describeError(
          providersQuery.error,
          "Registered storage providers could not be read from local storage.",
        )}
        action={
          <Button variant="secondary" size="sm" onClick={() => void refetchProviders()}>
            Retry
          </Button>
        }
      />
    );
  } else if (providers.length === 0) {
    content = (
      <EmptyState
        icon={Database}
        title="No storage providers registered"
        description={
          isDemo
            ? "The demo fixture has no storage providers."
            : "The connected application reported storage capability but has not registered an MMKV or AsyncStorage provider yet. Register one and refresh."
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
            aria-label="Registered storage providers"
            className="flex w-[248px] shrink-0 flex-col border-r border-border bg-surface"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border px-2.5 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-secondary">
                Providers
              </span>
              <span className="font-mono text-[10px] text-muted">{providers.length}</span>
            </div>
            <ul className="min-h-0 flex-1 overflow-auto">
              {providers.map((provider) => (
                <ProviderListItem
                  key={provider.providerId}
                  provider={provider}
                  selected={provider.providerId === effectiveProviderId}
                  onSelect={() => {
                    setSelectedProviderId(provider.providerId);
                    setSelectedKey(null);
                    setOffset(0);
                    setInspectorOpen(true);
                  }}
                />
              ))}
            </ul>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            {effectiveProvider ? (
              <>
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate font-display text-[14px] font-semibold leading-5 text-foreground">
                        {effectiveProvider.name}
                      </h2>
                      <Badge
                        tone="neutral"
                        className="font-mono text-[10px] uppercase tracking-[0.04em]"
                      >
                        {effectiveProvider.adapter}
                      </Badge>
                      <Badge
                        tone={effectiveProvider.mutationsEnabled ? "info" : "neutral"}
                        className="font-mono text-[10px] uppercase tracking-[0.04em]"
                      >
                        {effectiveProvider.mutationsEnabled ? "Mutations enabled" : "Read-only"}
                      </Badge>
                      {effectiveProvider.keysTruncated ? (
                        <Badge
                          tone="warning"
                          className="font-mono text-[10px] uppercase tracking-[0.04em]"
                        >
                          Keys truncated
                        </Badge>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] leading-4 text-muted">
                      {effectiveProvider.providerId} · reads{" "}
                      {effectiveProvider.readableTypes.join(", ")}
                      {" · "}writes{" "}
                      {effectiveProvider.writableTypes.length > 0
                        ? effectiveProvider.writableTypes.join(", ")
                        : "nothing"}
                    </div>
                  </div>
                  {!inspectorOpen ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => setInspectorOpen(true)}
                      aria-label="Open storage detail inspector"
                    >
                      <PanelRight aria-hidden="true" className="size-3.5" />
                      Detail
                    </Button>
                  ) : null}
                  <span
                    title={
                      canAdd
                        ? "Add a key to the allowlisted storage provider"
                        : (mutationUnavailableReason ??
                          "Adding storage keys is disabled for this provider.")
                    }
                  >
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={openAddDialog}
                      disabled={!canAdd}
                      aria-label="Add storage key"
                    >
                      <Plus aria-hidden="true" className="size-3.5" />
                      Add key
                    </Button>
                  </span>
                  <span
                    title={
                      canClear
                        ? "Clear all keys in this registered provider"
                        : (mutationUnavailableReason ??
                          "Clearing storage is disabled for this provider.")
                    }
                  >
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        setClearError(null);
                        setClearOpen(true);
                      }}
                      disabled={!canClear}
                      aria-label="Clear storage provider"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      Clear
                    </Button>
                  </span>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
                  <div className="relative min-w-[180px] flex-1">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                    />
                    <Input
                      aria-label="Search storage keys"
                      placeholder="Search keys…"
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                      className="h-7 pl-7 text-[12px]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted">
                    <span aria-live="polite">
                      {page
                        ? `${page.matchedKeys.toLocaleString()} matched · ${page.totalKeys.toLocaleString()} total · ${page.capturedKeys.toLocaleString()} captured`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      aria-label="Previous storage keys page"
                      onClick={() => {
                        setOffset(Math.max(0, offset - STORAGE_PAGE_SIZE));
                        setSelectedKey(null);
                      }}
                      disabled={offset === 0 || keysQuery.isFetching}
                    >
                      Prev
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      aria-label="Next storage keys page"
                      onClick={() => {
                        setOffset(page?.nextOffset ?? offset + STORAGE_PAGE_SIZE);
                        setSelectedKey(null);
                      }}
                      disabled={!page?.hasMore || keysQuery.isFetching}
                    >
                      Next
                    </Button>
                  </div>
                </div>

                {page?.keysTruncated ? (
                  <div
                    role="status"
                    className="flex shrink-0 items-start gap-1.5 border-b border-warning/30 bg-surface px-3 py-1.5 text-[11px] leading-4 text-warning"
                  >
                    <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    Key enumeration was truncated at the adapter scan bound. Use search to narrow
                    the list; values are only loaded for the visible page and selected key.
                  </div>
                ) : null}

                {!isDemo && keysQuery.isPending ? (
                  <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
                    <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                    Loading storage keys…
                  </div>
                ) : !isDemo && keysQuery.isError ? (
                  <EmptyState
                    icon={AlertTriangle}
                    title="Storage keys unavailable"
                    description={describeError(
                      keysQuery.error,
                      "Storage keys could not be read from local storage or the connected application.",
                    )}
                    action={
                      <Button variant="secondary" size="sm" onClick={() => void refetchKeys()}>
                        Retry
                      </Button>
                    }
                  />
                ) : !page || page.keys.length === 0 ? (
                  <EmptyState
                    icon={SearchX}
                    title={
                      appliedSearch.length > 0
                        ? "No matching storage keys"
                        : "No storage keys captured"
                    }
                    description={
                      appliedSearch.length > 0
                        ? `No keys in ${effectiveProvider.name} match “${appliedSearch}”.`
                        : effectiveProvider.totalKeys > 0
                          ? "Keys are listed lazily from the connected application; refresh while live to capture the first page."
                          : `${effectiveProvider.name} reported no keys. Values are never loaded until a key page is requested.`
                    }
                    action={
                      appliedSearch.length > 0 ? (
                        <Button variant="secondary" size="sm" onClick={() => setSearchInput("")}>
                          Clear search
                        </Button>
                      ) : !isDemo && isLive ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void refetchKeys()}
                          disabled={keysQuery.isFetching}
                        >
                          <RefreshCw aria-hidden="true" className="size-3.5" />
                          Refresh
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <div className="min-h-0 flex-1 overflow-auto" data-testid="storage-table">
                    <table className="w-full table-fixed border-collapse text-[11px]">
                      <thead className="sticky top-0 z-10 bg-surface">
                        <tr className="border-b border-border text-left font-mono text-[9px] uppercase tracking-[0.04em] text-muted">
                          <th scope="col" className="w-[30%] px-2 py-1.5 font-semibold">
                            Key
                          </th>
                          <th scope="col" className="px-2 py-1.5 font-semibold">
                            Value preview
                          </th>
                          <th scope="col" className="w-[104px] px-2 py-1.5 font-semibold">
                            Type
                          </th>
                          <th scope="col" className="w-[76px] px-2 py-1.5 text-right font-semibold">
                            Size
                          </th>
                          <th scope="col" className="w-[132px] px-2 py-1.5 font-semibold">
                            Flags
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {page.keys.map((row) => (
                          <KeyRow
                            key={row.key}
                            row={row}
                            selected={row.key === selectedKey}
                            onSelect={() => {
                              setSelectedKey(row.key);
                              setInspectorOpen(true);
                            }}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </section>
        </div>

        {effectiveProvider && inspectorOpen ? (
          <ResizableInspector
            testId="storage-inspector"
            title="Storage detail"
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
            <StorageDetail
              provider={effectiveProvider}
              selectedKey={selectedKey}
              detail={detail}
              isLoading={selectedKey !== null && !isDemo && detailQuery.isPending}
              error={
                selectedKey !== null && !isDemo && detailQuery.isError
                  ? describeError(
                      detailQuery.error,
                      "The storage value could not be read from local storage or the connected application.",
                    )
                  : null
              }
              isLive={isLive}
              isDemo={isDemo}
              capabilityAvailable={sessionSupportsStorage}
              onRetry={() => void refetchDetail()}
              onMutate={(params) => {
                const { operation, key, valueType, value } = params;
                return runMutation({ operation, key, valueType, value });
              }}
            />
          </ResizableInspector>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <PageHeader
        title="Storage"
        badge={badge}
        subtitleMono
        description={formatStorageHeadline(selectedSession, isDemo, isLive)}
        actions={
          <>
            {resolvedValue ? (
              <Select
                ariaLabel="Select storage session"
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
                aria-label="Select storage session"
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
                    ? "Storage persistence requires the native desktop app."
                    : isLive && !sessionSupportsStorage
                      ? "The connected application did not report storage capability."
                      : isLive
                        ? "Refresh providers and fetch the current key page lazily from the connected app"
                        : "Refresh captured storage metadata from local storage"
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
                  (isLive && !sessionSupportsStorage)
                }
                aria-label="Refresh storage inspector"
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
            <Button
              variant="secondary"
              size="sm"
              disabled={!resolvedValue || isDemo || !isDesktop || exporting}
              aria-label="Export storage"
              onClick={() => void handleExport()}
              className="h-[30px] gap-1.5 px-2.5"
            >
              <Download aria-hidden="true" className="size-3.5" />
              {exporting ? "Exporting…" : "Export"}
            </Button>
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

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent closeLabel="Cancel add storage key">
          <DialogHeader
            title="Add storage key"
            description="Writes a new allowlisted key to the registered provider in the running application. The connected adapter validates the key, type, value and allowlist again."
          />
          <DialogBody className="grid gap-3">
            <FieldList
              style="inspector"
              fields={[
                {
                  label: "Provider",
                  value: effectiveProvider
                    ? `${effectiveProvider.name} (${effectiveProvider.providerId})`
                    : "None",
                },
                { label: "Writable types", value: writableTypeOptions.join(", ") || "None" },
              ]}
            />
            <label className="grid gap-1 text-[11px] leading-4 text-secondary">
              Key
              <Input
                aria-label="Storage key"
                value={addKey}
                onChange={(event) => setAddKey(event.target.value)}
                placeholder="allowlisted.key"
                className="font-mono"
              />
            </label>
            <label className="grid gap-1 text-[11px] leading-4 text-secondary">
              Value type
              <Select
                ariaLabel="Storage value type"
                value={addType}
                onValueChange={(value) => {
                  setAddType(value as StorageWriteType);
                  setAddDraft(value === "boolean" ? "true" : "");
                }}
                options={writableTypeOptions.map((type) => ({
                  value: type,
                  label: typeLabel(type),
                }))}
              />
            </label>
            <label className="grid gap-1 text-[11px] leading-4 text-secondary">
              Value
              {addType === "string" ? (
                <textarea
                  aria-label="Storage value"
                  value={addDraft}
                  onChange={(event) => setAddDraft(event.target.value)}
                  rows={3}
                  maxLength={4096}
                  className="w-full resize-y rounded-[4px] border border-border bg-background px-2.5 py-1.5 font-mono text-[12px] text-foreground outline-none focus-visible:border-primary"
                />
              ) : addType === "boolean" ? (
                <Select
                  ariaLabel="Storage value"
                  value={addDraft === "false" ? "false" : "true"}
                  onValueChange={setAddDraft}
                  options={[
                    { value: "true", label: "true" },
                    { value: "false", label: "false" },
                  ]}
                />
              ) : (
                <Input
                  aria-label="Storage value"
                  value={addDraft}
                  inputMode="decimal"
                  onChange={(event) => setAddDraft(event.target.value)}
                  className="font-mono"
                />
              )}
            </label>
            {addError ? (
              <div
                role="alert"
                className="rounded-[4px] border border-error/40 bg-error/10 px-2.5 py-1.5 text-[11px] leading-4 text-error"
              >
                {addError}
              </div>
            ) : (
              <p className="text-[10px] leading-4 text-muted">
                Only keys listed in the provider allowlist are accepted. Use synthetic test keys
                only.
              </p>
            )}
            <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-surface p-2.5 text-[11px] leading-4 text-warning">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              Only confirm if you intend to write to the running application&apos;s storage.
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAddOpen(false)}
              disabled={addApplying}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void submitAdd()}
              disabled={addApplying}
            >
              {addApplying ? "Adding…" : "Add key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent closeLabel="Cancel clear storage provider">
          <DialogHeader
            title="Clear this storage provider?"
            description="This deletes every key in the selected registered provider through the connected SDK. Other providers and devices are not touched."
          />
          <DialogBody className="grid gap-3">
            <FieldList
              style="inspector"
              fields={[
                {
                  label: "Provider",
                  value: effectiveProvider
                    ? `${effectiveProvider.name} (${effectiveProvider.providerId})`
                    : "None",
                },
                {
                  label: "Adapter",
                  value: effectiveProvider?.adapter ?? "None",
                },
              ]}
            />
            {clearError ? (
              <div
                role="alert"
                className="rounded-[4px] border border-error/40 bg-error/10 px-2.5 py-1.5 text-[11px] leading-4 text-error"
              >
                {clearError}
              </div>
            ) : (
              <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-surface p-2.5 text-[11px] leading-4 text-warning">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Destructive action: clearing removes all keys in this provider. Use synthetic
                storage during development only.
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setClearOpen(false)}
              disabled={clearApplying}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="border-error bg-error text-primary-foreground hover:border-error hover:bg-error hover:opacity-90"
              onClick={() => void submitClear()}
              disabled={clearApplying}
            >
              {clearApplying ? "Clearing…" : "Clear provider"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
