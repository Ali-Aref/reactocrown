import {
  AlertTriangle,
  Braces,
  History,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import type { JsonValue } from "@reactocrown/protocol";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import {
  formatQueryMillis,
  mutationStatusBadge,
  queryFetchBadge,
  queryStateBadge,
  queryStatusBadge,
} from "@/features/queries/query-format";
import {
  formatQueryKey,
  type MutationDetailRecord,
  type MutationSummary,
  type QueryCacheAction,
  type QueryDetailRecord,
  type QueryInspectorSnapshot,
  type QuerySummary,
} from "@/features/queries/query-types";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

interface QueryDetailProps {
  integration: QueryInspectorSnapshot["integration"];
  tab: "queries" | "mutations";
  selectedQuery: QuerySummary | null;
  selectedMutation: MutationSummary | null;
  queryDetail: QueryDetailRecord | null;
  mutationDetail: MutationDetailRecord | null;
  isLoading: boolean;
  error: string | null;
  isLive: boolean;
  isDemo: boolean;
  capabilityAvailable: boolean;
  onRetry: () => void;
  onAction: (action: QueryCacheAction) => Promise<{ ok: boolean; error?: string }>;
}

const CACHE_ACTION_LABELS: Record<QueryCacheAction, string> = {
  refetch: "Refetch",
  invalidate: "Invalidate",
  reset: "Reset",
  remove: "Remove from cache",
};

function jsonText(value: JsonValue | null): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2) ?? String(value);
}

function DetailValue({
  value,
  label,
  present,
  emptyTitle,
  emptyDescription,
  truncated,
  bytes,
}: {
  value: JsonValue | null;
  label: string;
  present: boolean;
  emptyTitle: string;
  emptyDescription: string;
  truncated?: boolean;
  bytes?: number;
}) {
  if (!present) {
    return <EmptyState compact icon={Braces} title={emptyTitle} description={emptyDescription} />;
  }
  const raw = jsonText(value);
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-[0.05em] text-muted">{label}</span>
        <CopyButton text={raw} label={label} />
      </div>
      <JsonView value={value} />
      {truncated ? (
        <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-background p-2.5 text-[11px] leading-4 text-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          The captured value was bounded or truncated before transmission
          {bytes !== undefined ? ` (${formatBytes(bytes)} captured)` : ""}. Fetching the live detail
          again captures the current bounded value only.
        </div>
      ) : null}
    </div>
  );
}

