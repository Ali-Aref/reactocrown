import { usePreferencesStore } from "@/app/preferences-store";
import { AlertTriangle, Braces, History, MapPin } from "lucide-react";
import type { JsonValue } from "@reactocrown/protocol";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { FieldList } from "@/components/FieldList";
import { JsonView } from "@/components/JsonView";
import { Badge } from "@/components/ui/badge";
import { formatFullTimestampMs } from "@/features/logs/log-format";
import {
  actionKindBadge,
  formatHistoryTransition,
  formatRouteLabel,
  navigatorTypeLabel,
  nodeKindLabel,
  providerLabel,
} from "@/features/navigation/navigation-format";
import type {
  NavigationHistoryEntry,
  NavigationInspectorSnapshot,
  NavigationNodeRecord,
} from "@/features/navigation/navigation-types";
import { cn } from "@/lib/utils";

interface NavigationDetailProps {
  integration: NavigationInspectorSnapshot["integration"];
  state: NavigationInspectorSnapshot["state"];
  selectedNode: NavigationNodeRecord | null;
  history: readonly NavigationHistoryEntry[];
  isLive: boolean;
  isDemo: boolean;
}

const SENSITIVE_VALUES_COPY = {
  reveal:
    "Sensitive parameter keys and configured secrets are shown because Show sensitive values is on. Values marked [redacted] were captured while it was off.",
  mask: "Sensitive parameter keys and configured secrets are masked because Show sensitive values is off; masked values show as [redacted].",
} as const;

function jsonText(value: JsonValue | null): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2) ?? String(value);
}

function hasParams(node: NavigationNodeRecord): boolean {
  return node.params !== null && node.params !== undefined;
}

function providerNotes(provider: string): string {
  if (provider === "expo-router") {
    return "Expo Router integration reads the supported useRootNavigationState() and usePathname() hooks. Stack and tab indices are shown only when present in the captured state; missing metadata is not invented.";
  }
  return "React Navigation integration reads the explicitly attached NavigationContainer ref. Stack and tab details appear only when the attached router state reports them.";
}