function IntegrationOverview({
  integration,
  isLive,
  isDemo,
}: {
  integration: QueryInspectorSnapshot["integration"];
  isLive: boolean;
  isDemo: boolean;
}) {
  if (!integration) {
    return (
      <EmptyState
        icon={History}
        title="No integration metadata selected"
        description="Select a query or mutation after the connected TanStack QueryClient registers integration metadata."
      />
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <div className="flex items-center gap-2 text-[11px] leading-4 text-muted">
        <History aria-hidden="true" className="size-3.5 shrink-0" />
        Select a query or mutation in the list to inspect lazily captured cache data and metadata.
      </div>
      <FieldList
        style="inspector"
        fields={[
          {
            label: "Mode",
            value: isDemo
              ? "Demo fixture (fictional, read-only)"
              : isLive
                ? "Live · queries capability reported"
                : "History · read-only",
          },
          {
            label: "Tracked queries",
            value: `${integration.capturedQueries.toLocaleString()}${integration.queriesTruncated ? " · truncated" : ""}`,
          },
          {
            label: "Tracked mutations",
            value: `${integration.capturedMutations.toLocaleString()}${integration.mutationsTruncated ? " · truncated" : ""}`,
          },
          {
            label: "Allowed actions",
            value:
              integration.actions.length > 0
                ? integration.actions.join(", ")
                : "None (read-only inspection)",
          },
          {
            label: "Updated",
            value:
              integration.updatedAtMs > 0
                ? formatFullTimestampMs(integration.updatedAtMs)
                : "Not captured",
          },
        ]}
      />
      <div
        className={cn(
          "rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4",
          integration.actions.length > 0 ? "text-secondary" : "text-muted",
        )}
      >
        {integration.actions.length > 0
          ? "Cache actions are explicitly allowlisted by the connected QueryClient integration. Destructive actions require confirmation; results are tied to the selected query and never retry automatically."
          : "Read-only inspection. Cache actions are disabled unless the connected client explicitly enables them."}
      </div>
      {integration.queriesTruncated || integration.mutationsTruncated ? (
        <div className="flex items-start gap-1.5 rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          The connected client tracks more entries than the configured cap. Only active and most
          recent metadata rows are tracked to keep updates bounded.
        </div>
      ) : null}
    </div>
  );
}

export function QueryDetail({
  integration,
  tab,
  selectedQuery,
  selectedMutation,
  queryDetail,
  mutationDetail,
  isLoading,
  error,
  isLive,
  isDemo,
  capabilityAvailable,
  onRetry,
  onAction,
}: QueryDetailProps) {
  const [runningAction, setRunningAction] = useState<QueryCacheAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"reset" | "remove" | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  if (tab === "mutations") {
    if (!selectedMutation) {
      return <IntegrationOverview integration={integration} isLive={isLive} isDemo={isDemo} />;
    }
    if (isLoading) {
      return (
        <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          Loading mutation detail…
        </div>
      );
    }
    if (error) {
      return (
        <EmptyState
          icon={AlertTriangle}
          title="Mutation detail unavailable"
          description={error}
          action={
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Retry
            </Button>
          }
        />
      );
    }
    const keyText = selectedMutation.mutationKey
      ? formatQueryKey(selectedMutation.mutationKey)
      : "(no mutation key)";
    if (!mutationDetail) {
      return (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.05em] text-muted">
              Selected mutation
            </div>
            <div className="break-all font-mono text-[12px] leading-[18px] text-foreground">
              {keyText}
            </div>
            <div className="mt-0.5 break-all font-mono text-[10px] text-muted">
              {selectedMutation.mutationId}
            </div>
          </div>
          <FieldList
            style="inspector"
            fields={[
              { label: "Status", value: selectedMutation.status },
              { label: "Paused", value: selectedMutation.paused ? "Yes" : "No" },
              {
                label: "Submitted",
                value:
                  selectedMutation.submittedAt > 0
                    ? formatFullTimestampMs(selectedMutation.submittedAt)
                    : "Never",
              },
              { label: "Failures", value: String(selectedMutation.failureCount) },
              { label: "Has variables", value: selectedMutation.hasVariables ? "Yes" : "No" },
              { label: "Has data", value: selectedMutation.hasData ? "Yes" : "No" },
              { label: "Has error", value: selectedMutation.hasError ? "Yes" : "No" },
            ]}
          />
          <EmptyState
            compact
            icon={History}
            title="Mutation detail not captured"
            description="Only bounded metadata was captured for this historical mutation. Open the session while live to capture variables, result data and errors lazily."
          />
          <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
            {isDemo
              ? "Demo fixture is fictional and read-only. Mutation controls are unavailable."
              : "Historical sessions are read-only. Mutation replay is unavailable."}
          </div>
        </div>
      );
    }
    const mutationBadge = mutationStatusBadge(mutationDetail.status);
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        <div className="flex items-start gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="text-[10px] uppercase tracking-[0.05em] text-muted">Mutation key</div>
            <div className="break-all font-mono text-[12px] leading-[18px] text-foreground">
              {keyText}
            </div>
          </div>
          <CopyButton text={keyText} label="mutation key" />
          <CopyButton text={mutationDetail.mutationId} label="mutation id" />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={mutationBadge.tone} className="font-mono uppercase tracking-[0.04em]">
            {mutationBadge.label}
          </Badge>
          {mutationDetail.paused ? (
            <Badge tone="warning" className="font-mono uppercase tracking-[0.04em]">
              Paused
            </Badge>
          ) : null}
          <Badge
            tone={isLive ? "info" : "neutral"}
            className="font-mono uppercase tracking-[0.04em]"
          >
            {isLive ? "Live" : "History · read-only"}
          </Badge>
        </div>

        <FieldList
          style="inspector"
          fields={[
            { label: "Mutation ID", value: mutationDetail.mutationId },
            { label: "Status", value: mutationDetail.status },
            { label: "Paused", value: mutationDetail.paused ? "Yes" : "No" },
            {
              label: "Submitted",
              value:
                mutationDetail.submittedAt > 0
                  ? formatFullTimestampMs(mutationDetail.submittedAt)
                  : "Never",
            },
            { label: "Failures", value: String(mutationDetail.failureCount) },
            {
              label: "Variables",
              value: `${formatBytes(mutationDetail.variablesBytes)}${mutationDetail.variablesTruncated ? " · truncated" : ""}`,
            },
            {
              label: "Data",
              value: `${formatBytes(mutationDetail.dataBytes)}${mutationDetail.dataTruncated ? " · truncated" : ""}`,
            },
            { label: "Captured", value: formatFullTimestampMs(mutationDetail.capturedAtMs) },
          ]}
        />

        <Tabs defaultValue="variables" className="min-h-0 gap-2">
          <TabsList aria-label="Mutation detail view" className="h-8 border-b border-border px-0">
            <TabsTrigger value="variables">Variables</TabsTrigger>
            <TabsTrigger value="data">Data</TabsTrigger>
            <TabsTrigger value="error">Error</TabsTrigger>
          </TabsList>
          <TabsContent value="variables" className="min-h-0">
            <DetailValue
              value={mutationDetail.variables}
              label="variables"
              present={mutationDetail.hasVariables}
              emptyTitle="No variables captured"
              emptyDescription="This mutation was submitted without variables."
              truncated={mutationDetail.variablesTruncated}
              bytes={mutationDetail.variablesBytes}
            />
          </TabsContent>
          <TabsContent value="data" className="min-h-0">
            <DetailValue
              value={mutationDetail.data}
              label="data"
              present={mutationDetail.hasData}
              emptyTitle="No result data"
              emptyDescription="The mutation is pending, paused, or failed before returning data."
              truncated={mutationDetail.dataTruncated}
              bytes={mutationDetail.dataBytes}
            />
          </TabsContent>
          <TabsContent value="error" className="min-h-0">
            <DetailValue
              value={mutationDetail.error}
              label="error"
              present={mutationDetail.hasError}
              emptyTitle="No error recorded"
              emptyDescription="The mutation did not report an error."
              truncated={mutationDetail.errorTruncated}
            />
          </TabsContent>
        </Tabs>

        <section
          aria-label="Mutation inspection note"
          className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted"
        >
          Mutations are read-only. ReactoCrown never re-executes or replays mutations; only captured
          variables, data and errors can be inspected.
        </section>
      </div>
    );
  }

  if (!selectedQuery) {
    return <IntegrationOverview integration={integration} isLive={isLive} isDemo={isDemo} />;
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 font-mono text-[11px] text-muted">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Loading query detail…
      </div>
    );
  }

  if (error) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Query detail unavailable"
        description={error}
        action={
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        }
      />
    );
  }

  const keyText = formatQueryKey(selectedQuery.queryKey);
  if (!queryDetail) {
    const summaryState = queryStateBadge(selectedQuery);
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.05em] text-muted">Selected query</div>
          <div className="break-all font-mono text-[12px] leading-[18px] text-foreground">
            {keyText}
          </div>
          <div className="mt-0.5 break-all font-mono text-[10px] text-muted">
            {selectedQuery.queryId}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={summaryState.tone} className="font-mono uppercase tracking-[0.04em]">
            {summaryState.label}
          </Badge>
          <Badge
            tone={queryStatusBadge(selectedQuery.status).tone}
            className="font-mono uppercase tracking-[0.04em]"
          >
            {queryStatusBadge(selectedQuery.status).label}
          </Badge>
          <Badge
            tone={queryFetchBadge(selectedQuery.fetchStatus).tone}
            className="font-mono uppercase tracking-[0.04em]"
          >
            {queryFetchBadge(selectedQuery.fetchStatus).label}
          </Badge>
        </div>
        <FieldList
          style="inspector"
          fields={[
            { label: "Observers", value: String(selectedQuery.observerCount) },
            {
              label: "Last updated",
              value:
                selectedQuery.dataUpdatedAt > 0
                  ? formatFullTimestampMs(selectedQuery.dataUpdatedAt)
                  : "Never",
            },
            {
              label: "Error updated",
              value:
                selectedQuery.errorUpdatedAt > 0
                  ? formatFullTimestampMs(selectedQuery.errorUpdatedAt)
                  : "Never",
            },
          ]}
        />
        <EmptyState
          compact
          icon={History}
          title="Query detail not captured"
          description="Only bounded metadata was captured for this historical query. Open the session while live to fetch cached data, errors and configuration lazily."
        />
        <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
          {isDemo
            ? "Demo fixture is fictional and read-only. Query cache actions are unavailable."
            : "Historical sessions are read-only. Query cache actions are unavailable."}
        </div>
      </div>
    );
  }

  const state = queryStateBadge(queryDetail);
  const status = queryStatusBadge(queryDetail.status);
  const fetch = queryFetchBadge(queryDetail.fetchStatus);

  const readOnlyReason = (() => {
    if (isDemo) {
      return "Demo fixture is fictional and read-only. Query cache actions are unavailable.";
    }
    if (!isLive) {
      return "Historical sessions are read-only. Query cache actions are unavailable.";
    }
    if (!capabilityAvailable) {
      return "The connected application did not report TanStack Query capability.";
    }
    if (!integration) {
      return "Query integration metadata is unavailable for this session.";
    }
    return null;
  })();

  const actionUnavailableReason = (action: QueryCacheAction): string | null => {
    if (readOnlyReason) {
      return readOnlyReason;
    }
    if (!integration?.actions.includes(action)) {
      return "This cache action is not enabled by the connected application.";
    }
    return null;
  };

  const startAction = async (action: QueryCacheAction) => {
    const reason = actionUnavailableReason(action);
    if (reason || runningAction !== null) {
      if (reason) {
        setActionError(reason);
      }
      return;
    }
    setActionError(null);
    if (action === "reset" || action === "remove") {
      setDialogError(null);
      setConfirmAction(action);
      return;
    }
    setRunningAction(action);
    try {
      const result = await onAction(action);
      if (!result.ok) {
        setActionError(result.error ?? `${CACHE_ACTION_LABELS[action]} failed.`);
      }
    } finally {
      setRunningAction(null);
    }
  };

  const confirmDestructiveAction = async () => {
    if (!confirmAction || runningAction !== null) {
      return;
    }
    const action = confirmAction;
    setDialogError(null);
    setRunningAction(action);
    try {
      const result = await onAction(action);
      if (!result.ok) {
        setDialogError(result.error ?? `${CACHE_ACTION_LABELS[action]} failed.`);
        return;
      }
      setConfirmAction(null);
    } finally {
      setRunningAction(null);
    }
  };

  const actionButtons: Array<{
    action: QueryCacheAction;
    icon: typeof RefreshCw;
    destructive?: boolean;
  }> = [
    { action: "refetch", icon: RefreshCw },
    { action: "invalidate", icon: XCircle },
    { action: "reset", icon: RotateCcw, destructive: true },
    { action: "remove", icon: Trash2, destructive: true },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-[0.05em] text-muted">Query key</div>
          <div className="break-all font-mono text-[12px] leading-[18px] text-foreground">
            {keyText}
          </div>
        </div>
        <CopyButton text={keyText} label="query key" />
        <CopyButton text={queryDetail.queryId} label="query id" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={state.tone} className="font-mono uppercase tracking-[0.04em]">
          {state.label}
        </Badge>
        <Badge tone={status.tone} className="font-mono uppercase tracking-[0.04em]">
          {status.label}
        </Badge>
        <Badge tone={fetch.tone} className="font-mono uppercase tracking-[0.04em]">
          {fetch.label}
        </Badge>
        {queryDetail.invalidated ? (
          <Badge tone="warning" className="font-mono uppercase tracking-[0.04em]">
            Invalidated
          </Badge>
        ) : null}
        <Badge tone={isLive ? "info" : "neutral"} className="font-mono uppercase tracking-[0.04em]">
          {isLive ? "Live" : "History · read-only"}
        </Badge>
      </div>

      <FieldList
        style="inspector"
        fields={[
          { label: "Query ID", value: queryDetail.queryId },
          { label: "Status", value: queryDetail.status },
          { label: "Fetch status", value: queryDetail.fetchStatus },
          { label: "Fresh / stale", value: queryDetail.stale ? "Stale" : "Fresh" },
          { label: "Active", value: queryDetail.active ? "Yes" : "No" },
          { label: "Observers", value: String(queryDetail.observerCount) },
          {
            label: "Last updated",
            value:
              queryDetail.dataUpdatedAt > 0
                ? formatFullTimestampMs(queryDetail.dataUpdatedAt)
                : "Never",
          },
          {
            label: "Error updated",
            value:
              queryDetail.errorUpdatedAt > 0
                ? formatFullTimestampMs(queryDetail.errorUpdatedAt)
                : "Never",
          },
          { label: "Fetch failures", value: String(queryDetail.fetchFailureCount) },
          {
            label: "Cached data",
            value: `${formatBytes(queryDetail.dataBytes)}${queryDetail.dataTruncated ? " · truncated" : ""}`,
          },
          { label: "Captured", value: formatFullTimestampMs(queryDetail.capturedAtMs) },
        ]}
      />

      <Tabs defaultValue="data" className="min-h-0 gap-2">
        <TabsList aria-label="Query detail view" className="h-8 border-b border-border px-0">
          <TabsTrigger value="data">Cached data</TabsTrigger>
          <TabsTrigger value="error">Error</TabsTrigger>
          <TabsTrigger value="config">Configuration</TabsTrigger>
        </TabsList>
        <TabsContent value="data" className="min-h-0">
          <DetailValue
            value={queryDetail.data}
            label="cached data"
            present={queryDetail.hasData}
            emptyTitle="No cached data"
            emptyDescription="The query is pending or failed before resolving; cached data was not present at capture."
            truncated={queryDetail.dataTruncated}
            bytes={queryDetail.dataBytes}
          />
        </TabsContent>
        <TabsContent value="error" className="min-h-0">
          <DetailValue
            value={queryDetail.error}
            label="error"
            present={queryDetail.hasError}
            emptyTitle="No error captured"
            emptyDescription="The query did not report an error in its cached state."
            truncated={queryDetail.errorTruncated}
          />
        </TabsContent>
        <TabsContent value="config" className="min-h-0">
          <FieldList
            style="inspector"
            fields={[
              {
                label: "staleTime",
                value: formatQueryMillis(queryDetail.config.staleTimeMs),
              },
              {
                label: "gcTime",
                value: formatQueryMillis(queryDetail.config.gcTimeMs),
              },
              {
                label: "retry",
                value:
                  queryDetail.config.retry !== undefined
                    ? String(queryDetail.config.retry)
                    : "Not reported",
              },
              {
                label: "refetchOnWindowFocus",
                value:
                  queryDetail.config.refetchOnWindowFocus !== undefined
                    ? queryDetail.config.refetchOnWindowFocus
                      ? "true"
                      : "false"
                    : "Not reported",
              },
              {
                label: "networkMode",
                value: queryDetail.config.networkMode ?? "Not reported",
              },
            ]}
          />
        </TabsContent>
      </Tabs>

      <section
        aria-label="Query cache actions"
        className="rounded-[4px] border border-border bg-background p-2.5"
      >
        <div className="grid gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold leading-4 text-foreground">
                Explicitly allowlisted cache actions
              </div>
              <div className="text-[10px] leading-4 text-muted">
                Runs against the selected query in the connected cache only. Destructive actions
                require confirmation and never retry automatically.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {actionButtons.map(({ action, icon: Icon }) => {
                const reason = actionUnavailableReason(action);
                return (
                  <span
                    key={action}
                    title={reason ?? `Run ${CACHE_ACTION_LABELS[action]} for this query`}
                  >
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={reason !== null || runningAction !== null}
                      aria-label={CACHE_ACTION_LABELS[action]}
                      onClick={() => void startAction(action)}
                    >
                      <Icon
                        aria-hidden="true"
                        className={cn(
                          "size-3.5",
                          runningAction === action && "motion-safe:animate-spin",
                        )}
                      />
                      {runningAction === action
                        ? `${CACHE_ACTION_LABELS[action]}…`
                        : CACHE_ACTION_LABELS[action]}
                    </Button>
                  </span>
                );
              })}
            </div>
          </div>
          {readOnlyReason ? (
            <div className="text-[11px] leading-4 text-muted">{readOnlyReason}</div>
          ) : integration && integration.actions.length === 0 ? (
            <div className="text-[10px] leading-4 text-muted">
              No cache actions are enabled by the connected application.
            </div>
          ) : integration ? (
            <div className="text-[10px] leading-4 text-muted">
              Enabled by client: {integration.actions.join(", ")}
            </div>
          ) : null}
          {actionError ? (
            <div
              role="alert"
              className="rounded-[4px] border border-error/40 bg-error/10 px-2.5 py-1.5 text-[11px] leading-4 text-error"
            >
              {actionError}
            </div>
          ) : null}
        </div>
      </section>

      <Dialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open && runningAction === null) {
            setConfirmAction(null);
            setDialogError(null);
          }
        }}
      >
        <DialogContent
          closeLabel={confirmAction === "remove" ? "Cancel query removal" : "Cancel query reset"}
        >
          <DialogHeader
            title={
              confirmAction === "remove" ? "Remove query from cache?" : "Reset selected query?"
            }
            description={
              confirmAction === "remove"
                ? "This removes the query entry from the connected application's QueryClient cache. Components observing it will refetch or go pending according to their options."
                : "This resets the query to its initial state in the connected application's cache and cancels in-flight work. Cached data for this query is discarded."
            }
          />
          <DialogBody className="grid gap-3">
            <FieldList
              style="inspector"
              fields={[
                { label: "Query key", value: keyText },
                { label: "Query ID", value: queryDetail.queryId },
                { label: "Status", value: queryDetail.status },
                { label: "Fetch status", value: queryDetail.fetchStatus },
              ]}
            />
            {dialogError ? (
              <div
                role="alert"
                className="rounded-[4px] border border-error/40 bg-error/10 px-2.5 py-1.5 text-[11px] leading-4 text-error"
              >
                {dialogError}
              </div>
            ) : (
              <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-surface p-2.5 text-[11px] leading-4 text-warning">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Destructive action: this changes the running application cache. Only confirm for
                development sessions you intend to inspect.
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              disabled={runningAction !== null}
              onClick={() => {
                setConfirmAction(null);
                setDialogError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="border-error bg-error text-primary-foreground hover:border-error hover:bg-error hover:opacity-90"
              disabled={runningAction !== null}
              onClick={() => void confirmDestructiveAction()}
            >
              {runningAction === confirmAction
                ? "Applying…"
                : confirmAction === "remove"
                  ? "Remove query"
                  : "Reset query"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