function Overview({
  integration,
  state,
  history,
  isLive,
  isDemo,
}: {
  integration: NavigationInspectorSnapshot["integration"];
  state: NavigationInspectorSnapshot["state"];
  history: readonly NavigationHistoryEntry[];
  isLive: boolean;
  isDemo: boolean;
}) {
  if (!integration) {
    return (
      <EmptyState
        icon={History}
        title="No navigation integration captured"
        description="Connect an application that registers @reactocrown/navigation and reports the navigation capability to inspect its current route hierarchy."
      />
    );
  }
  const current = state?.nodes.find((node) => node.nodeId === state.currentRouteId) ?? null;
  const previous = state?.previousRouteId
    ? (state.nodes.find((node) => node.nodeId === state.previousRouteId) ?? null)
    : null;
  const latestTransition = history[0] ?? null;
  const previousLabel = previous
    ? formatRouteLabel(previous)
    : latestTransition && latestTransition.kind !== "initial"
      ? latestTransition.fromPath
        ? `${latestTransition.fromLabel ?? "Unknown"} · ${latestTransition.fromPath}`
        : (latestTransition.fromLabel ?? "Not reported")
      : "None captured";
  const flagLabel = (available: boolean) => (available ? "Available" : "Not reported");

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <div className="flex items-center gap-2 text-[11px] leading-4 text-muted">
        <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
        Select a route or navigator in the hierarchy or history to inspect its parameters and
        metadata.
      </div>
      <FieldList
        style="inspector"
        fields={[
          {
            label: "Mode",
            value: isDemo
              ? "Demo fixture (fictional, read-only)"
              : isLive
                ? "Live application (read-only inspection)"
                : "Historical session (read-only)",
          },
          { label: "Provider", value: providerLabel(integration.provider) },
          {
            label: "Current route",
            value: current ? formatRouteLabel(current) : "Not reported",
          },
          { label: "Previous route", value: previousLabel },
          {
            label: "Hierarchy",
            value: integration.hierarchy ? flagLabel(true) : flagLabel(false),
          },
          { label: "Stack details", value: flagLabel(integration.stack) },
          { label: "Tab details", value: flagLabel(integration.tabs) },
          { label: "Route params", value: flagLabel(integration.params) },
          {
            label: "Captured nodes",
            value: integration.capturedNodes.toLocaleString(),
          },
          {
            label: "History entries",
            value: `${integration.capturedHistory.toLocaleString()}${state?.routesTruncated ? " · route tree truncated" : ""}`,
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
      {state?.routesTruncated ? (
        <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-background p-2.5 text-[11px] leading-4 text-warning">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          The captured route hierarchy exceeded client or storage bounds. Only the active path and
          bounded remaining nodes are shown; omitted routes are not inferred.
        </div>
      ) : null}
      <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
        {providerNotes(integration.provider)}
      </div>
      <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
        Navigation inspection is read-only. ReactoCrown never triggers navigation actions in the
        connected application during the MVP, and historical sessions cannot navigate.
      </div>
    </div>
  );
}

export function NavigationDetail({
  integration,
  state,
  selectedNode,
  history,
  isLive,
  isDemo,
}: NavigationDetailProps) {
  const revealSensitiveValues = usePreferencesStore(
    (state) => state.preferences.revealSensitiveValues,
  );
  if (!selectedNode || !state) {
    return (
      <Overview
        integration={integration}
        state={state}
        history={history}
        isLive={isLive}
        isDemo={isDemo}
      />
    );
  }

  const nodeById = new Map(state.nodes.map((node) => [node.nodeId, node]));
  const ancestors: NavigationNodeRecord[] = [];
  let cursor = selectedNode.parentId ? nodeById.get(selectedNode.parentId) : undefined;
  let guard = 0;
  while (cursor && guard < 32) {
    ancestors.unshift(cursor);
    cursor = cursor.parentId ? nodeById.get(cursor.parentId) : undefined;
    guard += 1;
  }
  const children = state.nodes.filter((node) => node.parentId === selectedNode.nodeId);
  const isCurrent = selectedNode.nodeId === state.currentRouteId;
  const isPrevious = selectedNode.nodeId === state.previousRouteId;
  const routeHistory = history
    .filter(
      (entry) =>
        entry.toRouteId === selectedNode.nodeId ||
        entry.fromPath === selectedNode.path ||
        entry.fromLabel === selectedNode.name,
    )
    .slice(0, 4);
  const paramsText = hasParams(selectedNode) ? jsonText(selectedNode.params) : "null";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-[0.05em] text-muted">
            {nodeKindLabel(selectedNode)}
          </div>
          <div className="break-all text-[13px] font-medium leading-[18px] text-foreground">
            {selectedNode.name}
          </div>
          {selectedNode.path ? (
            <div className="mt-0.5 break-all font-mono text-[11px] text-secondary">
              {selectedNode.path}
            </div>
          ) : null}
          <div className="mt-0.5 break-all font-mono text-[10px] text-muted">
            {selectedNode.nodeId}
          </div>
        </div>
        <CopyButton text={selectedNode.name} label="route name" />
        {selectedNode.path ? <CopyButton text={selectedNode.path} label="route path" /> : null}
        <CopyButton text={selectedNode.nodeId} label="node id" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {isCurrent ? (
          <Badge tone="success" className="font-mono uppercase tracking-[0.04em]">
            Current
          </Badge>
        ) : null}
        {selectedNode.active ? (
          <Badge tone="info" className="font-mono uppercase tracking-[0.04em]">
            Active path
          </Badge>
        ) : null}
        {isPrevious ? (
          <Badge tone="warning" className="font-mono uppercase tracking-[0.04em]">
            Previous
          </Badge>
        ) : null}
        {selectedNode.kind === "navigator" ? (
          <Badge tone="neutral" className="font-mono uppercase tracking-[0.04em]">
            {navigatorTypeLabel(selectedNode.navigatorType)}
          </Badge>
        ) : null}
        <Badge tone={isLive ? "info" : "neutral"} className="font-mono uppercase tracking-[0.04em]">
          {isDemo ? "Demo · read-only" : isLive ? "Live" : "History · read-only"}
        </Badge>
      </div>

      {ancestors.length > 0 ? (
        <div className="rounded-[4px] border border-border bg-background p-2.5">
          <div className="text-[10px] uppercase tracking-[0.05em] text-muted">Hierarchy</div>
          <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[10px] text-secondary">
            {ancestors.map((ancestor, index) => (
              <span key={ancestor.nodeId} className="inline-flex items-center gap-1">
                {index > 0 ? (
                  <span aria-hidden="true" className="text-muted">
                    /
                  </span>
                ) : null}
                <span className={cn(ancestor.active ? "text-foreground" : "text-muted")}>
                  {ancestor.name}
                </span>
              </span>
            ))}
            {ancestors.length > 0 ? (
              <span aria-hidden="true" className="text-muted">
                /
              </span>
            ) : null}
            <span className="text-foreground">{selectedNode.name}</span>
          </div>
        </div>
      ) : null}

      <FieldList
        style="inspector"
        fields={[
          { label: "Node ID", value: selectedNode.nodeId },
          { label: "Kind", value: nodeKindLabel(selectedNode) },
          ...(selectedNode.kind === "navigator"
            ? [{ label: "Navigator type", value: navigatorTypeLabel(selectedNode.navigatorType) }]
            : []),
          {
            label: "Parent",
            value: selectedNode.parentId
              ? (nodeById.get(selectedNode.parentId)?.name ?? selectedNode.parentId)
              : "Root",
          },
          { label: "Depth", value: String(selectedNode.depth) },
          { label: "Path", value: selectedNode.path ?? "Not reported" },
          { label: "On active path", value: selectedNode.active ? "Yes" : "No" },
          { label: "Current route", value: isCurrent ? "Yes" : "No" },
          {
            label: "Stack index",
            value:
              selectedNode.stackIndex !== undefined
                ? String(selectedNode.stackIndex)
                : "Not reported",
          },
          {
            label: "Tab index",
            value:
              selectedNode.tabIndex !== undefined ? String(selectedNode.tabIndex) : "Not reported",
          },
          { label: "Child nodes", value: String(children.length) },
          { label: "Params truncated", value: selectedNode.paramsTruncated ? "Yes" : "No" },
          {
            label: "Snapshot captured",
            value: formatFullTimestampMs(state.capturedAtMs),
          },
          {
            label: "Snapshot updated",
            value: formatFullTimestampMs(state.updatedAtMs),
          },
        ]}
      />

      <section aria-label="Route parameters" className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.05em] text-muted">
            <Braces aria-hidden="true" className="size-3.5" />
            Parameters
          </div>
          {hasParams(selectedNode) ? <CopyButton text={paramsText} label="route params" /> : null}
        </div>
        {selectedNode.kind === "navigator" ? (
          <EmptyState
            compact
            icon={Braces}
            title="Navigator node"
            description="Navigator containers describe nesting (stack, tabs or root) and do not carry route parameters."
          />
        ) : !hasParams(selectedNode) ? (
          <EmptyState
            compact
            icon={Braces}
            title="No parameters captured"
            description="This route had no params when the bounded snapshot was captured. Nothing is inferred."
          />
        ) : (
          <>
            <JsonView value={selectedNode.params} />
            {selectedNode.paramsTruncated ? (
              <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/40 bg-background p-2.5 text-[11px] leading-4 text-warning">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Route parameters were bounded or truncated before leaving the application.{" "}
                {revealSensitiveValues ? SENSITIVE_VALUES_COPY.reveal : SENSITIVE_VALUES_COPY.mask}
              </div>
            ) : (
              <div className="text-[10px] leading-4 text-muted">
                {revealSensitiveValues ? SENSITIVE_VALUES_COPY.reveal : SENSITIVE_VALUES_COPY.mask}
              </div>
            )}
          </>
        )}
      </section>

      <section aria-label="Route transitions" className="grid gap-2">
        <div className="text-[10px] uppercase tracking-[0.05em] text-muted">
          Navigation history for this route
        </div>
        {routeHistory.length === 0 ? (
          <div className="rounded-[4px] border border-border bg-background p-2.5 text-[11px] leading-4 text-muted">
            No captured transition targets this route yet.
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-[4px] border border-border bg-background">
            {routeHistory.map((entry) => {
              const badge = actionKindBadge(entry.kind);
              return (
                <li key={entry.eventId} className="flex items-start gap-2 px-2.5 py-2">
                  <Badge tone={badge.tone} className="shrink-0 font-mono uppercase">
                    {badge.label}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <div className="break-all font-mono text-[10px] leading-4 text-secondary">
                      {formatHistoryTransition(entry)}
                    </div>
                    <div className="mt-0.5 font-mono text-[9px] text-muted">
                      {formatFullTimestampMs(entry.timestampMs)}
                      {entry.stackDepth !== undefined ? ` · stack depth ${entry.stackDepth}` : ""}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
